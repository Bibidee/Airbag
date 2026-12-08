/**
 * Durable, per-wallet, per-sale-order record of the transaction SIGNATURES Wicklift submitted for the post-sale steps
 * (JupUSD→USDC swap, Phoenix deposit). Only signatures are stored; every amount is re-derived from chain data by
 * /api/jupiter/reconcile, so a stale or edited ledger can never inflate what may be converted or deposited.
 */
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,90}$/;
export interface OrderLedger { conv: string[]; dep: string[]; at: number }
export type Ledger = Record<string, OrderLedger>; // key: sale order pubkey
export const ledgerKey = (owner: string) => `wicklift:ledger:v1:${owner}`;
const MAX_ORDERS = 25, MAX_SIGS = 20;

export function parseLedger(raw: string | null | undefined): Ledger {
  if (!raw) return {};
  let j: unknown; try { j = JSON.parse(raw); } catch { return {}; }
  if (typeof j !== "object" || j === null || Array.isArray(j)) return {};
  const out: Ledger = {};
  for (const [order, v] of Object.entries(j as Record<string, any>).slice(0, MAX_ORDERS)) {
    if (!B58.test(order) || typeof v !== "object" || v === null) continue;
    const clean = (a: unknown) => (Array.isArray(a) ? [...new Set(a.filter((s): s is string => typeof s === "string" && B58.test(s)))].slice(0, MAX_SIGS) : []);
    out[order] = { conv: clean(v.conv), dep: clean(v.dep), at: Number.isFinite(v.at) ? Number(v.at) : 0 };
  }
  return out;
}
export const ensureOrder = (l: Ledger, order: string, now = Date.now()): Ledger => (l[order] ? l : { ...l, [order]: { conv: [], dep: [], at: now } });
export function addSig(l: Ledger, order: string, kind: "conv" | "dep", sig: string, now = Date.now()): Ledger {
  if (!B58.test(order) || !B58.test(sig)) return l;
  const cur = l[order] ?? { conv: [], dep: [], at: now };
  if (cur[kind].includes(sig)) return l;
  return { ...l, [order]: { ...cur, [kind]: [...cur[kind], sig].slice(-MAX_SIGS) } };
}
/** Every post-sale signature recorded for ANY order of this wallet (so one order's deposit is never counted against another). */
export const linkedSigs = (l: Ledger): string[] => Object.values(l).flatMap((o) => [...o.conv, ...o.dep]);
export const ordersNewestFirst = (l: Ledger) => Object.entries(l).sort((a, b) => b[1].at - a[1].at).map(([order]) => order);
