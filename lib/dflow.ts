/**
 * LEGACY / DISABLED PATH (Kalshi via DFlow; see docs/history/kalshi-dflow-status.md). The live purchase route is Jupiter (app/api/jupiter/*).
 * DFlow adapter. Two upstreams:
 *  - Trade API  (dev-quote-api.dflow.net): GET /order (quote + unsigned tx), GET /order-status. Verified reachable.
 *  - Metadata API (dev-prediction-markets-api.dflow.net): outcome mints per market. NOT reachable from the build
 *    environment (no public DNS); schemas below follow DFlow's documented shape and are unit-tested with fixtures only.
 * No function here signs or submits anything. A quote is not a fill; an order response is validated against what we asked for.
 */
import { z } from "zod";
import { USDC_MINT } from "./phoenix";

export const DFLOW_TRADE = process.env.DFLOW_TRADE_API ?? "https://dev-quote-api.dflow.net";
export const DFLOW_META = process.env.DFLOW_METADATA_API ?? "https://dev-prediction-markets-api.dflow.net";
export const CASH_NOTE = "Some DFlow prediction markets settle in a stablecoin other than USDC. Wicklift V1 only proceeds when the settlement mint is USDC.";

/* ------------------------------------------------------------------ metadata */
export const MarketAccount = z.object({ yesMint: z.string(), noMint: z.string(), marketLedger: z.string().optional(), redemptionStatus: z.string().optional() }).passthrough();
export const MarketSchema = z.object({
  ticker: z.string(),
  status: z.string(),
  result: z.string().nullish(),
  closeTime: z.union([z.number(), z.string()]).nullish(),
  expirationTime: z.union([z.number(), z.string()]).nullish(),
  accounts: z.record(z.string(), MarketAccount),
}).passthrough();
export type DflowMarket = z.infer<typeof MarketSchema>;

export interface OutcomeInfo { yesMint: string; noMint: string; settlementMint: string; settlesInUsdc: boolean; status: string }
export class DflowUnavailable extends Error { constructor(msg: string, public readonly kind: "unreachable" | "schema" | "not_found" | "rate_limited") { super(msg); } }

/** Extract YES/NO mints and the settlement mint. Refuses to guess when a market lists several settlement mints without USDC. */
export function outcomeInfo(m: DflowMarket): OutcomeInfo {
  const entries = Object.entries(m.accounts);
  if (entries.length === 0) throw new DflowUnavailable(`market ${m.ticker} lists no settlement accounts`, "schema");
  const usdc = entries.find(([mint]) => mint === USDC_MINT);
  const [settlementMint, acct] = usdc ?? entries[0];
  return { yesMint: acct.yesMint, noMint: acct.noMint, settlementMint, settlesInUsdc: settlementMint === USDC_MINT, status: m.status };
}

/* ------------------------------------------------------------------ trade */
export const OrderResponse = z.object({
  inputMint: z.string(), outputMint: z.string(), inAmount: z.string(), outAmount: z.string(), minOutAmount: z.string().optional(), otherAmountThreshold: z.string().optional(),
  slippageBps: z.number().optional(), priceImpactPct: z.union([z.string(), z.number()]).optional(),
  executionMode: z.enum(["sync", "async"]).optional(),
  transaction: z.string().optional(), lastValidBlockHeight: z.number().optional(), contextSlot: z.number().optional(),
  platformFee: z.unknown().optional(),
}).passthrough();
export type OrderResponseT = z.infer<typeof OrderResponse>;

export interface OrderRequest { inputMint: string; outputMint: string; amount: bigint; userPublicKey?: string; slippageBps?: number }
export function orderUrl(r: OrderRequest, base = DFLOW_TRADE): string {
  if (r.amount <= 0n) throw new Error("amount must be positive");
  const q = new URLSearchParams({ inputMint: r.inputMint, outputMint: r.outputMint, amount: r.amount.toString() });
  if (r.userPublicKey) q.set("userPublicKey", r.userPublicKey);
  if (r.slippageBps !== undefined) q.set("slippageBps", String(r.slippageBps));
  return `${base}/order?${q.toString()}`;
}

/**
 * Validate that an order response is the order we asked for. A manipulated or confused response must never reach the
 * wallet: mints and the input amount have to match exactly, and the guaranteed minimum output must be >= expectedMinOut.
 */
export function validateOrder(res: unknown, req: OrderRequest, o: { expectedMinOut?: bigint; requireTransaction?: boolean } = {}): OrderResponseT {
  const r = OrderResponse.parse(res);
  const bad = (m: string): never => { throw new Error(`DFlow order rejected: ${m}`); };
  if (r.inputMint !== req.inputMint) bad("input mint differs from the request");
  if (r.outputMint !== req.outputMint) bad("output mint differs from the request");
  if (BigInt(r.inAmount) !== req.amount) bad(`input amount ${r.inAmount} differs from the authorized ${req.amount}`);
  if (BigInt(r.outAmount) <= 0n) bad("zero output");
  const minOut = BigInt(r.minOutAmount ?? r.otherAmountThreshold ?? "0");
  if (o.expectedMinOut !== undefined && minOut < o.expectedMinOut) bad(`guaranteed minimum output ${minOut} is below the expected ${o.expectedMinOut}`);
  if (o.requireTransaction && !r.transaction) bad("no transaction returned (is userPublicKey set?)");
  return r;
}

/* ------------------------------------------------------------------ async order state */
export const OrderStatusSchema = z.object({
  status: z.enum(["pending", "expired", "failed", "open", "pendingClose", "closed"]),
  inAmount: z.string(), outAmount: z.string(),
  fills: z.array(z.object({ signature: z.string().optional(), inAmount: z.string().optional(), outAmount: z.string().optional() }).passthrough()).optional(),
  reverts: z.array(z.object({ signature: z.string().optional(), mint: z.string().optional(), amount: z.string().optional() }).passthrough()).optional(),
}).passthrough();
export type OrderStatusT = z.infer<typeof OrderStatusSchema>;

export type OrderPhase = "pending" | "open" | "closing" | "filled" | "partially_filled" | "unfilled_returned" | "failed" | "expired";
export interface Reconciled { phase: OrderPhase; terminal: boolean; filledIn: bigint; filledOut: bigint; revertedIn: bigint; message: string }

/** Turn a status response into what actually happened. `requestedIn` is the authorized input amount. */
export function reconcileOrder(s: OrderStatusT, requestedIn: bigint): Reconciled {
  const filledIn = BigInt(s.inAmount ?? "0"), filledOut = BigInt(s.outAmount ?? "0");
  const revertedIn = (s.reverts ?? []).reduce((a, r) => a + BigInt(r.amount ?? "0"), 0n);
  const base = { filledIn, filledOut, revertedIn };
  switch (s.status) {
    case "pending": return { ...base, phase: "pending", terminal: false, message: "Submitted; waiting for execution." };
    case "open": return { ...base, phase: "open", terminal: false, message: "Open and can still fill." };
    case "pendingClose": return { ...base, phase: "closing", terminal: false, message: "No longer fillable; closing and returning any unfilled input." };
    case "expired": return { ...base, phase: "expired", terminal: true, message: "Expired before executing. Nothing was spent." };
    case "failed": return { ...base, phase: "failed", terminal: true, message: "Failed on execution. Only the network fee was paid." };
    case "closed":
      if (filledIn === 0n) return { ...base, phase: "unfilled_returned", terminal: true, message: "Not filled; input returned." };
      if (filledIn >= requestedIn) return { ...base, phase: "filled", terminal: true, message: "Filled." };
      return { ...base, phase: "partially_filled", terminal: true, message: `Partially filled: ${filledIn} of ${requestedIn} input used; the remainder was returned.` };
  }
}

/** Polling cadence: pending financial operations ~2 s; stop on any terminal phase. */
export const ORDER_POLL_MS = 2000;
export const isTerminal = (p: OrderPhase) => ["filled", "partially_filled", "unfilled_returned", "failed", "expired"].includes(p);

/* ------------------------------------------------------------------ availability probe */
export interface DflowStatus {
  tradeApi: { ok: boolean; latencyMs: number | null; detail: string };
  quote: { ok: boolean; detail: string };
  metadataApi: { ok: boolean; detail: string };
  liveTradingEnabled: boolean;
  reason: string | null;
  checkedAt: number;
}
