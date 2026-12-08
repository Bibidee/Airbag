/**
 * Phoenix integration: trader-state parsing with strict V1 account selection, and deposit construction + verification.
 * Pure functions take plain JSON so they are testable against real captured snapshots; SDK calls are thin wrappers.
 */
import { Perp, SOL_RISK, liqPriceLong, equityAt } from "./liq";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOL_BASE_LOTS_DECIMALS = 2; // from /v1/view/exchange/market/SOL (baseLotsDecimals); overridden by live metadata

export type RejectionCode =
  | "no_account" | "no_position" | "not_sol" | "short" | "multiple_positions" | "open_orders" | "spot_collateral"
  | "isolated_only" | "ambiguous_accounts" | "bad_state";
export interface Rejection { code: RejectionCode; message: string; /** for ambiguous_accounts: the subaccount indices to choose from */ subaccounts?: number[] }

export interface PhoenixPosition {
  authority: string; traderPdaIndex: number; subaccountIndex: number; traderKey: string | null;
  sizeSol: number; entryPrice: number; markPrice: number;
  collateralMicro: bigint; // USDC deposited
  effectiveCollateralMicro: bigint; maintenanceMarginMicro: bigint;
  phoenixLiqPrice: number | null; modelLiqPrice: number; liqPrice: number; liqSource: "phoenix" | "model";
  liqDeviationPct: number | null;
  leverage: number; riskTier: string; hasConditionalOrders: boolean;
  /** Perp calibrated so the local model reproduces Phoenix's own liquidation price; used for what-if sizing. */
  perp: Perp;
  distanceToLiqPct: number;
}
export type ParseResult = { ok: true; position: PhoenixPosition; notes: string[] } | { ok: false; rejections: Rejection[] };

/**
 * JSON-safe view of a position for the API/browser. All BigInt fields become decimal strings (exact, micro-USDC)
 * and a convenience USDC number. NEVER pass a PhoenixPosition straight to JSON.stringify/NextResponse.json: BigInt throws.
 */
export interface PositionDto extends Omit<PhoenixPosition, "collateralMicro" | "effectiveCollateralMicro" | "maintenanceMarginMicro"> {
  collateralMicro: string; effectiveCollateralMicro: string; maintenanceMarginMicro: string;
  collateralUsdc: number; effectiveCollateralUsdc: number; maintenanceMarginUsdc: number;
}
export type ParseResultDto = { ok: true; position: PositionDto; notes: string[] } | { ok: false; rejections: Rejection[] };

export function toPositionDto(p: PhoenixPosition): PositionDto {
  const { collateralMicro, effectiveCollateralMicro, maintenanceMarginMicro, ...rest } = p;
  return {
    ...rest,
    collateralMicro: collateralMicro.toString(), effectiveCollateralMicro: effectiveCollateralMicro.toString(), maintenanceMarginMicro: maintenanceMarginMicro.toString(),
    collateralUsdc: Number(collateralMicro) / 1e6, effectiveCollateralUsdc: Number(effectiveCollateralMicro) / 1e6, maintenanceMarginUsdc: Number(maintenanceMarginMicro) / 1e6,
  };
}
export function toResultDto(r: ParseResult): ParseResultDto { return r.ok ? { ok: true, notes: r.notes, position: toPositionDto(r.position) } : r; }
/** The exact JSON body of GET /api/phoenix/trader (success path). Contains no BigInt by construction. */
export function buildTraderBody(state: any, px: { price: number }, sub: number | undefined, baseLotsDecimals = SOL_BASE_LOTS_DECIMALS) {
  return { result: toResultDto(parseTraderState(state, px.price, baseLotsDecimals, { subaccountIndex: sub })), price: px, fetchedAt: Date.now() };
}

const num = (x: unknown): number => Number(x);
const big = (x: unknown): bigint => { try { return BigInt(String(x ?? "0").split(".")[0]); } catch { return 0n; } };

/** @param state response of getTraderStateSnapshot: { authority, traderPdaIndex, snapshot: { subaccounts: [...] } } */
export function parseTraderState(state: any, markPrice: number, baseLotsDecimals = SOL_BASE_LOTS_DECIMALS, opts: { subaccountIndex?: number } = {}): ParseResult {
  const subs: any[] = state?.snapshot?.subaccounts ?? [];
  if (!state || !Array.isArray(subs) || subs.length === 0) return { ok: false, rejections: [{ code: "no_account", message: "No Phoenix trader account was found for this wallet." }] };
  const withPositions = subs.filter((s) => (s.positions ?? []).length > 0);
  if (withPositions.length === 0) return { ok: false, rejections: [{ code: "no_position", message: "This wallet has a Phoenix account but no open position. Wicklift protects an existing SOL long." }] };

  let candidates = withPositions;
  if (opts.subaccountIndex !== undefined) candidates = withPositions.filter((s) => s.subaccountIndex === opts.subaccountIndex);
  const solLongs = candidates.filter((s) => (s.positions ?? []).some((p: any) => p.symbol === "SOL" && big(p.basePositionLots) > 0n));
  if (solLongs.length > 1 && opts.subaccountIndex === undefined) {
    return { ok: false, rejections: [{ code: "ambiguous_accounts", message: `${solLongs.length} Phoenix subaccounts hold a SOL long (${solLongs.map((s) => s.subaccountIndex).join(", ")}). Choose one account explicitly; Wicklift never guesses where to send margin.`, subaccounts: solLongs.map((s) => s.subaccountIndex) }] };
  }
  const sub = solLongs[0] ?? candidates[0];
  if (!sub) return { ok: false, rejections: [{ code: "no_position", message: "The selected account has no open position." }] };

  const rej: Rejection[] = [];
  const positions: any[] = sub.positions ?? [];
  if (positions.length > 1) rej.push({ code: "multiple_positions", message: `Account holds ${positions.length} positions. V1 supports exactly one SOL long and nothing else.` });
  const pos = positions.find((p) => p.symbol === "SOL") ?? positions[0];
  if (pos.symbol !== "SOL") rej.push({ code: "not_sol", message: `The position is in ${pos.symbol}. V1 supports SOL only.` });
  else if (big(pos.basePositionLots) < 0n) rej.push({ code: "short", message: "The SOL position is a short. V1 supports longs only." });
  if ((sub.orders ?? []).length > 0) rej.push({ code: "open_orders", message: "The account has resting orders. Cancel them first: they change margin and liquidation." });
  const spot = (sub.spotCollaterals ?? []).some((c: any) => big(c.balance) !== 0n);
  if (spot) rej.push({ code: "spot_collateral", message: "The account holds SOL/spot collateral. V1 supports USDC collateral only (liquidation estimates differ)." });
  if (rej.length) return { ok: false, rejections: rej };

  const authority: string = state.authority, traderPdaIndex: number = state.traderPdaIndex ?? 0;
  const sizeSol = Number(big(pos.basePositionLots)) / 10 ** baseLotsDecimals;
  const entry = num(pos.entryPriceUsd);
  const m = sub.margin ?? {};
  const collateralMicro = big(sub.collateral);
  const phoenixLiq = m.positions?.SOL?.liquidationPrice?.value !== undefined ? Number(m.positions.SOL.liquidationPrice.value) / 10 ** (m.positions.SOL.liquidationPrice.decimals ?? 4) : null;
  const raw: Perp = { sizeSol, entry, collateral: Number(collateralMicro) / 1e6 };
  const modelLiq = liqPriceLong(raw);
  const liq = phoenixLiq && phoenixLiq > 0 ? phoenixLiq : modelLiq;
  // Calibrate effective collateral so the model returns Phoenix's own liquidation price at the current state.
  const k = SOL_RISK.maintenanceFactor / SOL_RISK.maxLeverage;
  const calibCollateral = sizeSol * entry - liq * sizeSol * (1 - k);
  const notes: string[] = [];
  if ((pos.conditionalStopLossTriggers ?? []).length || (pos.conditionalTakeProfitTriggers ?? []).length || (pos.stopLossTriggers ?? []).length || (pos.takeProfitTriggers ?? []).length)
    notes.push("This position has conditional (stop-loss / take-profit) orders. They are left untouched but can close the position independently of Wicklift.");
  const dev = phoenixLiq ? ((modelLiq - phoenixLiq) / phoenixLiq) * 100 : null;
  if (dev !== null && Math.abs(dev) > 2) notes.push(`Wicklift's margin model differs from Phoenix's own liquidation price by ${dev.toFixed(1)}% (funding, fees or tier effects). Phoenix's figure is used and what-ifs are calibrated to it.`);
  return {
    ok: true, notes,
    position: {
      authority, traderPdaIndex, subaccountIndex: sub.subaccountIndex, traderKey: null, sizeSol, entryPrice: entry, markPrice,
      collateralMicro, effectiveCollateralMicro: big(m.effectiveCollateral?.value), maintenanceMarginMicro: big(m.maintenanceMargin?.value),
      phoenixLiqPrice: phoenixLiq, modelLiqPrice: modelLiq, liqPrice: liq, liqSource: phoenixLiq && phoenixLiq > 0 ? "phoenix" : "model", liqDeviationPct: dev,
      leverage: (sizeSol * markPrice) / Math.max(1e-9, Number(m.effectiveCollateral?.value ?? 0) / 1e6 || raw.collateral),
      riskTier: String(m.riskTier ?? "unknown"), hasConditionalOrders: notes.some((n) => n.includes("conditional")),
      perp: { sizeSol, entry, collateral: calibCollateral },
      distanceToLiqPct: ((markPrice - liq) / markPrice) * 100,
    },
  };
}

/* ------------------------------------------------------------ deposit verification */
export const PROGRAMS = {
  ata: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  ember: "EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy",
  phoenix: "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih",
} as const;

export interface IxLike { programAddress: string; accounts?: readonly { address: string; role: number }[]; data?: Uint8Array | readonly number[] }
export interface DepositExpect { authority: string; amountMicro: bigint; traderKey: string; usdcMint?: string }
export interface Decoders { ember: (d: Uint8Array) => bigint; deposit: (d: Uint8Array) => bigint }

/**
 * Independently verifies a Phoenix USDC deposit before it is shown for signature.
 * Throws with a precise reason on ANY discrepancy. Checks: exact instruction shape and programs, decoded amounts
 * equal the authorized amount (both the Ember conversion and the Phoenix deposit), the authority is the signer,
 * the Phoenix instruction touches the trader PDA reported by Phoenix's API, and the USDC mint is the real USDC.
 */
export function verifyDepositIxs(ixs: readonly IxLike[], e: DepositExpect, dec: Decoders): void {
  const fail = (m: string): never => { throw new Error(`Deposit verification failed: ${m}`); };
  if (ixs.length !== 3) fail(`expected 3 instructions, got ${ixs.length}`);
  const [ata, ember, ph] = ixs;
  if (ata.programAddress !== PROGRAMS.ata) fail("first instruction is not the associated-token program");
  if (ember.programAddress !== PROGRAMS.ember) fail("second instruction is not the Ember program");
  if (ph.programAddress !== PROGRAMS.phoenix) fail("third instruction is not the Phoenix program");
  const bytes = (d: IxLike["data"]) => (d instanceof Uint8Array ? d : Uint8Array.from(d ?? []));
  let a1: bigint, a2: bigint;
  try { a1 = dec.ember(bytes(ember.data)); a2 = dec.deposit(bytes(ph.data)); } catch { return fail("instruction data could not be decoded as the expected Ember/Phoenix deposit"); }
  if (a1 !== e.amountMicro) fail(`Ember conversion amount ${a1} != authorized ${e.amountMicro}`);
  if (a2 !== e.amountMicro) fail(`Phoenix deposit amount ${a2} != authorized ${e.amountMicro}`);
  const signerOf = (ix: IxLike) => (ix.accounts ?? []).filter((a) => a.role >= 2).map((a) => a.address);
  for (const ix of [ember, ph]) { const s = signerOf(ix); if (s.length !== 1 || s[0] !== e.authority) fail("the only signer must be the connected wallet"); }
  if (!(ph.accounts ?? []).some((a) => a.address === e.traderKey)) fail("deposit does not target the selected Phoenix trader account");
  if (!(ember.accounts ?? []).some((a) => a.address === (e.usdcMint ?? USDC_MINT))) fail("conversion does not involve native USDC");
  const allowed = new Set<string>(Object.values(PROGRAMS));
  for (const ix of ixs) if (!allowed.has(ix.programAddress)) fail(`unexpected program ${ix.programAddress}`);
}

/** Balance reconciliation: has Phoenix credited at least `expectMicro` more than before? */
export function creditedDelta(beforeCollateral: bigint, afterCollateral: bigint): bigint { return afterCollateral - beforeCollateral; }
export function isCredited(before: bigint, after: bigint, expectMicro: bigint): boolean { return creditedDelta(before, after) >= expectMicro; }
export { equityAt };
