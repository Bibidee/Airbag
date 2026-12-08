import { NextResponse } from "next/server";
import { solPrice } from "@/lib/phoenix-server";
export const dynamic = "force-dynamic";
export async function GET() {
  try { return NextResponse.json(await solPrice(), { headers: { "cache-control": "public, s-maxage=2, stale-while-revalidate=10" } }); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 503 }); }
}
