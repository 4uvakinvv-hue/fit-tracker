import { test } from "node:test";
import assert from "node:assert/strict";
import { createDiaryHandler, normalizeDiary } from "../cloud/fatsecret-diary/handler.mjs";
import { tokenCipher } from "../cloud/fatsecret-diary/oauth.js";

const owner = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const date = "2026-11-30";
const day = Date.parse(date) / 86400000;
const entry = {
  date_int:String(day), food_entry_name:"Тестовая запись", meal:"Other",
  food_entry_description:"1 порция", number_of_units:"1", calories:"120",
  protein:"4", fat:"3", carbohydrate:"18", fiber:"",
};
const env = {
  SUPABASE_URL:"https://test.invalid", SUPABASE_ANON_KEY:"public-test",
  SUPABASE_SERVICE_ROLE_KEY:"service-test", FATSECRET_CONSUMER_KEY:"consumer-test",
  FATSECRET_CONSUMER_SECRET:"consumer-secret-test",
};

test("FatSecret diary preserves meals, portion and optional nutrients", () => {
  const data = { food_entries:{food_entry:[entry,{...entry,date_int:String(day-1)},{...entry,meal:"custom",fiber:"0"}]} };
  const [snack, unknown] = normalizeDiary(data,day);
  assert.deepEqual(snack,{name:"Тестовая запись",portion:"1 порция",units:1,meal:"snack",
    calories:120,protein:4,fat:3,carbohydrate:18,fiber:null});
  assert.equal(unknown.meal,"unknown");
  assert.equal(unknown.fiber,0);
});

test("diary endpoint verifies owner, signs a provider read and never writes food data", async () => {
  const calls = [];
  const cipher = await tokenCipher(env.FATSECRET_CONSUMER_SECRET);
  const accessCipher = await cipher.seal({key:"token-test",secret:"secret-test"},owner);
  const handle = createDiaryHandler(key => env[key], async (url, options) => {
    calls.push(url);
    assert.equal(options.method,undefined);
    if (url.endsWith("/auth/v1/user")) return Response.json({id:owner});
    if (url.includes("forma100_baselines")) return Response.json([{user_id:owner}]);
    if (url.includes("fatsecret_connections")) return Response.json([{access_cipher:accessCipher}]);
    const params = new URL(url).searchParams;
    assert.equal(params.get("method"),"food_entries.get.v2");
    assert.equal(params.get("date"),String(day));
    assert.equal(params.get("oauth_token"),"token-test");
    assert.ok(params.get("oauth_signature"));
    return Response.json({food_entries:{food_entry:entry}});
  }, () => new Date(date+"T08:00:00Z"));
  const request = (authorization, query = date) => new Request("https://test.invalid/diary", {
    method:"POST", headers:authorization?{Authorization:"Bearer "+authorization}:{},
    body:JSON.stringify({date:query,user_id:"caller-cannot-choose-a-different-owner"}),
  });
  assert.equal((await handle(request(""))).status,401);
  assert.equal((await handle(request("user-token","2026-11-31"))).status,400);
  assert.equal(calls.length,0);
  const response = await handle(request("user-token"));
  assert.equal(response.status,200);
  assert.equal(response.headers.get("Cache-Control"),"private, no-store");
  assert.equal((await response.json()).entries[0].meal,"snack");
  assert.equal(calls.length,4);
  assert.ok(calls[2].endsWith(owner));
});
