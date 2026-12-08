/**
 * Provider eligibility. Jupiter Prediction rejects BUY orders from United States, South Korea and Australia IP addresses
 * (unsupported_region). The server that builds orders runs in a fixed Vercel region, so it must NOT make a restricted user
 * look eligible: we refuse to build a prediction order for a visitor whose edge-detected country is restricted.
 * DFlow's prediction markets are likewise unavailable to US and UK users. This is an eligibility gate, not a guarantee:
 * the provider and your own jurisdiction's rules still apply to you.
 */
export const JUPITER_RESTRICTED = ["US", "KR", "AU"] as const;
export const DFLOW_RESTRICTED = ["US", "GB"] as const;

export type Eligibility = { ok: true; country: string | null } | { ok: false; country: string | null; reason: "restricted" | "unknown" };

export function countryOf(h: { get(name: string): string | null }): string | null {
  const c = h.get("x-vercel-ip-country")?.trim().toUpperCase();
  return c && /^[A-Z]{2}$/.test(c) ? c : null;
}
/** Production requests always carry the edge country; a missing one is treated as unknown and refused. Local dev is allowed. */
export function jupiterEligibility(h: { get(name: string): string | null }, env = process.env.NODE_ENV): Eligibility {
  const country = countryOf(h);
  if (country === null) return env === "production" ? { ok: false, country, reason: "unknown" } : { ok: true, country };
  return (JUPITER_RESTRICTED as readonly string[]).includes(country) ? { ok: false, country, reason: "restricted" } : { ok: true, country };
}
export const regionMessage = (e: Extract<Eligibility, { ok: false }>) => e.reason === "restricted"
  ? `Jupiter Prediction is not available to users in ${e.country}. Wicklift will not build an order for you, and does not route around that restriction.`
  : "Wicklift could not confirm your country, so it will not build a prediction order. Try again from a normal browser connection.";
