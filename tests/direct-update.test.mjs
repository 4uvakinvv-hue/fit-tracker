import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {updateSafeToInstall,normalizeDirectUpdateState} from '../src/direct-update.js';
const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const storage=(data={})=>({length:Object.keys(data).length,key:i=>Object.keys(data)[i],getItem:k=>data[k]??null});
test('installation only on safe screen; persisted drafts and queues are not active recordings',()=>{
 assert.equal(updateSafeToInstall(storage(),'feed'),true);
 assert.equal(updateSafeToInstall(storage(),'about'),true);
 for(const screen of ['gym','coach-workout','outdoor','workout','home','profile','crossfit'])assert.equal(updateSafeToInstall(storage(),screen),false);
 for(const rows of [
  {'forma:gym-draft:v1:other:coach:2026-12-22:legs':'{}'},
  {'forma:offline:v1:other:outbox:session':'{}'},
  {'forma-expedition-v110':'{"active":true}'},
  {'forma-gps-pending-v21':'[{"id":"g"}]'},
  {'forma-gps-pending-v21':'malformed'},
 ]){const before=JSON.stringify(rows);assert.equal(updateSafeToInstall(storage(rows),'feed'),true);assert.equal(JSON.stringify(rows),before);}
 assert.equal(updateSafeToInstall(storage({'forma-gps-pending-v21':'[]','forma-expedition-v110':'null'}),'about'),true);
 assert.equal(updateSafeToInstall({get length(){throw Error('storage');}},'about'),false);
});
test('native updater state does not expose install action unless supported and explicitly enabled',()=>{
 assert.equal(normalizeDirectUpdateState({supported:false}),null);
 assert.equal(normalizeDirectUpdateState({supported:true,enabled:false,ready:true,versionCode:3401,versionName:'3.4'}).ready,false);
 assert.equal(normalizeDirectUpdateState({supported:true,enabled:true,ready:true,versionCode:0,versionName:'3.4'}).ready,false);
 assert.equal(normalizeDirectUpdateState({supported:true,enabled:true,ready:true,versionCode:3401,versionName:'3.4'}).ready,true);
});
test('pure Java package, signer, digest, redirect, direct channel and monotonic install rules',t=>{
 const dir=mkdtempSync(join(tmpdir(),'forma-update-java-'));
 try{
   const result=spawnSync('java',['-m','jdk.compiler/com.sun.tools.javac.Main','-d',dir,'native/android/direct/VerifiedUpdatePolicy.java','tests/VerifiedUpdatePolicyTest.java'],{encoding:'utf8'});
   if(result.error?.code==='ENOENT'||result.stderr?.includes('Module jdk.compiler not found'))return t.skip('JDK compiler not available');
   assert.equal(result.status,0,result.stderr);
   const check=spawnSync('java',['-cp',dir,'ru.forma.app.VerifiedUpdatePolicyTest'],{encoding:'utf8'});
   assert.equal(check.status,0,check.stderr);assert.match(check.stdout,/checks passed/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('RuStore workflow excludes installer permission; explicit direct packaging creates private provider only',()=>{
 const dir=mkdtempSync(join(tmpdir(),'forma-update-manifest-'));
 try{
  const main=join(dir,'app/src/main'),java=join(main,'java/ru/forma/app');mkdirSync(java,{recursive:true});
  writeFileSync(join(java,'MainActivity.java'),'class MainActivity { void load(){ registerPlugin(AppUpdateInfoPlugin.class); } }');
  writeFileSync(join(main,'AndroidManifest.xml'),'<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application /></manifest>');
  const r=spawnSync('python',['scripts/android-direct-updates.py','configure',dir],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
  const manifest=readFileSync(join(main,'AndroidManifest.xml'),'utf8'),paths=readFileSync(join(main,'res/xml/forma_update_paths.xml'),'utf8');
  assert.match(manifest,/REQUEST_INSTALL_PACKAGES/);
  assert.doesNotMatch(manifest,/UPDATE_PACKAGES_WITHOUT_USER_ACTION/);
  assert.match(manifest,/android:exported="false"/);assert.match(manifest,/android:grantUriPermissions="true"/);
  assert.match(paths,/path="forma-install-ready\/"/);
  assert.doesNotMatch(paths,/path="\."|path="\/"/);
  assert.match(readFileSync(join(java,'MainActivity.java'),'utf8'),/registerPlugin\(AppAutoUpdatePlugin.class\)/);
  assert.doesNotMatch(source('.github/workflows/android.yml'),/android-direct-updates.py configure/);
  assert.match(source('.github/workflows/android.yml'),/android-direct-updates.py verify.* store/);
  const compile=source('.github/workflows/android-direct-update-check.yml');
  assert.match(compile,/workflow_dispatch:/);assert.doesNotMatch(compile,/gh release|KEYSTORE_BASE64|publish_signed/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('background worker never installs; manual path reconfirms manifest, copies immutable APK, blocks active GPS and uses explicit OS installer',()=>{
 const worker=source('native/android/direct/AppUpdateDownloadWorker.java'),plugin=source('native/android/direct/AppAutoUpdatePlugin.java');
 assert.doesNotMatch(worker,/startActivity|INSTALL_PACKAGES|PackageInstaller|installVerified/);
 assert.match(worker,/VerifiedUpdateFiles\.wifi\(c\)/);assert.match(worker,/VerifiedUpdateFiles\.enabled\(c\)/);
 assert.match(plugin,/canRequestPackageInstalls\(\)/);assert.match(plugin,/FlaneuringStore\.status\(c\)/);
 assert.doesNotMatch(plugin,/FlaneuringStore\.completed\(c\)/);
 assert.match(plugin,/fetchManifest/);assert.match(plugin,/handoffCopy/);assert.match(plugin,/hasWindowFocus\(\)/);
 assert.match(plugin,/FLAG_GRANT_READ_URI_PERMISSION/);assert.doesNotMatch(plugin,/USER_ACTION_NOT_REQUIRED|deletePackage|INSTALL_PACKAGES/);
});
