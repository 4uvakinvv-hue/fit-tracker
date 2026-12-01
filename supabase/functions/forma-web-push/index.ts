import {createClient} from "npm:@supabase/supabase-js@2.57.4";
import webpush from "npm:web-push@3.6.7";
import {validSubscription,pushPayload,pushOutcome} from "./shared.js";

const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:cors});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function rpc(name:string,args:Record<string,unknown>={}){
 const {data,error}=await db.rpc(name,args);
 if(error)throw new Error("database_operation_failed");
 return data;
}
async function keys(){
 let k=await rpc("forma_web_push_keys");
 if(!k?.publicKey){
  const pair=webpush.generateVAPIDKeys();
  k=await rpc("forma_web_push_keys",{p_public:pair.publicKey,p_private:pair.privateKey});
 }
 if(!k?.publicKey||!k?.privateKey)throw new Error("keys_unavailable");
 return k;
}
async function deliver(sub:any,k:any,id:string){
 try{
  if(!validSubscription(sub))return "invalid";
  const request=webpush.generateRequestDetails(sub,JSON.stringify(pushPayload(id)),{
    TTL:3600,urgency:"high",vapidDetails:{subject:"https://4uvakinvv-hue.github.io/fit-tracker/",publicKey:k.publicKey,privateKey:k.privateKey}
  });
  const result=await fetch(request.endpoint,{method:"POST",headers:request.headers,body:request.body,signal:AbortSignal.timeout(7000),redirect:"error"});
  await result.body?.cancel();
  return pushOutcome(result.status);
 }catch{return "retry";}
}
async function owner(req:Request){
 const token=req.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
 if(!token)return null;
 const {data,error}=await db.auth.getUser(token);
 if(error||!data.user)return null;
 let claims:any;try{
  const part=token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");
  claims=JSON.parse(atob(part.padEnd(Math.ceil(part.length/4)*4,"=")));
 }catch{return null;}
 if(!uuid.test(claims.session_id)||claims.sub!==data.user.id)return null;
 const {data:boss,error:bossError}=await db.from("boss_users").select("user_id").eq("user_id",data.user.id).maybeSingle();
 if(bossError||!boss)return null;
 return {user:data.user.id,session:claims.session_id};
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({error:"method_not_allowed"},405);
 try{
  const raw=await req.text();
  if(raw.length>12000)return reply({error:"body_too_large"},413);
  let input:any;try{input=JSON.parse(raw);}catch{return reply({error:"invalid_json"},400);}
  if(!input||typeof input!=="object")return reply({error:"invalid_request"},400);
  if(input.action==="dispatch"){
   if(!Number.isSafeInteger(input.ts)||typeof input.signature!=="string"||!(/^[a-f0-9]{64}$/).test(input.signature))return reply({error:"unauthorized"},401);
   const batch=await rpc("forma_web_push_claim",{p_ts:input.ts,p_signature:input.signature});
   if(!batch)return reply({error:"unauthorized"},401);
   if(!batch.publicKey||!batch.privateKey)await keys();
   const rows=Array.isArray(batch.rows)?batch.rows:[];
   // Bounded parallel delivery; results contain counts, never device tokens or keys.
   await Promise.all(rows.map(async (row:any)=>{
    const result=await deliver({endpoint:row.endpoint,keys:{p256dh:row.p256dh,auth:row.auth}},batch,row.notificationId);
    await rpc("forma_web_push_finish",{p_notification:row.notificationId,p_subscription:row.subscriptionId,p_lease:row.lease,p_result:result});
   }));
   return reply({processed:rows.length});
  }
  const who=await owner(req);
  if(!who)return reply({error:"forbidden"},403);
  if(input.action==="key")return reply({publicKey:(await keys()).publicKey});
  if(!["register","status","disable"].includes(input.action)||!validSubscription(input.subscription))return reply({error:"invalid_subscription"},400);
  const sub=input.subscription;
  const device=await rpc("forma_web_push_device",{p_action:input.action,p_user:who.user,p_session:who.session,p_endpoint:sub.endpoint,p_p256dh:sub.keys.p256dh,p_auth:sub.keys.auth});
  if(device?.error)return reply({error:device.error},403);
  let test:string|undefined;
  if(input.action==="register"&&device?.active&&device.test){
   test=await deliver(sub,await keys(),"test");
   if(test==="invalid"){
    await rpc("forma_web_push_device",{p_action:"disable",p_user:who.user,p_session:who.session,p_endpoint:sub.endpoint,p_p256dh:sub.keys.p256dh,p_auth:sub.keys.auth});
    return reply({active:false,error:"subscription_expired"},409);
   }
  }
  return reply({active:!!device?.active,test});
 }catch{return reply({error:"push_service_unavailable"},503);}
});
