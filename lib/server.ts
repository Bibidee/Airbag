import "server-only";
export const heliusUrl = () => (process.env.HELIUS_API_KEY ? `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}` : null);
/** Minimal per-IP token bucket for API routes (per instance). Protects upstream budgets and the RPC key from abuse. */
const buckets = new Map<string, { t: number; n: number }>();
export function limit(ip: string, perMinute: number): boolean {
  const now = Date.now(), b = buckets.get(ip);
  if (!b || now - b.t > 60_000) { buckets.set(ip, { t: now, n: 1 }); if (buckets.size > 5000) buckets.clear(); return true; }
  b.n++; return b.n <= perMinute;
}
export const ipOf = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
export const isPubkey = (s: unknown): s is string => typeof s === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
