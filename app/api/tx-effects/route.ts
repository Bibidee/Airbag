import { NextResponse } from "next/server";
import { effectsFor } from "@/lib/effects";
import { heliusUrl, ipOf, isPubkey, limit } from "@/lib/server";
export const dynamic = "force-dynamic";
const SIG = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

/** Read-only: confirmed effects of one transaction on one wallet, straight from chain data. 404 means "not confirmed yet", not "failed". */
export async function GET(req: Request) {
  if (!limit(ipOf(req), 60)) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const u = new URL(req.url), sig = u.searchParams.get("sig") ?? "", owner = u.searchParams.get("owner");
  if (!SIG.test(sig) || !isPubkey(owner)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const rpc = heliusUrl() ?? "https://api.mainnet-beta.solana.com";
  try {
    const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8000), body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [sig, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" }] }) });
    const j: any = await r.json(); const t = j.result;
    if (!t) return NextResponse.json({ confirmed: false }, { status: 404, headers: { "cache-control": "no-store" } });
    const keys: string[] = [...(t.transaction.message.accountKeys ?? []), ...(t.meta?.loadedAddresses?.writable ?? []), ...(t.meta?.loadedAddresses?.readonly ?? [])];
    return NextResponse.json({ confirmed: true, slot: t.slot, ...effectsFor(owner!, keys, t.meta) }, { headers: { "cache-control": "no-store" } });
  } catch { return NextResponse.json({ error: "rpc_unavailable" }, { status: 503 }); }
}
