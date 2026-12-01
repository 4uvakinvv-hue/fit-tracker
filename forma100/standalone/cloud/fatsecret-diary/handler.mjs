import { signedParameters, tokenCipher, asArray } from "./oauth.js";

const endpoint = "https://platform.fatsecret.com/rest/server.api";
const millisecondsPerDay = 86_400_000;
const mealTypes = { breakfast: "breakfast", lunch: "lunch", dinner: "dinner", other: "snack" };
const fields = ["calories", "protein", "fat", "carbohydrate", "fiber"];

function quantity(value) {
  if (!["number", "string"].includes(typeof value) || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function normalizeDiary(data, day) {
  return asArray(data?.food_entries?.food_entry).filter(entry => entry && Number(entry.date_int) === day).map(entry => {
    const label = String(entry.meal ?? "").toLowerCase().trim();
    return {
      name: String(entry.food_entry_name ?? "").trim() || null,
      portion: String(entry.food_entry_description ?? "").trim() || null,
      units: quantity(entry.number_of_units),
      meal: Object.hasOwn(mealTypes, label) ? mealTypes[label] : "unknown",
      ...Object.fromEntries(fields.map(field => [field, quantity(entry[field])])),
    };
  });
}

export function createDiaryHandler(env, request = fetch, clock = () => new Date()) {
  return async req => {
    const send = (body, status = 200) => Response.json(body, {
      status,
      headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
    const get = (url, init = {}) => request(url, { ...init, redirect: "error", signal: AbortSignal.timeout(12000) });
    if (req.method !== "POST") return send({ error: "method" }, 405);
    const authorization = req.headers.get("Authorization");
    if (!/^Bearer \S+$/.test(authorization ?? "")) return send({ error: "authentication" }, 401);
    const base = env("SUPABASE_URL");
    const anon = env("SUPABASE_ANON_KEY");
    const service = env("SUPABASE_SERVICE_ROLE_KEY");
    const consumerKey = env("FATSECRET_CONSUMER_KEY");
    const consumerSecret = env("FATSECRET_CONSUMER_SECRET");
    if (!base || !anon || !service || !consumerKey || !consumerSecret) return send({ error: "configuration" }, 503);
    try {
      const text = await req.text();
      if (text.length > 300) return send({ error: "invalid_date" }, 400);
      let date;
      try { ({ date } = JSON.parse(text)); } catch { return send({ error: "invalid_date" }, 400); }
      const timestamp = Date.parse(date + "T00:00:00Z");
      if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(timestamp)
        || new Date(timestamp).toISOString().slice(0, 10) !== date) return send({ error: "invalid_date" }, 400);
      const day = timestamp / millisecondsPerDay;
      const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit" }).format(clock());
      if (date > today || Date.parse(today) - timestamp > 14 * millisecondsPerDay) return send({ error: "date_out_of_range" }, 400);
      const headers = { apikey: anon, Authorization: authorization };
      const identity = await get(base + "/auth/v1/user", { headers });
      if (!identity.ok) return send({ error: "authentication" }, identity.status >= 500 ? 503 : 401);
      const { id } = await identity.json();
      if (!/^[0-9a-f-]{36}$/i.test(id ?? "")) return send({ error: "authentication" }, 401);
      const baseline = await get(base + "/rest/v1/forma100_baselines?select=user_id&user_id=eq." + id, { headers });
      if (!baseline.ok) return send({ error: "unavailable" }, 503);
      if ((await baseline.json()).length !== 1) return send({ error: "program_unavailable" }, 403);
      const connection = await get(base + "/rest/v1/fatsecret_connections?select=access_cipher&user_id=eq." + id, {
        headers: { apikey: service, Authorization: "Bearer " + service },
      });
      if (!connection.ok) return send({ error: "unavailable" }, 503);
      const [{ access_cipher: encrypted } = {}] = await connection.json();
      if (!encrypted) return send({ error: "not_connected" }, 409);
      const token = await (await tokenCipher(consumerSecret)).open(encrypted, id);
      const parameters = await signedParameters("GET", endpoint, {
        method: "food_entries.get.v2", format: "json", date: String(day),
      }, consumerKey, consumerSecret, token);
      const response = await get(endpoint + "?" + new URLSearchParams(parameters));
      const data = await response.json();
      if (!response.ok || data?.error) return send({ error: "provider_error" }, 502);
      if (!data || typeof data !== "object" || !Object.hasOwn(data, "food_entries")) return send({ error: "invalid_provider_response" }, 502);
      return send({ date, entries: normalizeDiary(data, day), retrievedAt: clock().toISOString() });
    } catch {
      return send({ error: "unavailable" }, 503);
    }
  };
}
