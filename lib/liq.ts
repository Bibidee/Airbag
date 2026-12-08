/**
 * Local model of Phoenix liquidation for a single SOL long on a cross account funded with USDC only.
 * Source: docs.phoenix.trade margin-math / liquidations:
 *   effective collateral = USDC + unrealized PnL (+/- funding);  initial margin = notional / maxLeverage;
 *   maintenance margin  = initial margin * maintenanceFactor;    liquidatable when effective collateral < maintenance margin.
 * Live accounts use Phoenix's own computed liquidationPrice (via Rise SDK) as authoritative; this model drives
 * what-if quotes, the demo and the replay, and is cross-checked against the SDK margin calculator in tests.
 * Funding and the leverage-tier change for very large sizes are ignored (documented assumptions).
 */
export interface Perp {
  sizeSol: number; // > 0 long
  entry: number; // USD
  collateral: number; // USDC
}
export interface RiskParams {
  maxLeverage: number; // 25 for SOL tier 1
  maintenanceFactor: number; // 0.5
}
export const SOL_RISK: RiskParams = { maxLeverage: 25, maintenanceFactor: 0.5 };
const mmRate = (r: RiskParams) => r.maintenanceFactor / r.maxLeverage;

export function equityAt(p: Perp, price: number): number {
  return p.collateral + p.sizeSol * (price - p.entry);
}
export function maintenanceAt(p: Perp, price: number, r = SOL_RISK): number {
  return Math.abs(p.sizeSol) * price * mmRate(r);
}
/** Price at which a long becomes liquidatable. Returns 0 if it can never be liquidated (collateral covers the full notional). */
export function liqPriceLong(p: Perp, r = SOL_RISK): number {
  const k = mmRate(r);
  const px = (p.sizeSol * p.entry - p.collateral) / (p.sizeSol * (1 - k));
  return Math.max(0, px);
}
/** Extra USDC collateral needed so liquidation price moves down to `target`. 0 if already at/below. */
export function collateralForLiq(p: Perp, target: number, r = SOL_RISK): number {
  const k = mmRate(r);
  const needed = p.sizeSol * p.entry - target * p.sizeSol * (1 - k);
  return Math.max(0, needed - p.collateral);
}
export function leverageAt(p: Perp): number {
  return (p.sizeSol * p.entry) / p.collateral;
}
/** Position size that would give liquidation price `target` with unchanged collateral (the "smaller position" alternative). */
export function sizeForLiq(p: Perp, target: number, r = SOL_RISK): number {
  const k = mmRate(r);
  // target*(1-k)*Q = Q*E - C  =>  Q = C / (E - target*(1-k))
  const d = p.entry - target * (1 - k);
  return d <= 0 ? p.sizeSol : Math.min(p.sizeSol, p.collateral / d);
}
