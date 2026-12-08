// Store adapters. Shared by the Netlify function (cloud) and the phone app (on-device).
// Each adapter: search(q, http) -> [{store, name, price, unitPrice, unit, size, image, url, id, sale, was}]
// `http(url, opts)` must return {status, text}. In the cloud it is fetch; on the phone it is
// a native request that runs from the user's own IP.

export const UA_DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
export const UA_MOBILE = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

const num = (s) => { const m = String(s ?? "").replace(/,/g, "").match(/\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : null; };
const decode = (s) => String(s ?? "")
  .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").trim();

// ---------- size + unit price ----------
// parseSize(name) -> {qty, unit, est?} in comparable base units:
//   oz     weight or liquid volume (fl oz folded in: shelf labels mix them for liquids)
//   ct     separate pieces you use one at a time (eggs, cups, plates, bags)
//   sheets paper goods (paper towels, toilet paper, napkins, tissues)
//   sqft   foil, wrap, parchment
//   pack   a pack count with no size we can compare (never compared to other units)
// Units are NEVER converted into each other; choose() only compares rows that share a unit.

const PAPER = /\b(paper towels?|towels?|toilet paper|bath tissue|tissues?|napkins?|kleenex)\b/;
// Sheets in one roll when the label only gives a roll count. Mark the result estimated.
const ROLL_SHEETS = {
  towel: { regular: 55, double: 110, family: 110, big: 110, triple: 165, mega: 165, huge: 165, giant: 165 },
  tissue: { regular: 200, double: 400, family: 400, big: 400, triple: 600, mega: 600, huge: 600, giant: 600 },
};

function parsePaper(s) {
  let m;
  const kind = /toilet|bath tissue|charmin|cottonelle|angel soft|quilted northern/.test(s) ? "tissue" : "towel";
  // "= 40 Regular Rolls" / "=220 Regular Rolls" is a marketing equivalence, not the pack contents.
  s = s.replace(/=\s*\d+\s*(?:[a-z]+\s+){0,2}rolls?/g, " ");
  // "12 Double Rolls", "40 Family Mega Rolls", "12 Basics Rolls": up to two words before "rolls".
  const rm = s.match(/(\d+)\s*((?:(?!sheets?\b|per\b|ply\b)[a-z-]+\s+){0,2})rolls?\b/)
    || s.match(/(\d+)\s+((?:(?:double|family|big|triple|mega|huge|giant|super)\s*)+)(?=[\s,(]|$)/);
  const sizeWord = rm ? (rm[2].match(/double|family|big|triple|mega|huge|giant/) || ["regular"])[0] : null;
  const rollsM = rm ? [rm[0], rm[1], sizeWord] : null;
  const perRoll = (m = s.match(/(\d+)\s*(?:2-ply\s*)?sheets?\s*(?:\/|per)\s*roll/)) ? +m[1] : null;
  if (rollsM && perRoll) return { qty: +rollsM[1] * perRoll, unit: "sheets" };
  // "4 Cube Boxes, 60 Tissues per box" -> 240 sheets.
  const boxes = s.match(/(\d+)\s*(?:\w+\s)?(?:cube |flat |family )?boxes\b/);
  const perBox = s.match(/(\d+)\s*(?:facial\s)?tissues\b/);
  if (boxes && perBox) return { qty: +boxes[1] * +perBox[1], unit: "sheets" };
  // Costco style: "160 Sheets, 12 Individually Wrapped Rolls" / "103 Sheets, 12-count". The sheet
  // number is per roll when it is too small to be the whole pack (under 30 sheets a roll).
  const sh = s.match(/(\d{2,4})\s*(?:-|\s)?sheets?\b/);
  const nRolls = rollsM ? +rollsM[1] : (m = s.match(/\b(\d{1,2})\s*(?:-|\s)?(?:count|ct)\b/)) ? +m[1] : null;
  if (sh && nRolls && nRolls > 1 && +sh[1] < 30 * nRolls) return { qty: +sh[1] * nRolls, unit: "sheets" };
  // "660 Sheets", "660 Ct" or "1250ct" on paper goods is a sheet count (napkins too).
  const total = s.match(/(\d{2,5})\s*(?:-|\s)?(?:sheets?|ct|count)\b/);
  if (total && +total[1] >= 40) {
    const packOf = (m = s.match(/(?:pack of|case of)\s*(\d+)/)) ? +m[1] : 1;
    return { qty: +total[1] * packOf, unit: "sheets" };
  }
  if (rollsM) {
    const size = rollsM[2] || "regular";
    return { qty: +rollsM[1] * ROLL_SHEETS[kind][size], unit: "sheets", est: true };
  }
  const nPack = s.match(/(?:(\d+)\s*x\s*)?(\d+)\s*(?:-|\s)?(?:pack|pk)\b/);
  // Napkins and facial tissues are sold by the sheet: "20 Pk", "230Pk", "10X230pk", "(1000 Pack)".
  if (nPack && /napkins?|tissues?|kleenex/.test(s) && !/toilet|bath tissue/.test(s)) return { qty: (nPack[1] ? +nPack[1] : 1) * +nPack[2], unit: "sheets" };
  // "6 Pk" of paper towels = 6 regular rolls, estimated.
  if (nPack) return { qty: +nPack[2] * ROLL_SHEETS[kind].regular, unit: "sheets", est: true };
  return null;
}

export function parseSize(name) {
  const s = String(name).toLowerCase().replace(/,/g, "").replace(/\s+/g, " ")
    .replace(/\(\s*\d+\s*-\s*\d+\s*(?:lbs?|pounds?)\s*\)/g, " "); // diaper fit ranges "(22-37 lbs)"
  let m;
  if (PAPER.test(s) && !/\b(holder|dispenser|rack)\b/.test(s)) {
    const p = parsePaper(s);
    if (p) return p;
  }
  const packOf = (m = s.match(/(?:pack of|case of|set of)\s*(\d+)/)) ? +m[1]
    : (m = s.match(/(\d+)\s*(?:x)\s*\d/)) ? +m[1]
    : (m = s.match(/(\d+)\s*(?:-|\s)?(?:pack|pk)\b/)) ? +m[1] : 1;
  const sizes = [
    [/(\d+(?:\.\d+)?)\s*(?:fl\.?\s*oz|fluid ounces?)/, "oz", 1],
    [/(\d+(?:\.\d+)?)\s*(?:l|liters?|litres?|ltr)\b/, "oz", 33.814],
    [/(\d+(?:\.\d+)?)\s*ml\b/, "oz", 0.033814],
    [/(\d+(?:\.\d+)?)\s*(?:gal|gallons?)\b/, "oz", 128],
    [/(\d+(?:\.\d+)?)\s*(?:qt|quarts?)\b/, "oz", 32],
    [/(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)\b/, "oz", 16],
    [/(\d+(?:\.\d+)?)\s*(?:oz|ounces?)\b/, "oz", 1],
    [/(\d+(?:\.\d+)?)\s*kg\b/, "oz", 35.274],
    [/(\d+(?:\.\d+)?)\s*(?:g|grams?)\b/, "oz", 0.035274],
    [/(\d+(?:\.\d+)?)\s*(?:sq\.?\s*ft|square feet)/, "sqft", 1],
  ];
  // Pieces: eggs, cups, plates, bags, diapers... "18 Ct", "24 count", "100 plates".
  const pieces = s.match(/(\d+)\s*(?:-|\s)?(?:ct|count|eggs|pieces|pcs|plates|cups|bowls|bags|diapers|wipes|forks|spoons|knives|pans)\b/);
  // A piece count is the total when it is big ("1200 Count (Pack of 12)") or repeats the pack
  // number ("18 Pk, 18 Ct"); only small counts get multiplied by the pack ("12 Count, Pack of 2").
  const mult = (n) => (packOf > 1 && n < 50 && n !== packOf ? n * packOf : n);
  // Eggs: by the egg, never by weight. "12 Large Eggs", "18 Ct", "1 dozen".
  if (/\beggs?\b/.test(s)) {
    const e = s.match(/(\d+)\s*(?:large |extra large |x-large |xl |medium |jumbo |small |brown |white )*eggs\b/) || pieces;
    if (e) return { qty: mult(+e[1]), unit: "ct" };
    // "1 1/2 dozen" = 18, "half dozen" = 6 (not "2 dozen").
    if ((m = s.match(/(\d+)\s+1\/2\s*dozen/))) return { qty: (+m[1] + 0.5) * 12 * packOf, unit: "ct" };
    if (/\b(?:half|1\/2)\s*(?:a\s+)?dozen/.test(s)) return { qty: 6 * packOf, unit: "ct" };
    if ((m = s.match(/(\d+(?:\.\d+)?)\s*dozen/))) return { qty: +m[1] * 12 * packOf, unit: "ct" };
  }
  // Things you use one at a time: sizes like "9 oz cups", "55 gallon bags", "Size 4" describe
  // each piece, so the piece count is what you are buying.
  const DISPOSABLE = /\b(bags?|liners?|diapers?|wipes|plates?|cups?|bowls?|forks?|spoons?|knives|cutlery|containers?|pans?|lids?|straws?|pods?|k-cups?|capsules?)\b/;
  if (DISPOSABLE.test(s)) {
    if (pieces) return { qty: mult(+pieces[1]), unit: "ct" };
    if (packOf > 1) return { qty: packOf, unit: "ct" }; // "500 Pack 9 oz Plastic Cups"
  }
  for (const [re, unit, f] of sizes) {
    if ((m = s.match(re))) {
      // "2-pack of 3 qt" / "3 qt, 2-count": a count next to a size multiplies it.
      const k = packOf > 1 ? packOf : (pieces && +pieces[1] < 50 ? +pieces[1] : 1);
      return { qty: +m[1] * f * k, unit };
    }
  }
  if (pieces) return { qty: mult(+pieces[1]), unit: "ct" };
  if (packOf > 1) return { qty: packOf, unit: "pack" };
  return null;
}

export const unitLabel = { oz: "oz", ct: "each", sqft: "sq ft", sheets: "sheet", pack: "pack" };

function finish(row) {
  if (row.price == null || !(row.price > 0) || !row.name) return null;
  const sz = row.size || parseSize(row.name);
  if (sz && sz.qty > 0) { row.size = sz; row.unit = sz.unit; row.unitPrice = row.price / sz.qty; row.est = !!sz.est; }
  return row;
}

// ---------- Market Maven (MyCloudGrocer) ----------
const marketmaven = {
  key: "marketmaven", name: "Market Maven", kosher: true, cloud: true, local: true,
  async search(q, http) {
    const url = `https://marketmavenmd.com/proxy-api/AjaxFilter/JsonProductsList?pageNumber=1&q=${encodeURIComponent(q)}&storeId=8`;
    const body = JSON.stringify({ categoryId: null, categoryType: null, searchQuery: q, recipeId: null, ingredientId: null, page: 1, filters: [], sorting: null, filterMode: null, isPassoverOnly: false, myFavoritesMode: false, selectedStoreId: 8 });
    const r = await http(url, { method: "POST", headers: { "Content-Type": "application/json", "User-Agent": UA_DESKTOP }, body });
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    const outer = JSON.parse(r.text);
    const rows = typeof outer.productsJson === "string" ? JSON.parse(outer.productsJson) : (outer.productsJson || []);
    return rows.slice(0, 24).map((p) => {
      const perLb = /\/\s*lb/i.test(p.P || "");
      const was = p.SP ? num(p.O) : null;
      const slug = String(p.N || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      return finish({
        store: "marketmaven", id: String(p.Id ?? p.SKU ?? ""), name: decode(p.N), price: p.P_v ?? num(p.P),
        size: perLb ? { qty: 16, unit: "oz" } : null, priceLabel: p.P,
        sale: !!p.SP, was, image: p.iU ? (p.iU.startsWith("http") ? p.iU : `https://marketmavenmd.com${p.iU.startsWith("/") ? "" : "/api/content/images/thumbs/"}${p.iU}`) : null,
        url: `https://marketmavenmd.com/Baltimore/search?q=${encodeURIComponent(p.N || q)}`,
        cy: p.CholovYisroel === 1,
      });
    }).filter(Boolean);
  },
};

// ---------- Seven Mile (Stor.ai) ----------
const SM_FILTERS = JSON.stringify({
  must: { exists: ["family.id", "family.categoriesPaths.id", "branch.regularPrice"], term: { "branch.isActive": true, "branch.isVisible": true } },
  mustNot: { term: { "branch.regularPrice": 0 } },
});
const sevenmile = {
  key: "sevenmile", name: "Seven Mile Market", kosher: true, cloud: true, local: true,
  async search(q, http) {
    // api.stor.ai is the Stor.ai platform API host; unlike the store's own domain it is not behind
    // Cloudflare. Needs a browser-like User-Agent (curl's default UA gets 403).
    const url = `https://api.stor.ai/v2/retailers/1138/branches/967/products?appId=4&isSearch=true&size=24&from=0&query=${encodeURIComponent(q)}&filters=${encodeURIComponent(SM_FILTERS)}`;
    const r = await http(url, { headers: { Pathname: "/search/", "User-Agent": UA_MOBILE, Accept: "application/json" } });
    if (r.status !== 200) throw new Error(r.status === 403 ? "blocked" : `HTTP ${r.status}`);
    const j = JSON.parse(r.text);
    return (j.products || []).map((p) => {
      const nm = p.names?.["2"] || p.names?.[2] || {};
      const brand = p.brand?.names?.["2"] || "";
      const name = decode(nm.long || nm.short || "") + (brand && !String(nm.long || "").includes(brand) ? ` (${brand})` : "");
      const sizeTxt = [p.weight && p.unitResolution?.names?.["2"] ? `${p.weight} ${p.unitResolution.names["2"]}` : ""].join("");
      const img = p.image?.url ? p.image.url.replace("{{size}}", "medium").replace("{{extension}}", "jpg") : null;
      return finish({
        store: "sevenmile", id: String(p.id), name, price: p.branch?.salePrice || p.branch?.regularPrice,
        size: sizeTxt ? parseSize(sizeTxt) : null, image: img,
        url: `https://www.shopsevenmilemarket.com/search?query=${encodeURIComponent(q)}`,
      });
    }).filter(Boolean);
  },
};

// ---------- Walmart ----------
// Official Walmart I/O Affiliate API (registered Dec 8 2026 as "CheapCart"). Requests must be
// signed with our private key, so only the server can call it: the server's http() signs any
// WALMART_API url and sets http.walmartApi = true. Flow: nearest store for the ZIP -> API search
// for item ids -> one Product Lookup with that storeId = that store's own prices and stock.
// Without signing (phone app) it falls back to reading the walmart.com search page.
export const WALMART_API = "https://developer.api.walmart.com/api-proxy/service/affil/product/v2";
const wmStoreCache = new Map(); // zip -> {no, name}
async function walmartStore(zip, http) {
  if (wmStoreCache.has(zip)) return wmStoreCache.get(zip);
  const r = await http(`${WALMART_API}/stores?zip=${zip}`, {});
  if (r.status !== 200) throw new Error(`stores HTTP ${r.status}`);
  const list = JSON.parse(r.text);
  if (!Array.isArray(list) || !list.length) throw new Error("no Walmart near this ZIP");
  // Small "Store" formats often carry no fresh food: prefer a Supercenter among the 3 nearest.
  const pick = list.slice(0, 3).find((s) => /supercenter/i.test(s.name)) || list[0];
  const v = { no: pick.no, name: pick.name };
  wmStoreCache.set(zip, v);
  return v;
}
async function walmartApi(q, http, zip) {
  const store = await walmartStore(zip, http);
  const s = await http(`${WALMART_API}/search?query=${encodeURIComponent(q)}&numItems=25`, {});
  if (s.status !== 200) throw new Error(`search HTTP ${s.status}`);
  const ids = (JSON.parse(s.text).items || []).map((i) => i.itemId).filter(Boolean).slice(0, 20);
  if (!ids.length) return [];
  const l = await http(`${WALMART_API}/items?ids=${ids.join(",")}&storeId=${store.no}`, {});
  if (l.status !== 200) throw new Error(`lookup HTTP ${l.status}`);
  const byId = new Map((JSON.parse(l.text).items || []).map((i) => [i.itemId, i]));
  // Keep search order; drop items this store does not carry or has out of stock.
  return ids.map((id) => byId.get(id)).filter((i) => i && i.stock === "Available").map((i) => {
    const price = i.salePrice;
    const sz = parseSize(i.name) || (i.size && i.size !== "1" ? parseSize(i.size) : null);
    // msrp is a list price, not a past shelf price, so it is never shown as a sale.
    return finish({
      store: "walmart", id: String(i.itemId), name: decode(i.name), price, size: sz,
      image: i.mediumImage || i.thumbnailImage || null,
      url: `https://www.walmart.com/ip/${i.itemId}`, where: store.name, storeNo: store.no,
    });
  }).filter(Boolean);
}

const walmart = {
  key: "walmart", name: "Walmart", kosher: false, cloud: true,
  zipPriced: true,
  async search(q, http, ctx = {}) {
    if (http.walmartApi) return walmartApi(q, http, cleanZip(ctx.zip) || DEFAULT_ZIP);
    const r = await http(`https://www.walmart.com/search?q=${encodeURIComponent(q)}`, { headers: { "User-Agent": UA_MOBILE, Accept: "text/html", "Accept-Language": "en-US,en;q=0.9" } });
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    const m = r.text.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) throw new Error("blocked (robot check)");
    const data = JSON.parse(m[1]);
    const stacks = data?.props?.pageProps?.initialData?.searchResult?.itemStacks || [];
    const items = stacks.flatMap((s) => s.items || []).filter((i) => i.__typename === "Product" && i.name);
    return items.slice(0, 24).map((i) => {
      const pi = i.priceInfo || {};
      const price = i.price ?? num(pi.linePrice) ?? num(pi.itemPrice);
      return finish({
        store: "walmart", id: String(i.usItemId || i.id), name: decode(i.name), price,
        was: num(pi.wasPrice) || null, sale: !!pi.wasPrice,
        image: i.image || i.imageInfo?.thumbnailUrl || null,
        url: i.canonicalUrl ? `https://www.walmart.com${i.canonicalUrl.split("?")[0]}` : null,
        priceLabel: pi.unitPrice || null,
      });
    }).filter(Boolean);
  },
};

// ---------- Amazon ----------
const amazon = {
  key: "amazon", name: "Amazon", kosher: false, cloud: true,
  async search(q, http) {
    const r = await http(`https://www.amazon.com/s?k=${encodeURIComponent(q)}`, { headers: { "User-Agent": UA_DESKTOP, Accept: "text/html", "Accept-Language": "en-US,en;q=0.9" } });
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    const MARK = 'data-component-type="s-search-result"';
    const idx = [];
    for (let i = r.text.indexOf(MARK); i >= 0 && idx.length < 24; i = r.text.indexOf(MARK, i + 1)) idx.push(i);
    if (!idx.length && /captcha/i.test(r.text)) throw new Error("blocked (robot check)");
    const out = [];
    for (let n = 0; n < idx.length; n++) {
      const chunk = r.text.slice(idx[n], Math.min(idx[n] + 30000, idx[n + 1] ?? Infinity));
      // data-asin sits on the same tag, just before the marker.
      const back = r.text.slice(Math.max(0, idx[n] - 800), idx[n]);
      const asins = [...back.matchAll(/data-asin="([A-Z0-9]{10})"/g)];
      // The product link inside the card is the most reliable ASIN source.
      const asin = (chunk.match(/\/dp\/([A-Z0-9]{10})/) || [])[1] || (asins.length ? asins[asins.length - 1][1] : null);
      const title = (chunk.match(/<h2[^>]*aria-label="([^"]+)"/) || chunk.match(/<h2[^>]*>[\s\S]*?<span[^>]*>([^<]+)<\/span>/) || [])[1];
      const price = num((chunk.match(/<span class="a-price"[^>]*><span class="a-offscreen">([^<]+)</) || [])[1]);
      // Amazon's main price is the one you pay (often a Prime or limited-time deal). A struck
      // "List" / "Typical" price shows as a-text-price above it; read that as the was-price.
      const textPrices = [...chunk.matchAll(/<span class="a-price a-text-price"[^>]*>\s*<span class="a-offscreen">([^<]+)</g)].map((x) => num(x[1]));
      const was = price != null ? Math.max(0, ...textPrices.filter((x) => x > price * 1.05)) || null : null;
      const img = (chunk.match(/class="s-image"[^>]*src="([^"]+)"/) || chunk.match(/src="([^"]+)"[^>]*class="s-image"/) || [])[1];
      const sponsored = /Sponsored/.test(chunk.slice(0, 8000));
      if (!title || price == null) continue;
      const row = finish({ was, sale: !!was, store: "amazon", id: asin, name: decode(title).replace(/^Sponsored Ad - /, ""), price, image: img, url: asin ? `https://www.amazon.com/dp/${asin}` : null, sponsored });
      if (row) out.push(row);
    }
    return out;
  },
};

// ---------- Costco ----------
// costco.com's search API is bot-walled from every server we tried (429). Prices come from
// Costco Same-Day (run by Instacart) through our Supabase edge function "costco-search"
// (supabase/functions/costco-search). These are Same-Day delivery prices; the warehouse is
// usually a little cheaper, so the store is labeled that way.
export const COSTCO_FN = "https://zzswzjnxeuncomvqtwqo.supabase.co/functions/v1/costco-search";
const costco = {
  key: "costco", name: "Costco (Same-Day)", kosher: false, cloud: true,
  zipPriced: true,
  async search(q, http, ctx = {}) {
    const r = await http(`${COSTCO_FN}?q=${encodeURIComponent(q)}${ctx.zip ? `&zip=${ctx.zip}` : ""}`, {});
    if (r.status !== 200) throw new Error(r.status === 403 ? "unavailable" : `HTTP ${r.status}`);
    const j = JSON.parse(r.text);
    if (j.error) throw new Error(j.error);
    return (j.rows || []).map((x) => finish({
      store: "costco", id: String(x.id), name: decode(x.name), price: x.price,
      was: x.was || null, sale: !!x.was, image: x.image || null,
      url: `https://sameday.costco.com/store/costco/s?k=${encodeURIComponent(q)}`,
    })).filter(Boolean);
  },
};

export const STORES = { marketmaven, sevenmile, costco, walmart, amazon };
export const STORE_ORDER = ["marketmaven", "sevenmile", "costco", "walmart", "amazon"];

// ---------- matching ----------
const STOP = new Set(["the", "a", "of", "and", "with", "for", "in", "oz", "lb", "lbs", "ct", "pack", "count", "fl", "each", "fresh"]);
export const tokens = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((t) => t && !STOP.has(t) && !/^\d/.test(t));

// Words that turn a product into something else ("olive oil" vs "olive oil spray").
const VARIANT = ["candle", "wick", "butter", "spread", "mayonnaise", "mayo", "chips", "crackers", "sardines", "in olive oil", "in oil", "tuna", "soap", "spray", "flavored", "seasoning", "sauce", "dressing", "mix", "candy", "toy", "costume", "dog", "cat", "pet", "baby food", "shampoo", "lotion", "soap", "cream", "plant-based", "plant based", "imitation", "case", "cover", "holder", "dispenser", "rack", "bag clip", "organizer", "replacement", "lifelike", "artificial", "fake"];

export function relevance(query, name) {
  const qt = tokens(query);
  if (!qt.length) return 0;
  const n = String(name).toLowerCase();
  const nt = new Set(tokens(name));
  const hit = qt.filter((t) => nt.has(t) || nt.has(t.replace(/s$/, "")) || nt.has(t + "s")).length;
  let score = hit / qt.length;
  const ql = String(query).toLowerCase();
  for (const v of VARIANT) if (n.includes(v) && !ql.includes(v)) score -= 0.5;
  // Bonus when the words appear together, in order ("olive oil", not "oil ... olive").
  if (qt.length > 1 && n.replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").includes(qt.join(" "))) score += 0.2;
  return score;
}

// Items that need a kosher store when "kosher only" is on: meat, poultry, fish, dairy, deli.
const KOSHER_SENSITIVE = /\b(chicken|cutlets?|beef|meat|steak|brisket|turkey|deli|salami|pastrami|hot ?dogs?|franks|lamb|veal|duck|schnitzel|fish|salmon|tilapia|tuna steak|gefilte|cheese|mozzarella|cheddar|milk|yogurt|leben|butter|cream|ice cream)\b/i;
export const needsKosherStore = (q) => KOSHER_SENSITIVE.test(q);

// Market Maven and Seven Mile are single Baltimore stores (local: true). They only count for
// Baltimore-area ZIP codes (210xx-212xx). No ZIP set = Baltimore (the app's home area).
export const DEFAULT_ZIP = "21209";
export const cleanZip = (z) => (/^\d{5}$/.test(String(z || "").trim()) ? String(z).trim() : "");
export function servesZip(key, zip) {
  const z = cleanZip(zip);
  return !STORES[key]?.local || !z || /^21[0-2]/.test(z);
}

export async function searchStore(key, q, http, ctx = {}) {
  const s = STORES[key];
  const seen = new Set();
  const rows = (await s.search(q, http, ctx)).filter((r) => { const k = r.id || r.name; if (seen.has(k)) return false; seen.add(k); return true; });
  return rows
    .map((r) => ({ ...r, score: relevance(q, r.name) }))
    .filter((r) => r.score >= 0.99)
    .sort((a, b) => (a.unitPrice ?? Infinity) - (b.unitPrice ?? Infinity) || a.price - b.price);
}

// ---------- choosing the best deal ----------
// byStore: {storeKey: {rows:[...]}}. Only rows measured in the same unit are compared.
// The comparison unit is the one most stores sell the item in (ties: more rows; "pack" last).
// Returns {best, unit, ranked (same unit, cheapest first), other (different unit: not compared)}.
// Rows may carry r.match from Jev: "match" | "unsure" | "reject" | "unchecked".
// Rejects are dropped. When any row is a sure match, only sure matches can win; unsure rows
// stay listed as options. With no Jev answers, every row that passed word matching competes.
export function choose(byStore, { perStore = 6, useJev = true } = {}) {
  let all = Object.entries(byStore || {}).flatMap(([k, v]) => (v.rows || []).slice(0, perStore).map((r) => ({ ...r, store: k })));
  all = all.filter((r) => r.match !== "reject");
  if (!all.length) return { best: null, unit: null, ranked: [], other: [] };
  if (useJev && all.some((r) => r.match === "match")) {
    const sure = all.filter((r) => r.match === "match");
    const c = choose(Object.fromEntries([...new Set(sure.map((r) => r.store))].map((k) => [k, { rows: sure.filter((r) => r.store === k) }])), { perStore: 99, useJev: false });
    const maybe = all.filter((r) => r.match !== "match");
    return { ...c, other: [...c.other, ...maybe] };
  }
  const groups = {};
  for (const r of all) if (r.unit && r.unitPrice != null) (groups[r.unit] ||= []).push(r);
  const units = Object.keys(groups);
  if (!units.length) {
    const ranked = all.slice().sort((a, b) => a.price - b.price);
    return { best: ranked[0], unit: null, ranked, other: [], noUnits: true };
  }
  const rank = (u) => [new Set(groups[u].map((r) => r.store)).size, u === "pack" ? 0 : 1, groups[u].length];
  units.sort((a, b) => { const A = rank(a), B = rank(b); for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) return B[i] - A[i]; return 0; });
  const unit = units[0];
  const ranked = groups[unit].slice().sort((a, b) => a.unitPrice - b.unitPrice);
  const other = all.filter((r) => r.unit !== unit);
  return { best: ranked[0], unit, ranked, other };
}

// What to type into a store's search box. "case of water" -> "water", "a dozen eggs" -> "eggs".
// Stores match words literally, so "case of" finds pallets. The full phrase still goes to Jev,
// which checks the amount ("about a case").
export function searchTerm(q) {
  const re = /^(?:an?\s+)?(?:\d+(?:\.\d+)?\s*)?(?:cases?|packs?|boxes|box|bags?|bottles?|cartons?|jars?|cans?|packages?|pkgs?|crates?|bunch(?:es)?|loaf|loaves|dozen|gallons?|half gallon|lbs?|pounds?|oz|rolls?)\s+(?:of\s+)?/i;
  let t = String(q).trim();
  for (let i = 0; i < 2; i++) t = t.replace(re, "");
  return t.length >= 2 ? t : String(q).trim();
}

