// POST /api/copilotkit : CopilotKit runtime (single-route) for the CheapCart chat helper.
// The AI runs on the shopper's OWN OpenRouter account: the chat page sends their key in
// x-openrouter-key (from OpenRouter's sign-in). We never store it. Free models only.
import { BuiltInAgent, CopilotRuntime, createCopilotRuntimeHandler } from "@copilotkit/runtime/v2";
import { createOpenAI } from "@ai-sdk/openai";

// Free OpenRouter models with tool calling, best first. OpenRouter tries the next one if a
// model is down ("models" fallback list).
const MODELS = ["nvidia/nemotron-3-ultra-550b-a55b:free", "google/gemma-4-31b-it:free", "nvidia/nemotron-3.5-super-vl:free"];

const PROMPT = `You are CheapCart's shopping helper for a kosher household in Baltimore, MD. You help people build their grocery list and fill their CheapCart cart with the cheapest good choice.

Tools:
- find_prices: call it whenever the user names things to buy. Pass every item at once. "query" is the item in plain words, keeping amount words the user said ("case of water", "dozen eggs", "5 lb bag of potatoes"); "qty" is how many of that. The tool shows product cards with photos and prices to the user, so do not list every price again.
- add_to_cart: call it only when the user asks to add or buy items. Use the store and product_id from find_prices results. The user confirms on screen before anything is added.
- add_to_list: call it when the user wants items written on their list without checking prices yet.

Rules:
- Household amounts only. A "case of water" is one pack of about 24 to 40 bottles, never a pallet or dozens of cases. If an amount is unclear, pick the normal household size and say so in one short line.
- Meat, poultry, fish and dairy must come from a kosher store; the tool already limits those. For other items, remind the user once to check the kosher symbol.
- If the user describes a meal or event ("Shabbos for 8", "school lunches for the week"), suggest a short list first and ask if they want prices.
- After find_prices, reply in 1 to 3 short lines: the total, which stores, and anything odd (not found, unsure match).
- Plain, simple words. Short replies. No markdown tables.`;

function agentsFor({ request }) {
  const key = request.headers.get("x-openrouter-key") || "missing";
  const openrouter = createOpenAI({
    apiKey: key,
    baseURL: "https://openrouter.ai/api/v1",
    headers: { "HTTP-Referer": "https://cheapcart.vercel.app", "X-Title": "CheapCart" },
    // Add OpenRouter's fallback list so a busy free model does not break the chat.
    fetch: async (url, init) => {
      if (init?.body && typeof init.body === "string") {
        try { const b = JSON.parse(init.body); b.models = MODELS; init = { ...init, body: JSON.stringify(b) }; } catch {}
      }
      return fetch(url, init);
    },
  });
  return { default: new BuiltInAgent({ model: openrouter.chat(MODELS[0]), prompt: PROMPT }) };
}

const runtime = new CopilotRuntime({ agents: agentsFor });
const handler = createCopilotRuntimeHandler({ runtime, basePath: "/api/copilotkit", mode: "single-route" });

export const POST = (req) => handler(req);
export const GET = (req) => handler(req);
export const OPTIONS = (req) => handler(req);
