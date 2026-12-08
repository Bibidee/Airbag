import { heliusUrl } from "./server";

const rpc = async (method: string, params: unknown[]) => {
  const r = await fetch(heliusUrl() ?? "https://api.mainnet-beta.solana.com", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(15_000) });
  const j: any = await r.json(); if (j.error) throw new Error(j.error.message ?? "rpc error"); return j.result;
};

export interface Balances { lamports: bigint; tokens: Record<string, bigint> }
/** SPL token account balance for (owner, mint), summed over the owner's accounts for that mint. */
export async function tokenBalance(owner: string, mint: string): Promise<bigint> {
  const r = await rpc("getTokenAccountsByOwner", [owner, { mint }, { encoding: "jsonParsed", commitment: "confirmed" }]);
  return (r.value as any[]).reduce((s, a) => s + BigInt(a.account.data.parsed.info.tokenAmount.amount), 0n);
}
export async function lamports(owner: string): Promise<bigint> { return BigInt((await rpc("getBalance", [owner, { commitment: "confirmed" }])).value); }
export const latestBlockhash = async () => (await rpc("getLatestBlockhash", [{ commitment: "confirmed" }])).value as { blockhash: string; lastValidBlockHeight: number };

/**
 * Simulate an UNSIGNED transaction (no signatures, fresh blockhash) and report what it would do to the user's own balances.
 * This is the authoritative check on how much the transaction can take: the instruction data of an aggregator swap is not
 * something we decode by hand. Throws if the simulation fails.
 */
export async function simulateUserEffect(txB64: string, user: string, tokenAccounts: { mint: string; account: string }[]): Promise<{ lamportsDelta: bigint; tokenDelta: Record<string, bigint> }> {
  const pre = { lamports: await lamports(user), tokens: Object.fromEntries(await Promise.all(tokenAccounts.map(async (t) => [t.mint, await tokenBalance(user, t.mint)]))) as Record<string, bigint> };
  const addrs = [user, ...tokenAccounts.map((t) => t.account)];
  const sim = await rpc("simulateTransaction", [txB64, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed", accounts: { encoding: "base64", addresses: addrs } }]);
  if (sim.value.err) throw new Error(`simulation failed: ${JSON.stringify(sim.value.err)}`);
  const post = sim.value.accounts as any[];
  const lam = BigInt(post[0]?.lamports ?? 0) - pre.lamports;
  const tokenDelta: Record<string, bigint> = {};
  tokenAccounts.forEach((t, i) => { const a = post[i + 1]; const buf = a?.data?.[0] ? Buffer.from(a.data[0], "base64") : null; const amt = buf && buf.length >= 72 ? buf.readBigUInt64LE(64) : 0n; tokenDelta[t.mint] = amt - (pre.tokens[t.mint] ?? 0n); });
  return { lamportsDelta: lam, tokenDelta };
}
