import "server-only";
import { Upstream } from "@/lib/upstream";
import { heliusUrl } from "@/lib/server";
export const PHOENIX_API = process.env.PHOENIX_API ?? "https://perp-api.phoenix.trade";
export const phoenixUp = new Upstream("phoenix", { rps: 4, maxConcurrent: 3 });

/** Last SOL perp fill price: used as the displayed mark proxy (Phoenix's own liquidationPrice stays authoritative). */
export async function solPrice(): Promise<{ price: number; at: string; ageMs: number; stale: boolean; source: string }> {
  const r = await phoenixUp.get("sol-last-fill", 3000, () => fetch(`${PHOENIX_API}/v1/trades/SOL/fills?limit=1`, { signal: AbortSignal.timeout(6000) }), { maxStaleMs: 60_000 });
  const f = (r.data as any)?.data?.[0];
  if (!f) throw new Error("no SOL fill returned");
  return { price: Number(f.price), at: f.timestamp, ageMs: Date.now() - Date.parse(f.timestamp), stale: r.stale, source: "Phoenix last SOL perp fill" };
}

let clientP: Promise<any> | null = null;
export async function phoenixClient() {
  // Read-only snapshots only need an RPC for client construction; fall back to the public endpoint when Helius is not configured.
  const url = heliusUrl() ?? "https://api.mainnet-beta.solana.com";
  clientP ??= (async () => {
    const { createPhoenixClient } = await import("@ellipsis-labs/rise");
    const c = createPhoenixClient({ apiUrl: PHOENIX_API, rpcUrl: url, exchangeMetadata: { stream: false } });
    await c.exchange.ready();
    return c;
  })();
  return clientP;
}
