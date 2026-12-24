import {Capacitor,CapacitorHttp} from '@capacitor/core';
import {createAndroidTransport} from './android-transport.js';
import {diagnostics} from './diagnostics.js';
import { createClient } from '@supabase/supabase-js';
import {AUTH_STORAGE_KEY} from './offline-store.js';
import {createSessionReader} from './sync-manager.js';
import {createAuthenticatedTransport,createSessionAdmission} from './session-guard.js';

const supabaseUrl = 'https://osxxmmutwehabkvylkki.supabase.co';
const supabaseKey = 'sb_publishable_gz-nZ6AqOiz8dXF3TVkXoQ_TBceFTXW';

const isAndroid=()=>Capacitor.isNativePlatform()&&Capacitor.getPlatform()==='android';
const transport=createAndroidTransport({webFetch:(input,init)=>globalThis.fetch(input,init),nativeRequest:options=>CapacitorHttp.request(options),isNative:isAndroid,origin:supabaseUrl});

export const supabase = createClient(supabaseUrl, supabaseKey, {
  global: {fetch: diagnostics.makeFetch(createAuthenticatedTransport(transport,{origin:supabaseUrl,publicKey:supabaseKey,refreshTimeoutMs:20000}))},
  auth: {
    storageKey: AUTH_STORAGE_KEY,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

// The SDK already owns token refresh/rotation; do not call refreshSession on resume.
// Share simultaneous explicit session checks within this app instance.
export const getSharedSession=createSessionReader(supabase.auth);
export const requireRemoteSession=createSessionAdmission(getSharedSession,{isOnline:()=>globalThis.navigator?.onLine!==false,timeoutMs:isAndroid()?35000:12000});

// Fresh password verification on a separate, nonpersistent Auth client. It must not replace the active UI session.
export function createReauthenticationClient(){
 return createClient(supabaseUrl,supabaseKey,{
  global:{fetch:diagnostics.makeFetch(transport)},
  auth:{storageKey:AUTH_STORAGE_KEY+'-reauth',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
 });
}
