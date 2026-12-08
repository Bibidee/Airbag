/**
 * Rescue state machine. Pure reducer + timestamped event log. Encodes the safety rules:
 *  - a sale and a deposit are separate user-signed steps; nothing here is atomic;
 *  - the deposit may only be offered after USDC actually arrived, and never exceeds the USDC received or the user's cap;
 *  - success is declared only when Phoenix's credited collateral rises by the deposited amount AND the position still exists;
 *  - an uncertain submission can never be resubmitted blindly.
 */
export type Step =
  | "idle" | "alerted" | "requoting" | "awaiting_sale_signature" | "sale_submitted" | "sale_pending" | "usdc_confirmed"
  | "awaiting_deposit_signature" | "deposit_submitted" | "rescued"
  | "sale_failed" | "sale_partial" | "deposit_failed" | "uncertain_sale" | "uncertain_deposit" | "liquidated" | "cancelled";

export type Ev =
  | { type: "AUTHORIZE"; at: number; cap: bigint }
  | { type: "ALERT"; reason: "bid" | "proximity"; at: number }
  | { type: "USER_TAP"; at: number }
  | { type: "QUOTE_READY"; at: number; expectedUsdc: bigint; quoteAgeMs: number }
  | { type: "QUOTE_STALE"; at: number }
  | { type: "SALE_REJECTED_BY_USER"; at: number }
  | { type: "SALE_SIGNED_SUBMITTED"; at: number; signature: string; lastValidBlockHeight: number }
  | { type: "SALE_STATUS"; at: number; phase: "pending" | "filled" | "partially_filled" | "unfilled_returned" | "failed" | "expired" }
  | { type: "BLOCKHEIGHT"; at: number; height: number; signatureFoundOnChain: boolean }
  | { type: "USDC_BALANCE"; at: number; received: bigint }
  | { type: "DEPOSIT_VERIFIED"; at: number }
  | { type: "DEPOSIT_REJECTED_BY_USER"; at: number }
  | { type: "DEPOSIT_VERIFICATION_FAILED"; at: number; reason: string }
  | { type: "DEPOSIT_SIGNED_SUBMITTED"; at: number; signature: string; lastValidBlockHeight: number }
  | { type: "DEPOSIT_TX_ERROR"; at: number; definitive: boolean }
  | { type: "COLLATERAL"; at: number; collateral: bigint; positionExists: boolean }
  | { type: "POSITION_GONE"; at: number }
  | { type: "CANCEL"; at: number };

export interface LogEntry { at: number; step: Step; note: string }
export interface Rescue {
  step: Step; log: LogEntry[];
  userCap: bigint; // user-authorized maximum deposit
  collateralBefore: bigint;
  usdcReceived: bigint; depositAmount: bigint; collateralAfter: bigint | null;
  saleSig: string | null; saleLastValid: number | null; depSig: string | null; depLastValid: number | null;
  times: { detected?: number; userTap?: number; saleSubmitted?: number; usdcAvailable?: number; depositSubmitted?: number; credited?: number; liquidated?: number };
  canResubmitSale: boolean; canResubmitDeposit: boolean;
}
export const newRescue = (collateralBefore: bigint, userCap: bigint): Rescue => ({
  step: "idle", log: [], userCap, collateralBefore, usdcReceived: 0n, depositAmount: 0n, collateralAfter: null,
  saleSig: null, saleLastValid: null, depSig: null, depLastValid: null, times: {}, canResubmitSale: false, canResubmitDeposit: false,
});

const usd = (m: bigint) => `$${(Number(m) / 1e6).toFixed(2)}`;
const TERMINAL: Step[] = ["rescued", "liquidated", "cancelled"];
export const isDone = (s: Step) => TERMINAL.includes(s);
/** Steps from which the user could try the sale again (never from an uncertain submission without chain proof). */
export function reduce(s: Rescue, e: Ev): Rescue {
  if (isDone(s.step)) return s;
  const to = (step: Step, note: string, patch: Partial<Rescue> = {}): Rescue => ({ ...s, ...patch, step, log: [...s.log, { at: e.at, step, note }] });
  if (e.type === "POSITION_GONE") return to("liquidated", "Position no longer exists on Phoenix (liquidated or closed) before margin was credited.", { times: { ...s.times, liquidated: e.at } });
  if (e.type === "CANCEL") return to("cancelled", "Cancelled by user before any irreversible step.");
  if (e.type === "AUTHORIZE") {
    // The user's maximum deposit can only be set before any money moves.
    if (s.step !== "idle" && s.step !== "alerted") return s;
    return { ...s, userCap: e.cap };
  }
  switch (s.step) {
    case "idle":
      if (e.type === "ALERT") return to("alerted", `Alert (${e.reason}).`, { times: { ...s.times, detected: e.at } });
      break;
    case "alerted":
      if (e.type === "USER_TAP") return to("requoting", "User tapped Deploy; requoting from fresh data.", { times: { ...s.times, userTap: e.at } });
      break;
    case "requoting":
      if (e.type === "QUOTE_READY") return to("awaiting_sale_signature", `Fresh sale quote (age ${e.quoteAgeMs} ms), expecting about ${usd(e.expectedUsdc)} USDC.`);
      if (e.type === "QUOTE_STALE") return to("requoting", "Quote too old; requesting a fresh one. Nothing is signed on stale data.");
      break;
    case "awaiting_sale_signature":
      if (e.type === "SALE_REJECTED_BY_USER") return to("alerted", "Sale signature rejected. Nothing was submitted.");
      if (e.type === "SALE_SIGNED_SUBMITTED") return to("sale_submitted", `Sale submitted (${e.signature.slice(0, 8)}…).`, { saleSig: e.signature, saleLastValid: e.lastValidBlockHeight, times: { ...s.times, saleSubmitted: e.at }, canResubmitSale: false });
      break;
    case "sale_submitted":
    case "sale_pending":
      if (e.type === "SALE_STATUS") {
        if (e.phase === "pending") return to("sale_pending", "Sale pending execution.");
        if (e.phase === "filled") return to("sale_pending", "Sale reports filled; waiting for USDC to be confirmed in the wallet.");
        if (e.phase === "partially_filled") return to("sale_partial", "Sale partially filled. Confirm what USDC arrived before depositing; the remainder is returned as outcome tokens.");
        if (e.phase === "unfilled_returned" || e.phase === "failed" || e.phase === "expired") return to("sale_failed", `Sale ${e.phase}. No USDC was received; you may try again.`, { canResubmitSale: true });
      }
      if (e.type === "BLOCKHEIGHT" && s.saleLastValid !== null && e.height > s.saleLastValid && !e.signatureFoundOnChain)
        return to("sale_failed", "Sale transaction expired and its signature is not on chain. Safe to try again.", { canResubmitSale: true });
      if (e.type === "BLOCKHEIGHT" && e.signatureFoundOnChain) return to("sale_pending", "Sale signature found on chain; waiting for fill.");
      if (e.type === "USDC_BALANCE" && e.received > 0n) return usdcConfirmed(s, e, to);
      break;
    case "sale_partial":
      if (e.type === "USDC_BALANCE" && e.received > 0n) return usdcConfirmed(s, e, to);
      break;
    case "usdc_confirmed":
      if (e.type === "DEPOSIT_VERIFIED") return to("awaiting_deposit_signature", `Deposit of ${usd(s.depositAmount)} built and independently verified.`);
      if (e.type === "DEPOSIT_VERIFICATION_FAILED") return to("deposit_failed", `Deposit transaction failed verification and was NOT shown for signature: ${e.reason}`, { canResubmitDeposit: true });
      break;
    case "awaiting_deposit_signature":
      if (e.type === "DEPOSIT_REJECTED_BY_USER") return to("usdc_confirmed", "Deposit signature rejected. Your USDC is safe in your wallet; deposit again when ready.");
      if (e.type === "DEPOSIT_SIGNED_SUBMITTED") return to("deposit_submitted", `Deposit submitted (${e.signature.slice(0, 8)}…).`, { depSig: e.signature, depLastValid: e.lastValidBlockHeight, times: { ...s.times, depositSubmitted: e.at }, canResubmitDeposit: false });
      break;
    case "deposit_submitted":
      if (e.type === "COLLATERAL") {
        if (!e.positionExists) return to("liquidated", "Deposit landed after the position was already gone.", { times: { ...s.times, liquidated: e.at } });
        if (e.collateral - s.collateralBefore >= s.depositAmount) return to("rescued", `Phoenix credited ${usd(e.collateral - s.collateralBefore)}; position still open.`, { collateralAfter: e.collateral, times: { ...s.times, credited: e.at } });
        return s; // not yet credited: keep waiting, do not guess
      }
      if (e.type === "DEPOSIT_TX_ERROR") return e.definitive ? to("deposit_failed", "Deposit transaction failed on chain. Your USDC remains in your wallet.", { canResubmitDeposit: true }) : to("uncertain_deposit", "Deposit status uncertain. Check on-chain before any retry; a blind retry could deposit twice.");
      if (e.type === "BLOCKHEIGHT" && s.depLastValid !== null && e.height > s.depLastValid) {
        return e.signatureFoundOnChain ? s : to("deposit_failed", "Deposit transaction expired and is not on chain. Safe to retry.", { canResubmitDeposit: true });
      }
      break;
    case "uncertain_deposit":
      if (e.type === "BLOCKHEIGHT" && s.depLastValid !== null && e.height > s.depLastValid && !e.signatureFoundOnChain) return to("deposit_failed", "Blockhash expired and the signature is absent on chain: the deposit did not happen. Safe to retry.", { canResubmitDeposit: true });
      if (e.type === "COLLATERAL" && e.collateral - s.collateralBefore >= s.depositAmount && e.positionExists) return to("rescued", "Deposit confirmed after an uncertain period.", { collateralAfter: e.collateral, times: { ...s.times, credited: e.at } });
      break;
    case "sale_failed":
    case "deposit_failed":
      if (e.type === "USER_TAP") return to(s.step === "sale_failed" ? "requoting" : "usdc_confirmed", "Retrying from fresh data.");
      break;
  }
  return s; // events that do not apply are ignored, never coerced into a state
}

function usdcConfirmed(s: Rescue, e: Extract<Ev, { type: "USDC_BALANCE" }>, to: (st: Step, n: string, p?: Partial<Rescue>) => Rescue): Rescue {
  const amount = e.received < s.userCap ? e.received : s.userCap; // never deposit more than received or authorized
  return to("usdc_confirmed", `USDC confirmed in wallet: ${usd(e.received)}. Deposit limited to ${usd(amount)}.`, { usdcReceived: e.received, depositAmount: amount, times: { ...s.times, usdcAvailable: e.at } });
}

/** Seconds between two recorded moments, or null when either is missing. */
export const secondsBetween = (a?: number, b?: number): number | null => (a === undefined || b === undefined ? null : Math.round((b - a) / 100) / 10);
export function timeline(s: Rescue) {
  const t = s.times;
  return [
    { label: "Detected → your tap", seconds: secondsBetween(t.detected, t.userTap) },
    { label: "Tap → sale submitted", seconds: secondsBetween(t.userTap, t.saleSubmitted) },
    { label: "Sale submitted → USDC in wallet", seconds: secondsBetween(t.saleSubmitted, t.usdcAvailable) },
    { label: "USDC → deposit submitted", seconds: secondsBetween(t.usdcAvailable, t.depositSubmitted) },
    { label: "Deposit submitted → margin credited", seconds: secondsBetween(t.depositSubmitted, t.credited) },
    { label: "Total: alert → margin credited", seconds: secondsBetween(t.detected, t.credited) },
  ];
}
