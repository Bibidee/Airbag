/**
 * Verifies a REAL mainnet round trip after the owner has done it with their own wallet. Reads chain data only; signs and sends nothing.
 * Requires the LINKED set: purchase tx + purchase order, sale tx + sale order, the JupUSD→USDC swap tx when the sale paid JupUSD, and the
 * Phoenix deposit tx. Validation rules live in lib/roundtrip.ts (unit-tested). docs/evidence/mainnet-roundtrip.json is written ONLY if
 * every rule passes; signatures are never printed or written otherwise.
 *
 *   NODE_OPTIONS=--conditions=react-server HELIUS_API_KEY=... npx tsx scripts/verify-roundtrip.ts \
 *     --owner <wallet> --buy <sig> --buy-order <order pubkey> --sale <sig> --sale-order <order pubkey> [--swap <sig>] --deposit <sig> \
 *     --collateral-before <usd> [--liq-before <usd>] [--base https://the-wicklift.vercel.app]
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { txEffect, orderProceeds } from "../lib/proceeds-server";
import { USDC_MINT, PROGRAMS } from "../lib/phoenix";
import { JUPUSD_MINT, JUP_PREDICTION } from "../lib/jupiter-guard";
import { JUP_BASE } from "../lib/jupiter";
import { validateRoundTrip, type RoundTripFacts, type StepFacts } from "../lib/roundtrip";

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const need = (k: string) => { const v = arg(k); if (!v) { console.error(`missing --${k}`); process.exit(2); } return v!; };
const owner = need("owner"), buyOrder = need("buy-order"), saleOrder = need("sale-order"), before = Number(need("collateral-before"));
const liqBefore = arg("liq-before") ? Number(arg("liq-before")) : undefined, base = arg("base") ?? "https://the-wicklift.vercel.app";

async function step(sig: string | undefined, name: string, problems: string[]): Promise<StepFacts | undefined> {
  if (!sig) return undefined;
  const e = await txEffect(sig, owner);
  if (!e) { problems.push(`${name}: not confirmed on chain`); return undefined; }
  return { sig, ok: e.ok, slot: e.slot, usdcMicro: BigInt(e.tokenDeltaMicro[USDC_MINT] ?? "0"), jupusdMicro: BigInt(e.tokenDeltaMicro[JUPUSD_MINT] ?? "0"), programs: e.keys };
}
async function orderStatus(order: string) {
  const r = await fetch(`${JUP_BASE}/orders/status/${order}`, { headers: process.env.JUPITER_API_KEY ? { "x-api-key": process.env.JUPITER_API_KEY } : {} });
  const j: any = await r.json().catch(() => ({})); const d = j?.data ?? j?.order ?? j;
  return { status: String(d?.status ?? "unknown"), marketId: typeof d?.marketId === "string" ? d.marketId : undefined };
}

(async () => {
  const problems: string[] = [];
  const buy = await step(arg("buy"), "buy", problems), sale = await step(arg("sale"), "sale", problems), swap = await step(arg("swap"), "swap", problems), deposit = await step(arg("deposit"), "deposit", problems);
  const bo = await orderProceeds(owner, buyOrder), so = await orderProceeds(owner, saleOrder);
  const [bs, ss] = [await orderStatus(buyOrder), await orderStatus(saleOrder)];
  const t: any = await (await fetch(`${base}/api/phoenix/trader?authority=${owner}`)).json().catch(() => ({})); const pos = t?.result?.position;
  const facts: RoundTripFacts = {
    jupPrediction: JUP_PREDICTION, phoenix: PROGRAMS.phoenix, ember: PROGRAMS.ember, buy, sale, swap, deposit,
    buyOrder: { ...bs, confirmedTxs: bo.txCount - bo.failedSigs.length, fillSlot: bo.fillSlot },
    saleOrder: { ...ss, usdcMicro: BigInt(so.usdcMicro), jupusdMicro: BigInt(so.jupusdMicro), fillSlot: so.fillSlot, failedTxs: so.failedSigs.length },
    phoenix_: { collateralBeforeUsd: before, collateralAfterUsd: pos ? pos.collateralUsdc : null, liqBeforeUsd: liqBefore, liqAfterUsd: pos ? pos.liqPrice : null, positionOpen: !!pos },
  };
  const v = validateRoundTrip(facts); problems.push(...v.problems);
  if (problems.length) { console.error("NOT VERIFIED:\n - " + [...new Set(problems)].join("\n - ")); process.exit(1); }
  const tx = (n: string, s?: StepFacts) => s && { signature: s.sig, slot: s.slot, explorer: `https://solscan.io/tx/${s.sig}`, usdcDeltaMicro: s.usdcMicro.toString(), jupusdDeltaMicro: s.jupusdMicro.toString() };
  const out = { label: "MAINNET · owner-authorized round trip · verified from chain data by scripts/verify-roundtrip.ts", owner, verifiedAt: new Date().toISOString(),
    buy: tx("buy", buy), buyOrder: { order: buyOrder, status: bs.status }, sale: tx("sale", sale), saleOrder: { order: saleOrder, status: ss.status, usdcMicro: so.usdcMicro, jupusdMicro: so.jupusdMicro },
    swap: tx("swap", swap), deposit: tx("deposit", deposit), marketLinked: v.marketLinked, phoenix: facts.phoenix_ };
  mkdirSync("docs/evidence", { recursive: true }); writeFileSync("docs/evidence/mainnet-roundtrip.json", JSON.stringify(out, null, 2));
  console.log("verified; wrote docs/evidence/mainnet-roundtrip.json" + (v.marketLinked ? "" : " (note: market ids were not both available, so the market link is unconfirmed)"));
})().catch((e) => { console.error("error:", e.message); process.exit(1); });
