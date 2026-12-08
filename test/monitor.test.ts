import { describe, it, expect } from "vitest";
import { assess } from "../lib/monitor";
const i = (o: Partial<Parameters<typeof assess>[0]> = {}) => ({ mark: 60, liq: 50, strike: 54, bidUsd: 0.3, hasContracts: true, ...o });
describe("rescue monitor", () => {
  it("is idle with no contract", () => expect(assess(i({ hasContracts: false })).level).toBe("idle"));
  it("watches, then acts near the strike or on a rich bid", () => {
    expect(assess(i()).level).toBe("ok"); expect(assess(i({ mark: 56 })).level).toBe("watch");
    expect(assess(i({ mark: 55 })).level).toBe("act"); expect(assess(i({ bidUsd: 0.9 })).level).toBe("act");
  });
  it("goes critical close to liquidation", () => expect(assess(i({ mark: 50.5 })).level).toBe("critical"));
});
