/** DEMO fixtures and the simulated market model. Nothing here touches a network, wallet or real funds. */
import { liqPriceLong, type Perp } from "./liq";
import { microFromNumber } from "./money";
import type { StrikeQuote } from "./wicklift";

export const DEMO_PERP: Perp = { sizeSol: 10, entry: 82, collateral: 180 };
export const DEMO_START_MARK = 80;
export const DEMO_LIQ = liqPriceLong(DEMO_PERP);

const lvl = (p: number, q: number) => ({ priceMicro: microFromNumber(p), qty: BigInt(q) });
/** Illustrative strikes/books (not real quotes). Ask = what you pay; bid = what you can sell for. */
export function demoStrikes(now: number): StrikeQuote[] {
  const mk = (strikeUsd: number, ask: number, bid: number, depth: number): StrikeQuote => ({
    ticker: `DEMO-SOL-LOW-${strikeUsd}`, strikeUsd, status: "open", quotedAtMs: now, executable: true,
    yesAsk: [lvl(ask, Math.floor(depth * 0.4)), lvl(ask + 0.02, Math.floor(depth * 0.6))],
    yesBid: [lvl(bid, Math.floor(depth * 0.5)), lvl(Math.max(0.01, bid - 0.03), Math.floor(depth * 0.5))],
  });
  return [mk(70, 0.34, 0.31, 600), mk(65, 0.19, 0.17, 800), mk(60, 0.11, 0.09, 900), mk(55, 0.06, 0.04, 900), mk(50, 0.03, 0.02, 900)];
}

/** Modelled YES bid as SOL approaches a strike. DEMO ONLY: a smooth stand-in, not real market behaviour. */
export function demoBid(mark: number, strike: number): number {
  const d = (mark - strike) / strike;
  if (d <= 0) return 0.97;
  return Math.min(0.97, Math.max(0.03, 1 - 12 * d));
}
export const ALERT_BID = 0.85, ALERT_PROXIMITY = 0.02;
export function alertReason(mark: number, strike: number): "bid" | "proximity" | null {
  if (demoBid(mark, strike) >= ALERT_BID) return "bid";
  if ((mark - strike) / strike <= ALERT_PROXIMITY) return "proximity";
  return null;
}

export type Scenario = "clean" | "partial_fill" | "sale_fails" | "deposit_uncertain" | "too_late";
export const SCENARIOS: { id: Scenario; name: string; blurb: string }[] = [
  { id: "clean", name: "Clean rescue", blurb: "Sale fills, USDC arrives, deposit is credited in time." },
  { id: "partial_fill", name: "Partial fill", blurb: "Only part of the contracts sell. Deposit is limited to the USDC that actually arrived." },
  { id: "sale_fails", name: "Sale fails", blurb: "The sale order expires unfilled. No USDC; you can retry." },
  { id: "deposit_uncertain", name: "Uncertain deposit", blurb: "Deposit status is unclear: Wicklift refuses a blind retry until the chain settles it." },
  { id: "too_late", name: "Too late", blurb: "SOL keeps falling during the steps; the position is liquidated before margin is credited." },
];
