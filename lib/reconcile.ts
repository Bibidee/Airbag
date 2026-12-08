/** Pure reconciliation of post-sale transactions (swap, deposit) from their on-chain effects on the owner. No wallet balances. */
export type SigStatus = "unconfirmed" | "failed" | "ok";
export interface SigEffect { sig: string; status: SigStatus; usdcMicro: bigint; jupusdMicro: bigint }

/** A swap counts only if confirmed OK and it really turned JupUSD into USDC. Unconfirmed swaps are "pending" (block new swaps). */
export function reconcileConversions(effects: SigEffect[]) {
  let jusd = 0n, usdc = 0n, pending = 0; const seen = new Set<string>();
  for (const e of effects) {
    if (seen.has(e.sig)) continue; seen.add(e.sig);
    if (e.status === "unconfirmed") { pending++; continue; }
    if (e.status !== "ok") continue;
    if (e.jupusdMicro < 0n && e.usdcMicro > 0n) { jusd += -e.jupusdMicro; usdc += e.usdcMicro; }
  }
  return { convertedJupusdMicro: jusd, convertedUsdcMicro: usdc, pending };
}
/** A deposit counts only if confirmed OK and USDC left the wallet. Unconfirmed deposits are "pending" (block new deposits). */
export function reconcileDeposits(effects: SigEffect[]) {
  let dep = 0n, pending = 0; const seen = new Set<string>();
  for (const e of effects) {
    if (seen.has(e.sig)) continue; seen.add(e.sig);
    if (e.status === "unconfirmed") { pending++; continue; }
    if (e.status === "ok" && e.usdcMicro < 0n) dep += -e.usdcMicro;
  }
  return { depositedMicro: dep, pending };
}
/** USDC the owner sent to Phoenix AFTER this sale filled, in transactions not linked to any ledger order (e.g. made on another device). Counted against the sale: conservative. */
export function unlinkedDeposits(txs: { sig: string; slot: number; ok: boolean; usdcMicro: bigint; touchesPhoenix: boolean }[], fillSlot: number, linked: Set<string>, saleSigs: Set<string>): bigint {
  let t = 0n;
  for (const x of txs) if (x.ok && x.touchesPhoenix && x.slot >= fillSlot && x.usdcMicro < 0n && !linked.has(x.sig) && !saleSigs.has(x.sig)) t += -x.usdcMicro;
  return t;
}
