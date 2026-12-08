// node tests/live20.mjs [outfile]: price 20 everyday items on the live site, show each pick.
import { choose, unitLabel } from "../web/shared/stores.js";
import { writeFileSync } from "node:fs";
const ITEMS = ["paper towels","toilet paper","napkins","eggs","bottled water","seltzer","diapers size 4","aluminum foil","sandwich bags","trash bags","olive oil","canola oil","grape juice","dish soap","laundry detergent","paper plates","plastic cups","tissues","coffee","rice"];
const STORES = "marketmaven,walmart,amazon";
const out = [];
const money = (x) => (x < 1 ? `${(x * 100).toFixed(1)}c` : `$${x.toFixed(2)}`);
const per = (r) => r.unit === "sheets" ? `${money(r.unitPrice * 100)}/100sh` : `${money(r.unitPrice)}/${unitLabel[r.unit] || r.unit}`;
for (const q of ITEMS) {
  const r = await fetch(`https://cheapcart-baltimore.netlify.app/api/search?q=${encodeURIComponent(q)}&stores=${STORES}&v=7`).then((r) => r.json());
  const c = choose(r.results);
  out.push({ q, results: r.results, pick: c.best, unit: c.unit });
  console.log(`\n## ${q}  [compare by ${c.unit}]`);
  if (!c.best) { console.log("   NO PICK", JSON.stringify(Object.fromEntries(Object.entries(r.results).map(([k, v]) => [k, v.error || (v.rows || []).length])))); continue; }
  for (const x of c.ranked.slice(0, 4)) console.log(`   ${x === c.ranked[0] ? "*" : " "} ${x.store.padEnd(11)} ${("$" + x.price).padEnd(8)} ${per(x).padEnd(16)}${x.est ? "est " : "    "}${x.name.slice(0, 70)}`);
  for (const x of c.other.slice(0, 3)) console.log(`     x ${x.store.padEnd(9)} ${("$" + x.price).padEnd(8)} [${x.unit || "no size"}] ${x.name.slice(0, 60)}`);
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
