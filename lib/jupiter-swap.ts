/**
 * JupUSD → USDC conversion via Jupiter's Swap API (https://api.jup.ag/swap/v1). Used only when a Jupiter prediction
 * sale pays proceeds in JupUSD and the Phoenix deposit needs USDC. Builds an UNSIGNED transaction for the user to sign.
 */
import { z } from "zod";
import { USDC_MINT_JUP } from "./jupiter";
import { JUPUSD_MINT } from "./jupiter-guard";

export const SWAP_BASE = process.env.JUPITER_SWAP_API_BASE ?? "https://api.jup.ag/swap/v1";
const headers = (): Record<string, string> => ({ accept: "application/json", "content-type": "application/json", ...(process.env.JUPITER_API_KEY ? { "x-api-key": process.env.JUPITER_API_KEY } : {}) });
export const MAX_SLIPPAGE_BPS = 50;

const Quote = z.object({ inputMint: z.string(), outputMint: z.string(), inAmount: z.string(), outAmount: z.string(), otherAmountThreshold: z.string(), slippageBps: z.number(), priceImpactPct: z.string().optional() }).passthrough();
export type SwapQuote = z.infer<typeof Quote>;
export class SwapError extends Error { constructor(m: string, public status?: number) { super(m); } }

async function jf(path: string, init?: RequestInit) {
  const r = await fetch(`${SWAP_BASE}${path}`, { ...init, headers: headers(), signal: AbortSignal.timeout(10_000) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new SwapError(j?.error ?? j?.message ?? `Jupiter swap HTTP ${r.status}`, r.status);
  return j;
}
/** Exact-in quote JupUSD → USDC. The route must be validated against the request, never trusted blindly. */
export async function quoteJupusdToUsdc(amountMicro: bigint, slippageBps = 30): Promise<SwapQuote> {
  if (amountMicro <= 0n) throw new SwapError("Nothing to convert.", 422);
  if (slippageBps < 1 || slippageBps > MAX_SLIPPAGE_BPS) throw new SwapError("Slippage outside the allowed range.", 422);
  const q = Quote.parse(await jf(`/quote?inputMint=${JUPUSD_MINT}&outputMint=${USDC_MINT_JUP}&amount=${amountMicro}&slippageBps=${slippageBps}&swapMode=ExactIn`));
  if (q.inputMint !== JUPUSD_MINT || q.outputMint !== USDC_MINT_JUP || q.inAmount !== amountMicro.toString()) throw new SwapError("Jupiter's quote does not match the request.", 502);
  if (BigInt(q.otherAmountThreshold) <= 0n) throw new SwapError("Jupiter's quote has no minimum output.", 502);
  return q;
}
export async function buildSwap(quote: SwapQuote, owner: string): Promise<string> {
  const j = await jf("/swap", { method: "POST", body: JSON.stringify({ quoteResponse: quote, userPublicKey: owner, dynamicComputeUnitLimit: true, wrapAndUnwrapSol: false }) });
  if (typeof j?.swapTransaction !== "string" || j.swapTransaction.length < 40) throw new SwapError("Jupiter returned no swap transaction.", 502);
  return j.swapTransaction;
}
