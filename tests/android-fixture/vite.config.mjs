import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
export default defineConfig({root:fileURLToPath(new URL('.',import.meta.url)),base:'./',publicDir:false,build:{target:'chrome74',cssTarget:'chrome74',outDir:fileURLToPath(new URL('../../dist',import.meta.url)),emptyOutDir:true}});