import { describe, expect, it } from "vitest";
import { attributeProceeds, convertible, depositable } from "../lib/proceeds";
const U = "USDC", J = "JUPUSD";
describe("attributeProceeds", () => {
  it("counts only successful order-bound effects", () => {
    const a = attributeProceeds([{ sig: "a", ok: true, tokenDeltaMicro: { [J]: "9500000" } }, { sig: "b", ok: false, tokenDeltaMicro: { [U]: "99000000" } }], U, J);
    expect(a.jupusdMicro).toBe(9_500_000n); expect(a.usdcMicro).toBe(0n); expect(a.failedSigs).toEqual(["b"]);
  });
  it("never counts one transaction twice", () => {
    const e = { sig: "a", ok: true, tokenDeltaMicro: { [U]: "5000000" } };
    expect(attributeProceeds([e, e], U, J).usdcMicro).toBe(5_000_000n);
  });
  it("floors a net negative at zero and ignores other mints", () => {
    expect(attributeProceeds([{ sig: "a", ok: true, tokenDeltaMicro: { [U]: "-5000000", OTHER: "7" } }], U, J).usdcMicro).toBe(0n);
  });
});
describe("depositable", () => {
  it("is sale + converted - already deposited, capped", () => {
    expect(depositable({ saleUsdcMicro: 5n, convertedUsdcMicro: 4n, alreadyDepositedMicro: 0n, capMicro: null })).toBe(9n);
    expect(depositable({ saleUsdcMicro: 5n, convertedUsdcMicro: 4n, alreadyDepositedMicro: 0n, capMicro: 3n })).toBe(3n);
  });
  it("prevents a second deposit of the same proceeds", () => {
    expect(depositable({ saleUsdcMicro: 5n, convertedUsdcMicro: 0n, alreadyDepositedMicro: 5n, capMicro: null })).toBe(0n);
  });
  it("unrelated wallet funds never raise it", () => { expect(depositable({ saleUsdcMicro: 0n, convertedUsdcMicro: 0n, alreadyDepositedMicro: 0n, capMicro: 1_000_000n })).toBe(0n); });
});
describe("convertible", () => {
  it("only the JupUSD the sale produced, never the whole wallet", () => {
    expect(convertible({ saleJupusdMicro: 9n, alreadyConvertedMicro: 0n, walletJupusdMicro: 100n })).toBe(9n);
    expect(convertible({ saleJupusdMicro: 9n, alreadyConvertedMicro: 9n, walletJupusdMicro: 100n })).toBe(0n);
    expect(convertible({ saleJupusdMicro: 9n, alreadyConvertedMicro: 0n, walletJupusdMicro: 4n })).toBe(4n);
  });
});
