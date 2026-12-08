import { NextResponse } from "next/server";
import { lamports, tokenBalance } from "@/lib/simulate";
import { tokenAccountsByMint } from "@/lib/simulate-accounts";
import { USDC_MINT } from "@/lib/phoenix";
import { JUPUSD_MINT } from "@/lib/jupiter-guard";
import { ipOf, isPubkey, limit } from "@/lib/server";
export const dynamic = "force-dynamic";
/** Read-only: a wallet's USDC (micro) and SOL (lamports) balances, used to measure what a sale actually delivered. */
export async function GET(req: Request) {
  if (!limit(ipOf(req), 60)) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const owner = new URL(req.url).searchParams.get("owner"); if (!isPubkey(owner)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    const [usdc, jusd, sol] = await Promise.all([tokenAccountsByMint(owner!, [USDC_MINT]).then((a) => tokenBalance(a[0].account)), tokenAccountsByMint(owner!, [JUPUSD_MINT]).then((a) => tokenBalance(a[0].account)), lamports(owner!)]);
    return NextResponse.json({ usdcMicro: usdc.toString(), jupusdMicro: jusd.toString(), lamports: sol.toString(), at: Date.now() }, { headers: { "cache-control": "no-store" } });
  } catch (e) { return NextResponse.json({ error: "rpc_unavailable" }, { status: 503 }); }
}
