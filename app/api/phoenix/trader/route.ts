import { NextResponse } from "next/server";
import { ipOf, isPubkey, limit } from "@/lib/server";
import { buildTraderBody } from "@/lib/phoenix";
import { phoenixClient, solPrice, solBaseLotsDecimals } from "@/lib/phoenix-server";
export const dynamic = "force-dynamic";

/** Read-only: fetch a wallet's Phoenix trader state and parse it into an eligible V1 position or explicit rejections. */
export async function GET(req: Request) {
  if (!limit(ipOf(req), 30)) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "retry-after": "30" } });
  const u = new URL(req.url);
  const authority = u.searchParams.get("authority");
  const subRaw = u.searchParams.get("sub");
  const sub = subRaw === null ? undefined : Number(subRaw);
  if (!isPubkey(authority) || (sub !== undefined && (!Number.isInteger(sub) || sub < 0 || sub > 8))) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    const [client, px, dec] = await Promise.all([phoenixClient(), solPrice(), solBaseLotsDecimals()]);
    const t: any = await client.api.traders().getTraderStateSnapshot(authority, { traderPdaIndex: 0 });
    const state = JSON.parse(JSON.stringify(t, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
    return NextResponse.json(buildTraderBody(state, px, sub, dec), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const m = (e as Error).message ?? "";
    if (/404|not found|no trader/i.test(m)) return NextResponse.json({ result: { ok: false, rejections: [{ code: "no_account", message: "No Phoenix account found for this wallet." }] }, fetchedAt: Date.now() });
    return NextResponse.json({ error: "phoenix_unavailable" }, { status: 503 });
  }
}
