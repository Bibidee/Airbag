import "server-only";
import { Upstream } from "@/lib/upstream";
import { heliusUrl } from "@/lib/server";
export const PHOENIX_API = process.env.PHOENIX_API ?? "https://perp-api.phoenix.trade";
export const phoenixUp = new Upstream("phoenix", { rps: 4, maxConcurrent: 3 });

export interface SolPrice {
  /** The price used for liquidation-distance monitoring. */
  price: number;
  /** true = Phoenix's authoritative MARK price (what liquidation uses); false = last-fill fallback (NOT a mark price). */
  isMark: boolean;
  at: string; ageMs: number; stale: boolean; source: string;
  markSlot: number | null;
  lastFill: { price: number; at: string } | null;
}

/**
 * Phoenix mark price (GET /v1/market/SOL/mark-price) is what liquidation is computed against. A last-fill price is only a
 * trade print and can differ from the mark; it is returned separately and used as a price ONLY if the mark feed is down,
 * in which case `isMark` is false and `source` says so.
 */
export async function solPrice(): Promise<SolPrice> {
  const [m, f] = await Promise.allSettled([
    phoenixUp.get("sol-mark", 2000, () => fetch(`${PHOENIX_API}/v1/market/SOL/mark-price`, { signal: AbortSignal.timeout(6000) }), { maxStaleMs: 30_000 }),
    phoenixUp.get("sol-last-fill", 3000, () => fetch(`${PHOENIX_API}/v1/trades/SOL/fills?limit=1`, { signal: AbortSignal.timeout(6000) }), { maxStaleMs: 60_000 }),
  ]);
  const fill = f.status === "fulfilled" ? (f.value.data as any)?.data?.[0] : null;
  const lastFill = fill ? { price: Number(fill.price), at: String(fill.timestamp) } : null;
  if (m.status === "fulfilled") {
    const d: any = m.value.data;
    const px = Number(d?.markPrice?.price);
    if (Number.isFinite(px) && px > 0) {
      const slotLag = Number.isFinite(d?.slot) && Number.isFinite(d?.markPrice?.slot) ? Math.max(0, d.slot - d.markPrice.slot) * 400 : 0; // ~400 ms per Solana slot
      return { price: px, isMark: true, at: new Date(Date.now() - slotLag).toISOString(), ageMs: slotLag, stale: m.value.stale, source: "Phoenix mark price", markSlot: d.markPrice.slot ?? null, lastFill };
    }
  }
  if (lastFill && Number.isFinite(lastFill.price)) return { price: lastFill.price, isMark: false, at: lastFill.at, ageMs: Date.now() - Date.parse(lastFill.at), stale: true, source: "Phoenix LAST FILL (mark price unavailable; not a mark price)", markSlot: null, lastFill };
  throw new Error("no Phoenix price available");
}

/** SOL market metadata that scales position sizes. Verified live 2026-12-08: baseLotsDecimals = 2 (357 lots = 3.57 SOL). */
export async function solBaseLotsDecimals(): Promise<number> {
  try {
    const r = await phoenixUp.get("sol-market-meta", 10 * 60_000, () => fetch(`${PHOENIX_API}/v1/view/exchange/market/SOL`, { signal: AbortSignal.timeout(6000) }), { maxStaleMs: 60 * 60_000 });
    const d = Number((r.data as any)?.baseLotsDecimals);
    if (Number.isInteger(d) && d >= 0 && d <= 9) return d;
  } catch { /* fall through to the documented constant */ }
  return 2;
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
