import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { liqPriceLong, equityAt, maintenanceAt, collateralForLiq, sizeForLiq, leverageAt } from "@/lib/liq";

// Spec example: 5x long, $1,000 notional, $200 margin, entry $70.
const spec = { sizeSol: 1000 / 70, entry: 70, collateral: 200 };

describe("liquidation model", () => {
  it("5x long at $70 liquidates near $57 (spec says ~$58 illustratively; model uses 25x tier, 50% maintenance)", () => {
    const l = liqPriceLong(spec);
    expect(l).toBeGreaterThan(56.9); expect(l).toBeLessThan(57.4);
  });
  it("equity equals maintenance margin exactly at the liquidation price", () => {
    const l = liqPriceLong(spec);
    expect(equityAt(spec, l)).toBeCloseTo(maintenanceAt(spec, l), 9);
  });
  it("more collateral lowers the liquidation price monotonically", () => {
    const a = liqPriceLong(spec), b = liqPriceLong({ ...spec, collateral: 233 }), c = liqPriceLong({ ...spec, collateral: 300 });
    expect(b).toBeLessThan(a); expect(c).toBeLessThan(b);
  });
  it("spec's same-$33 comparison moves liquidation to ~$54.6, not unchanged", () => {
    const l = liqPriceLong({ ...spec, collateral: 233 });
    expect(l).toBeGreaterThan(54.3); expect(l).toBeLessThan(55.0);
  });
  it("collateralForLiq inverts liqPriceLong", () => {
    const target = 50;
    const need = collateralForLiq(spec, target);
    expect(liqPriceLong({ ...spec, collateral: spec.collateral + need })).toBeCloseTo(target, 9);
    expect(collateralForLiq(spec, 100)).toBe(0);
  });
  it("sizeForLiq inverts liqPriceLong over size", () => {
    const s = sizeForLiq(spec, 50);
    expect(liqPriceLong({ ...spec, sizeSol: s })).toBeCloseTo(50, 9);
    expect(sizeForLiq(spec, 80)).toBe(spec.sizeSol);
  });
  it("fully collateralized long can never liquidate", () => { expect(liqPriceLong({ sizeSol: 1, entry: 50, collateral: 60 })).toBe(0); });
  it("leverage", () => { expect(leverageAt(spec)).toBeCloseTo(5, 9); });
});

describe("consistency with a real Phoenix account snapshot (captured from mainnet)", () => {
  it("position initial margin = notional / 25 and maintenance = 50% of it", () => {
    const f = JSON.parse(readFileSync("test/fixtures/trader-one-position.json", "utf8"));
    const m = f.snapshot.subaccounts[0].margin.positions.SOL;
    const notional = m.positionValue.value / 1e6, im = m.positionInitialMargin.value / 1e6;
    expect(im).toBeCloseTo(notional / 25, 3);
    // local maintenance rate applied to this notional equals half of position IM
    expect(maintenanceAt({ sizeSol: 1, entry: 1, collateral: 0 }, notional)).toBeCloseTo(im * 0.5, 3);
  });
});
