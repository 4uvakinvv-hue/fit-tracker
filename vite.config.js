import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import {createHash} from 'node:crypto';

// Precache the complete matching build before activating a new worker.
function offlineShell(){
 return {name:'forma-offline-shell',apply:'build',closeBundle(){
  const dir=resolve('dist');
  const list=folder=>readdirSync(folder,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?list(join(folder,entry.name)):[join(folder,entry.name)]);
  const assets=list(dir).map(p=>relative(dir,p).replace(/\\/g,'/')).filter(p=>p.startsWith('assets/')||p.startsWith('icons/')||p==='index.html'||p==='manifest.webmanifest'||p==='privacypolicy.html').sort();
  const version=createHash('sha256').update(assets.map(p=>p+':'+createHash('sha256').update(readFileSync(join(dir,p))).digest('hex')).join('\n')).digest('hex').slice(0,16);
  const worker=join(dir,'sw.js');
  const source=readFileSync(worker,'utf8').replace("'forma-web-v31-dev'","'forma-web-v31-"+version+"'").replace('/* BUILD_ASSETS */ []',JSON.stringify(assets));
  writeFileSync(worker,source);
 }};
}
export default defineConfig({base:'./',build:{target:'chrome74',cssTarget:'chrome74'},plugins:[react(),offlineShell()]});
