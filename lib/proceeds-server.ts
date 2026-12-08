import "server-only";
import { effectsFor } from "./effects";
import { attributeProceeds, type OrderTxEffect } from "./proceeds";
import { heliusUrl } from "./server";
import { USDC_MINT } from "./phoenix";
import { JUPUSD_MINT } from "./jupiter-guard";

const rpc = async (method: string, params: unknown[]) => {
  const r = await fetch(heliusUrl() ?? "https://api.mainnet-beta.solana.com", { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8000), body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j: any = await r.json(); if (j.error) throw new Error(j.error.message ?? "rpc error"); return j.result;
};

/** Confirmed effects of one transaction on one wallet. null = not confirmed yet. */
export async function txEffect(sig: string, owner: string): Promise<(OrderTxEffect & { slot: number; lamportsDelta: string }) | null> {
  const t = await rpc("getTransaction", [sig, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]);
  if (!t) return null;
  const keys: string[] = [...(t.transaction.message.accountKeys ?? []), ...(t.meta?.loadedAddresses?.writable ?? []), ...(t.meta?.loadedAddresses?.readonly ?? [])];
  const e = effectsFor(owner, keys, t.meta);
  return { sig, ok: e.ok, tokenDeltaMicro: e.tokenDeltaMicro, lamportsDelta: e.lamportsDelta, slot: t.slot };
}

/** Every confirmed transaction that touches the sale's ORDER account, reduced to what it did to the owner. Bound to the order, not to the wallet. */
export async function orderProceeds(owner: string, orderPubkey: string) {
  const sigs: { signature: string; err: unknown }[] = await rpc("getSignaturesForAddress", [orderPubkey, { limit: 25, commitment: "confirmed" }]);
  const effects: OrderTxEffect[] = [];
  for (const s of sigs) { const e = await txEffect(s.signature, owner); if (e) effects.push(e); }
  const a = attributeProceeds(effects, USDC_MINT, JUPUSD_MINT);
  return { usdcMicro: a.usdcMicro.toString(), jupusdMicro: a.jupusdMicro.toString(), sigs: a.sigs, failedSigs: a.failedSigs, txCount: effects.length };
}
