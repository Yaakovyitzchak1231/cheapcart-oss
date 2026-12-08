// costco-search: Costco prices via Costco Same-Day (run by Instacart), for CheapCart.
// costco.com's own search API is bot-walled (429 everywhere). Instacart's web GraphQL is not,
// from Supabase's network. Flow: open the Costco store page once to get a guest session
// cookie, set its location with UpdateUserLocation(zip), read the local Costco shopId + zone,
// then POST Instacart's persisted "SearchResultsPlacements" query for that shop.
// Prices are Same-Day delivery prices (usually above warehouse prices).
// Only CheapCart's server can call this (x-relay-secret). Returns normalized rows.
const SECRET = "__RELAY_SECRET__";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
// From Instacart's operation-hashes bundle (Dec 2026). If Instacart changes it, the query
// returns PersistedQueryNotFound and CheapCart shows Costco as unavailable.
const SEARCH_HASH = "2adda8d129e1ccd5dd989e6e6b1e81e64db470850b95a7f5018526ee16620855";

const UPDATE_LOCATION_HASH = "81bb02547c0f4aafe480a766600e75210e9087516e9891e0105a5ce3a622d845";
const DEFAULT_ZIP = "21209";

// One guest session per ZIP: Instacart prices Costco by the shopper's location (shop + zone).
// Tested Dec 7: Kirkland whole milk $3.10 at 21209, $4.84 at 10952, $8.92 at 90210.
type Sess = { cookie: string; zone: string; shop: string; t: number };
const sessions = new Map<string, Sess>();

async function gql(op: string, hash: string, variables: unknown, cookie: string, referer: string) {
  return fetch("https://www.instacart.com/graphql", {
    method: "POST",
    headers: { "User-Agent": UA, Accept: "application/json", "Content-Type": "application/json", Cookie: cookie, Origin: "https://www.instacart.com", Referer: referer },
    body: JSON.stringify({ operationName: op, variables, extensions: { persistedQuery: { version: 1, sha256Hash: hash } } }),
  });
}

async function page(cookie = "") {
  const r = await fetch("https://www.instacart.com/store/costco/s?k=milk", { headers: { "User-Agent": UA, Accept: "text/html", "Accept-Language": "en-US,en;q=0.9", ...(cookie ? { Cookie: cookie } : {}) } });
  const html = await r.text();
  const cookies = ((r.headers as any).getSetCookie?.() || []).map((c: string) => c.split(";")[0]).filter((c: string) => c.split("=")[1]);
  const st = decodeURIComponent((html.match(/node-apollo-state[^>]*>([\s\S]*?)<\/script>/) || [])[1] || "");
  return { status: r.status, cookies, zone: (st.match(/"zoneId":"(\d+)"/) || [])[1], shop: (st.match(/shopId\\?":\\?"(\d+)/) || [])[1] };
}

async function session(zip: string, force = false): Promise<Sess> {
  const hit = sessions.get(zip);
  if (!force && hit && Date.now() - hit.t < 20 * 60 * 1000) return hit;
  const first = await page();
  if (first.status !== 200 || !first.cookies.length) throw new Error(`session ${first.status}`);
  const cookie = first.cookies.join("; ");
  const u = await gql("UpdateUserLocation", UPDATE_LOCATION_HASH, { addressId: null, postalCode: zip }, cookie, "https://www.instacart.com/store/costco");
  const uj = await u.json().catch(() => null);
  if (!uj?.data?.updateUserLocation?.zoneId) throw new Error("zip not served");
  const again = await page(cookie);
  // No fallback shop: a default shop would price another region (the bug this replaced).
  if (!again.shop) throw new Error("no Costco Same-Day for this ZIP");
  const s = { cookie, zone: uj.data.updateUserLocation.zoneId, shop: again.shop, t: Date.now() };
  sessions.set(zip, s);
  return s;
}

async function search(q: string, zip: string, retry = true): Promise<unknown[]> {
  const s = await session(zip);
  const variables = {
    filters: [], action: null, query: q, pageViewId: crypto.randomUUID(), retailerInventorySessionToken: "",
    elevatedProductId: null, searchSource: "search", disableReformulation: false, disableLlm: false, forceInspiration: false,
    orderBy: "bestMatch", clusterId: null, includeDebugInfo: false, clusteringStrategy: null,
    contentManagementSearchParams: { itemGridColumnCount: 4 }, shopId: s.shop, postalCode: zip, zoneId: s.zone, first: 30,
  };
  const r = await gql("SearchResultsPlacements", SEARCH_HASH, variables, s.cookie, `https://www.instacart.com/store/costco/s?k=${encodeURIComponent(q)}`);
  if (r.status === 401 && retry) { await session(zip, true); return search(q, zip, false); }
  const j = await r.json().catch(() => null);
  if (!j?.data?.searchResultsPlacements) throw new Error(j?.errors?.[0]?.message || `HTTP ${r.status}`);
  const seen = new Set<string>();
  const rows: unknown[] = [];
  for (const p of j.data.searchResultsPlacements.placements || []) {
    for (const it of p?.content?.items || []) {
      if (!it?.name || seen.has(it.productId)) continue;
      seen.add(it.productId);
      const pv = it.price?.viewSection || {};
      const price = parseFloat(pv.priceValueString || String(pv.priceString || "").replace(/[^0-9.]/g, ""));
      if (!(price > 0)) continue;
      const full = parseFloat(String(pv.fullPriceString || "").replace(/[^0-9.]/g, ""));
      rows.push({
        id: String(it.productId), name: it.name, size: it.size && it.size !== "each" ? it.size : "",
        price, was: full > price ? full : null, perUnit: pv.itemDetails?.pricePerUnitString || null,
        image: it.viewSection?.itemImage?.url || null,
      });
    }
  }
  return rows.slice(0, 24);
}

Deno.serve(async (req) => {
  if (req.headers.get("x-relay-secret") !== SECRET) return new Response("forbidden", { status: 403 });
  const q = (new URL(req.url).searchParams.get("q") || "").trim().slice(0, 80);
  if (!q) return Response.json({ error: "missing q" }, { status: 400 });
  const zipIn = (new URL(req.url).searchParams.get("zip") || "").trim();
  const zip = /^\d{5}$/.test(zipIn) ? zipIn : DEFAULT_ZIP;
  try { const rows = await search(q, zip); return Response.json({ zip, shop: sessions.get(zip)?.shop, rows }); }
  catch (e) { return Response.json({ error: String((e as Error).message || e) }, { status: 502 }); }
});
