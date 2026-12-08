import { describe, it, expect } from "vitest";
import { effectsFor } from "../lib/effects";
const tb = (i: number, mint: string, owner: string, amount: string) => ({ accountIndex: i, mint, owner, uiTokenAmount: { amount } });
describe("effects reconciliation", () => {
  it("counts only the owner's token accounts, per mint", () => {
    const e = effectsFor("ME", ["ME", "x"], { err: null, preTokenBalances: [tb(1, "USDC", "ME", "100"), tb(2, "USDC", "OTHER", "999")], postTokenBalances: [tb(1, "USDC", "ME", "40"), tb(2, "USDC", "OTHER", "1099"), tb(3, "JUP", "ME", "5")], preBalances: [1000, 0], postBalances: [900, 0] });
    expect(e).toEqual({ ok: true, tokenDeltaMicro: { USDC: "-60", JUP: "5" }, lamportsDelta: "-100" });
  });
  it("flags a failed transaction", () => { expect(effectsFor("ME", ["ME"], { err: { InstructionError: [0, "x"] } }).ok).toBe(false); });
});
