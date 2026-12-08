import { useEffect, useState } from "react";
import {
  CopilotChat, CopilotKitProvider, useAgentContext, useConfigureSuggestions, useFrontendTool, useHumanInTheLoop,
} from "@copilotkit/react-core/v2";
import { z } from "zod";
import { addToCart, addToList, findPrices, loadState, money, perUnit, seen, storeName, type ItemResult, type Row } from "./shop";
import { clearKey, finishConnect, getKey, setKey, startConnect } from "./openrouter";

export default function App() {
  const [key, setK] = useState(getKey());
  const [err, setErr] = useState("");
  useEffect(() => { finishConnect().then((k) => k && setK(k)).catch((e) => setErr(String(e.message || e))); }, []);
  return (
    <div className="shell">
      <header className="top">
        <a className="brand" href="/#/list">🛒 CheapCart</a>
        <nav><a href="/#/list">List</a><a href="/#/cart">My Cart</a>{key ? <button className="link" onClick={() => { clearKey(); setK(""); }}>Disconnect</button> : null}</nav>
      </header>
      {key ? (
        <CopilotKitProvider runtimeUrl="/api/copilotkit" useSingleEndpoint headers={{ "x-openrouter-key": key }}>
          <Helper />
        </CopilotKitProvider>
      ) : <Connect err={err} onKey={(k) => { setKey(k); setK(k); }} />}
    </div>
  );
}

function Connect({ err, onKey }: { err: string; onKey: (k: string) => void }) {
  const [paste, setPaste] = useState(false);
  const [val, setVal] = useState("");
  return (
    <main className="connect card">
      <h1>Shopping helper</h1>
      <p>Tell it what you need, like <b>"Shabbos for 8"</b> or <b>"a case of water, eggs and chicken cutlets"</b>. It finds the cheapest good choice at your stores and fills your cart.</p>
      <p className="hint">The helper runs on a free AI account at OpenRouter. It takes one tap to connect: sign in with Google, then tap Authorize. It's free, and CheapCart never sees your password.</p>
      <button className="big" onClick={startConnect}>Connect OpenRouter (free)</button>
      {err ? <p className="warn">{err}</p> : null}
      <button className="link small" onClick={() => setPaste(!paste)}>I already have an OpenRouter key</button>
      {paste ? (
        <form onSubmit={(e) => { e.preventDefault(); if (val.trim().startsWith("sk-or-")) onKey(val.trim()); }}>
          <input type="password" placeholder="sk-or-…" value={val} onChange={(e) => setVal(e.target.value)} />
          <button className="sec" type="submit">Use this key</button>
          <p className="hint small">Saved only on this device.</p>
        </form>
      ) : null}
    </main>
  );
}

// ---------- generative UI ----------
function RowCard({ r, qty, onAdd, best }: { r: Row; qty: number; onAdd?: () => void; best?: boolean }) {
  const [added, setAdded] = useState(false);
  return (
    <div className={best ? "pc best" : "pc"}>
      {r.image ? <img src={r.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <div className="noimg" />}
      <div className="nm">
        <span className={`badge b-${r.store}`}>{storeName(r.store)}</span>{r.sale ? <span className="badge sale">On sale</span> : null}
        <div>{r.name}</div>
        <span className="price">{money(r.price)}</span> <span className="unit">{perUnit(r)}{r.est ? " (estimated)" : ""}</span>
        {r.was ? <span className="unit"> (was {money(r.was)})</span> : null}
        {r.match === "unsure" ? <div className="unit warn">May not be what you meant</div> : null}
      </div>
      {onAdd ? <button className={added ? "sec done" : "sec"} disabled={added} onClick={() => { onAdd(); setAdded(true); }}>{added ? "Added" : qty > 1 ? `Add ${qty}` : "Add"}</button> : null}
    </div>
  );
}

function PriceCards({ results }: { results: ItemResult[] }) {
  const [all, setAll] = useState(false);
  const found = results.filter((x) => x.best);
  const total = found.reduce((s, x) => s + (x.best!.price * x.qty), 0);
  const stores = [...new Set(found.map((x) => storeName(x.best!.store)))];
  return (
    <div className="gen">
      {results.map((x, i) => (
        <div className="it" key={i}>
          <div className="q">{x.qty > 1 ? `${x.qty} × ` : ""}{x.query}</div>
          {x.best ? <RowCard best r={x.best} qty={x.qty} onAdd={() => addToCart([{ row: { ...x.best!, query: x.query } as any, qty: x.qty }])} /> : <p className="hint">{x.note}</p>}
          {x.options.length ? (
            <details><summary className="small">Other options ({x.options.length})</summary>
              {x.options.map((o, j) => <RowCard key={j} r={o} qty={x.qty} onAdd={() => addToCart([{ row: { ...o, query: x.query } as any, qty: x.qty }])} />)}
            </details>
          ) : null}
        </div>
      ))}
      {found.length ? (
        <div className="sum">
          <div><b>{found.length} of {results.length} found</b> · about <b>{money(total)}</b> at {stores.join(", ")}</div>
          <button className="big" disabled={all} onClick={() => { addToCart(found.map((x) => ({ row: { ...x.best!, query: x.query } as any, qty: x.qty }))); setAll(true); }}>
            {all ? "Added to your cart ✓" : "Add all to my cart"}
          </button>
          {all ? <a className="link" href="/#/cart">Open my cart →</a> : null}
        </div>
      ) : null}
    </div>
  );
}

const itemsSchema = z.object({
  items: z.array(z.object({
    query: z.string().describe("The item in plain words, keeping amount words the user said, e.g. 'case of water'"),
    qty: z.number().describe("How many of this item"),
  })).describe("Every item to price"),
});

function Helper() {
  const st = loadState();
  useAgentContext({ description: "The shopper's current CheapCart list (one item per line) and cart", value: { list: st.text || "", cart: (st.cart || []).map((c: any) => `${c.qty} x ${c.name} (${storeName(c.store)}, ${money(c.price)})`) } });

  useConfigureSuggestions({
    suggestions: [
      { title: "Case of water, eggs, cutlets", message: "I need a case of water, a dozen eggs and chicken cutlets" },
      { title: "Shabbos for 8", message: "Help me plan a Shabbos shopping list for 8 people" },
      { title: "Price my list", message: "Check prices for everything on my list" },
    ],
    available: "before-first-message",
  });

  useFrontendTool({
    name: "find_prices",
    description: "Find the cheapest good product for each item at the shopper's stores. Shows product cards to the user. Returns, per item, the best pick and a few options with store, product_id and price.",
    parameters: itemsSchema,
    handler: async ({ items }) => {
      const res = await findPrices(items);
      return JSON.stringify(res.map((x) => ({
        query: x.query, qty: x.qty, note: x.note,
        best: x.best && { store: x.best.store, product_id: x.best.id, name: x.best.name, price: x.best.price, per_unit: perUnit(x.best) },
        options: x.options.map((o) => ({ store: o.store, product_id: o.id, name: o.name, price: o.price, per_unit: perUnit(o) })),
        _cards: [x.best, ...x.options],
      })));
    },
    render: ({ status, args, result }: any) => {
      if (status !== "complete") return <div className="gen pending"><span className="spin" /> Checking prices for {(args?.items || []).map((i: any) => i.query).filter(Boolean).join(", ") || "your items"}…</div>;
      try {
        const data = JSON.parse(result);
        return <PriceCards results={data.map((d: any) => ({ query: d.query, qty: d.qty, note: d.note, best: d._cards?.[0] || null, options: (d._cards || []).slice(1).filter(Boolean) }))} />;
      } catch { return <div className="gen">Couldn't show the prices.</div>; }
    },
  });

  useHumanInTheLoop({
    name: "add_to_cart",
    description: "Add chosen products to the shopper's CheapCart cart. Shows a confirm card; the user approves before anything is added. Use store and product_id from find_prices.",
    parameters: z.object({ items: z.array(z.object({ store: z.string(), product_id: z.string(), qty: z.number() })) }),
    render: ({ args, status, respond, result }: any) => {
      const lines = (args?.items || []).map((i: any) => ({ row: seen.get(`${i.store}|${i.product_id}`), qty: i.qty || 1 }));
      const ok = lines.filter((l: any) => l.row);
      if (status === "complete") return <div className="gen chip">{String(result || "").startsWith("added") ? "✓ Added to your cart" : "Not added"}</div>;
      return (
        <div className="gen confirm">
          <b>Add {ok.length} item{ok.length === 1 ? "" : "s"} to your cart?</b>
          {ok.map((l: any, i: number) => <RowCard key={i} r={l.row} qty={l.qty} />)}
          {lines.length > ok.length ? <p className="hint small">{lines.length - ok.length} item(s) weren't in the last price check and were skipped.</p> : null}
          <div className="row">
            <button className="big" disabled={!respond || !ok.length} onClick={() => { const n = addToCart(ok.map((l: any) => ({ row: l.row, qty: l.qty }))); respond?.(`added ${ok.length} items; cart now has ${n} lines`); }}>Yes, add them</button>
            <button className="sec" disabled={!respond} onClick={() => respond?.("user said no; nothing added")}>No</button>
          </div>
        </div>
      );
    },
  });

  useFrontendTool({
    name: "add_to_list",
    description: "Write items onto the shopper's CheapCart list without pricing them.",
    parameters: z.object({ lines: z.array(z.string()).describe("One item per line, e.g. '2 olive oil'") }),
    handler: async ({ lines }) => { const added = addToList(lines); return added.length ? `added to list: ${added.join(", ")}` : "already on the list"; },
    render: ({ status, args }: any) => <div className="gen chip">{status === "complete" ? "✓ On your list: " : "Adding to your list: "}{(args?.lines || []).join(", ")}</div>,
  });

  return (
    <main className="chatwrap">
      <CopilotChat
        labels={{ chatInputPlaceholder: "What do you need this week?", welcomeMessageText: "Hi! Tell me what you need and I'll find the cheapest good choice at your stores." } as any}
      />
    </main>
  );
}
