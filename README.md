# CheapCart

Type your grocery list once. CheapCart checks each item at the stores near your ZIP code, compares them per unit (per ounce, per sheet, per egg), and tells you which store is cheapest for each item and for the whole trip. Then it can fill the store's cart for you.

Live: https://cheapcart.vercel.app

## How it works

- **Store adapters** (`web/shared/stores.js`, `netlify/functions/search.mjs`): one adapter per store (local kosher markets, Walmart via the signed Walmart I/O API, Costco, Amazon). Stores that block cloud IPs fall back to a relay, or are marked "phone app only".
- **Matching judge** (`netlify/functions/judge.mjs`): an AI model checks that "paper towels" matched paper towels and not a pallet of them, and that the units really compare. It runs under a per-person daily limit and a whole-app monthly cost cap, metered in Supabase.
- **Unit math** (`tests/units.test.mjs`): never compares across units; per-sheet, per-egg and per-piece prices are handled.
- **Web app** (`web/`): a plain JS PWA with List, Cart (grouped by store, per-store totals and cart links), History ("shop this list again") and restock hints.
- **Chat helper** (`chat/`, `api/copilotkit.mjs`): ask about your list in plain English.
- **Backend**: Supabase auth and storage, Vercel functions.

## Run

```sh
npm install
node tests/units.test.mjs
```

Server env vars (set in Vercel, never committed): Walmart I/O keys, `STORE_RELAY_URL`, `STORE_RELAY_ANON`, `STORE_RELAY_SECRET`, and the model key for the judge. The Supabase key in `web/app.js` is the public publishable key.
