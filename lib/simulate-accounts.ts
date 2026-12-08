import { heliusUrl } from "./server";
/** The user's token account addresses for the given mints (first account per mint). Missing accounts are skipped. */
export async function tokenAccountsByMint(owner: string, mints: string[]): Promise<{ mint: string; account: string }[]> {
  const url = heliusUrl() ?? "https://api.mainnet-beta.solana.com"; const out: { mint: string; account: string }[] = [];
  for (const mint of mints) {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenAccountsByOwner", params: [owner, { mint }, { encoding: "base64", commitment: "confirmed" }] }), signal: AbortSignal.timeout(15_000) });
    const j: any = await r.json(); const a = j?.result?.value?.[0]?.pubkey; if (a) out.push({ mint, account: a });
  }
  return out;
}
