// "Connect OpenRouter": OpenRouter's OAuth PKCE flow. The shopper signs in on openrouter.ai,
// approves CheapCart, and gets a key on THEIR account. The key stays in this browser.
// Docs: https://openrouter.ai/docs/guides/overview/auth/oauth
const KEY = "cheapcart.openrouter";
const VERIFIER = "cheapcart.or_verifier";

export const getKey = () => localStorage.getItem(KEY) || "";
export const clearKey = () => localStorage.removeItem(KEY);
export const setKey = (k: string) => localStorage.setItem(KEY, k.trim());

const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function startConnect() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)).buffer);
  sessionStorage.setItem(VERIFIER, verifier);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const cb = `${location.origin}/chat/`;
  // Prefill a $1 credit limit and 90-day expiry (the user can change both). CheapCart only
  // calls free models, so normal use spends $0; the limit caps any surprise.
  location.href = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(cb)}&code_challenge=${challenge}&code_challenge_method=S256&limit=1&expiration=90-days`;
}

// Called on page load: finish the sign-in if OpenRouter sent us back with ?code=
export async function finishConnect(): Promise<string | null> {
  const p = new URLSearchParams(location.search);
  const code = p.get("code");
  if (!code) return null;
  history.replaceState(null, "", location.pathname);
  const verifier = sessionStorage.getItem(VERIFIER);
  if (!verifier) throw new Error("Sign-in started in another tab. Tap Connect again.");
  const r = await fetch("https://openrouter.ai/api/v1/auth/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
  });
  if (!r.ok) throw new Error(`OpenRouter said ${r.status}. Tap Connect again.`);
  const { key } = await r.json();
  sessionStorage.removeItem(VERIFIER);
  setKey(key);
  return key;
}
