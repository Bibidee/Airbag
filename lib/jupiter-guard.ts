import { guardBase64TransactionResolved, type DecodedTx } from "./tx-guard";
import { fetchLookupTable } from "./lookup";
import { simulateUserEffect } from "./simulate";
import { USDC_MINT_JUP } from "./jupiter";

/**
 * Observed in a real POST /orders response built from Vercel fra1 on 2026-12-08 (NOT copied from Jupiter's docs, which do
 * not list them). A buy transaction = ATA create (JupUSD) + Jupiter aggregator swap USDC→JupUSD + Jupiter prediction
 * program order, co-signed by a read-only keeper authority. The owner can override the lists with env vars after checking them.
 */
export const JUP_AGGREGATOR = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
export const JUP_PREDICTION = "3ZZuTbwC6aJbvteyVxXUS7gtFYdf7AuXeitx6VyvjvUp";
export const JUP_KEEPER = "AJooF3xRkSx1PUC5Y9dNZHy9LMHcx5xKhPxj4iW4jepf";
export const JUPUSD_MINT = "JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD";
const list = (env: string | undefined, dflt: string[]) => (env ? env.split(",").map((s) => s.trim()).filter(Boolean) : dflt);

export const jupPolicy = (user: string) => ({
  user, providerPrograms: list(process.env.JUPITER_PROGRAM_IDS, [JUP_AGGREGATOR, JUP_PREDICTION]), extraSigners: list(process.env.JUPITER_COSIGNERS, [JUP_KEEPER]),
  allowedMints: [USDC_MINT_JUP, JUPUSD_MINT], maxLamportsFromUser: 25_000_000n,
});

const MAX_LAMPORT_DRAIN = 25_000_000n; // 0.025 SOL (account rent + fees)

async function userTokenAccounts(user: string) {
  // The simulation reads the user's token accounts for USDC and JupUSD (whichever exist).
  const { tokenAccountsByMint } = await import("./simulate-accounts");
  return tokenAccountsByMint(user, [USDC_MINT_JUP, JUPUSD_MINT]);
}

/** Buy: structural guard + simulation proving the user's USDC drops by at most `usdcMicro` and SOL by at most 0.025. */
export async function guardJupiterBuy(b64: string, user: string, usdcMicro: bigint): Promise<DecodedTx> {
  const d = await guardBase64TransactionResolved(b64, jupPolicy(user), fetchLookupTable);
  const eff = await simulateUserEffect(b64, user, await userTokenAccounts(user));
  const usdc = eff.tokenDelta[USDC_MINT_JUP] ?? 0n;
  if (-usdc > usdcMicro) throw new Error(`Transaction guard: simulation shows the transaction would take ${-usdc} micro-USDC, above the ${usdcMicro} authorized`);
  if (usdc >= 0n) throw new Error("Transaction guard: simulation shows no USDC being spent for a buy; refusing an unexpected transaction");
  if (-eff.lamportsDelta > MAX_LAMPORT_DRAIN) throw new Error("Transaction guard: simulation shows more SOL leaving the wallet than allowed");
  return d;
}

/** Sell: structural guard + simulation proving the user's USDC/JupUSD never decreases and SOL drops by at most 0.025. */
export async function guardJupiterSell(b64: string, user: string): Promise<{ tx: DecodedTx; usdcDelta: bigint; jupusdDelta: bigint }> {
  const d = await guardBase64TransactionResolved(b64, jupPolicy(user), fetchLookupTable);
  const eff = await simulateUserEffect(b64, user, await userTokenAccounts(user));
  const usdc = eff.tokenDelta[USDC_MINT_JUP] ?? 0n, jusd = eff.tokenDelta[JUPUSD_MINT] ?? 0n;
  if (usdc < 0n || jusd < 0n) throw new Error("Transaction guard: simulation shows the sale would take stablecoins from the wallet");
  if (usdc + jusd <= 0n) throw new Error("Transaction guard: simulation shows no stablecoin proceeds for a sale");
  if (-eff.lamportsDelta > MAX_LAMPORT_DRAIN) throw new Error("Transaction guard: simulation shows more SOL leaving the wallet than allowed");
  return { tx: d, usdcDelta: usdc, jupusdDelta: jusd };
}

/** Swap JupUSD→USDC: structural guard + simulation proving JupUSD out ≤ `maxInMicro`, USDC in ≥ `minOutMicro`, SOL drain bounded. */
export async function guardJupiterSwap(b64: string, user: string, maxInMicro: bigint, minOutMicro: bigint): Promise<DecodedTx> {
  const d = await guardBase64TransactionResolved(b64, { ...jupPolicy(user), providerPrograms: list(process.env.JUPITER_PROGRAM_IDS, [JUP_AGGREGATOR, JUP_PREDICTION]), extraSigners: [] }, fetchLookupTable);
  const eff = await simulateUserEffect(b64, user, await userTokenAccounts(user));
  const usdc = eff.tokenDelta[USDC_MINT_JUP] ?? 0n, jusd = eff.tokenDelta[JUPUSD_MINT] ?? 0n;
  if (-jusd > maxInMicro) throw new Error(`Transaction guard: simulation shows ${-jusd} micro-JupUSD leaving, above the ${maxInMicro} authorized`);
  if (usdc < minOutMicro) throw new Error(`Transaction guard: simulation shows ${usdc} micro-USDC arriving, below the ${minOutMicro} minimum`);
  if (-eff.lamportsDelta > MAX_LAMPORT_DRAIN) throw new Error("Transaction guard: simulation shows more SOL leaving the wallet than allowed");
  return d;
}
