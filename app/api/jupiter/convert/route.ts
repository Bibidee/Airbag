import { NextResponse } from "next/server";
import { buildSwap, quoteJupusdToUsdc, SwapError } from "@/lib/jupiter-swap";
import { guardJupiterSwap } from "@/lib/jupiter-guard";
import { ipOf, isPubkey, limit } from "@/lib/server";
import { reconcileOrder } from "@/lib/proceeds-server";
import { bindingFrom } from "@/lib/binding";
export const dynamic = "force-dynamic";

const CAP = BigInt(process.env.JUPITER_ORDER_CAP_USDC_MICRO ?? "100000000");
const bad = (m: string, s = 400, extra: object = {}) => NextResponse.json({ error: m, ...extra }, { status: s });

/** Builds an UNSIGNED JupUSD→USDC swap for the user to sign. body: { owner, jupusdMicro, orderPubkey }. The amount may not exceed the JupUSD that confirmed transactions on that sale order delivered. Nothing is signed or sent here. */
export async function POST(req: Request) {
  if (!limit(ipOf(req), 10)) return bad("rate_limited", 429);
  let b: any; try { b = await req.json(); } catch { return bad("bad_request"); }
  if (!isPubkey(b?.owner) || !isPubkey(b?.orderPubkey) || !/^\d{1,12}$/.test(String(b?.jupusdMicro))) return bad("bad_request");
  const amt = BigInt(b.jupusdMicro);
  if (amt <= 0n || amt > CAP) return bad("above_cap", 422, { detail: "Amount is zero or above the per-order cap." });
  try {
    const bd = bindingFrom(b); const rec = await reconcileOrder(b.owner, b.orderPubkey, bd.convSigs, bd.depSigs, bd.knownLinked);
    if (rec.convPending > 0) return bad("pending_swap", 409, { detail: "An earlier swap for this sale is not confirmed yet. Wait for it; do not build another." });
    const left = BigInt(rec.proceeds.jupusdMicro) - BigInt(rec.convertedJupusdMicro);
    if (amt > left) return bad("not_sale_proceeds", 422, { detail: "Only JupUSD delivered by your confirmed sale, not already converted, can be converted here." });
    const q = await quoteJupusdToUsdc(amt);
    const tx = await buildSwap(q, b.owner);
    await guardJupiterSwap(tx, b.owner, amt, BigInt(q.otherAmountThreshold));
    return NextResponse.json({ transaction: tx, quote: { inMicro: q.inAmount, expectedOutMicro: q.outAmount, minOutMicro: q.otherAmountThreshold, slippageBps: q.slippageBps, priceImpactPct: q.priceImpactPct ?? null },
      checks: ["quote matches the request", "transaction decoded with lookup tables resolved", "programs limited to Jupiter's aggregator", "fee payer is you", "simulation: JupUSD out within your amount, USDC in at least the quoted minimum"],
      note: "This is a swap you sign yourself. The simulation is an estimate from current chain state, not a fill." });
  } catch (e) {
    const m = (e as Error).message; const st = e instanceof SwapError && e.status ? e.status : /guard|simulation/i.test(m) ? 422 : 502;
    return bad("convert_failed", st, { detail: m });
  }
}
