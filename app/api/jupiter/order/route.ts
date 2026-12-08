import { NextResponse } from "next/server";
import { buildBuy, buildSell, getPosition, JupError, listSolDipMarkets, validateBuy, MIN_ORDER_USDC_MICRO } from "@/lib/jupiter";
import { guardJupiterBuy, guardJupiterSell } from "@/lib/jupiter-guard";
import { issueTicket } from "@/lib/ticket";
import { ipOf, isPubkey, limit } from "@/lib/server";
import { jupiterEligibility, regionMessage } from "@/lib/region";
export const dynamic = "force-dynamic";

const CAP = BigInt(process.env.JUPITER_ORDER_CAP_USDC_MICRO ?? "100000000"); // $100 per order unless the owner raises it
const bad = (m: string, s = 400, extra: object = {}) => NextResponse.json({ error: m, ...extra }, { status: s });

/**
 * Builds an UNSIGNED Jupiter prediction transaction for the user to sign in their own wallet. Nothing is signed or
 * submitted here. Every response is validated and the transaction is decoded (lookup tables resolved) and simulated first.
 *  body: { kind: "buy", owner, marketId, usdcMicro } | { kind: "sell", owner, positionPubkey }
 */
export async function POST(req: Request) {
  if (!limit(ipOf(req), 10)) return bad("rate_limited", 429);
  const el = jupiterEligibility(req.headers); if (!el.ok) return bad("unsupported_region", 451, { detail: regionMessage(el), country: el.country });
  let b: any; try { b = await req.json(); } catch { return bad("bad_request"); }
  if (!isPubkey(b?.owner)) return bad("bad_request");
  try {
    const { markets } = await listSolDipMarkets();
    if (b.kind === "buy") {
      if (typeof b.marketId !== "string" || !/^POLY-\d{1,12}$/.test(b.marketId) || !/^\d{1,12}$/.test(String(b.usdcMicro))) return bad("bad_request");
      const usdc = BigInt(b.usdcMicro); validateBuy({ owner: b.owner, marketId: b.marketId, usdcMicro: usdc }, markets, CAP);
      const built = await buildBuy({ owner: b.owner, marketId: b.marketId, usdcMicro: usdc });
      const o: any = built.order ?? {};
      if (o.userPubkey !== b.owner || o.marketId !== b.marketId || o.isBuy !== true || o.isYes !== true) return bad("provider_mismatch", 502, { detail: "The order in Jupiter's response does not match the request." });
      if (BigInt(o.orderCostUsd ?? "0") > usdc) return bad("provider_mismatch", 502, { detail: "Jupiter's order cost exceeds the authorized amount." });
      if (!(built.requiredSigners ?? []).every((s) => s === b.owner)) return bad("provider_mismatch", 502, { detail: "Jupiter requires an unexpected signer." });
      const dtx = await guardJupiterBuy(built.transaction, b.owner, usdc);
      const tk = issueTicket({ owner: b.owner, op: "jupiter_buy", ref: b.marketId, amountMicro: usdc, tx: dtx });
      return NextResponse.json({ ticket: tk.ticket, ticketExpiresAt: tk.exp, transaction: built.transaction, execution: built.execution, order: summary(o), checks: ["allow-listed SOL dip market", "order fields match the request", "transaction decoded with lookup tables resolved", "known programs only", "simulation: USDC spent ≤ authorized amount"], minOrderUsd: Number(MIN_ORDER_USDC_MICRO) / 1e6 }, { headers: { "cache-control": "no-store" } });
    }
    if (b.kind === "sell") {
      if (!isPubkey(b.positionPubkey)) return bad("bad_request");
      const pos = (await getPosition(b.positionPubkey)); const p = pos?.data ?? pos;
      if (p?.owner !== b.owner) return bad("not_your_position", 403);
      if (!markets.some((m) => m.marketId === p?.marketId)) return bad("market_not_allowed", 422);
      const built = await buildSell(b.positionPubkey, b.owner); const o: any = built.order ?? {};
      if (o.userPubkey !== b.owner || o.isBuy !== false) return bad("provider_mismatch", 502, { detail: "The sell order in Jupiter's response does not match the request." });
      if (!(built.requiredSigners ?? []).every((s) => s === b.owner)) return bad("provider_mismatch", 502, { detail: "Jupiter requires an unexpected signer." });
      const g = await guardJupiterSell(built.transaction, b.owner);
      const tk = issueTicket({ owner: b.owner, op: "jupiter_sell", ref: b.positionPubkey, amountMicro: 0n, tx: g.tx });
      return NextResponse.json({ ticket: tk.ticket, ticketExpiresAt: tk.exp, transaction: built.transaction, execution: built.execution, order: summary(o), simulatedProceedsMicro: { usdc: g.usdcDelta.toString(), jupusd: g.jupusdDelta.toString() }, note: "Proceeds are an estimate from simulation. Wicklift deposits only the USDC that is actually observed afterwards." }, { headers: { "cache-control": "no-store" } });
    }
    return bad("bad_request");
  } catch (e) {
    const j = e as JupError; const code = j.code ?? "failed";
    const status = j.status && j.status >= 400 && j.status < 500 ? j.status : /guard|simulation/i.test(j.message) ? 422 : 502;
    return bad(code, status, { detail: j.message });
  }
}
const summary = (o: any) => ({ orderPubkey: o.orderPubkey, positionPubkey: o.positionPubkey, marketId: o.marketId, isBuy: o.isBuy, contractsDecimal: o.contractsDecimal, orderCostUsd: o.orderCostUsd, maxBuyPriceUsd: o.maxBuyPriceUsd, minSellPriceUsd: o.minSellPriceUsd, estimatedTotalFeeUsd: o.estimatedTotalFeeUsd, payoutUsd: o.payoutUsd, slippageBps: o.slippageBps });
