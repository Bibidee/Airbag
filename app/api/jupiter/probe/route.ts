import { NextResponse } from "next/server";
import { listSolDipMarkets, buildBuy, tradingActive, JupError } from "@/lib/jupiter";
import { decodeUnsignedTxResolved } from "@/lib/tx-guard";
import { fetchLookupTable } from "@/lib/lookup";
export const dynamic = "force-dynamic";
// TEMPORARY diagnostic: builds (never signs) one $5 buy for a PUBLIC address to learn the transaction shape from fra1.
export async function GET(req: Request) {
  const owner = new URL(req.url).searchParams.get("owner") ?? "77ve7F8QfvRh6ZHYmwY17fCmQJzQLZZeVxPS5QzVod14";
  const out: any = { region: process.env.VERCEL_REGION ?? null, keyed: !!process.env.JUPITER_API_KEY };
  try { out.tradingActive = await tradingActive(); const { markets } = await listSolDipMarkets(); out.markets = markets.map((m) => ({ id: m.marketId, ev: m.eventId, strike: m.strikeUsd, buy: String(m.buyYesMicro), sell: String(m.sellYesMicro) })); } catch (e) { out.listError = (e as Error).message; }
  try {
    const b = await buildBuy({ owner, marketId: out.markets?.[0]?.id ?? "POLY-2467467", usdcMicro: 5_000_000n });
    const d = await decodeUnsignedTxResolved(b.transaction, fetchLookupTable);
    out.build = { requiredSigners: b.requiredSigners, executionKeys: b.execution && typeof b.execution === "object" ? Object.keys(b.execution as object) : null, executionModel: (b as any).executionModel, settlement: (b as any).settlement, orderKeys: b.order && typeof b.order === "object" ? Object.keys(b.order as object) : null, txMeta: b.txMeta, feePayer: d.feePayer, numSigners: d.numSigners, ixs: d.ixs.map((i) => ({ program: i.programAddress, nAccounts: i.accounts.length, signers: i.accounts.filter((a) => a.signer).map((a) => a.address), dataLen: i.data.length, accounts: i.accounts.map((a) => a.address.slice(0, 6) + (a.writable ? "w" : "r") + (a.signer ? "s" : "")), full: i.programAddress.startsWith("ATok") || i.programAddress.startsWith("3ZZ") ? i.accounts.map((a) => a.address) : undefined })) };
    out.orderSample = b.order;
  } catch (e) { out.buildError = { message: (e as Error).message, code: (e as JupError).code, status: (e as JupError).status }; }
  return NextResponse.json(out);
}
