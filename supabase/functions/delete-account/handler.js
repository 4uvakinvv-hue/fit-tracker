const owner='633aadd5-14b9-470e-aa38-2ad4fb1dcf92';
const origins=new Set(['https://4uvakinvv-hue.github.io','http://localhost','https://localhost','capacitor://localhost']);
const userId=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const avatar=/^avatar-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.webp$/i;
const bucket='/storage/v1/object';

// Read claims only after GoTrue has authenticated this exact token and returned the caller.
function recentPassword(auth,uid,now){
  try{
    const encoded=auth.slice(7).split('.')[1];
    const claims=JSON.parse(atob(encoded.replaceAll('-','+').replaceAll('_','/')));
    return claims.sub===uid&&claims.role==='authenticated'&&Array.isArray(claims.amr)&&claims.amr.some(entry=>
      entry.method==='password'&&Number.isInteger(entry.timestamp)&&entry.timestamp>=now-300&&entry.timestamp<=now+30);
  }catch{return false;}
}

export function createDeleteAccountHandler(env,fetcher=fetch,now=()=>Math.floor(Date.now()/1000)){return async request=>{
  const origin=request.headers.get('Origin');
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'};
  const reply=(status,error)=>new Response(JSON.stringify(error?{error}:{ok:true}),{status,headers});
  if(origin&&!origins.has(origin))return reply(403,'origin_not_allowed');
  if(origin)Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info'});
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(request.method!=='POST')return reply(405,'method_not_allowed');
  const auth=request.headers.get('Authorization')||'';
  if(!/^Bearer [^\s,]+$/.test(auth))return reply(401,'authentication_required');

  // Refuse unknown fields: no identifiers or other operation can come from the client.
  let input;
  try{input=await request.json();}catch{return reply(400,'confirmation_required');}
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1||input.confirmation!=='УДАЛИТЬ'){
    return reply(400,'confirmation_required');
  }
  const base=env('SUPABASE_URL'),service=env('SUPABASE_SERVICE_ROLE_KEY'),anonymous=env('SUPABASE_ANON_KEY');
  if(!base||!service||!anonymous)return reply(503,'service_unavailable');
  const privileged={Authorization:'Bearer '+service,apikey:service,'Content-Type':'application/json'};
  const call=(path,init)=>fetcher(base+path,{...init,signal:AbortSignal.timeout(12000)});

  try{
    // Do not decode an untrusted JWT or trust user metadata; GoTrue checks current user state.
    const me=await call('/auth/v1/user',{headers:{Authorization:auth,apikey:anonymous}});
    if(!me.ok)return reply(me.status===401||me.status===403||me.status===404?401:503,'authentication_failed');
    const principal=await me.json();
    if(!userId.test(principal.id||'')||principal.is_anonymous===true)return reply(401,'authentication_required');
    if(principal.id===owner)return reply(403,'protected_account');
    const uid=principal.id;
    if(!recentPassword(auth,uid,now()))return reply(403,'fresh_password_required');
    const profile=await call('/rest/v1/profiles?select=id&id=eq.'+uid+'&limit=1',{headers:privileged});
    if(!profile.ok)return reply(502,'profile_check_failed');
    const rows=await profile.json();
    if(!Array.isArray(rows)||rows[0]?.id!==uid)return reply(403,'forma_profile_required');

    // Storage API, not SQL: remove current and superseded public avatars before hard Auth deletion.
    // Always relist from offset 0 because deleting shifts the next page. Abort on unexpected entries.
    let empty=false;
    for(let n=0;n<10;n++){
      const listed=await call(bucket+'/list/forma-avatars',{method:'POST',headers:privileged,
        body:JSON.stringify({prefix:uid,limit:100,offset:0,sortBy:{column:'name',order:'asc'}})});
      if(!listed.ok)return reply(502,'avatar_cleanup_failed');
      const items=await listed.json();
      if(!Array.isArray(items)||items.some(x=>!avatar.test(x?.name||'')))return reply(502,'avatar_cleanup_failed');
      if(!items.length){empty=true;break;}
      const removed=await call(bucket+'/forma-avatars',{method:'DELETE',headers:privileged,
        body:JSON.stringify({prefixes:items.map(x=>uid+'/'+x.name)})});
      if(!removed.ok)return reply(502,'avatar_cleanup_failed');
    }
    if(!empty)return reply(502,'avatar_cleanup_failed');

    // Hard-delete. FK cascades and the private cleanup trigger commit with Auth deletion.
    const removed=await call('/auth/v1/admin/users/'+uid,{method:'DELETE',headers:privileged});
    if(!removed.ok){console.warn('delete-account auth delete failed',removed.status);return reply(502,'account_delete_failed');}
    return reply(200);
  }catch{
    // Never log tokens, profile details, storage paths, or upstream response bodies.
    return reply(502,'delete_unavailable');
  }
};}
