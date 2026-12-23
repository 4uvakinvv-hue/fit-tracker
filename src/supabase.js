import {Capacitor,CapacitorHttp} from '@capacitor/core';
import {createReadTransport} from './read-transport.js';
import {diagnostics} from './diagnostics.js';
import { createClient } from '@supabase/supabase-js';
import {AUTH_STORAGE_KEY} from './offline-store.js';
import {createSessionReader} from './sync-manager.js';
import {createAuthenticatedTransport,createSessionAdmission} from './session-guard.js';

const supabaseUrl = 'https://osxxmmutwehabkvylkki.supabase.co';
const supabaseKey = 'sb_publishable_gz-nZ6AqOiz8dXF3TVkXoQ_TBceFTXW';

const transport=createReadTransport({webFetch:(input,init)=>globalThis.fetch(input,init),nativeRequest:options=>CapacitorHttp.request(options),isNative:()=>Capacitor.isNativePlatform()&&Capacitor.getPlatform()==='android',origin:supabaseUrl});

export const supabase = createClient(supabaseUrl, supabaseKey, {
  global: {fetch: diagnostics.makeFetch(createAuthenticatedTransport(transport,{origin:supabaseUrl,publicKey:supabaseKey}))},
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
export const requireRemoteSession=createSessionAdmission(getSharedSession,{isOnline:()=>globalThis.navigator?.onLine!==false});

// Fresh password verification on a separate, nonpersistent Auth client. It must not replace the active UI session.
export function createReauthenticationClient(){
 return createClient(supabaseUrl,supabaseKey,{
  auth:{storageKey:AUTH_STORAGE_KEY+'-reauth',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
 });
}
