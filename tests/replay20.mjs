// node tests/replay20.mjs live20.json: re-run parsing + choose() on saved store results (no store calls).
import { parseSize, choose, unitLabel } from "../web/shared/stores.js";
import { readFileSync } from "node:fs";
const data = JSON.parse(readFileSync(process.argv[2], "utf8"));
const money = (x) => (x < 1 ? `${(x * 100).toFixed(1)}c` : `$${x.toFixed(2)}`);
const per = (r) => r.unit === "sheets" ? `${money(r.unitPrice * 100)}/100sh` : `${money(r.unitPrice)}/${unitLabel[r.unit] || r.unit}`;
for (const e of data) {
  for (const v of Object.values(e.results)) for (const r of v.rows || []) {
    if (/\/\s*lb/i.test(r.priceLabel || "")) continue;
    const sz = parseSize(r.name);
    delete r.unit; delete r.unitPrice; delete r.est;
    if (sz) { r.unit = sz.unit; r.unitPrice = r.price / sz.qty; r.est = !!sz.est; }
  }
  const c = choose(e.results);
  console.log(`\n## ${e.q} [${c.unit}]`);
  for (const x of c.ranked.slice(0, 3)) console.log(`   ${x === c.ranked[0] ? "*" : " "} ${x.store.padEnd(11)} $${String(x.price).padEnd(7)} ${per(x).padEnd(14)}${x.est ? "est " : "    "}${x.name.slice(0, 66)}`);
  for (const x of c.other.slice(0, 2)) console.log(`     x ${x.store.padEnd(9)} $${String(x.price).padEnd(7)} [${x.unit || "no size"}] ${x.name.slice(0, 55)}`);
}
