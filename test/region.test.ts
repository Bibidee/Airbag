import { describe, it, expect } from "vitest";
import { jupiterEligibility } from "../lib/region";
const h = (c?: string) => ({ get: (n: string) => (n === "x-vercel-ip-country" ? c ?? null : null) });
describe("jupiter eligibility", () => {
  it("refuses US, KR and AU", () => { for (const c of ["US", "kr", "AU"]) expect(jupiterEligibility(h(c), "production").ok).toBe(false); });
  it("allows other countries", () => { expect(jupiterEligibility(h("NG"), "production")).toEqual({ ok: true, country: "NG" }); expect(jupiterEligibility(h("DE"), "production").ok).toBe(true); });
  it("refuses an unknown country in production but not in dev", () => { expect(jupiterEligibility(h(), "production").ok).toBe(false); expect(jupiterEligibility(h(), "development").ok).toBe(true); });
});
