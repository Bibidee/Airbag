/**
 * Proceeds attribution. Money a sale delivered is the on-chain effect of transactions that touch THAT sale's order account,
 * never a before/after wallet-balance difference (which would also count unrelated deposits, other fills, airdrops).
 * Pure functions; the network part lives in lib/proceeds-server.ts.
 */
export interface OrderTxEffect { sig: string; ok: boolean; tokenDeltaMicro: Record<string, string> }
export interface Attributed { usdcMicro: bigint; jupusdMicro: bigint; sigs: string[]; failedSigs: string[] }

/** Sum the effects of successful order-bound transactions. A net negative total is floored at zero (never "proceeds"). */
export function attributeProceeds(effects: OrderTxEffect[], usdcMint: string, jupusdMint: string): Attributed {
  let u = 0n, j = 0n; const sigs: string[] = [], failedSigs: string[] = [];
  const seen = new Set<string>();
  for (const e of effects) {
    if (seen.has(e.sig)) continue; seen.add(e.sig); // the same transaction can never be counted twice
    if (!e.ok) { failedSigs.push(e.sig); continue; }
    const du = BigInt(e.tokenDeltaMicro[usdcMint] ?? "0"), dj = BigInt(e.tokenDeltaMicro[jupusdMint] ?? "0");
    if (du !== 0n || dj !== 0n) sigs.push(e.sig);
    u += du; j += dj;
  }
  return { usdcMicro: u > 0n ? u : 0n, jupusdMicro: j > 0n ? j : 0n, sigs, failedSigs };
}

/** What may still be deposited: attributable USDC (sale USDC + USDC from the authorized conversion) minus what was already deposited, capped by the user. */
export function depositable(p: { saleUsdcMicro: bigint; convertedUsdcMicro: bigint; alreadyDepositedMicro: bigint; capMicro: bigint | null }): bigint {
  const avail = p.saleUsdcMicro + p.convertedUsdcMicro - p.alreadyDepositedMicro;
  if (avail <= 0n) return 0n;
  return p.capMicro !== null && p.capMicro < avail ? (p.capMicro < 0n ? 0n : p.capMicro) : avail;
}

/** JupUSD that may still be converted: attributable JupUSD minus what earlier conversions already spent. */
export function convertible(p: { saleJupusdMicro: bigint; alreadyConvertedMicro: bigint; walletJupusdMicro: bigint }): bigint {
  const left = p.saleJupusdMicro - p.alreadyConvertedMicro; if (left <= 0n) return 0n;
  return left < p.walletJupusdMicro ? left : p.walletJupusdMicro; // never more than the sale produced, never more than exists
}
