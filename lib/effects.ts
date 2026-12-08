/** Reconcile what a CONFIRMED transaction actually did to ONE wallet, from the chain's own pre/post balances (not wallet balance polling). */
export interface TokenBal { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string } }
export interface TxMeta { err: unknown; preTokenBalances?: TokenBal[]; postTokenBalances?: TokenBal[]; preBalances?: number[]; postBalances?: number[] }
export interface Effects { ok: boolean; tokenDeltaMicro: Record<string, string>; lamportsDelta: string }

export function effectsFor(owner: string, accountKeys: string[], meta: TxMeta): Effects {
  const sum = (arr: TokenBal[] | undefined) => { const m: Record<string, bigint> = {}; for (const b of arr ?? []) if (b.owner === owner) m[b.mint] = (m[b.mint] ?? 0n) + BigInt(b.uiTokenAmount.amount); return m; };
  const pre = sum(meta.preTokenBalances), post = sum(meta.postTokenBalances), out: Record<string, string> = {};
  for (const mint of new Set([...Object.keys(pre), ...Object.keys(post)])) { const d = (post[mint] ?? 0n) - (pre[mint] ?? 0n); if (d !== 0n) out[mint] = d.toString(); }
  const i = accountKeys.indexOf(owner);
  const lam = i >= 0 && meta.preBalances && meta.postBalances ? BigInt(meta.postBalances[i]) - BigInt(meta.preBalances[i]) : 0n;
  return { ok: meta.err === null, tokenDeltaMicro: out, lamportsDelta: lam.toString() };
}
