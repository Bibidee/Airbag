/**
 * Regression for the BigInt serialisation defect: an ELIGIBLE position must survive JSON serialisation.
 * FIXTURE-BASED: the input is a real captured Phoenix snapshot (test/fixtures/trader-one-position.json) made eligible
 * by removing the SOL spot collateral and giving it USDC collateral. It is NOT a live account.
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";

const fx = JSON.parse(readFileSync(new URL("./fixtures/trader-one-position.json", import.meta.url), "utf8"));
function eligible() { const s = structuredClone(fx); const sub = s.snapshot.subaccounts[0]; sub.spotCollaterals = []; sub.collateral = "180000000"; sub.orders = []; return s; }
const PX = { price: 65, at: "2026-12-08T00:00:00Z", ageMs: 1000, stale: false, source: "fixture" };

vi.mock("server-only", () => ({}));
vi.mock("@/lib/phoenix-server", () => ({
  solPrice: async () => PX,
  solBaseLotsDecimals: async () => 2,
  phoenixClient: async () => ({ api: { traders: () => ({ getTraderStateSnapshot: async () => eligible() }) } }),
}));
vi.mock("@/lib/server", async (orig) => ({ ...(await orig<any>()), limit: () => true, ipOf: () => "1.1.1.1" }));

describe("GET /api/phoenix/trader (fixture-based, eligible position)", () => {
  it("returns 200 with a JSON-safe DTO (no BigInt) and exact micro-USDC strings", async () => {
    const { GET } = await import("@/app/api/phoenix/trader/route");
    const res = await GET(new Request("http://x/api/phoenix/trader?authority=6qmpC6JnxSQiEpGyqjhDX9JupB6amm55jBZf2iJrssuv"));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.result.ok).toBe(true);
    const p = j.result.position;
    expect(typeof p.collateralMicro).toBe("string"); expect(p.collateralMicro).toBe("180000000"); expect(p.collateralUsdc).toBe(180);
    expect(typeof p.effectiveCollateralMicro).toBe("string"); expect(typeof p.maintenanceMarginMicro).toBe("string");
    expect(p.liqPrice).toBeGreaterThan(0); expect(p.sizeSol).toBeGreaterThan(0);
    expect(JSON.stringify(j)).not.toMatch(/bigint/i);
  });
  it("old behaviour would have thrown: serialising the raw parse result fails (documents the defect)", async () => {
    const { parseTraderState } = await import("@/lib/phoenix");
    const r = parseTraderState(eligible(), 65); expect(r.ok).toBe(true);
    expect(() => JSON.stringify(r)).toThrow(/BigInt/);
  });
  it("scales position size by the market's baseLotsDecimals (357 lots = 3.57 SOL at 2 decimals, 0.357 at 3)", async () => {
    const { parseTraderState } = await import("@/lib/phoenix");
    const a = parseTraderState(eligible(), 65, 2), b = parseTraderState(eligible(), 65, 3);
    expect(a.ok && b.ok).toBe(true); if (!a.ok || !b.ok) return;
    expect(a.position.sizeSol).toBeCloseTo(3.57, 6); expect(b.position.sizeSol).toBeCloseTo(0.357, 6);
  });
  it("returns subaccount choices when several subaccounts hold a SOL long (never guesses)", async () => {
    const { parseTraderState } = await import("@/lib/phoenix");
    const s = eligible(); const clone = structuredClone(s.snapshot.subaccounts[0]); clone.subaccountIndex = 3; s.snapshot.subaccounts.push(clone);
    const r = parseTraderState(s, 65);
    expect(r.ok).toBe(false); if (r.ok) return;
    expect(r.rejections[0].code).toBe("ambiguous_accounts"); expect(r.rejections[0].subaccounts).toEqual([0, 3]);
    const picked = parseTraderState(s, 65, 2, { subaccountIndex: 3 }); expect(picked.ok && picked.position.subaccountIndex).toBe(3);
  });
  it("rejects a bad pubkey and out-of-range subaccount", async () => {
    const { GET } = await import("@/app/api/phoenix/trader/route");
    expect((await GET(new Request("http://x/api/phoenix/trader?authority=nope"))).status).toBe(400);
    expect((await GET(new Request("http://x/api/phoenix/trader?authority=6qmpC6JnxSQiEpGyqjhDX9JupB6amm55jBZf2iJrssuv&sub=99"))).status).toBe(400);
  });
});
