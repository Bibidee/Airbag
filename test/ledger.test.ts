import { describe, expect, it } from "vitest";
import { addSig, ensureOrder, linkedSigs, ordersNewestFirst, parseLedger } from "../lib/ledger";
import { reconcileConversions, reconcileDeposits, unlinkedDeposits } from "../lib/reconcile";
const O1 = "1".repeat(43), O2 = "2".repeat(43), S1 = "3".repeat(88), S2 = "4".repeat(88);
describe("ledger", () => {
  it("round-trips through JSON and survives a refresh", () => {
    let l = addSig({}, O1, "dep", S1, 5); l = addSig(l, O2, "conv", S2, 9);
    const back = parseLedger(JSON.stringify(l));
    expect(back[O1].dep).toEqual([S1]); expect(back[O2].conv).toEqual([S2]);
  });
  it("keeps orders separate and lists them newest first", () => {
    let l = ensureOrder({}, O1, 1); l = ensureOrder(l, O2, 2);
    expect(ordersNewestFirst(l)).toEqual([O2, O1]);
    l = addSig(l, O1, "dep", S1); expect(l[O2].dep).toEqual([]);
    expect(linkedSigs(l)).toEqual([S1]);
  });
  it("dedupes and rejects garbage / tampered input", () => {
    let l = addSig({}, O1, "dep", S1); l = addSig(l, O1, "dep", S1); expect(l[O1].dep).toHaveLength(1);
    expect(addSig({}, "not-a-key", "dep", S1)).toEqual({}); expect(parseLedger("{bad")).toEqual({}); expect(parseLedger('{"x":{"dep":["<script>"]}}')).toEqual({});
    expect(parseLedger(JSON.stringify({ [O1]: { dep: ["nope", S1], conv: "x", at: "y" } }))[O1]).toEqual({ dep: [S1], conv: [], at: 0 });
  });
});
describe("reconcile", () => {
  it("counts only confirmed successful swaps/deposits and flags unconfirmed ones as pending", () => {
    const c = reconcileConversions([{ sig: "a", status: "ok", usdcMicro: 9n, jupusdMicro: -10n }, { sig: "b", status: "failed", usdcMicro: 99n, jupusdMicro: -99n }, { sig: "c", status: "unconfirmed", usdcMicro: 0n, jupusdMicro: 0n }, { sig: "a", status: "ok", usdcMicro: 9n, jupusdMicro: -10n }]);
    expect(c).toEqual({ convertedJupusdMicro: 10n, convertedUsdcMicro: 9n, pending: 1 });
    const d = reconcileDeposits([{ sig: "a", status: "ok", usdcMicro: -7n, jupusdMicro: 0n }, { sig: "b", status: "failed", usdcMicro: -7n, jupusdMicro: 0n }, { sig: "c", status: "unconfirmed", usdcMicro: 0n, jupusdMicro: 0n }]);
    expect(d).toEqual({ depositedMicro: 7n, pending: 1 });
  });
  it("a swap that did not turn JupUSD into USDC is not a conversion", () => {
    expect(reconcileConversions([{ sig: "a", status: "ok", usdcMicro: 5n, jupusdMicro: 0n }]).convertedUsdcMicro).toBe(0n);
  });
  it("unlinked Phoenix deposits after the fill count; earlier, failed, linked or non-Phoenix ones do not", () => {
    const tx = (o: any) => ({ sig: "x", slot: 100, ok: true, usdcMicro: -5n, touchesPhoenix: true, ...o });
    const r = unlinkedDeposits([tx({ sig: "a" }), tx({ sig: "b", slot: 50 }), tx({ sig: "c", ok: false }), tx({ sig: "d" }), tx({ sig: "e", touchesPhoenix: false }), tx({ sig: "f", usdcMicro: 5n }), tx({ sig: "g" })], 90, new Set(["d"]), new Set(["g"]));
    expect(r).toBe(5n);
  });
});
