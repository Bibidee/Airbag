import { NextResponse } from "next/server";
import { heliusUrl, ipOf, limit } from "@/lib/server";

/**
 * Allowlisted JSON-RPC proxy so the Helius key never reaches the browser. Only the read/simulate/send methods
 * Wicklift needs are forwarded; it holds no keys and signs nothing (noncustodial).
 */
const ALLOWED = new Set(["getLatestBlockhash", "getBlockHeight", "getSignatureStatuses", "getTokenAccountsByOwner", "getTokenAccountBalance", "getBalance", "getAccountInfo", "simulateTransaction", "sendTransaction", "getTransaction", "getSlot", "isBlockhashValid", "getMultipleAccounts"]);
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!limit(ipOf(req), 240)) return NextResponse.json({ error: "rate limited" }, { status: 429, headers: { "retry-after": "10" } });
  const url = heliusUrl();
  if (!url) return NextResponse.json({ error: "RPC is not configured on this deployment" }, { status: 503 });
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }
  const calls = Array.isArray(body) ? body : [body];
  if (calls.length === 0 || calls.length > 10) return NextResponse.json({ error: "1-10 calls per request" }, { status: 400 });
  for (const c of calls) if (!c || typeof c.method !== "string" || !ALLOWED.has(c.method)) return NextResponse.json({ error: `method not allowed: ${String(c?.method)}` }, { status: 403 });
  const up = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  const text = await up.text();
  return new NextResponse(text, { status: up.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
