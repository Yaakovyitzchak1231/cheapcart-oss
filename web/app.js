// CheapCart web + phone app (same code). Prices: cloud function on the web,
// on-device requests inside the phone app (the user's own IP).
// Tabs: List (#/list), My Cart (#/cart), Profile (#/profile).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { STORES, STORE_ORDER, searchStore, unitLabel, needsKosherStore, choose, searchTerm, servesZip } from "/shared/stores.js?v=22";

const SUPABASE_URL = "https://zzswzjnxeuncomvqtwqo.supabase.co";
const SUPABASE_KEY = "sb_publishable_cMlhY42Kt4mg6dDmTyXx4A_VN3ZubKC";
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

const API_V = 22; // bump when parsing changes so cached search results are not reused
const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const $ = (s) => document.querySelector(s);

// ---------- tiny DOM helper (textContent only; never innerHTML with data) ----------
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "value") n.value = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
}
const money = (x) => (x == null ? "?" : x < 1 ? `${Math.round(x * 100)}¢` : `$${(+x).toFixed(2)}`);
const unitTxt = (r) => {
  if (r.unitPrice == null || !r.unit) return "";
  if (r.unit === "sheets") return `${money(r.unitPrice * 100)} / 100 sheets`;
  if (r.unit === "ct" || r.unit === "pack") return `${money(r.unitPrice)} / ${unitLabel[r.unit]}`;
  return `${(r.unitPrice * 100).toFixed(1)}¢ / ${unitLabel[r.unit] || r.unit}`;
};
const toast = (msg) => { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600); };

// ---------- state ----------
const LS = "cheapcart.v1";
const defaults = { text: "", stores: STORE_ORDER.slice(), chosen: {}, kosherOnly: true, cart: [], zip: "", displayName: "", history: [], cacheHours: 12 };
const state = Object.assign({}, defaults, JSON.parse(localStorage.getItem(LS) || "{}"), { results: null });
const persist = () => {
  const { results, ...keep } = state;
  localStorage.setItem(LS, JSON.stringify(keep));
};
const save = () => { persist(); queueSync(); };
let user = null;

// ---------- tabs ----------
const VIEWS = ["list", "cart", "history", "profile"];
function route() {
  const v = (location.hash.match(/^#\/(\w+)/) || [])[1];
  const view = VIEWS.includes(v) ? v : "list";
  for (const k of VIEWS) $(`#view-${k}`).hidden = k !== view;
  for (const b of document.querySelectorAll(".tabs a")) b.classList.toggle("on", b.dataset.v === view);
  if (view === "cart") renderCart();
  if (view === "profile") renderProfile();
  if (view === "history") renderHistory();
  window.scrollTo(0, 0);
}
function renderCartBadge() {
  const n = state.cart.reduce((s, c) => s + c.qty, 0);
  const b = $("#cartCount"); b.textContent = n; b.hidden = !n;
}

// ---------- store picker (List tab + Profile tab share it) ----------
function storePicker() {
  return el("div", { class: "stores" },
    ...STORE_ORDER.map((k) => {
      const s = STORES[k];
      const on = state.stores.includes(k);
      const appOnly = !NATIVE && !s.cloud;
      const cb = el("input", { type: "checkbox", checked: on, onchange: (e) => {
        state.stores = e.target.checked ? [...new Set([...state.stores, k])] : state.stores.filter((x) => x !== k);
        save(); renderStores(); if (!$("#view-profile").hidden) renderProfile();
      } });
      return el("label", { class: `chip${on ? "" : " off"}` }, cb, s.name, appOnly ? el("span", { class: "tag", text: "· phone app" }) : null);
    }),
    el("label", { class: "kosher" },
      el("input", { type: "checkbox", checked: state.kosherOnly, onchange: (e) => { state.kosherOnly = e.target.checked; save(); } }),
      " Kosher only: buy meat, chicken, fish and dairy at Market Maven or Seven Mile"));
}
function renderStores() {
  $("#storePicker").replaceChildren(storePicker());
  $("#webNote").textContent = (NATIVE ? "" : "Costco prices are Costco Same-Day delivery prices. The warehouse is usually a little cheaper. ") + `Prices for ZIP ${state.zip || "21209 (Baltimore)"}; change it in Profile.`;
}

// ---------- price lookups ----------
const nativeHttp = async (url, opts = {}) => {
  const { CapacitorHttp } = window.Capacitor.Plugins;
  const r = await CapacitorHttp.request({ url, method: opts.method || "GET", headers: opts.headers || {}, data: opts.body, responseType: "text" });
  return { status: r.status, text: typeof r.data === "string" ? r.data : JSON.stringify(r.data) };
};

// ---------- saved prices ----------
// Each item's results (store rows + Jev answers) are kept on this device for state.cacheHours.
// "Refresh prices" skips this cache and the server's cache.
const PC = `cheapcart.prices.v${API_V}`;
const PC_MAX = 300;
const pcKey = (q, stores) => `${q.toLowerCase()}|${stores.slice().sort().join(",")}|${state.zip || ""}`;
function pcLoad() { try { return JSON.parse(localStorage.getItem(PC) || "{}"); } catch { return {}; } }
function pcGet(q, stores) {
  const e = pcLoad()[pcKey(q, stores)];
  return e && Date.now() - e.t < (state.cacheHours ?? 12) * 3600e3 ? e : null;
}
function pcPut(q, stores, it) {
  const all = pcLoad();
  all[pcKey(q, stores)] = { t: Date.now(), byStore: it.byStore, judged: !!it.judged };
  const keys = Object.keys(all).sort((x, y) => all[y].t - all[x].t);
  for (const k of keys.slice(PC_MAX)) delete all[k];
  try { localStorage.setItem(PC, JSON.stringify(all)); } catch { localStorage.removeItem(PC); }
}
const fmtAge = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

async function lookup(q, stores, fresh = false) {
  if (NATIVE) {
    const results = {};
    await Promise.all(stores.map(async (k) => {
      try { results[k] = { rows: (await searchStore(k, q, nativeHttp, { zip: state.zip || "" })).slice(0, 6) }; }
      catch (e) { results[k] = { error: String(e.message || e) }; }
    }));
    return results;
  }
  const r = await fetch(`/api/search?q=${encodeURIComponent(q)}&stores=${stores.join(",")}&zip=${encodeURIComponent(state.zip || "")}&v=${API_V}${fresh ? `&fresh=1&t=${Date.now()}` : ""}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const results = (await r.json()).results;
  // Remember which Walmart store priced this ZIP, so "Add all to my Walmart cart" uses that store.
  const wm = results?.walmart?.rows?.find((x) => x.storeNo);
  if (wm) localStorage.setItem("cheapcart.wmStore", JSON.stringify({ zip: state.zip || "", no: wm.storeNo, name: wm.where }));
  return results;
}

// One visible line per item showing what the Jev product check did.
function jevLine(it) {
  if (!it.judged) return null;
  const rows = Object.values(it.byStore || {}).flatMap((v) => (v.rows || []).slice(0, 6));
  const out = [...new Set(rows.filter((r) => r.match === "reject").map((r) => r.name))];
  const unsure = rows.filter((r) => r.match === "unsure").length;
  const names = out.slice(0, 2).map((n) => n.length > 45 ? n.slice(0, 44) + "…" : n).join("; ");
  const txt = out.length
    ? `Jev checked ${rows.length} products and left out ${out.length} that aren't "${it.q}": ${names}${out.length > 2 ? ` and ${out.length - 2} more` : ""}.`
    : `Jev checked ${rows.length} products: all match "${it.q}".`;
  return el("p", { class: "miss jev", text: txt + (unsure ? ` ${unsure} unsure, shown under Other options.` : "") });
}

// Ask Jev whether each candidate is what the shopper meant. A failed call leaves rows
// "unchecked" (word matching only); it never counts as a "no".
async function judge(it) {
  const rows = Object.values(it.byStore || {}).flatMap((v) => (v.rows || []).slice(0, 6));
  if (!rows.length) return;
  const names = [...new Set(rows.map((r) => r.name))].slice(0, 24);
  try {
    const r = await fetch("/api/judge", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q: it.q, names }) });
    if (!r.ok) throw new Error(`judge HTTP ${r.status}`);
    const { p, d } = await r.json();
    const byName = Object.fromEntries(names.map((n, i) => [n, { p: p[i], d: d[i] }]));
    for (const row of rows) { const j = byName[row.name]; row.match = j ? j.d : "unchecked"; row.jev = j?.p ?? null; }
    it.judged = true;
  } catch (e) {
    for (const row of rows) row.match = "unchecked";
    it.judgeError = String(e.message || e);
  }
}

function parseList(text) {
  return text.split(/\n|;/).map((l) => l.trim()).filter(Boolean).slice(0, 40).map((line) => {
    let qty = 1, q = line;
    const m = line.match(/^(\d{1,3})\s*x?\s+(.+)$/i) || line.match(/^(.+?)\s+x\s*(\d{1,3})$/i);
    if (m) { if (/^\d/.test(m[1])) { qty = +m[1]; q = m[2]; } else { q = m[1]; qty = +m[2]; } }
    return { line, q: q.replace(/^[-*•]\s*/, ""), qty: Math.max(1, Math.min(qty, 99)) };
  });
}

async function run(opts = {}) {
  const fresh = !!opts.fresh;
  const items = parseList($("#listText").value);
  if (!items.length) { $("#listText").focus(); return; }
  state.text = $("#listText").value; save();
  const stores = state.stores.filter((k) => (NATIVE || STORES[k].cloud) && servesZip(k, state.zip));
  if (!stores.length) { alert("Pick at least one store."); return; }
  const btn = $("#go"); btn.disabled = true;
  $("#results").hidden = false;
  state.results = items.map((it) => ({ ...it, byStore: null, error: null }));
  state.results._startedAt = new Date().toISOString();
  renderResults();
  let done = 0;
  const queue = state.results.slice();
  const worker = async () => {
    while (queue.length) {
      const it = queue.shift();
      const kStores = state.kosherOnly && needsKosherStore(it.q) ? stores.filter((k) => STORES[k].kosher) : stores;
      it.kosherLimited = kStores.length < stores.length;
      if (!kStores.length) it.error = servesZip("marketmaven", state.zip) ? "kosher stores only for this item; turn on Market Maven or Seven Mile in Profile" : "kosher stores only for this item; CheapCart has no kosher store near your ZIP yet";
      else {
        const hit = !fresh && pcGet(it.q, kStores);
        if (hit) { it.byStore = hit.byStore; it.judged = hit.judged; it.cachedAt = hit.t; }
        else {
          try { it.byStore = await lookup(searchTerm(it.q), kStores, fresh); await judge(it); it.cachedAt = Date.now(); if (!it.judgeError) pcPut(it.q, kStores, it); }
          catch (e) { it.error = String(e.message || e); }
        }
      }
      done++; btn.textContent = `Checking prices… ${done}/${items.length}`;
      renderResults();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  btn.disabled = false; btn.textContent = "Find the cheapest stores";
  fillCartFromPicks();
  const picked = state.results.filter((it) => it.byStore).map((it) => ({ it, r: pickFor(it) }));
  addHistory({
    kind: "check", list_text: state.text,
    items: picked.map(({ it, r }) => (r ? cartRowFrom(it, r) : { query: it.q, qty: it.qty, missing: true })),
    total: picked.reduce((s, { it, r }) => s + (r ? r.price * it.qty : 0), 0),
  });
  renderResults();
  $("#summary").scrollIntoView({ behavior: "smooth", block: "start" });
}

// The row used for an item: the user's pick, else the cheapest comparable one.
// Only products measured the same way are compared (sheets vs sheets, oz vs oz).
function pickFor(it) {
  if (!it.byStore) return null;
  const c = choose(it.byStore);
  const ch = state.chosen[it.q.toLowerCase()];
  if (ch) { const hit = [...c.ranked, ...c.other].find((r) => r.store === ch.store && r.id === ch.id); if (hit) return hit; }
  return c.best;
}

function rowView(r, { big = false, onPick } = {}) {
  const img = r.image ? el("img", { src: r.image, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : el("div", { class: "noimg" });
  return el("div", { class: big ? "best" : "alt" },
    img,
    el("div", { class: "nm" },
      el("span", { class: `badge b-${r.store}`, text: STORES[r.store].name }),
      r.sale ? el("span", { class: "badge sale", text: "On sale" }) : null,
      el("div", { text: r.name }),
      r.where ? el("div", { class: "unit", text: `At ${r.where}` }) : null,
      el("span", { class: "price", text: money(r.price) }), " ",
      el("span", { class: "unit", text: unitTxt(r) + (r.est ? " (estimated)" : "") }),
      r.note ? el("div", { class: "unit warn", text: r.note }) : null,
      r.was ? el("span", { class: "unit", text: ` (was ${money(r.was)})` }) : null),
    onPick ? el("button", { class: "link", text: "Use this", onclick: onPick }) : null);
}

function renderResults() {
  if (!state.results) return;
  const stats = itemStats();
  $("#items").replaceChildren(...state.results.map((it) => {
    const head = el("div", { class: "head" }, el("span", { class: "q", text: `${it.qty > 1 ? it.qty + " × " : ""}${it.q}` }));
    if (it.error) return el("div", { class: "item" }, head, el("p", { class: "err", text: `Couldn't check: ${it.error}` }));
    if (!it.byStore) return el("div", { class: "item" }, head, el("p", { class: "miss" }, el("span", { class: "spin" }), " checking…"));
    const best = pickFor(it);
    const c = choose(it.byStore);
    const misses = [];
    for (const [k, v] of Object.entries(it.byStore)) {
      if (v.error) misses.push(`${STORES[k].name}: ${v.error}`);
      else if (!v.rows?.length) misses.push(`${STORES[k].name}: no match`);
    }
    const pickBtn = (r) => () => { state.chosen[it.q.toLowerCase()] = { store: r.store, id: r.id }; save(); fillCartFromPicks(); renderResults(); toast("Swapped in your cart"); };
    const same = c.ranked.filter((r) => !(best && r.id === best.id && r.store === best.store)).slice(0, 8);
    const diff = c.other.filter((r) => !(best && r.id === best.id && r.store === best.store)).slice(0, 6)
      .map((r) => ({ ...r, note: r.match === "unsure" ? "May not be what you meant" : `Sold by the ${unitLabel[r.unit] || "item"}, not by the ${unitLabel[c.unit] || "item"}: can't compare` }));
    const alts = [...same, ...diff].map((r) => rowView(r, { onPick: pickBtn(r) }));
    const more = el("details", { class: "alts" }, el("summary", { class: "small", text: `Other options (${alts.length})` }), ...alts);
    return el("div", { class: "item" }, head,
      best ? rowView(best, { big: true }) : el("p", { class: "miss", text: "No match at your stores. Try other words." }),
      alts.length ? more : null,
      usualHint(it, best, stats),
      lastTimeHint(it, best),
      it.judgeError ? el("p", { class: "miss", text: "Product check unavailable: matched by name only." }) : jevLine(it),
      it.kosherLimited ? el("p", { class: "miss", text: "Kosher stores only for this item." }) : null,
      best && !STORES[best.store].kosher ? el("p", { class: "miss", text: "Check the kosher symbol before buying." }) : null,
      misses.length ? el("p", { class: "miss", text: misses.join(" · ") }) : null);
  }));
  renderSummary();
}

// "Prices from 2 h ago (saved). Refresh prices" once any item came from the saved prices.
function pricesAge(done) {
  const ts = done.map((it) => it.cachedAt).filter(Boolean);
  if (!ts.length || done.length < state.results.length) return null;
  const oldest = Math.min(...ts);
  const saved = Date.now() - oldest > 60e3;
  return el("div", { class: "line" },
    el("span", { class: "unit", text: saved ? `Prices from ${fmtAge(oldest)} (saved)` : "Prices checked just now" }),
    el("button", { class: "link", text: "Refresh prices", onclick: () => run({ fresh: true }) }));
}

function renderSummary() {
  const done = state.results.filter((it) => it.byStore);
  const picks = done.map((it) => ({ it, r: pickFor(it) })).filter((x) => x.r);
  const byStore = {};
  for (const { r } of picks) byStore[r.store] = (byStore[r.store] || 0) + 1;
  const total = picks.reduce((s, { it, r }) => s + r.price * it.qty, 0);
  $("#summary").replaceChildren(
    el("h2", { text: "Cheapest way to buy your list" }),
    el("p", { class: "hint", text: `${picks.length} of ${state.results.length} items found${done.length < state.results.length ? " so far" : ""}. Total about ${money(total)} before tax and delivery.` }),
    pricesAge(done),
    ...Object.entries(byStore).map(([k, n]) => el("div", { class: "line" }, el("span", {}, el("span", { class: `badge b-${k}`, text: STORES[k].name }), ` ${n} item${n > 1 ? "s" : ""}`))),
    done.length === state.results.length ? el("a", { class: "big linkbtn", href: "#/cart", text: "See my cart →" }) : null);
}

// ---------- cart ----------
const cartRowFrom = (it, r) => ({
  store: r.store, product_id: r.id || null, name: r.name, query: it.q, qty: it.qty,
  price: r.price, unit_price: r.unitPrice ?? null, unit: r.unit || null, image: r.image || null, url: r.url || null, sale: !!r.sale,
});
function fillCartFromPicks() {
  if (!state.results) return;
  const fresh = state.results.filter((it) => it.byStore).map((it) => ({ it, r: pickFor(it) })).filter((x) => x.r).map(({ it, r }) => cartRowFrom(it, r));
  const queries = new Set(fresh.map((c) => c.query.toLowerCase()));
  // Keep cart lines that came from other lists; replace the ones this list just priced.
  state.cart = [...state.cart.filter((c) => !queries.has(String(c.query || "").toLowerCase())), ...fresh];
  save(); renderCartBadge();
}

function cartLink(k, rows) {
  if (k === "walmart") {
    // Walmart's official Add To Cart link (walmart.io/docs/atc): puts every item into the user's
    // own Walmart cart, at the store we priced, and opens the cart ready for checkout.
    const items = rows.filter((c) => c.product_id).map((c) => `${c.product_id}_${c.qty}`).join(",");
    if (!items) return null;
    let st = null; try { st = JSON.parse(localStorage.getItem("cheapcart.wmStore") || "null"); } catch {}
    const store = st && st.zip === (state.zip || "") ? `&storeId=${st.no}` : "";
    return `https://www.walmart.com/sc/cart/addToCart?items=${items}${store}`;
  }
  if (k === "amazon") {
    const p = rows.filter((c) => c.product_id).map((c, i) => `ASIN.${i + 1}=${encodeURIComponent(c.product_id)}&Quantity.${i + 1}=${c.qty}`).join("&");
    return p ? `https://www.amazon.com/gp/aws/cart/add.html?${p}` : null;
  }
  return null;
}
const STORE_HOME = { marketmaven: "https://marketmavenmd.com/Baltimore", sevenmile: "https://www.shopsevenmilemarket.com", costco: "https://www.costco.com", walmart: "https://www.walmart.com", amazon: "https://www.amazon.com" };

function renderCart() {
  const box = $("#cartBody");
  renderCartBadge();
  if (!state.cart.length) {
    box.replaceChildren(el("div", { class: "card empty" },
      el("h2", { text: "Your cart is empty" }),
      el("p", { class: "hint", text: "Type your list and tap \"Find the cheapest stores\". The cheapest pick for each item lands here, sorted by store." }),
      el("a", { class: "big linkbtn", href: "#/list", text: "Go to my list" })));
    return;
  }
  const groups = {};
  state.cart.forEach((c, i) => (groups[c.store] ||= []).push({ c, i }));
  const total = state.cart.reduce((s, c) => s + (+c.price || 0) * c.qty, 0);
  const storeCount = Object.keys(groups).length;
  const blocks = STORE_ORDER.filter((k) => groups[k]).map((k) => {
    const rows = groups[k];
    const sub = rows.reduce((s, { c }) => s + (+c.price || 0) * c.qty, 0);
    const link = cartLink(k, rows.map((x) => x.c));
    let action;
    const logSent = () => addHistory({ kind: "sent", store: k, items: rows.map(({ c }) => ({ ...c })), total: sub });
    if (link) action = el("a", { class: "sec", href: link, target: "_blank", rel: "noopener", text: `Add all to my ${STORES[k].name} cart`, onclick: logSent });
    else if (NATIVE) action = el("button", { class: "sec", text: `Fill my ${STORES[k].name} cart`, onclick: () => { logSent(); window.CheapCartNative?.fillCart(k, rows.map(({ c }) => c)); } });
    else action = el("a", { class: "sec", href: STORE_HOME[k], target: "_blank", rel: "noopener", text: `Open ${STORES[k].name}` });
    return el("div", { class: "card storecart" },
      el("div", { class: "sc-head" }, el("h3", {}, el("span", { class: `badge b-${k}`, text: STORES[k].name }), ` ${rows.length} item${rows.length > 1 ? "s" : ""}`), el("span", { class: "price", text: money(sub) })),
      ...rows.map(({ c, i }) => el("div", { class: "citem" },
        c.image ? el("img", { src: c.image, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : el("div", { class: "noimg" }),
        el("div", { class: "nm" },
          c.url ? el("a", { href: c.url, target: "_blank", rel: "noopener", text: c.name }) : el("span", { text: c.name }),
          el("div", { class: "unit", text: `${money(c.price)} each${c.unit_price != null ? " · " + unitTxt({ unitPrice: +c.unit_price, unit: c.unit }) : ""}${c.sale ? " · on sale" : ""}` })),
        el("div", { class: "qty" },
          el("button", { class: "qb", "aria-label": "less", text: "−", onclick: () => { if (c.qty > 1) c.qty--; else state.cart.splice(i, 1); save(); renderCart(); } }),
          el("span", { text: c.qty }),
          el("button", { class: "qb", "aria-label": "more", text: "+", onclick: () => { if (c.qty < 99) c.qty++; save(); renderCart(); } })),
        el("button", { class: "link rm", text: "Remove", onclick: () => { state.cart.splice(i, 1); save(); renderCart(); } }))),
      action,
      !link && !NATIVE ? el("p", { class: "small hint", text: "The phone app can fill this cart for you." }) : null);
  });
  box.replaceChildren(
    el("div", { class: "card summary" },
      el("h2", { text: "My cart" }),
      el("div", { class: "line" }, el("span", { text: `${state.cart.length} items at ${storeCount} store${storeCount > 1 ? "s" : ""}` }), el("span", { class: "price", text: money(total) })),
      el("p", { class: "hint small", text: "This is CheapCart's cart: what you plan to buy, and where. Use each store's button to put it in that store's own cart, then check out there. Prices are from your last check and can change." })),
    ...blocks,
    el("button", { class: "link", text: "Empty my cart", onclick: () => { if (confirm("Empty your CheapCart cart?")) { state.cart = []; save(); renderCart(); } } }));
}

// ---------- your usual + time to restock ----------
// Plain counting over history, no AI. "Bought" = sent to a store cart. Restock timing uses
// every day an item showed up on a list or a cart (one count per day).
const norm = (q) => String(q || "").toLowerCase().trim();
const DAY = 86400000;
function itemStats() {
  const m = {};
  for (const h of state.history) {
    const day = String(h.created_at).slice(0, 10);
    for (const x of h.items || []) {
      const q = norm(x.query); if (!q) continue;
      const s = (m[q] ||= { q, days: new Set(), products: {}, qty: 1 });
      s.days.add(day);
      if (h.kind === "sent" && !x.missing && x.product_id) {
        const k = `${x.store}|${x.product_id}`;
        const p = (s.products[k] ||= { n: 0, last: "", row: x });
        p.n++; if (h.created_at > p.last) { p.last = h.created_at; p.row = x; }
      }
      if (x.qty > 1) s.qty = x.qty;
    }
  }
  return m;
}
function usualOf(stats, q) {
  const s = stats[norm(q)]; if (!s) return null;
  const p = Object.values(s.products).sort((a, b) => b.n - a.n || (b.last > a.last ? 1 : -1))[0];
  return p ? { row: p.row, n: p.n } : null;
}
// Items bought on 2+ different days, now due again: days since last >= 80% of the usual gap.
function restockList(stats, now = Date.now()) {
  const onList = new Set(parseList(state.text || "").map((it) => norm(it.q)));
  const out = [];
  for (const s of Object.values(stats)) {
    if (s.days.size < 2 || onList.has(s.q)) continue;
    const d = [...s.days].sort().map((x) => Date.parse(x + "T12:00:00"));
    const gaps = d.slice(1).map((x, i) => (x - d[i]) / DAY).sort((a, b) => a - b);
    const gap = gaps[Math.floor(gaps.length / 2)];
    if (gap < 2) continue;
    const since = (now - d[d.length - 1]) / DAY;
    if (since >= gap * 0.8) out.push({ q: s.q, qty: s.qty, gap: Math.round(gap), since: Math.round(since) });
  }
  return out.sort((a, b) => b.since / b.gap - a.since / a.gap).slice(0, 8);
}
function renderRestock() {
  let box = $("#restock");
  if (!box) { box = el("section", { class: "card", id: "restock" }); $("#listCard").before(box); }
  const due = restockList(itemStats());
  box.hidden = !due.length;
  if (!due.length) return;
  const addLine = (d) => {
    const t = $("#listText"); const line = `${d.qty > 1 ? d.qty + " " : ""}${d.q}`;
    t.value = (t.value.trim() ? t.value.replace(/\s*$/, "\n") : "") + line;
    state.text = t.value; save(); renderRestock();
  };
  box.replaceChildren(
    el("h2", { text: "Time to restock?" }),
    el("p", { class: "hint small", text: "From your history: you usually get these about this often." }),
    ...due.map((d) => el("div", { class: "line" },
      el("span", {}, el("b", { text: d.q }), el("span", { class: "unit", text: ` · every ~${d.gap} days, last ${d.since} days ago` })),
      el("button", { class: "link", text: "Add", onclick: () => addLine(d) }))),
    due.length > 1 ? el("button", { class: "sec", text: "Add all to my list", onclick: () => due.forEach(addLine) }) : null);
}
function usualHint(it, best, stats) {
  const u = usualOf(stats, it.q); if (!u) return null;
  const r0 = u.row, where = STORES[r0.store]?.name || r0.store;
  const times = u.n > 1 ? ` (bought ${u.n} times)` : "";
  if (best && best.store === r0.store && best.id === r0.product_id) return el("p", { class: "miss good", text: `Your usual${times}. Still the best deal.` });
  const all = Object.entries(it.byStore || {}).flatMap(([k, v]) => (v.rows || []).map((r) => ({ ...r, store: k })));
  const now = all.find((r) => r.store === r0.store && r.id === r0.product_id);
  if (!now) return el("p", { class: "miss", text: `Your usual${times}: ${r0.name} at ${where}. Not found in today's check.` });
  let cmp = "";
  if (best && now.unit && now.unit === best.unit && now.unitPrice > 0 && best.unitPrice > 0) {
    const pct = Math.round((1 - best.unitPrice / now.unitPrice) * 100);
    cmp = pct > 0 ? ` Today's pick is ${pct}% cheaper per ${unitLabel[best.unit] || "unit"}.` : "";
  }
  return el("div", { class: "usual" },
    el("p", { class: "miss", text: `Your usual${times}: ${now.name}, ${money(now.price)} at ${where}.${cmp}` }),
    el("button", { class: "link", text: "Use my usual", onclick: () => { state.chosen[norm(it.q)] = { store: now.store, id: now.id }; save(); fillCartFromPicks(); renderResults(); toast("Your usual is in your cart"); } }));
}

// ---------- history ----------
const HIST_MAX = 60;
const histRow = (h) => ({ id: h.id, kind: h.kind, created_at: h.created_at, list_text: h.list_text || null, items: h.items.slice(0, 60), total: h.total == null ? null : Math.round(h.total * 100) / 100, store: h.store || null });
function addHistory(h) {
  const entry = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...h };
  state.history = [entry, ...state.history].slice(0, HIST_MAX);
  persist();
  if (user) sb.from("history").insert(histRow(entry)).then(({ error }) => error && console.warn("history save", error.message));
  if (!$("#view-history").hidden) renderHistory();
  renderRestock();
}
const fmtDay = (iso) => new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const fmtTime = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

// "Last time: $7.49 at Market Maven (Dec 7)" under a result, from an earlier check.
function lastTimeHint(it, best) {
  const q = it.q.toLowerCase();
  const startedAt = state.results?._startedAt;
  for (const h of state.history) {
    if (h.kind !== "check") continue;
    const hit = h.items.find((x) => !x.missing && String(x.query || "").toLowerCase() === q);
    if (!hit || h.created_at >= (startedAt || "9")) continue;
    let diff = "";
    if (best && hit.price != null && hit.product_id && best.id === hit.product_id && best.store === hit.store) {
      const d = best.price - hit.price;
      diff = Math.abs(d) < 0.005 ? " · same price now" : d > 0 ? ` · up ${money(d)} since` : ` · down ${money(-d)} since`;
    }
    return el("p", { class: "miss", text: `Last time (${fmtDay(h.created_at)}): ${money(hit.price)} at ${STORES[hit.store]?.name || hit.store}${diff}` });
  }
  return null;
}

function renderHistory() {
  const box = $("#historyBody");
  renderRestock();
  if (!state.history.length) {
    box.replaceChildren(el("div", { class: "card empty" },
      el("h2", { text: "No history yet" }),
      el("p", { class: "hint", text: "Every price check and every cart you send to a store shows up here, so you can see what you bought before and shop the same list again." }),
      el("p", { class: "hint small", text: "Once you buy the same item on 2 different days, your List page shows \"Time to restock?\" when it's due again, and results show \"Your usual\"." }),
      el("a", { class: "big linkbtn", href: "#/list", text: "Go to my list" })));
    return;
  }
  const days = [];
  for (const h of state.history) {
    const d = fmtDay(h.created_at);
    if (!days.length || days[days.length - 1].d !== d) days.push({ d, items: [] });
    days[days.length - 1].items.push(h);
  }
  box.replaceChildren(
    el("div", { class: "card summary" },
      el("h2", { text: "History" }),
      el("p", { class: "hint small", text: user ? "Saved to your account. Showing your last 60." : "Saved on this device only. Sign in to keep it on all your devices." }),
      el("p", { class: "hint small", text: "Once you buy the same item on 2 different days, your List page shows \"Time to restock?\" when it's due again, and results show \"Your usual\"." })),
    ...days.map(({ d, items }) => el("div", {},
      el("h3", { class: "day", text: d }),
      ...items.map(histCard))),
    el("button", { class: "link rm", text: "Clear my history", onclick: async () => {
      if (!confirm("Delete all your history?")) return;
      state.history = []; persist();
      if (user) await sb.from("history").delete().eq("user_id", user.id);
      renderHistory(); toast("History cleared");
    } }));
}

function histCard(h) {
  const found = h.items.filter((x) => !x.missing);
  const stores = [...new Set(found.map((x) => x.store))];
  const title = h.kind === "check"
    ? `Price check · ${h.items.length} item${h.items.length === 1 ? "" : "s"}`
    : `Sent to ${STORES[h.store]?.name || h.store} cart · ${h.items.length} item${h.items.length === 1 ? "" : "s"}`;
  const lines = h.items.map((x) => el("div", { class: "hline" },
    x.image ? el("img", { src: x.image, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : el("div", { class: "noimg sm" }),
    el("div", { class: "nm" },
      el("div", { text: `${x.qty > 1 ? x.qty + " × " : ""}${x.missing ? x.query : x.name}` }),
      x.missing ? el("span", { class: "unit", text: "not found" })
        : el("span", { class: "unit" }, el("span", { class: `badge b-${x.store}`, text: STORES[x.store]?.name || x.store }), ` ${money(x.price)}`))));
  const actions = h.kind === "check" ? el("div", { class: "row" },
    h.list_text ? el("button", { class: "sec", text: "Shop this list again", onclick: () => {
      state.text = h.list_text; persist(); queueSync(); $("#listText").value = h.list_text;
      location.hash = "#/list"; toast("List loaded. Tap Find the cheapest stores for today's prices.");
    } }) : null,
    found.length ? el("button", { class: "sec", text: "Put back in my cart", onclick: () => {
      const qs = new Set(found.map((x) => String(x.query || "").toLowerCase()));
      state.cart = [...state.cart.filter((c) => !qs.has(String(c.query || "").toLowerCase())), ...found.map(({ missing, ...x }) => ({ ...x }))];
      save(); renderCartBadge(); location.hash = "#/cart"; toast("Added to your cart at the old prices. Re-check for today's prices.");
    } }) : null) : null;
  return el("details", { class: `card hcard k-${h.kind}` },
    el("summary", {},
      el("div", { class: "hhead" },
        el("div", {}, el("b", { text: title }), el("div", { class: "unit", text: `${fmtTime(h.created_at)}${stores.length ? " · " + stores.map((k) => STORES[k]?.name || k).join(", ") : ""}` })),
        h.total != null ? el("span", { class: "price", text: money(h.total) }) : null)),
    ...lines, actions);
}

// ---------- profile ----------
function renderProfile() {
  const box = $("#profileBody");
  const acct = user
    ? el("div", { class: "card" },
        el("h2", { text: "Account" }),
        el("p", {}, "Signed in as ", el("b", { text: user.email })),
        el("label", { class: "fld" }, "Your name", el("input", { id: "pfName", maxlength: "60", value: state.displayName || "", placeholder: "Optional" })),
        el("p", { class: "err", id: "pfErr" }),
        el("div", { class: "row" },
          el("button", { class: "sec", text: "Save", onclick: async () => {
            const name = $("#pfName").value.trim().slice(0, 60);
            state.displayName = name; persist(); setUser(user); await syncUp(); toast("Saved");
          } }),
          el("button", { class: "sec", text: "Change password", onclick: changePassword }),
          el("button", { class: "sec", text: "Sign out", onclick: async () => { await sb.auth.signOut(); setUser(null); renderProfile(); toast("Signed out"); } })))
    : el("div", { class: "card" },
        el("h2", { text: "Account" }),
        el("p", { class: "hint", text: "You can use CheapCart without an account. Sign in to keep your list, cart and stores on all your devices." }),
        el("button", { class: "big", text: "Sign in or create an account", onclick: openAuth }));
  const lists = state.text ? parseList(state.text).length : 0;
  // ZIP works with or without an account (saved on this device; synced when signed in).
  const area = el("div", { class: "card" },
    el("h2", { text: "My area" }),
    el("label", { class: "fld" }, "ZIP code", el("input", { id: "pfZip", inputmode: "numeric", maxlength: "5", pattern: "[0-9]{5}", value: state.zip || "", placeholder: "21209" })),
    el("p", { class: "hint small", text: "Prices follow this ZIP. Costco uses your nearest Costco. Market Maven and Seven Mile only show for Baltimore-area ZIPs. Blank = Baltimore." }),
    el("p", { class: "err", id: "zipErr" }),
    el("button", { class: "sec", text: "Save ZIP", onclick: async () => {
      const zip = $("#pfZip").value.trim();
      if (zip && !/^\d{5}$/.test(zip)) { $("#zipErr").textContent = "ZIP code needs 5 digits."; return; }
      $("#zipErr").textContent = "";
      state.zip = zip; persist(); renderStores(); if (user) await syncUp();
      toast(zip ? `Prices now for ${zip}` : "Prices now for Baltimore");
    } }));
  box.replaceChildren(
    area,
    acct,
    el("div", { class: "card" }, el("h2", { text: "My stores" }), el("p", { class: "hint", text: "CheapCart only checks the stores you tick." }), storePicker()),
    el("div", { class: "card" },
      el("h2", { text: "Saved prices" }),
      el("p", { class: "hint", text: "Prices you checked are reused for this long, so the same list loads instantly. Tap \"Refresh prices\" on any results to check again." }),
      el("label", { class: "fld" }, "Keep prices for",
        el("select", { id: "pfCache", onchange: (e) => { state.cacheHours = +e.target.value; persist(); toast("Saved"); } },
          ...[[0, "Don't keep (always check)"], [1, "1 hour"], [6, "6 hours"], [12, "12 hours"], [24, "1 day"], [72, "3 days"]]
            .map(([h, t]) => el("option", { value: String(h), text: t, ...((state.cacheHours ?? 12) === h ? { selected: "" } : {}) })))),
      el("button", { class: "link", text: "Clear saved prices", onclick: () => { localStorage.removeItem(PC); toast("Saved prices cleared"); } })),
    el("div", { class: "card" },
      el("h2", { text: "My stuff" }),
      el("div", { class: "line" }, el("span", { text: "Items on my list" }), el("b", { text: lists })),
      el("div", { class: "line" }, el("span", { text: "Items in my cart" }), el("b", { text: state.cart.length })),
      el("div", { class: "line" }, el("span", { text: "Price checks in my history" }), el("b", { text: state.history.filter((h) => h.kind === "check").length })),
      el("div", { class: "line" }, el("span", { text: "Saved to" }), el("b", { text: user ? "your account + this device" : "this device only" }))),
    el("div", { class: "card" },
      el("h2", { text: "Store logins" }),
      el("p", { class: "hint", text: "CheapCart never asks for or keeps your store passwords. On the website you sign in on each store's own site. In the phone app you sign in to each store inside the app, and the login stays on your phone." })));
}
async function changePassword() {
  const p = prompt("New password (8 or more characters)");
  if (!p) return;
  if (p.length < 8) { alert("Use 8 or more characters."); return; }
  const { error } = await sb.auth.updateUser({ password: p });
  alert(error ? error.message : "Password changed.");
}

// ---------- accounts (optional) + sync ----------
let syncTimer = null;
function queueSync() { if (!user) return; clearTimeout(syncTimer); syncTimer = setTimeout(syncUp, 1200); }
async function syncUp() {
  if (!user) return;
  await sb.from("profiles").upsert({ user_id: user.id, stores: state.stores, kosher_only: state.kosherOnly, zip: state.zip || null, display_name: state.displayName || null, updated_at: new Date().toISOString() });
  const { data: lists } = await sb.from("lists").select("id").order("created_at").limit(1);
  let id = lists?.[0]?.id;
  if (!id) { const r = await sb.from("lists").insert({ name: "This week" }).select("id").single(); id = r.data?.id; }
  if (id) {
    await sb.from("list_items").delete().eq("list_id", id);
    const rows = parseList(state.text).map((it, i) => ({ list_id: id, text: it.q, qty: it.qty, position: i, chosen: state.chosen[it.q.toLowerCase()] || null }));
    if (rows.length) await sb.from("list_items").insert(rows);
    await sb.from("lists").update({ updated_at: new Date().toISOString() }).eq("id", id);
  }
  await sb.from("cart_items").delete().eq("user_id", user.id);
  if (state.cart.length) await sb.from("cart_items").insert(state.cart.map((c, i) => ({ ...c, position: i })));
}
async function syncDown() {
  const { data: prof } = await sb.from("profiles").select("stores,kosher_only,zip,display_name").maybeSingle();
  if (prof) {
    if (prof.stores?.length) state.stores = prof.stores;
    state.kosherOnly = prof.kosher_only ?? state.kosherOnly;
    state.zip = prof.zip || state.zip; state.displayName = prof.display_name || state.displayName;
  }
  const { data: lists } = await sb.from("lists").select("id").order("created_at").limit(1);
  if (lists?.[0]) {
    const { data: items } = await sb.from("list_items").select("text,qty,chosen,position").eq("list_id", lists[0].id).order("position");
    if (items?.length) {
      const serverText = items.map((i) => (i.qty > 1 ? `${i.qty} ${i.text}` : i.text)).join("\n");
      // Lines the chat helper added on this device since the last sync are kept, not overwritten.
      const have = new Set(serverText.split("\n").map((l) => l.trim().toLowerCase()));
      const extra = state.chatAdded ? (state.text || "").split("\n").filter((l) => l.trim() && !have.has(l.trim().toLowerCase())) : [];
      state.text = [serverText, ...extra].join("\n");
      for (const i of items) if (i.chosen) state.chosen[i.text.toLowerCase()] = i.chosen;
      $("#listText").value = state.text;
    }
  }
  const { data: cart } = await sb.from("cart_items").select("store,product_id,name,query,qty,price,unit_price,unit,image,url,sale,position").order("position");
  if (cart?.length) {
    const server = cart.map(({ position, ...c }) => ({ ...c, price: c.price == null ? null : +c.price, unit_price: c.unit_price == null ? null : +c.unit_price }));
    const k = (c) => `${c.store}|${c.product_id}|${String(c.query || "").toLowerCase()}`;
    const have = new Set(server.map(k));
    const extra = state.chatAdded ? state.cart.filter((c) => !have.has(k(c))) : [];
    state.cart = [...server, ...extra];
  }
  const chatMerged = !!state.chatAdded; delete state.chatAdded;
  const { data: hist } = await sb.from("history").select("id,kind,created_at,list_text,items,total,store").order("created_at", { ascending: false }).limit(HIST_MAX);
  const serverIds = new Set((hist || []).map((h) => h.id));
  const localOnly = state.history.filter((h) => !serverIds.has(h.id));
  state.history = [...(hist || []).map((h) => ({ ...h, total: h.total == null ? null : +h.total })), ...localOnly]
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, HIST_MAX);
  if (localOnly.length) await sb.from("history").upsert(localOnly.map(histRow));
  renderRestock();
  persist(); setUser(user); renderStores(); renderCartBadge(); route();
  if (chatMerged) syncUp();
}
function setUser(u) {
  user = u;
  $("#acct").textContent = u ? (state.displayName || u.email.split("@")[0]) : "Sign in";
}

// ---------- sign-in dialog ----------
let signUpMode = false;
function openAuth() { $("#authErr").textContent = ""; $("#authDlg").showModal(); }
$("#acct").onclick = () => (user ? (location.hash = "#/profile") : openAuth());
$("#authClose").onclick = () => $("#authDlg").close();
$("#authSwitch").onclick = () => {
  signUpMode = !signUpMode;
  $("#authTitle").textContent = signUpMode ? "Create an account" : "Sign in";
  $("#authGo").textContent = signUpMode ? "Create account" : "Sign in";
  $("#authSwitch").textContent = signUpMode ? "Have an account? Sign in" : "New here? Create an account";
  $("#authPass").autocomplete = signUpMode ? "new-password" : "current-password";
};
$("#authForm").onsubmit = async (e) => {
  e.preventDefault();
  const email = $("#authEmail").value.trim(), password = $("#authPass").value;
  $("#authErr").textContent = "";
  const r = signUpMode
    ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + "/" } })
    : await sb.auth.signInWithPassword({ email, password });
  if (r.error) { $("#authErr").textContent = r.error.message; return; }
  if (signUpMode && !r.data.session) { $("#authErr").textContent = "Check your email to confirm, then sign in."; return; }
  $("#authDlg").close(); toast("Signed in");
};
sb.auth.onAuthStateChange((_ev, session) => {
  const had = !!user; setUser(session?.user || null);
  if (session?.user && !had) setTimeout(() => syncDown().then(syncUp), 0);
  if (!$("#view-profile").hidden) renderProfile();
});

// An expired or used email link lands here with #error=...
if (/[#&]error=/.test(location.hash)) {
  const p = new URLSearchParams(location.hash.slice(1));
  setTimeout(() => alert(`That email link didn't work: ${p.get("error_description") || p.get("error")}. Sign in with your email and password instead.`), 300);
  history.replaceState(null, "", location.pathname + "#/list");
}

// ---------- boot ----------
$("#listText").value = state.text;
$("#listText").addEventListener("input", (e) => { state.text = e.target.value; save(); });
$("#go").onclick = () => run();
renderStores();
renderCartBadge();
renderRestock();
window.addEventListener("hashchange", route);
route();
if ("serviceWorker" in navigator && !NATIVE) navigator.serviceWorker.register("/sw.js").catch(() => {});
