import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {APP_UPDATE_APK_URL,APP_UPDATE_SIGNER_SHA256,APP_UPDATE_PACKAGE_ID} from '../src/app-update.js';
const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost/'});
globalThis.window=dom.window;globalThis.document=dom.window.document;globalThis.localStorage=dom.window.localStorage;
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {useAppUpdate}=await import('../src/use-app-update.js');
const manifest=code=>({packageId:APP_UPDATE_PACKAGE_ID,signerSha256:APP_UPDATE_SIGNER_SHA256,versionName:'4.0',versionCode:code,apkUrl:APP_UPDATE_APK_URL,publishedAt:'2026-01-01T10:00:00Z'});
test('update hook presents safe notification, acknowledges only current account, and manual check handles next release',async()=>{
 localStorage.clear();let value,calls=0,notices=[],currentCode=4001;
 const options={enabled:true,getInstalled:async()=>({packageId:APP_UPDATE_PACKAGE_ID,signerSha256:APP_UPDATE_SIGNER_SHA256,versionName:'3.1',versionCode:3101}),
  loadManifest:async()=>{calls++;return manifest(currentCode);},onNewRelease:m=>notices.push(m.versionCode)};
 function Screen({userId}){value=useAppUpdate(userId,options);return null;}
 const root=createRoot(document.getElementById('root'));
 try{
  await act(async()=>root.render(createElement(Screen,{userId:'fixture-a'})));
  assert.equal(value.notice.status,'available');assert.equal(value.notice.unread,true);assert.equal(calls,1);assert.deepEqual(notices,[4001]);
  await act(async()=>value.acknowledge());assert.equal(value.notice.unread,false);
  await act(async()=>{window.dispatchEvent(new window.Event('online'));window.dispatchEvent(new window.Event('forma-resume'));});
  assert.equal(calls,1);
  currentCode=4002;await act(async()=>value.check());
  assert.equal(value.notice.manifest.versionCode,4002);assert.equal(value.notice.unread,true);assert.deepEqual(notices,[4001,4002]);
  await act(async()=>root.render(createElement(Screen,{userId:'fixture-b'})));
  assert.equal(value.notice.unread,true);
 }finally{await act(async()=>root.unmount());}
});
