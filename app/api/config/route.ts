import { NextResponse } from "next/server";
import { turnstileConfigured } from "@/lib/turnstile";
import { alertsStoreConfigured } from "@/lib/alerts";
export const dynamic = "force-dynamic";
/** Public, non-secret feature flags for the UI. The Turnstile site key is public by design. */
export async function GET() {
  const email = turnstileConfigured() && alertsStoreConfigured();
  return NextResponse.json({ emailSignup: email, turnstileSiteKey: email ? process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY : null });
}
