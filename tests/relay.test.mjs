// node tests/relay.test.mjs (needs STORE_RELAY_URL / _ANON / _SECRET in env)
// Forces the direct Walmart fetch to look blocked and checks the relay fallback kicks in.
const realFetch = globalThis.fetch;
let directCalls = 0;
globalThis.fetch = async (url, opts) => {
  if (String(url).startsWith("https://www.walmart.com/")) { directCalls++; return new Response("<html><title>Walmart.com</title><div id=\"px-captcha\"></div></html>", { status: 200 }); }
  return realFetch(url, opts);
};
const { http } = await import("../netlify/functions/search.mjs");
const { searchStore } = await import("../web/shared/stores.js");
// The server normally uses the signed Walmart I/O API; this test covers the page-scrape path
// (used when no API key is set), so switch the API off for it.
const apiWas = http.walmartApi; http.walmartApi = false;
const rows = await searchStore("walmart", "eggs", http);
http.walmartApi = apiWas;
const ok1 = directCalls === 1 && rows.length > 0;
console.log(ok1 ? "PASS" : "FAIL", "blocked direct -> relay gave", rows.length, "Walmart rows; first:", rows[0]?.name?.slice(0, 50), rows[0]?.price);
const other = await http("https://www.walmart.com/ip/123", {});
const ok2 = other.via !== "relay";
console.log(ok2 ? "PASS" : "FAIL", "non-search Walmart URL is not relayed");
process.exit(ok1 && ok2 ? 0 : 1);
