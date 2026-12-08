/**
 * Fixed-point money. All USDC amounts are bigint micro-USDC (1 USDC = 1_000_000n), matching on-chain units.
 * Prices of Kalshi contracts are bigint micro-dollars per contract ($1.00 = 1_000_000n). Floats are never used for
 * amounts that reach a transaction.
 */
export const MICRO = 1_000_000n;
export type Micro = bigint;

export class MoneyError extends Error {}

/** Strict decimal parser: "12", "12.5", "0.000001". Rejects exponent, sign, >6 dp, empty. */
export function parseUsdc(s: string): Micro {
  if (typeof s !== "string" || !/^\d{1,15}(\.\d{1,6})?$/.test(s.trim())) throw new MoneyError(`invalid USDC amount: ${JSON.stringify(s)}`);
  const [w, f = ""] = s.trim().split(".");
  return BigInt(w) * MICRO + BigInt(f.padEnd(6, "0"));
}

export function formatUsdc(m: Micro, dp = 2): string {
  const neg = m < 0n;
  const a = neg ? -m : m;
  const scale = 10n ** BigInt(6 - dp);
  const rounded = (a + scale / 2n) / scale; // half-up
  const whole = rounded / 10n ** BigInt(dp);
  const frac = (rounded % 10n ** BigInt(dp)).toString().padStart(dp, "0");
  const w = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg && rounded !== 0n ? "-" : ""}$${w}${dp ? "." + frac : ""}`;
}

/** Convert a float dollar value to micro (round half away from zero). For display-derived inputs only. */
export function microFromNumber(n: number): Micro {
  if (!Number.isFinite(n)) throw new MoneyError("non-finite amount");
  return BigInt(Math.round(n * 1e6));
}
export const toNumber = (m: Micro): number => Number(m) / 1e6;

export function mulDivFloor(a: bigint, b: bigint, d: bigint): bigint {
  if (d === 0n) throw new MoneyError("division by zero");
  return (a * b) / d;
}
export function mulDivCeil(a: bigint, b: bigint, d: bigint): bigint {
  if (d === 0n) throw new MoneyError("division by zero");
  return (a * b + d - 1n) / d;
}
export const min = (a: bigint, b: bigint) => (a < b ? a : b);
export const max = (a: bigint, b: bigint) => (a > b ? a : b);

/** Ceil to a whole cent (10_000 micro). */
export const ceilToCent = (m: Micro): Micro => ((m + 9_999n) / 10_000n) * 10_000n;

/**
 * Kalshi taker fee for a trade of n contracts at price p (micro-dollars): ceil_to_cent(0.07 * n * p * (1 - p)).
 * Source: Kalshi fee schedule for fee_type "quadratic", fee_multiplier 1 (read from the KXSOLMINMON series).
 * This is a MODEL of the venue fee; DFlow may add its own platform fee, which is surfaced separately when known.
 */
export function kalshiTakerFee(n: bigint, pMicro: Micro): Micro {
  if (n < 0n || pMicro < 0n || pMicro > MICRO) throw new MoneyError("bad fee inputs");
  // 0.07 * n * p * (1-p) in micro: n * p(micro) * (MICRO-p) / MICRO * 7 / 100
  const raw = mulDivCeil(n * pMicro * (MICRO - pMicro) * 7n, 1n, MICRO * 100n);
  return ceilToCent(raw);
}
