import "server-only";
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
export const validEmail = (s: unknown): s is string => typeof s === "string" && s.length <= 254 && EMAIL.test(s.trim());
export const alertsStoreConfigured = () => !!process.env.KV_REST_API_URL && !!process.env.KV_REST_API_TOKEN;
/** Adds an email to an Upstash-compatible REST set. Returns false if the store is missing or rejects. No emails are ever sent from here. */
export async function saveAlertEmail(email: string, f: typeof fetch = fetch): Promise<boolean> {
  const url = process.env.KV_REST_API_URL, tok = process.env.KV_REST_API_TOKEN;
  if (!url || !tok) return false;
  try {
    const r = await f(`${url.replace(/\/$/, "")}/sadd/wicklift:alert-emails/${encodeURIComponent(email.trim().toLowerCase())}`, { method: "POST", headers: { authorization: `Bearer ${tok}` }, signal: AbortSignal.timeout(5000) });
    return r.ok;
  } catch { return false; }
}
