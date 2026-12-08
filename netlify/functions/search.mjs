// GET /api/search?q=olive%20oil&stores=marketmaven,walmart,amazon
// Runs each store adapter from Netlify's servers. Stores that block cloud IPs
// are reported as "phone app only". Walmart uses the signed Walmart I/O API (store picked by ZIP);
// Costco comes from costco-search.
import { createSign } from "node:crypto";
import { STORES, searchStore, servesZip, cleanZip, WALMART_API } from "../../web/shared/stores.js";

const direct = async (url, opts = {}) => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(url, { ...opts, signal: ctrl.signal, redirect: "follow" });
    return { status: r.status, text: await r.text() };
  } finally { clearTimeout(t); }
};

// Backup route: some stores (Walmart) block our host's IPs on and off. When a direct fetch
// looks blocked, retry once through the Supabase "store-relay" edge function, which runs on
// a different network. Only allow-listed store URLs pass (see the relay's ALLOW list).
const RELAY = process.env.STORE_RELAY_URL, RELAY_KEY = process.env.STORE_RELAY_ANON, RELAY_SECRET = process.env.STORE_RELAY_SECRET;
const RELAYABLE = /^https:\/\/www\.walmart\.com\/search\?q=/;
// A real Walmart search page carries __NEXT_DATA__; block pages (several kinds) do not.
const looksBlocked = (r) => r.status !== 200 || !r.text.includes("__NEXT_DATA__");
// Our own Supabase edge functions (e.g. costco-search) get the relay credentials.
const FN_BASE = RELAY ? RELAY.replace(/[^/]+$/, "") : null;
// Walmart I/O Affiliate API: every request is signed with our private key (env vars only).
const WM_ID = process.env.WALMART_IO_CONSUMER_ID, WM_VER = process.env.WALMART_IO_KEY_VERSION || "1";
const WM_KEY = (process.env.WALMART_IO_PRIVATE_KEY || "").replace(/\\n/g, "\n");
const walmartHeaders = () => {
  const ts = String(Date.now());
  const sig = createSign("RSA-SHA256").update(`${WM_ID}\n${ts}\n${WM_VER}\n`).sign(WM_KEY, "base64");
  return { "WM_CONSUMER.ID": WM_ID, "WM_CONSUMER.INTIMESTAMP": ts, "WM_SEC.KEY_VERSION": WM_VER, "WM_SEC.AUTH_SIGNATURE": sig, Accept: "application/json" };
};
export const http = async (url, opts = {}) => {
  if (url.startsWith(WALMART_API)) return direct(url, { ...opts, headers: { ...(opts.headers || {}), ...walmartHeaders() } });
  if (FN_BASE && url.startsWith(FN_BASE)) {
    return direct(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${RELAY_KEY}`, apikey: RELAY_KEY, "x-relay-secret": RELAY_SECRET } });
  }
  let r;
  try { r = await direct(url, opts); } catch (e) { r = { status: 0, text: String(e) }; }
  if (!looksBlocked(r) || !RELAY || !RELAYABLE.test(url)) return r;
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 14000);
    const rr = await fetch(`${RELAY}?u=${encodeURIComponent(url)}`, { signal: ctrl.signal, headers: { Authorization: `Bearer ${RELAY_KEY}`, apikey: RELAY_KEY, "x-relay-secret": RELAY_SECRET, "x-ua": opts.headers?.["User-Agent"] || "" } }).finally(() => clearTimeout(t));
    if (rr.status !== 200) return r;
    const out = { status: +(rr.headers.get("x-up-status") || 0), text: await rr.text(), via: "relay" };
    return looksBlocked(out) ? r : out;
  } catch { return r; }
};

http.walmartApi = !!(WM_ID && WM_KEY);

const cache = new Map(); // warm-instance cache, 30 min
const TTL = 30 * 60 * 1000;

export default async (req) => {
  const u = new URL(req.url);
  const q = (u.searchParams.get("q") || "").trim().slice(0, 80);
  const keys = (u.searchParams.get("stores") || "marketmaven,walmart,amazon").split(",").filter((k) => STORES[k]);
  const debug = u.searchParams.has("debug");
  const fresh = u.searchParams.has("fresh");
  const zip = cleanZip(u.searchParams.get("zip"));
  if (!q) return Response.json({ error: "missing q" }, { status: 400 });
  const results = {};
  await Promise.all(keys.map(async (k) => {
    if (!servesZip(k, zip)) { results[k] = { error: "Baltimore-area store, not near your ZIP" }; return; }
    const ck = `${k}|${STORES[k].zipPriced ? zip : ""}|${q.toLowerCase()}`;
    const hit = cache.get(ck);
    if (!fresh && hit && Date.now() - hit.t < TTL) { results[k] = hit.v; return; }
    if (!STORES[k].cloud) { results[k] = { error: "phone app only" }; return; }
    try {
      const rows = await searchStore(k, q, http, { zip });
      const v = { rows: rows.slice(0, debug ? 24 : 6) };
      if (rows[0]?.where) v.where = rows[0].where;
      cache.set(ck, { t: Date.now(), v });
      results[k] = v;
    } catch (e) {
      results[k] = { error: String(e.message || e) };
    }
  }));
  return Response.json({ q, zip, results, at: new Date().toISOString() }, { headers: { "cache-control": fresh ? "no-store" : "public, max-age=900" } });
};
