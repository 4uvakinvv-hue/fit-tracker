import {AUTH_STORAGE_KEY} from './offline-store.js';

export const DELETE_CONFIRMATION='УДАЛИТЬ';
export const PROTECTED_FORMA_OWNER='633aadd5-14b9-470e-aa38-2ad4fb1dcf92';

export function clearDeletedAccountStorage(storage,userId,{clearAuth=true}={}){
  // Account-scoped Forma keys only, never clear unrelated origins or another account's data.
  const keys=Array.from({length:storage.length},(_,i)=>storage.key(i));
  for(const key of keys){
    if(key?.startsWith('forma:')&&key.split(':').includes(userId))storage.removeItem(key);
  }
  if(!clearAuth)return;
  let session;
  try{session=JSON.parse(storage.getItem(AUTH_STORAGE_KEY));}catch{/* invalid data isn't an active session */}
  if(session?.user?.id===userId){
    storage.removeItem(AUTH_STORAGE_KEY);
    storage.removeItem(AUTH_STORAGE_KEY+'-code-verifier');
  }
}
