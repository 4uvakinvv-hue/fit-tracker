import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_UPDATE_PACKAGE_ID,APP_UPDATE_SIGNER_SHA256,APP_UPDATE_APK_URL,APP_UPDATE_MANIFEST_URL,
  parseAppUpdateManifest,evaluateAppUpdate,readCachedAppUpdate,applyAppUpdateManifest,
  acknowledgeAppUpdate,fetchAppUpdateManifest
} from '../src/app-update.js';

const installed={
  packageId:APP_UPDATE_PACKAGE_ID,versionCode:3001,versionName:'3.0',
  signerSha256:APP_UPDATE_SIGNER_SHA256
};
const release={
  packageId:APP_UPDATE_PACKAGE_ID,versionCode:3101,versionName:'3.1',
  signerSha256:APP_UPDATE_SIGNER_SHA256.toUpperCase(),
  apkUrl:APP_UPDATE_APK_URL,publishedAt:'2026-01-02T03:04:05Z'
};
const now=new Date('2026-01-03T08:00:00Z');
const nextRelease={...release,versionName:'3.2',versionCode:3201,publishedAt:'2026-01-03T09:00:00Z'};
function memoryStorage(){
  const values=new Map();
  return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
}

test('official signed manifest is canonicalized; foreign package, cert and URL are rejected',()=>{
 const valid=parseAppUpdateManifest(JSON.stringify({...release,ignored:'untrusted content'}));
 assert.deepEqual(valid,{...release,signerSha256:APP_UPDATE_SIGNER_SHA256,publishedAt:'2026-01-02T03:04:05.000Z'});
 for(const payload of [
   {...release,apkUrl:'http://github.com/'+APP_UPDATE_APK_URL},
   {...release,apkUrl:APP_UPDATE_APK_URL+'?redirect=evil'},
   {...release,apkUrl:APP_UPDATE_APK_URL.replace('github.com','github.com.evil.example')},
   {...release,apkUrl:APP_UPDATE_APK_URL.replace('android-signed-current','android-current')},
   {...release,signerSha256:'0'.repeat(64)},
   {...release,packageId:'ru.forma.other'},
   {...release,versionCode:'3101'},
   {...release,versionCode:0},
   {...release,versionCode:2100000001},
   {...release,versionName:'3.1.0'},
   {...release,publishedAt:'2026-02-31T12:00:00Z'},
   {...release,publishedAt:'unknown'},
   '{ invalid JSON',
   ' '.repeat(17000),
 ])assert.equal(parseAppUpdateManifest(payload),null);
});

test('only newer versionCode with matching installed signer and package can offer APK',()=>{
 let view=evaluateAppUpdate(installed,release);
 assert.equal(view.status,'available');
 assert.equal(view.unread,true);
 assert.equal(view.apkUrl,APP_UPDATE_APK_URL);
 assert.equal(evaluateAppUpdate({...installed,versionCode:3101},release).status,'current');
 assert.equal(evaluateAppUpdate({...installed,versionCode:3201},release).apkUrl,null);
 // Android can upgrade a newer build of the same visible major.minor.
 assert.equal(evaluateAppUpdate({...installed,versionName:'3.1'},release).status,'available');
 for(const info of [
   {...installed,signerSha256:'f'.repeat(64)},
   {...installed,packageId:'ru.forma.debug'},
   {...installed,signerSha256:'invalid'},
   null,
 ]){
   view=evaluateAppUpdate(info,release);
   assert.ok(['incompatible','unknown-installed'].includes(view.status));
   assert.equal(view.apkUrl,null);
   assert.equal(view.unread,false);
 }
});

test('cache is per account, acknowledgement only applies to the actual visible version',()=>{
 const storage=memoryStorage();
 let view=applyAppUpdateManifest(storage,'account-a',installed,release,now);
 assert.equal(view.unread,true);
 assert.equal(view.checkedAt,now.toISOString());
 assert.equal(view.cached,false);
 assert.equal(readCachedAppUpdate(storage,'account-a',installed).cached,true);
 assert.equal(readCachedAppUpdate(storage,'account-b',installed).status,'unknown');
 assert.equal(acknowledgeAppUpdate(storage,'account-a',installed,3201).unread,true);
 assert.equal(acknowledgeAppUpdate(storage,'account-a',installed,3101).unread,false);
 assert.equal(readCachedAppUpdate(storage,'account-a',installed).unread,false);
 assert.equal(applyAppUpdateManifest(storage,'account-a',installed,release,now).unread,false);
 assert.equal(applyAppUpdateManifest(storage,'account-b',installed,release,now).unread,true);
 assert.equal(applyAppUpdateManifest(storage,'account-a',installed,nextRelease,now).unread,true);
 assert.equal(readCachedAppUpdate(storage,'account-b',installed).manifest.versionCode,3101);
});

test('rollback and conflicting manifest at same versionCode do not displace verified cache',()=>{
 const storage=memoryStorage();
 applyAppUpdateManifest(storage,'a',installed,nextRelease,now);
 let response=applyAppUpdateManifest(storage,'a',installed,release,now);
 assert.equal(response.refreshError,'non-monotonic-manifest');
 assert.equal(response.apkUrl,null);
 response=applyAppUpdateManifest(storage,'a',installed,{...nextRelease,publishedAt:'2026-01-04T00:00:00Z'},now);
 assert.equal(response.refreshError,'non-monotonic-manifest');
 response=applyAppUpdateManifest(storage,'a',installed,{...nextRelease,apkUrl:'https://example.com/app.apk'},now);
 assert.equal(response.refreshError,'invalid-manifest');
 assert.equal(readCachedAppUpdate(storage,'a',installed).manifest.versionCode,3201);
 assert.equal(readCachedAppUpdate(storage,'a',{...installed,versionCode:3201}).status,'current');
});

test('an installed debug build cannot acknowledge or expose a compatible signed update',()=>{
 const storage=memoryStorage(),debug={...installed,signerSha256:'1'.repeat(64)};
 const view=applyAppUpdateManifest(storage,'a',debug,release,now);
 assert.equal(view.status,'incompatible');
 assert.equal(view.unread,false);
 assert.equal(view.apkUrl,null);
 acknowledgeAppUpdate(storage,'a',debug,3101);
 assert.equal(readCachedAppUpdate(storage,'a',installed).unread,true);
});

test('transport requests only fixed manifest URL and bounded allowlisted HTTPS asset redirect',async()=>{
 const redirected='https://release-assets.githubusercontent.com/github-production-release-asset/manifest?short-lived=1';
 const calls=[];
 const valid=await fetchAppUpdateManifest(async url=>{
   calls.push(url);
   if(url===APP_UPDATE_MANIFEST_URL)return {status:302,headers:{Location:redirected},data:''};
   return {status:200,data:JSON.stringify(release),url:redirected};
 });
 assert.deepEqual(calls,[APP_UPDATE_MANIFEST_URL,redirected]);
 assert.equal(valid.apkUrl,APP_UPDATE_APK_URL);
 for(const location of [
   'http://release-assets.githubusercontent.com/file',
   'https://release-assets.githubusercontent.com.evil.example/file',
   'https://username@release-assets.githubusercontent.com/file',
   'https://evil.example/manifest',
 ])await assert.rejects(fetchAppUpdateManifest(async()=>({status:302,headers:{location}})),/update-redirect-rejected/);
 await assert.rejects(fetchAppUpdateManifest(async()=>({status:404})),/update-manifest-unavailable/);
 await assert.rejects(fetchAppUpdateManifest(async()=>({status:200,data:{...release,apkUrl:'https://bad.example/app.apk'}})),/update-manifest-invalid/);
 await assert.rejects(fetchAppUpdateManifest(async()=>({status:200,url:'https://bad.example/manifest',data:release})),/update-redirect-rejected/);
});
