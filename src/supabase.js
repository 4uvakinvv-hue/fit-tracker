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
