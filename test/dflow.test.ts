import { describe, it, expect } from "vitest";
import { orderUrl, validateOrder, reconcileOrder, OrderStatusSchema, MarketSchema, outcomeInfo, isTerminal } from "@/lib/dflow";
import { USDC_MINT } from "@/lib/phoenix";

const YES = "YesMint1111111111111111111111111111111111111", NO = "NoMint111111111111111111111111111111111111111";
const req = { inputMint: USDC_MINT, outputMint: YES, amount: 33_000_000n, userPublicKey: "User1111111111111111111111111111111111111" };
const good = { inputMint: USDC_MINT, outputMint: YES, inAmount: "33000000", outAmount: "110000000", minOutAmount: "108000000", executionMode: "async", transaction: "AAAA", lastValidBlockHeight: 123 };

describe("orderUrl", () => {
  it("encodes atomic amounts and optional params", () => {
    const u = new URL(orderUrl({ ...req, slippageBps: 50 }, "https://x.test"));
    expect(u.pathname).toBe("/order"); expect(u.searchParams.get("amount")).toBe("33000000"); expect(u.searchParams.get("slippageBps")).toBe("50");
    expect(u.searchParams.get("userPublicKey")).toBe(req.userPublicKey);
  });
  it("rejects non-positive amounts", () => { expect(() => orderUrl({ ...req, amount: 0n })).toThrow(); });
});
describe("validateOrder (manipulated responses never reach the wallet)", () => {
  it("accepts a matching order", () => { expect(validateOrder(good, req, { requireTransaction: true, expectedMinOut: 100_000_000n }).outAmount).toBe("110000000"); });
  it("rejects a different output mint (token swap attack)", () => { expect(() => validateOrder({ ...good, outputMint: NO }, req)).toThrow(/output mint/); });
  it("rejects a different input mint", () => { expect(() => validateOrder({ ...good, inputMint: "Other" }, req)).toThrow(/input mint/); });
  it("rejects an input amount larger than authorized", () => { expect(() => validateOrder({ ...good, inAmount: "34000000" }, req)).toThrow(/authorized/); });
  it("rejects when the guaranteed minimum output is below expectation", () => { expect(() => validateOrder({ ...good, minOutAmount: "1" }, req, { expectedMinOut: 100_000_000n })).toThrow(/minimum output/); });
  it("rejects a response without a transaction when one is required", () => { const { transaction, ...rest } = good; expect(() => validateOrder(rest, req, { requireTransaction: true })).toThrow(/no transaction/); });
  it("rejects malformed bodies", () => { expect(() => validateOrder({ foo: 1 }, req)).toThrow(); });
});
describe("reconcileOrder (a quote is not a fill)", () => {
  const st = (o: any) => OrderStatusSchema.parse({ inAmount: "0", outAmount: "0", ...o });
  it("pending/open are not terminal", () => { for (const s of ["pending", "open", "pendingClose"]) { const r = reconcileOrder(st({ status: s }), 100n); expect(r.terminal).toBe(false); } });
  it("full fill", () => { const r = reconcileOrder(st({ status: "closed", inAmount: "100", outAmount: "300" }), 100n); expect(r.phase).toBe("filled"); expect(r.filledOut).toBe(300n); });
  it("partial fill reports what actually filled and what came back", () => {
    const r = reconcileOrder(st({ status: "closed", inAmount: "40", outAmount: "120", reverts: [{ amount: "60", mint: "m" }] }), 100n);
    expect(r.phase).toBe("partially_filled"); expect(r.filledIn).toBe(40n); expect(r.revertedIn).toBe(60n); expect(r.message).toMatch(/40 of 100/);
  });
  it("not filled, input returned", () => { expect(reconcileOrder(st({ status: "closed", reverts: [{ amount: "100" }] }), 100n).phase).toBe("unfilled_returned"); });
  it("failed and expired are terminal with no spend implied", () => { expect(reconcileOrder(st({ status: "failed" }), 1n).terminal).toBe(true); expect(reconcileOrder(st({ status: "expired" }), 1n).message).toMatch(/Nothing was spent/); });
  it("terminal helper", () => { expect(isTerminal("open")).toBe(false); expect(isTerminal("filled")).toBe(true); });
});
describe("metadata schema (fixture shaped per DFlow docs; NOT a live response)", () => {
  const m = { ticker: "KXSOLMINMON-SOL-26DEC31-5000", status: "active", accounts: { [USDC_MINT]: { yesMint: YES, noMint: NO } } };
  it("extracts mints and settlement currency", () => { const i = outcomeInfo(MarketSchema.parse(m)); expect(i).toMatchObject({ yesMint: YES, noMint: NO, settlesInUsdc: true }); });
  it("flags a non-USDC settlement mint instead of assuming USDC", () => {
    const i = outcomeInfo(MarketSchema.parse({ ...m, accounts: { CASHmint1111: { yesMint: YES, noMint: NO } } })); expect(i.settlesInUsdc).toBe(false); expect(i.settlementMint).toBe("CASHmint1111");
  });
  it("prefers the USDC account when both exist", () => { const i = outcomeInfo(MarketSchema.parse({ ...m, accounts: { CASH: { yesMint: "a", noMint: "b" }, [USDC_MINT]: { yesMint: YES, noMint: NO } } })); expect(i.yesMint).toBe(YES); });
  it("rejects a market with no accounts", () => { expect(() => outcomeInfo(MarketSchema.parse({ ...m, accounts: {} }))).toThrow(/no settlement/); });
});
