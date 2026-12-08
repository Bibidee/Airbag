import { describe, it, expect } from "vitest";
import { newRescue, reduce, Ev, Rescue, timeline } from "@/lib/rescue";

const run = (s: Rescue, evs: Ev[]) => evs.reduce(reduce, s);
const base = () => newRescue(200_000_000n, 100_000_000n);
const toAwaitSale = (s = base()) => run(s, [{ type: "ALERT", reason: "bid", at: 1000 }, { type: "USER_TAP", at: 1500 }, { type: "QUOTE_READY", at: 1600, expectedUsdc: 100_000_000n, quoteAgeMs: 300 }]);
const toUsdc = (received = 99_000_000n) => run(toAwaitSale(), [{ type: "SALE_SIGNED_SUBMITTED", at: 2000, signature: "sigSALE00000", lastValidBlockHeight: 500 }, { type: "SALE_STATUS", at: 4000, phase: "filled" }, { type: "USDC_BALANCE", at: 4500, received }]);

describe("happy path", () => {
  it("records timestamps and only succeeds on credited margin with the position alive", () => {
    let s = toUsdc();
    expect(s.step).toBe("usdc_confirmed"); expect(s.depositAmount).toBe(99_000_000n);
    s = run(s, [{ type: "DEPOSIT_VERIFIED", at: 5000 }, { type: "DEPOSIT_SIGNED_SUBMITTED", at: 6000, signature: "sigDEP000000", lastValidBlockHeight: 600 }]);
    expect(s.step).toBe("deposit_submitted");
    // not yet credited -> still waiting, never "rescued"
    s = reduce(s, { type: "COLLATERAL", at: 6500, collateral: 200_000_000n, positionExists: true });
    expect(s.step).toBe("deposit_submitted");
    s = reduce(s, { type: "COLLATERAL", at: 8000, collateral: 299_000_000n, positionExists: true });
    expect(s.step).toBe("rescued"); expect(s.times.credited).toBe(8000);
    const t = timeline(s); expect(t[5].seconds).toBe(7); expect(t[2].seconds).toBe(2.5);
  });
  it("every step is logged with a timestamp", () => { const s = toUsdc(); expect(s.log.length).toBeGreaterThanOrEqual(5); expect(s.log.every((l) => typeof l.at === "number")).toBe(true); });
});
describe("deposit safety", () => {
  it("never deposits more than the user cap even if more USDC arrived", () => { expect(toUsdc(500_000_000n).depositAmount).toBe(100_000_000n); });
  it("never deposits more than the USDC actually received", () => { expect(toUsdc(40_000_000n).depositAmount).toBe(40_000_000n); });
  it("cannot reach the deposit step before USDC is confirmed", () => {
    let s = toAwaitSale(); s = reduce(s, { type: "DEPOSIT_VERIFIED", at: 3000 }); expect(s.step).toBe("awaiting_sale_signature");
    s = run(s, [{ type: "SALE_SIGNED_SUBMITTED", at: 2000, signature: "s", lastValidBlockHeight: 5 }]); s = reduce(s, { type: "DEPOSIT_VERIFIED", at: 3000 }); expect(s.step).toBe("sale_submitted");
  });
  it("a deposit that fails verification is never offered for signature", () => {
    const s = reduce(toUsdc(), { type: "DEPOSIT_VERIFICATION_FAILED", at: 5000, reason: "amount mismatch" });
    expect(s.step).toBe("deposit_failed"); expect(s.log.at(-1)!.note).toMatch(/NOT shown for signature/);
  });
  it("rejecting the deposit signature keeps funds safe and allows another attempt", () => {
    let s = run(toUsdc(), [{ type: "DEPOSIT_VERIFIED", at: 5000 }, { type: "DEPOSIT_REJECTED_BY_USER", at: 5200 }]);
    expect(s.step).toBe("usdc_confirmed"); expect(s.log.at(-1)!.note).toMatch(/safe in your wallet/);
  });
});
describe("sale failure and partial fills", () => {
  it("rejected sale signature returns to alerted with nothing submitted", () => { const s = reduce(toAwaitSale(), { type: "SALE_REJECTED_BY_USER", at: 1700 }); expect(s.step).toBe("alerted"); expect(s.saleSig).toBeNull(); });
  it("failed/expired/unfilled sale allows retry", () => {
    for (const phase of ["failed", "expired", "unfilled_returned"] as const) {
      const s = run(toAwaitSale(), [{ type: "SALE_SIGNED_SUBMITTED", at: 2000, signature: "s", lastValidBlockHeight: 5 }, { type: "SALE_STATUS", at: 3000, phase }]);
      expect(s.step).toBe("sale_failed"); expect(s.canResubmitSale).toBe(true);
    }
  });
  it("partial fill: deposit only what really arrived", () => {
    const s = run(toAwaitSale(), [{ type: "SALE_SIGNED_SUBMITTED", at: 2000, signature: "s", lastValidBlockHeight: 5 }, { type: "SALE_STATUS", at: 3000, phase: "partially_filled" }, { type: "USDC_BALANCE", at: 3500, received: 30_000_000n }]);
    expect(s.step).toBe("usdc_confirmed"); expect(s.depositAmount).toBe(30_000_000n);
  });
  it("a submitted sale with unknown status is NOT resubmittable until the blockhash expires and the signature is absent", () => {
    let s = run(toAwaitSale(), [{ type: "SALE_SIGNED_SUBMITTED", at: 2000, signature: "s", lastValidBlockHeight: 500 }]);
    s = reduce(s, { type: "BLOCKHEIGHT", at: 2500, height: 400, signatureFoundOnChain: false }); expect(s.canResubmitSale).toBe(false);
    s = reduce(s, { type: "BLOCKHEIGHT", at: 3000, height: 501, signatureFoundOnChain: true }); expect(s.canResubmitSale).toBe(false);
    const expired = reduce(run(toAwaitSale(), [{ type: "SALE_SIGNED_SUBMITTED", at: 2000, signature: "s", lastValidBlockHeight: 500 }]), { type: "BLOCKHEIGHT", at: 3000, height: 501, signatureFoundOnChain: false });
    expect(expired.step).toBe("sale_failed"); expect(expired.canResubmitSale).toBe(true);
  });
});
describe("uncertain confirmation and liquidation", () => {
  const submitted = () => run(toUsdc(), [{ type: "DEPOSIT_VERIFIED", at: 5000 }, { type: "DEPOSIT_SIGNED_SUBMITTED", at: 6000, signature: "d", lastValidBlockHeight: 600 }]);
  it("indefinite deposit error becomes uncertain and cannot be retried blindly", () => {
    const s = reduce(submitted(), { type: "DEPOSIT_TX_ERROR", at: 6500, definitive: false });
    expect(s.step).toBe("uncertain_deposit"); expect(s.canResubmitDeposit).toBe(false); expect(s.log.at(-1)!.note).toMatch(/twice/);
    const s2 = reduce(s, { type: "USER_TAP", at: 7000 }); expect(s2.step).toBe("uncertain_deposit");
  });
  it("uncertain deposit that later shows credit becomes rescued", () => {
    let s = reduce(submitted(), { type: "DEPOSIT_TX_ERROR", at: 6500, definitive: false });
    s = reduce(s, { type: "COLLATERAL", at: 9000, collateral: 299_000_000n, positionExists: true }); expect(s.step).toBe("rescued");
  });
  it("uncertain deposit resolves to retryable only after expiry with no signature on chain", () => {
    let s = reduce(submitted(), { type: "DEPOSIT_TX_ERROR", at: 6500, definitive: false });
    s = reduce(s, { type: "BLOCKHEIGHT", at: 7000, height: 700, signatureFoundOnChain: false }); expect(s.step).toBe("deposit_failed"); expect(s.canResubmitDeposit).toBe(true);
  });
  it("definitive deposit failure leaves USDC in wallet and allows retry", () => {
    const s = reduce(submitted(), { type: "DEPOSIT_TX_ERROR", at: 6500, definitive: true }); expect(s.step).toBe("deposit_failed"); expect(s.canResubmitDeposit).toBe(true);
  });
  it("credit observed after the position is gone is NOT a rescue", () => {
    const s = reduce(submitted(), { type: "COLLATERAL", at: 8000, collateral: 299_000_000n, positionExists: false }); expect(s.step).toBe("liquidated");
  });
  it("liquidation at any point ends in liquidated and cannot be overwritten by later credit", () => {
    let s = reduce(toAwaitSale(), { type: "POSITION_GONE", at: 2000 }); expect(s.step).toBe("liquidated");
    s = reduce(s, { type: "COLLATERAL", at: 3000, collateral: 999n, positionExists: true }); expect(s.step).toBe("liquidated");
  });
  it("ignores events that do not apply instead of coercing state", () => { const s = reduce(base(), { type: "DEPOSIT_VERIFIED", at: 1 }); expect(s.step).toBe("idle"); });
  it("stale quote forces a requote and signs nothing", () => {
    let s = run(base(), [{ type: "ALERT", reason: "proximity", at: 1 }, { type: "USER_TAP", at: 2 }, { type: "QUOTE_STALE", at: 3 }]); expect(s.step).toBe("requoting"); expect(s.saleSig).toBeNull();
  });
});

describe("authorization cap", () => {
  it("AUTHORIZE sets the deposit cap only before money moves", () => {
    let s = reduce(newRescue(100_000_000n, 0n), { type: "AUTHORIZE", at: 1, cap: 50_000_000n });
    expect(s.userCap).toBe(50_000_000n);
    s = reduce(s, { type: "ALERT", reason: "bid", at: 2 });
    s = reduce(s, { type: "USER_TAP", at: 3 });
    const before = s.userCap;
    s = reduce(s, { type: "AUTHORIZE", at: 4, cap: 999_000_000n });
    expect(s.userCap).toBe(before);
  });
});
