// node tests/jev_probe.mjs : live Jev check on hand-labeled candidates (needs TYPESAFE_API_KEY).
import { judgeMatches, decide } from "../netlify/functions/lib/judge.mjs";
const CASES = {
  eggs: [["Amazon Grocery, Cage-Free Large White Eggs, Grade A, 24 Ct", 1], ["Eggland's Egg-Land's Best Hard Cooked Peeled Eggs, 60 Ct", 0], ["Nature's Yoke Eggs Jumbo Brown Organic, 30 Oz", 1], ["Lesher medium Eggs 18 Pk, 18 Ct", 1]],
  "paper towels": [["Great Value Everyday Strong Paper Towels, 12 Double Rolls", 1], ["80 Pack Cleaning Cloth Roll Reusable Paper Towels 12\"x12\" Tear Away Microfiber Kitchen Towels", 0], ["Reeflex Quilted Dawnty Paper Towels, 1 Count", 1], ["mDesign Paper Towel Holder Stand", 0]],
  "olive oil": [["Ohr Olive Oil, 30 Oz", 1], ["Galil Olives Oil Cured Vac/Pk", 0], ["Ohr E-Z Light Chanukah Olive Oil Candles, 44 Ct", 0], ["Country Crock Plant Butter With Olive Oil, 14 Oz", 0], ["Gefen Olive Oil Extra Mild, 33.8 Oz", 1]],
  "aluminum foil": [["Reynolds Wrap Everyday Aluminum Foil, 200 Sq Ft", 1], ["Kitchen Collection Aluminum Foil 8\" Pans With Tube, 2 Pk", 0], ["Propack 5Lb Oblong Aluminum Containers With Foil Lids, 4 Count", 0]],
  tissues: [["Finetouch Tissues Facial Soft White, 130 Count", 1], ["Scott 1000 Toilet Paper, 18 Rolls", 0], ["Kleenex Ultra Soft Facial Tissues, 4 Cube Boxes", 1]],
  "dish soap": [["Ajax Ultra Liquid Dish Soap, Lime Scent, 90 fl oz", 1], ["Cascade Platinum Dishwasher Detergent Pods, 62 Count", 0], ["Dawn Dish Soap Refill Dispenser Bottle (empty)", 0]],
  seltzer: [["Bowl & Basket Seltzer Black Cherry, 33.8 Oz", 1], ["Great Value Sodium Free Seltzer Water, 33.8 fl oz", 1], ["SodaStream Terra Sparkling Water Maker", 0]],
};
let right = 0, total = 0, unsure = 0;
for (const [q, rows] of Object.entries(CASES)) {
  const p = await judgeMatches(q, rows.map((r) => r[0]), process.env.TYPESAFE_API_KEY);
  console.log(`\n## ${q}`);
  rows.forEach(([name, want], i) => {
    const d = decide(p[i]);
    const ok = (want && d === "match") || (!want && d === "reject");
    total++; if (ok) right++; if (d === "unsure") unsure++;
    console.log(`  ${ok ? "ok  " : d === "unsure" ? "??  " : "MISS"} p=${p[i]?.toFixed(2)} want=${want ? "yes" : "no "} ${name.slice(0, 80)}`);
  });
}
console.log(`\n${right}/${total} right, ${unsure} unsure`);
