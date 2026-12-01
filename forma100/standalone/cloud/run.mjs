import process from "node:process";
import pg from "pg";
import {runQueue} from "./worker.mjs";

const connectionString = process.env.RECOMPOT_DATABASE_URL;
if (!connectionString) throw new Error("RECOMPOT_DATABASE_URL is required");
const client = new pg.Client({connectionString,connectionTimeoutMillis:10000,statement_timeout:20000});
try {
  await client.connect();
  const processed = await runQueue(client,{
    ollamaEndpoint:process.env.RECOMPOT_OLLAMA_ENDPOINT,
    ollamaModel:process.env.RECOMPOT_OLLAMA_MODEL,
    telegramToken:process.env.RECOMPOT_TELEGRAM_TOKEN,
    telegramChatId:process.env.RECOMPOT_TELEGRAM_CHAT_ID,
    telegramUserId:process.env.RECOMPOT_TELEGRAM_USER_ID
  });
  console.log(JSON.stringify({processed}));
} catch {
  console.error(JSON.stringify({status:"error",code:"queue_pass_failed"}));
  process.exitCode=1;
} finally {
  await client.end().catch(()=>{});
}
