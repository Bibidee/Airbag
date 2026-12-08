import { NextResponse } from "next/server";
import { ipOf, limit } from "@/lib/server";
import { turnstileConfigured, verifyTurnstile } from "@/lib/turnstile";
import { alertsStoreConfigured, saveAlertEmail, validEmail } from "@/lib/alerts";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const ip = ipOf(req);
  if (!limit(`alerts:${ip}`, 5)) return NextResponse.json({ error: "Too many attempts. Try again in a minute." }, { status: 429 });
  if (!turnstileConfigured() || !alertsStoreConfigured()) return NextResponse.json({ error: "Email sign-up is not configured on this deployment." }, { status: 503 });
  let b: any; try { b = await req.json(); } catch { return NextResponse.json({ error: "Bad request." }, { status: 400 }); }
  if (!validEmail(b?.email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  if (!(await verifyTurnstile(b?.token, ip))) return NextResponse.json({ error: "Bot check failed. Reload and try again." }, { status: 403 });
  if (!(await saveAlertEmail(b.email))) return NextResponse.json({ error: "Could not save right now." }, { status: 502 });
  return NextResponse.json({ ok: true });
}
