// Jev (TypeSafe System One) judgments for CheapCart. All question wording lives here.
// Jev judges; code decides (see decide() below and choose() in web/shared/stores.js).
const API = "https://api.typesafe.ai/v1/systemone";
export const MODEL = "jev-latest";

// One Noul per candidate product: would the shopper accept it as the list item?
export function matchQuestions(names) {
  const questions = {};
  names.forEach((name, i) => {
    questions[`c${i}`] = {
      type: "noul",
      instructions: `Would a shopper whose list says \`list_item\` accept "${name}" as that item?`,
      criteria: {
        true: "The product is the everyday item the list means, in any brand or flavor, sold in a normal household amount. If the list names an amount or package (a case, a dozen, a gallon, a 5 lb bag), the product is about that amount, within a pack or two.",
        false: "The product is a different thing (a prepared or processed version, a tool or container for the item, a product that only uses the item as an ingredient or a scent, or a different item with a similar name), or it is a wholesale amount like a pallet or dozens of cases, or it is far off the amount the list names, like one bottle when the list says a case.",
      },
    };
  });
  return questions;
}

export async function judgeMatches(listItem, names, key, { timeoutMs = 8000 } = {}) {
  if (!names.length) return [];
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(API, {
      method: "POST",
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, state: { list_item: listItem }, questions: matchQuestions(names) }),
    });
    if (!r.ok) throw new Error(`TypeSafe HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const j = await r.json();
    const out = names.map((_, i) => j.answers?.[`c${i}`]?.noul ?? null);
    out.inputTokens = j.usage?.input_tokens ?? 0;
    return out;
  } finally { clearTimeout(t); }
}

// Truth table: >= 0.7 match, <= 0.3 not a match, between = unsure (shown, never auto-picked
// when a sure match exists). A failed call is "unchecked", never "no".
export const YES = 0.7, NO = 0.3;
export function decide(p) {
  if (p == null) return "unchecked";
  if (p >= YES) return "match";
  if (p <= NO) return "reject";
  return "unsure";
}
