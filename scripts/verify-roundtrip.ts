/**
 * Verifies a REAL mainnet round trip after the owner has done it with their own wallet. Reads chain data only; signs and sends nothing.
 * Writes docs/evidence/mainnet-roundtrip.json ONLY if every supplied transaction is confirmed and successful. Signatures are never
 * printed or written unless they are confirmed on-chain.
 *
 *   NODE_OPTIONS=--conditions=react-server HELIUS_API_KEY=... npx tsx scripts/verify-roundtrip.ts \
 *     --owner <wallet> --buy <sig> --order <sale order pubkey> [--sale <sig>] [--swap <sig>] --deposit <sig> \
 *     --collateral-before <usd> [--base https://the-wicklift.vercel.app]
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { txEffect, orderProceeds } from "../lib/proceeds-server";
import { USDC_MINT } from "../lib/phoenix";
import { JUPUSD_MINT } from "../lib/jupiter-guard";

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const need = (k: string) => { const v = arg(k); if (!v) { console.error(`missing --${k}`); process.exit(2); } return v!; };
const owner = need("owner"), order = need("order"), dep = need("deposit"), before = Number(need("collateral-before"));
const base = arg("base") ?? "https://the-wicklift.vercel.app";
const steps: [string, string | undefined][] = [["buy", arg("buy")], ["sale", arg("sale")], ["swap", arg("swap")], ["deposit", dep]];
const problems: string[] = []; const out: any = { label: "MAINNET · owner-authorized round trip · verified from chain data by scripts/verify-roundtrip.ts", owner, verifiedAt: new Date().toISOString(), transactions: {} };

(async () => {
  for (const [name, sig] of steps) {
    if (!sig) continue;
    const e = await txEffect(sig, owner);
    if (!e) { problems.push(`${name}: not confirmed on chain`); continue; }
    if (!e.ok) { problems.push(`${name}: confirmed but FAILED`); continue; }
    out.transactions[name] = { signature: sig, slot: e.slot, explorer: `https://solscan.io/tx/${sig}`, usdcDeltaMicro: e.tokenDeltaMicro[USDC_MINT] ?? "0", jupusdDeltaMicro: e.tokenDeltaMicro[JUPUSD_MINT] ?? "0", lamportsDelta: e.lamportsDelta };
  }
  const p = await orderProceeds(owner, order); out.saleOrderProceeds = { order, usdcMicro: p.usdcMicro, jupusdMicro: p.jupusdMicro, confirmedTxs: p.sigs.length, failedTxs: p.failedSigs.length };
  if (BigInt(p.usdcMicro) + BigInt(p.jupusdMicro) <= 0n) problems.push("no confirmed proceeds on the sale order");
  const dUsdc = BigInt(out.transactions.deposit?.usdcDeltaMicro ?? "0");
  if (dUsdc >= 0n) problems.push("deposit transaction did not reduce wallet USDC");
  const attributable = BigInt(p.usdcMicro) + BigInt(out.transactions.swap?.usdcDeltaMicro ?? "0");
  if (-dUsdc > attributable) problems.push(`deposit (${-dUsdc}) exceeds proceeds attributable to the sale (${attributable})`);
  const t: any = await (await fetch(`${base}/api/phoenix/trader?authority=${owner}`)).json();
  const pos = t?.result?.position; if (!pos) problems.push("Phoenix position not readable or no longer open");
  else { out.phoenix = { collateralBeforeUsd: before, collateralAfterUsd: pos.collateralUsdc, liqPriceUsd: pos.liqPrice, liqSource: pos.liqSource, positionOpen: true }; if (!(pos.collateralUsdc >= before + Number(-dUsdc) / 1e6 - 0.01)) problems.push("Phoenix collateral did not rise by the deposited amount"); }
  if (problems.length) { console.error("NOT VERIFIED:\n - " + problems.join("\n - ")); process.exit(1); }
  mkdirSync("docs/evidence", { recursive: true }); writeFileSync("docs/evidence/mainnet-roundtrip.json", JSON.stringify(out, null, 2));
  console.log("verified; wrote docs/evidence/mainnet-roundtrip.json");
})().catch((e) => { console.error("error:", e.message); process.exit(1); });
