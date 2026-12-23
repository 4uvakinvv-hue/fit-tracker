// The public, owner-approved signed channel is distinct from debug artifacts.
// This fingerprint is the public signing certificate digest, not a signing key.
export const APP_UPDATE_PACKAGE_ID='ru.forma.app';
export const APP_UPDATE_SIGNER_SHA256='4367c4c345e8bd7f9a88cc902d6b48032e8608a1f43805733e9578deefa8d5bc';
export const APP_UPDATE_APK_URL='https://github.com/4uvakinvv-hue/fit-tracker/releases/download/android-signed-current/forma-android.apk';
export const APP_UPDATE_MANIFEST_URL='https://github.com/4uvakinvv-hue/fit-tracker/releases/download/android-signed-current/forma-update.json';
const ASSET_REDIRECT_HOSTS=new Set(['release-assets.githubusercontent.com','objects.githubusercontent.com']);
const MAX_ANDROID_VERSION_CODE=2100000000;
const MAX_MANIFEST_TEXT=16384;
const KEY_PREFIX='forma-app-update-v1:';

function normalizedDigest(value){
  return typeof value==='string'&&/^[a-f0-9]{64}$/i.test(value)?value.toLowerCase():null;
}
function validCode(value){
  return Number.isSafeInteger(value)&&value>0&&value<=MAX_ANDROID_VERSION_CODE;
}
function validPublishedAt(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value))return false;
  const parsed=new Date(value);
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,19)===value.slice(0,19);
}

/**
 * Validate metadata of the already-signed APK, published only by the official
 * signed release workflow. The JSON is not itself a cryptographic signature.
 * The pinned package/certificate are compared against installed metadata;
 * Android's package installer independently verifies the actual downloaded APK.
 */
export function parseAppUpdateManifest(payload){
  let raw=payload;
  if(typeof raw==='string'){
    if(raw.length>MAX_MANIFEST_TEXT)return null;
    try{raw=JSON.parse(raw);}catch{return null;}
  }
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  if(raw.packageId!==APP_UPDATE_PACKAGE_ID||raw.apkUrl!==APP_UPDATE_APK_URL)return null;
  if(normalizedDigest(raw.signerSha256)!==APP_UPDATE_SIGNER_SHA256)return null;
  if(!validCode(raw.versionCode)||typeof raw.versionName!=='string'||!/^\d+\.\d+$/.test(raw.versionName))return null;
  if(raw.versionName.length>32||!validPublishedAt(raw.publishedAt))return null;
  // Do not propagate unrecognized fields, URLs or content from the manifest.
  return {
    versionName:raw.versionName,versionCode:raw.versionCode,packageId:APP_UPDATE_PACKAGE_ID,
    signerSha256:APP_UPDATE_SIGNER_SHA256,apkUrl:APP_UPDATE_APK_URL,
    publishedAt:new Date(raw.publishedAt).toISOString()
  };
}

function validInstalledInfo(installed){
  return installed&&typeof installed.packageId==='string'&&
    validCode(installed.versionCode)&&typeof installed.versionName==='string'&&
    installed.versionName.length>0&&normalizedDigest(installed.signerSha256)!==null;
}

export function evaluateAppUpdate(installed,payload,{seenVersionCode=0,cached=false,checkedAt=null}={}){
  const manifest=parseAppUpdateManifest(payload);
  const base={status:'invalid',manifest:null,apkUrl:null,unread:false,cached,checkedAt};
  if(!manifest)return base;
  if(!validInstalledInfo(installed))return {...base,status:'unknown-installed'};
  if(installed.packageId!==manifest.packageId||normalizedDigest(installed.signerSha256)!==manifest.signerSha256){
    return {...base,status:'incompatible'};
  }
  // Android uses monotonic versionCode; same marketing version may be rebuilt.
  if(manifest.versionCode<=installed.versionCode)return {...base,status:'current',manifest};
  return {
    ...base,status:'available',manifest,apkUrl:manifest.apkUrl,
    unread:manifest.versionCode>(validCode(seenVersionCode)?seenVersionCode:0)
  };
}

function cacheKey(accountId){
  // Supabase UUID is used only as a local per-account storage namespace. Never
  // include it in the manifest request or URL.
  return typeof accountId==='string'&&accountId.trim()&&accountId.length<=128
    ?KEY_PREFIX+encodeURIComponent(accountId):null;
}
function blank(){return {manifest:null,seenVersionCode:0,checkedAt:null};}
function readCache(storage,accountId){
  const key=cacheKey(accountId);
  if(!key||!storage)return blank();
  try{
    const raw=JSON.parse(storage.getItem(key)||'null');
    if(raw?.schema!==1)return blank();
    const manifest=parseAppUpdateManifest(raw.manifest);
    return {
      manifest,
      seenVersionCode:manifest&&validCode(raw.seenVersionCode)&&raw.seenVersionCode<=manifest.versionCode?raw.seenVersionCode:0,
      checkedAt:manifest&&validPublishedAt(raw.checkedAt)?raw.checkedAt:null
    };
  }catch{return blank();}
}
function writeCache(storage,accountId,state){
  const key=cacheKey(accountId);
  if(!key||!storage)return false;
  try{storage.setItem(key,JSON.stringify({schema:1,...state}));return true;}catch{return false;}
}
function sameManifest(a,b){
  return a.versionCode===b.versionCode&&a.versionName===b.versionName&&
    a.packageId===b.packageId&&a.signerSha256===b.signerSha256&&
    a.apkUrl===b.apkUrl&&a.publishedAt===b.publishedAt;
}

export function readCachedAppUpdate(storage,accountId,installed){
  const state=readCache(storage,accountId);
  if(!state.manifest){
    return {status:'unknown',manifest:null,apkUrl:null,unread:false,cached:true,checkedAt:null};
  }
  return evaluateAppUpdate(installed,state.manifest,{
    seenVersionCode:state.seenVersionCode,cached:true,checkedAt:state.checkedAt
  });
}

export function applyAppUpdateManifest(storage,accountId,installed,payload,now=new Date()){
  const manifest=parseAppUpdateManifest(payload);
  const old=readCache(storage,accountId);
  const invalid=evaluateAppUpdate(installed,null);
  if(!manifest)return {...invalid,refreshError:'invalid-manifest'};
  // A stale CDN response cannot replace a known higher version. A different
  // manifest at the same versionCode is also invalid; CI must advance it.
  if(old.manifest&&(manifest.versionCode<old.manifest.versionCode||
    (manifest.versionCode===old.manifest.versionCode&&!sameManifest(manifest,old.manifest)))){
    return {...invalid,refreshError:'non-monotonic-manifest'};
  }
  const checkedAt=Number.isFinite(now?.getTime?.())?now.toISOString():null;
  const state={manifest,seenVersionCode:old.seenVersionCode,checkedAt};
  const persisted=writeCache(storage,accountId,state);
  return {...evaluateAppUpdate(installed,manifest,{seenVersionCode:old.seenVersionCode,checkedAt}),persisted};
}

export function acknowledgeAppUpdate(storage,accountId,installed,versionCode){
  const old=readCache(storage,accountId);
  const view=readCachedAppUpdate(storage,accountId,installed);
  // Acknowledge only the visible compatible notification, never a future
  // guessed version, incompatible package, or another account's notice.
  if(view.status!=='available'||versionCode!==view.manifest.versionCode)return view;
  const state={...old,seenVersionCode:Math.max(old.seenVersionCode,versionCode)};
  const persisted=writeCache(storage,accountId,state);
  return {...evaluateAppUpdate(installed,state.manifest,{
    seenVersionCode:state.seenVersionCode,cached:true,checkedAt:state.checkedAt
  }),persisted};
}

function locationHeader(headers){
  return Object.entries(headers||{}).find(([key])=>key.toLowerCase()==='location')?.[1];
}
function safeAssetRedirect(value,base){
  try{
    const next=new URL(value,base);
    if(next.protocol!=='https:'||next.username||next.password||next.port||!ASSET_REDIRECT_HOSTS.has(next.hostname))return null;
    return next.href;
  }catch{return null;}
}

/**
 * Request a public manifest with no account/authentication/telemetry data.
 * The injected request must disable redirects and return status, headers
 * and data. A bounded redirect is allowed only to GitHub's release asset hosts.
 */
export async function fetchAppUpdateManifest(request){
  if(typeof request!=='function')throw new Error('update-transport-unavailable');
  let url=APP_UPDATE_MANIFEST_URL;
  const visited=new Set();
  for(let i=0;i<4;i++){
    if(visited.has(url))throw new Error('update-redirect-loop');
    visited.add(url);
    const response=await request(url);
    // The transport promised to disable redirects. If it reports a different
    // response URL, do not trust a hidden automatic redirect.
    if(typeof response?.url==='string'&&response.url&&response.url!==url){
      throw new Error('update-redirect-rejected');
    }
    if([301,302,303,307,308].includes(response?.status)){
      const location=locationHeader(response.headers);
      const next=typeof location==='string'?safeAssetRedirect(location,url):null;
      if(!next)throw new Error('update-redirect-rejected');
      url=next;
      continue;
    }
    if(response?.status!==200)throw new Error('update-manifest-unavailable');
    const manifest=parseAppUpdateManifest(response.data);
    if(!manifest)throw new Error('update-manifest-invalid');
    return manifest;
  }
  throw new Error('update-redirect-limit');
}
