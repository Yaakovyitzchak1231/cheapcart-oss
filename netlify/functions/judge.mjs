// POST /api/judge  {q: "eggs", names: ["Amazon Grocery ... Eggs, 24 Ct", ...]}
// -> {p: [0.97, 0.46, ...], d: ["match", "unsure", ...]}  (same order as names)
// The TypeSafe key stays on the server. Per-IP daily cap keeps strangers from running up the bill.
import { judgeMatches, decide } from "./lib/judge.mjs";

const MAX_NAMES = 24;
const DAILY_CALLS_PER_IP = 2000; // one call per list item; a big weekly list is ~40
// Whole-app monthly spend cap. TypeSafe bills input tokens only: $0.042 per million (Dec 2026).
const USD_PER_TOKEN = 0.042 / 1e6;
const MONTHLY_USD = Number(process.env.JEV_MONTHLY_USD || 10);
// Month-to-date tokens live in Supabase (jev_usage), shared by every function instance.
const SUPABASE_URL = "https://zzswzjnxeuncomvqtwqo.supabase.co";
const SUPABASE_KEY = "sb_publishable_cMlhY42Kt4mg6dDmTyXx4A_VN3ZubKC"; // public anon key; the RPC itself checks JEV_USAGE_SECRET
async function usageAdd(tokens) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/jev_usage_add`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_secret: process.env.JEV_USAGE_SECRET || "", p_tokens: tokens }),
  });
  if (!r.ok) throw new Error(`usage HTTP ${r.status}`);
  return Number(await r.json());
}
const cache = new Map(); // warm-instance cache: "q|name" -> p
const usage = new Map(); // "ip|yyyy-mm-dd" -> count (per warm instance; a soft cap)

export default async (req, context) => {
  if (req.method !== "POST") return Response.json({ error: "POST only" }, { status: 405 });
  const key = process.env.TYPESAFE_API_KEY;
  if (!key) return Response.json({ error: "judge not configured" }, { status: 503 });
  let body;
  try { body = await req.json(); } catch { return Response.json({ error: "bad json" }, { status: 400 }); }
  const q = String(body.q || "").trim().slice(0, 80);
  const names = (Array.isArray(body.names) ? body.names : []).slice(0, MAX_NAMES).map((n) => String(n).slice(0, 200));
  if (!q || !names.length) return Response.json({ error: "need q and names" }, { status: 400 });

  // Netlify gives context.ip; Vercel puts the caller first in x-forwarded-for.
  const ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-real-ip")
    || (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  const day = new Date().toISOString().slice(0, 10);
  const uk = `${ip}|${day}`;
  const n = (usage.get(uk) || 0) + 1;
  if (n > DAILY_CALLS_PER_IP) return Response.json({ error: "daily limit reached" }, { status: 429 });
  usage.set(uk, n);

  // Over the monthly cap, or unable to read the meter: skip Jev. The app then matches by name only.
  let monthTokens;
  try { monthTokens = await usageAdd(0); } catch (e) { return Response.json({ error: "usage meter unavailable" }, { status: 503 }); }
  if (monthTokens * USD_PER_TOKEN >= MONTHLY_USD) return Response.json({ error: "monthly limit reached" }, { status: 429 });

  const ql = q.toLowerCase();
  const p = names.map((nm) => cache.get(`${ql}|${nm}`) ?? null);
  const todo = names.map((nm, i) => (p[i] == null ? i : -1)).filter((i) => i >= 0);
  if (todo.length) {
    try {
      const got = await judgeMatches(q, todo.map((i) => names[i]), key);
      todo.forEach((i, j) => { p[i] = got[j]; if (got[j] != null) cache.set(`${ql}|${names[i]}`, got[j]); });
      if (got.inputTokens) await usageAdd(got.inputTokens).catch(() => {});
    } catch (e) {
      // A failed call is an error, not a "no": the app falls back to word matching.
      return Response.json({ error: String(e.message || e) }, { status: 502 });
    }
  }
  return Response.json({ p, d: p.map(decide) });
};
