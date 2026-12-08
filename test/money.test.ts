import { describe, it, expect } from "vitest";
import { parseUsdc, formatUsdc, kalshiTakerFee, mulDivCeil, mulDivFloor, microFromNumber, MoneyError } from "@/lib/money";

describe("parseUsdc", () => {
  it("parses exactly, no float drift", () => {
    expect(parseUsdc("0.1")).toBe(100_000n);
    expect(parseUsdc("33")).toBe(33_000_000n);
    expect(parseUsdc("0.000001")).toBe(1n);
    expect(parseUsdc("1234567.123456")).toBe(1_234_567_123_456n);
  });
  it.each(["", "-1", "1e3", "1.1234567", "abc", "1,000", " ", "NaN", "0x10", "1.", ".5"])("rejects %j", (s) => {
    expect(() => parseUsdc(s)).toThrow(MoneyError);
  });
});
describe("formatUsdc", () => {
  it("formats with grouping and half-up rounding", () => {
    expect(formatUsdc(1_234_567_890n)).toBe("$1,234.57");
    expect(formatUsdc(5_000n)).toBe("$0.01");
    expect(formatUsdc(4_999n)).toBe("$0.00");
    expect(formatUsdc(-33_500_000n)).toBe("-$33.50");
    expect(formatUsdc(-1n)).toBe("$0.00");
    expect(formatUsdc(1_500_000n, 0)).toBe("$2");
  });
});
describe("mul/div", () => {
  it("floors and ceils", () => { expect(mulDivFloor(7n, 1n, 2n)).toBe(3n); expect(mulDivCeil(7n, 1n, 2n)).toBe(4n); expect(() => mulDivFloor(1n, 1n, 0n)).toThrow(); });
  it("microFromNumber rejects non-finite", () => { expect(() => microFromNumber(NaN)).toThrow(); expect(microFromNumber(0.3)).toBe(300_000n); });
});
describe("kalshiTakerFee (quadratic, 0.07*n*p*(1-p), ceil to cent)", () => {
  it("matches hand calculation", () => {
    // 110 contracts @ $0.30: 0.07*110*0.3*0.7 = 1.617 -> $1.62
    expect(kalshiTakerFee(110n, 300_000n)).toBe(1_620_000n);
    // 1 contract @ $0.50: 0.0175 -> $0.02
    expect(kalshiTakerFee(1n, 500_000n)).toBe(20_000n);
  });
  it("is zero at the extremes and for zero contracts", () => {
    expect(kalshiTakerFee(100n, 0n)).toBe(0n); expect(kalshiTakerFee(100n, 1_000_000n)).toBe(0n); expect(kalshiTakerFee(0n, 500_000n)).toBe(0n);
  });
  it("rejects bad inputs", () => { expect(() => kalshiTakerFee(1n, 2_000_000n)).toThrow(); expect(() => kalshiTakerFee(-1n, 1n)).toThrow(); });
});
