import { createClient } from '@supabase/supabase-js';
import {AUTH_STORAGE_KEY} from './offline-store.js';

const supabaseUrl = 'https://osxxmmutwehabkvylkki.supabase.co';
const supabaseKey = 'sb_publishable_gz-nZ6AqOiz8dXF3TVkXoQ_TBceFTXW';

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    storageKey: AUTH_STORAGE_KEY,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

// A fresh password sign-in for a destructive action must not replace the active UI session.
export function createReauthenticationClient(){
 return createClient(supabaseUrl,supabaseKey,{
  auth:{storageKey:AUTH_STORAGE_KEY+'-reauth',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
 });
}
