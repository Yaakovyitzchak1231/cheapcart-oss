// Shopping logic for the chat helper. Reuses the main app's store adapters (choose, units,
// kosher rules) and its saved state in localStorage, so the List / My Cart tabs see what the
// chat adds.
// @ts-ignore plain-JS module shared with the main app
import { STORES, choose, needsKosherStore, searchTerm, unitLabel, servesZip } from "../../web/shared/stores.js";

export type Row = {
  store: string; id: string; name: string; price: number; unitPrice?: number; unit?: string;
  image?: string; url?: string; sale?: boolean; was?: number; match?: string; est?: boolean;
};
export type ItemResult = { query: string; qty: number; best: Row | null; options: Row[]; note?: string };

const LS = "cheapcart.v1";
type State = { text?: string; cart?: any[]; stores?: string[]; kosherOnly?: boolean; chatAdded?: number; zip?: string };
export const loadState = (): State => { try { return JSON.parse(localStorage.getItem(LS) || "{}"); } catch { return {}; } };
export const saveState = (patch: State) => localStorage.setItem(LS, JSON.stringify({ ...loadState(), ...patch, chatAdded: Date.now() }));

export const storeName = (k: string) => (STORES as any)[k]?.name || k;
export const money = (x?: number | null) => (x == null ? "?" : x < 1 ? `${Math.round(x * 100)}¢` : `$${x.toFixed(2)}`);
export const perUnit = (r: Row) => {
  if (r.unitPrice == null || !r.unit) return "";
  if (r.unit === "sheets") return `${money(r.unitPrice * 100)} / 100 sheets`;
  if (r.unit === "ct" || r.unit === "pack") return `${money(r.unitPrice)} / ${(unitLabel as any)[r.unit]}`;
  return `${(r.unitPrice * 100).toFixed(1)}¢ / ${(unitLabel as any)[r.unit] || r.unit}`;
};

// Products seen this session, so add_to_cart can find the full row by store + id.
export const seen = new Map<string, Row & { query: string }>();

export async function findPrices(items: { query: string; qty: number }[]): Promise<ItemResult[]> {
  const st = loadState();
  const all = (st.stores?.length ? st.stores : ["marketmaven", "sevenmile", "costco", "walmart", "amazon"]).filter((k) => (STORES as any)[k]?.cloud && servesZip(k, st.zip));
  const kosherOnly = st.kosherOnly ?? true;
  return Promise.all(items.slice(0, 25).map(async ({ query, qty }) => {
    const q = String(query).trim().slice(0, 80);
    const stores = kosherOnly && needsKosherStore(q) ? all.filter((k) => (STORES as any)[k].kosher) : all;
    if (!stores.length) return { query: q, qty, best: null, options: [], note: "Needs a kosher store; turn on Market Maven in Profile." };
    try {
      const r = await fetch(`/api/search?q=${encodeURIComponent(searchTerm(q))}&stores=${stores.join(",")}&zip=${encodeURIComponent(st.zip || "")}&v=22`);
      const byStore = (await r.json()).results || {};
      // Jev check: is each product what the shopper meant (and the right amount)?
      const rows: Row[] = Object.values(byStore).flatMap((v: any) => (v.rows || []).slice(0, 6));
      const names = [...new Set(rows.map((x) => x.name))].slice(0, 24);
      try {
        const j = await fetch("/api/judge", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q, names }) });
        if (j.ok) { const { d } = await j.json(); const m = Object.fromEntries(names.map((n, i) => [n, d[i]])); rows.forEach((x) => (x.match = m[x.name] || "unchecked")); }
      } catch { /* name matching only */ }
      const c = choose(byStore);
      const best = c.best as Row | null;
      const options = (c.ranked as Row[]).filter((x) => !(best && x.id === best.id && x.store === best.store)).slice(0, 3);
      for (const x of [best, ...options]) if (x) seen.set(`${x.store}|${x.id}`, { ...x, query: q });
      return { query: q, qty, best, options, note: best ? undefined : "No match at your stores." };
    } catch (e: any) {
      return { query: q, qty, best: null, options: [], note: `Couldn't check: ${e?.message || e}` };
    }
  }));
}

export function addToCart(lines: { row: Row & { query?: string }; qty: number }[]) {
  const st = loadState();
  let cart = st.cart || [];
  for (const { row, qty } of lines) {
    const query = row.query || row.name;
    cart = cart.filter((c: any) => String(c.query || "").toLowerCase() !== query.toLowerCase());
    cart.push({ store: row.store, product_id: row.id || null, name: row.name, query, qty: Math.max(1, Math.min(99, qty || 1)),
      price: row.price, unit_price: row.unitPrice ?? null, unit: row.unit || null, image: row.image || null, url: row.url || null, sale: !!row.sale });
  }
  saveState({ cart });
  return cart.length;
}

export function addToList(lines: string[]) {
  const st = loadState();
  const have = new Set((st.text || "").split("\n").map((l) => l.trim().toLowerCase()).filter(Boolean));
  const add = lines.map((l) => l.trim()).filter((l) => l && !have.has(l.toLowerCase()));
  const text = [st.text?.trim(), ...add].filter(Boolean).join("\n");
  saveState({ text });
  return add;
}
