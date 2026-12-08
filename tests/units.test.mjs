// node tests/units.test.mjs : size parsing on real product names seen in store results.
import { parseSize } from "../web/shared/stores.js";
const cases = [
  ["Kirkland Signature Paper Towels, 2-Ply, 160 Sheets, 12 Individually Wrapped Rolls", 1920, "sheets"],
  ["Bounty Advanced Paper Towels, 2-Ply, 103 Sheets, 12-count", 1236, "sheets"],
  ["Kirkland Signature Purified Drinking Water, 16.9 fl oz, 40-count", 676, "oz"],
  ["1 1/2 Dozen Eggs Large (Penn Dutch Farms)", 18, "ct"],
  ["Half Dozen Eggs", 6, "ct"],
  ["1 Dozen Large Eggs (Sauder's Eggs)", 12, "ct"],
  ["Paperbird Ultra Paper Towels, 660 Ct", 660, "sheets"],
  ["Paperbird Ult Paper Towels Dbl Roll, 110 Ct", 110, "sheets"],
  ["Great Value Everyday Strong Paper Towels, 12 Double Rolls", 1320, "sheets", true],
  ["Scott Paper Towels, Choose-A-Sheet, 6 Double Rolls, 108 Sheets Per Roll", 648, "sheets"],
  ["Sparkle Tear-A-Square Paper Towels, 8 Double Rolls, 110 Sheets per Roll", 880, "sheets"],
  ["Sparkle Pick-A-Size Paper Towels, 2-Ply, 6 Double Rolls, 660 Sheets", 660, "sheets"],
  ["Brawny Tear A Square Paper Towel, 6 Pk", 330, "sheets", true],
  ["Brown Organic Unbleached Z-Fold Paper Towels 1250ct", 1250, "sheets"],
  ["Charmin Ultra Soft Toilet Paper, 18 Mega Rolls", 10800, "sheets", true],
  ["Amazon Grocery, Cage-Free Large White Eggs, Grade A, 24 Ct", 24, "ct"],
  ["Great Value Large White Eggs, 12 Count", 12, "ct"],
  ["Kirkland Signature Canola Oil, 3 qt, 2-count", 192, "oz"],
  ["Pompeian Extra Virgin Olive Oil, 68 fl oz", 68, "oz"],
  ["Kirkland Olive Oil 3 L", 101.442, "oz"],
  ["Ohr Olive Oil, 30 Oz", 30, "oz"],
  ["Kedem Grape Juice 64 oz", 64, "oz"],
  ["Chicken Breast 2 lb", 32, "oz"],
  ["Reynolds Wrap Everyday Aluminum Foil Rolls, 12 Inch, 2pk, 225sq ft rolls", 450, "sqft"],
  ["Poland Spring Water, 16.9 fl oz, 24 count", 405.6, "oz"],
  ["Dixie Paper Plates, 100 Count", 100, "ct"],
  ["Luvs Platinum Protection Baby Diapers, Size 4 (22-37 lbs), 198 Count", 198, "ct"],
  ["Lamosi 55 Gallon Trash Bags (100 Count), Heavy Duty", 100, "ct"],
  ["RACETOP 500 Pack 9 oz Plastic Cups, Clear Disposable", 500, "ct"],
  ["Lesher Fresh Grade A Large Eggs, 12 Large Eggs, 24 Oz", 12, "ct"],
  ["Kleenex Ultra Soft Facial Tissues, 4 Cube Boxes, 60 Tissues per Box", 240, "sheets"],
  ["Finetouch Tissues Facial Soft White, 130 Count", 130, "sheets"],
  ["Amazon Saver Dark Roast Coffee Pods 100 CT", 100, "ct"],
  ["Amazon Basics 9\" Uncoated White Paper Plates, Microwave Safe, 1200 Count (Pack of 12)", 1200, "ct"],
  ["Lesher medium Eggs 18 Pk, 18 Ct", 18, "ct"],
  ["Ner Mitzva Napkins - White    20 Pk.", 20, "sheets"],
  ["Chester Plastic Finetouch Family Tissues 230Pk", 230, "sheets"],
  ["Chester Plastic Finetouch Family Tissues 10X230pk", 2300, "sheets"],
  ["Everyday Paper Napkins (1000 Pack), Disposable Paper Napkins, White", 1000, "sheets"],
  ["Paperbird Sandwich Bag 300 Ct", 300, "ct"],
  ["Crisco Pure Canola Oil, 1 Gallon (Pack of 2)", 256, "oz"],
  ["Amazon Basics 2-Ply Flex-Sheets Paper Towels, 12 Basics Rolls = 40 Regular Rolls, Everyday Value with 150 Sheets per Roll", 1800, "sheets"],
  ["Viva Signature Cloth Paper Towels, 12 Family Triple, 141 Sheets per Roll", 1692, "sheets"],
  ["Viva Signature Cloth Paper Towels, 16 Family Triple, 141 Sheets per Roll", 2256, "sheets"],
  ["Bounty Select-A-Size Paper Towels, 8 Double Plus", 880, "sheets", true],
  ["Cottonelle Ultra Clean Toilet Paper, 40 Family Mega Rolls=220 Regular Rolls", 16000, "sheets", true],
];
let fail = 0;
for (const [name, qty, unit, est] of cases) {
  const r = parseSize(name);
  const ok = r && r.unit === unit && Math.abs(r.qty - qty) < 0.01 && (!!r.est === !!est);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", name, "=>", JSON.stringify(r), ok ? "" : `(want ${qty} ${unit}${est ? " est" : ""})`);
}
console.log(fail ? `${fail} FAILED` : `all ${cases.length} passed`);
process.exit(fail ? 1 : 0);
