export function normalizeFatSecret(payload) {
  const raw = payload?.food_entries?.food_entry;
  if (payload?.error) throw new Error("fatsecret_provider_error");
  const entries = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const meals = {breakfast:"breakfast",lunch:"lunch",dinner:"dinner",other:"snack"};
  const number = value => value == null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
  return entries.map(entry => ({
    id:String(entry.food_entry_id ?? ""), meal:meals[String(entry.meal).toLowerCase()] ?? "unknown",
    name:entry.food_entry_name || entry.food_entry_description || null,
    kcal:number(entry.calories), protein:number(entry.protein), fat:number(entry.fat),
    carbs:number(entry.carbohydrate), fiber:number(entry.fiber)
  }));
}

export async function curatorText({facts, fallback, request = fetch, endpoint, model}) {
  if (!endpoint || !model) return {text:fallback, source:"rules", status:"disabled"};
  if (["overeating","hold"].includes(facts?.context)) return {text:fallback, source:"rules", status:"filtered"};
  try {
    const response = await request(new URL("/api/generate", endpoint), {
      method:"POST", headers:{"content-type":"application/json"}, signal:AbortSignal.timeout(15000),
      body:JSON.stringify({model, stream:false, options:{num_predict:160},
        system:"Перефразируй только готовый комментарий по-русски. Не добавляй факты, числа, диагнозы или изменения питания. Ответ до двух предложений.",
        prompt:JSON.stringify({approvedComment:fallback, context:facts?.context})
      })
    });
    if (!response.ok) throw new Error("ollama_http");
    const text = (await response.json()).response?.trim();
    if (!text || text.length > 600 || /\d|голодани|компенсац|накаж|сниж[аъ]|дефицит/i.test(text)) return {text:fallback, source:"rules", status:"filtered"};
    return {text, source:"ollama", status:"ok"};
  } catch {
    return {text:fallback, source:"rules", status:"unavailable"};
  }
}

// An ambiguous timeout is deliberately reported to the caller instead of retried here.
export async function telegramNotice({token, chatId, text, request = fetch}) {
  if (!token || !chatId) return {status:"disabled"};
  try {
    const response = await request("https://api.telegram.org/bot" + token + "/sendMessage", {
      method:"POST", headers:{"content-type":"application/json"}, signal:AbortSignal.timeout(10000),
      body:JSON.stringify({chat_id:chatId,text,disable_notification:false})
    });
    const result = await response.json();
    if (response.ok && result.ok && result.result?.message_id != null) return {status:"done",id:result.result.message_id};
    if (response.status === 429) return {status:"retry",after:result.parameters?.retry_after ?? 60};
    return {status:response.status >= 500 ? "uncertain" : "failed"};
  } catch {
    return {status:"uncertain"};
  }
}
