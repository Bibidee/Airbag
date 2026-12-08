import "server-only";
import { effectsFor } from "./effects";
import { attributeProceeds, type OrderTxEffect } from "./proceeds";
import { heliusUrl } from "./server";
import { USDC_MINT, PROGRAMS } from "./phoenix";
import { reconcileConversions, reconcileDeposits, unlinkedDeposits, type SigEffect } from "./reconcile";
import { JUPUSD_MINT } from "./jupiter-guard";

const rpc = async (method: string, params: unknown[]) => {
  const r = await fetch(heliusUrl() ?? "https://api.mainnet-beta.solana.com", { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8000), body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j: any = await r.json(); if (j.error) throw new Error(j.error.message ?? "rpc error"); return j.result;
};

/** Confirmed effects of one transaction on one wallet. null = not confirmed yet. */
export async function txEffect(sig: string, owner: string): Promise<(OrderTxEffect & { slot: number; lamportsDelta: string; keys: string[] }) | null> {
  const t = await rpc("getTransaction", [sig, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]);
  if (!t) return null;
  const keys: string[] = [...(t.transaction.message.accountKeys ?? []), ...(t.meta?.loadedAddresses?.writable ?? []), ...(t.meta?.loadedAddresses?.readonly ?? [])];
  const e = effectsFor(owner, keys, t.meta);
  return { sig, ok: e.ok, tokenDeltaMicro: e.tokenDeltaMicro, lamportsDelta: e.lamportsDelta, slot: t.slot, keys };
}

/** Every confirmed transaction that touches the sale's ORDER account, reduced to what it did to the owner. Bound to the order, not to the wallet. */
export async function orderProceeds(owner: string, orderPubkey: string) {
  const sigs: { signature: string; err: unknown }[] = await rpc("getSignaturesForAddress", [orderPubkey, { limit: 25, commitment: "confirmed" }]);
  const effects: (OrderTxEffect & { slot: number })[] = [];
  for (const s of sigs) { const e = await txEffect(s.signature, owner); if (e) effects.push(e); }
  const a = attributeProceeds(effects, USDC_MINT, JUPUSD_MINT);
  const fillSlots = effects.filter((e) => a.sigs.includes(e.sig)).map((e) => e.slot);
  return { usdcMicro: a.usdcMicro.toString(), jupusdMicro: a.jupusdMicro.toString(), sigs: a.sigs, failedSigs: a.failedSigs, txCount: effects.length, fillSlot: fillSlots.length ? Math.min(...fillSlots) : null };
}

/**
 * Durable reconciliation for ONE sale order, from chain data only: proceeds of that order, JupUSD→USDC swaps and Phoenix deposits
 * (by the signatures the client's ledger recorded, re-verified here), plus Phoenix deposits made after the fill that no ledger links
 * to any order (e.g. from another device), which are conservatively counted against this sale.
 */
export async function reconcileOrder(owner: string, order: string, convSigs: string[], depSigs: string[], knownLinked: string[]) {
  const proceeds = await orderProceeds(owner, order);
  const toEffect = async (sig: string): Promise<SigEffect> => {
    const e = await txEffect(sig, owner);
    if (!e) return { sig, status: "unconfirmed", usdcMicro: 0n, jupusdMicro: 0n };
    return { sig, status: e.ok ? "ok" : "failed", usdcMicro: BigInt(e.tokenDeltaMicro[USDC_MINT] ?? "0"), jupusdMicro: BigInt(e.tokenDeltaMicro[JUPUSD_MINT] ?? "0") };
  };
  const conv = reconcileConversions(await Promise.all(convSigs.slice(0, 20).map(toEffect)));
  const dep = reconcileDeposits(await Promise.all(depSigs.slice(0, 20).map(toEffect)));
  let unlinked = 0n;
  if (proceeds.fillSlot !== null) {
    const recent: { signature: string; slot: number }[] = await rpc("getSignaturesForAddress", [owner, { limit: 40, commitment: "confirmed" }]);
    const linked = new Set([...knownLinked, ...convSigs, ...depSigs]), saleSigs = new Set(proceeds.sigs);
    const cand = recent.filter((r) => r.slot >= proceeds.fillSlot! && !linked.has(r.signature) && !saleSigs.has(r.signature)).slice(0, 15);
    const txs: { sig: string; slot: number; ok: boolean; usdcMicro: bigint; touchesPhoenix: boolean }[] = [];
    for (const c of cand) { const e = await txEffect(c.signature, owner); if (e) txs.push({ sig: c.signature, slot: e.slot, ok: e.ok, usdcMicro: BigInt(e.tokenDeltaMicro[USDC_MINT] ?? "0"), touchesPhoenix: e.keys.includes(PROGRAMS.phoenix) }); }
    unlinked = unlinkedDeposits(txs, proceeds.fillSlot, linked, saleSigs);
  }
  return { proceeds, convertedJupusdMicro: conv.convertedJupusdMicro.toString(), convertedUsdcMicro: conv.convertedUsdcMicro.toString(), convPending: conv.pending,
    depositedMicro: dep.depositedMicro.toString(), depPending: dep.pending, unlinkedDepositMicro: unlinked.toString() };
}
