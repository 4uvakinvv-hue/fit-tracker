import {test} from "node:test";
import assert from "node:assert/strict";
import {normalizeFatSecret,curatorText,telegramNotice} from "../cloud/adapters.mjs";

test("FatSecret preserves missing nutrients and normalizes food and meal categories",()=>{
  const payload={food_entries:{food_entry:{meal:"Other", food_entry_id:7,food_entry_name:"test",calories:"31",protein:"0"}}};
  assert.deepEqual(normalizeFatSecret(payload),[{id:"7",meal:"snack",name:"test",kcal:31,protein:0,fat:null,carbs:null,fiber:null}]);
  assert.deepEqual(normalizeFatSecret({}),[]);
  assert.throws(()=>normalizeFatSecret({error:{code:9}}),/provider_error/);
});
test("curator uses rules on failed inference and sensitive days",async ()=>{
  const opts={endpoint:"http://127.0.0.1:11434",model:"demo",fallback:"Заполни дневник."};
  assert.equal((await curatorText({...opts,request:async()=>{throw new Error("offline");}})).status,"unavailable");
  const request=async()=>new Response(JSON.stringify({response:"Как прошёл день?"}));
  assert.equal((await curatorText({...opts,request,facts:{context:"overeating"}})).source,"rules");
  assert.equal((await curatorText({...opts,request,facts:{context:"normal"}})).source,"ollama");
});
test("Telegram honors rate limits and distinguishes an uncertain send",async ()=>{
  const opts={token:"fixture",chatId:"fixture",text:"Отчёт готов"};
  const rsp=(body,status=200)=>async()=>new Response(JSON.stringify(body),{status});
  assert.deepEqual(await telegramNotice({...opts,request:rsp({ok:true,result:{message_id:8}})}),{status:"done",id:8});
  assert.deepEqual(await telegramNotice({...opts,request:rsp({ok:false,parameters:{retry_after:14}},429)}),{status:"retry",after:14});
  assert.equal((await telegramNotice({...opts,request:async()=>{throw new Error("timeout");}})).status,"uncertain");
});
