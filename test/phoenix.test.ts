import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseTraderState, verifyDepositIxs, PROGRAMS, isCredited, IxLike } from "@/lib/phoenix";
import { liqPriceLong } from "@/lib/liq";

const fx = JSON.parse(readFileSync("test/fixtures/trader-one-position.json", "utf8"));
const dep = JSON.parse(readFileSync("test/fixtures/deposit-ixs.json", "utf8"));
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

// A clean V1-eligible account built from the real snapshot's structure
function eligible() {
  const s = clone(fx); const sub = s.snapshot.subaccounts[0];
  sub.spotCollaterals = sub.spotCollaterals.map((c: any) => ({ ...c, balance: "0" }));
  sub.collateral = "200000000"; sub.orders = [];
  sub.positions[0].basePositionLots = "1428"; // 14.28 SOL
  sub.positions[0].entryPriceUsd = "70";
  sub.positions[0].conditionalStopLossTriggers = []; sub.positions[0].conditionalTakeProfitTriggers = [];
  sub.margin.positions.SOL.liquidationPrice = { value: 571400, decimals: 4, ui: "57.14" };
  return s;
}

describe("parseTraderState (V1 scope)", () => {
  it("accepts a single SOL long on USDC collateral and uses Phoenix's liquidation price", () => {
    const r = parseTraderState(eligible(), 65); expect(r.ok).toBe(true); if (!r.ok) return;
    expect(r.position.sizeSol).toBeCloseTo(14.28, 6); expect(r.position.liqSource).toBe("phoenix"); expect(r.position.liqPrice).toBeCloseTo(57.14, 4);
    expect(r.position.subaccountIndex).toBe(0);
    // calibrated perp reproduces Phoenix's number
    expect(liqPriceLong(r.position.perp)).toBeCloseTo(57.14, 6);
    expect(r.position.distanceToLiqPct).toBeCloseTo(((65 - 57.14) / 65) * 100, 6);
  });
  it("rejects the REAL captured account: it holds SOL spot collateral and resting orders", () => {
    const r = parseTraderState(fx, 59.2); expect(r.ok).toBe(false); if (r.ok) return;
    const codes = r.rejections.map((x) => x.code); expect(codes).toContain("spot_collateral");
  });
  it("rejects shorts", () => { const s = eligible(); s.snapshot.subaccounts[0].positions[0].basePositionLots = "-1428"; const r = parseTraderState(s, 65); expect(!r.ok && r.rejections.map((x) => x.code)).toContain("short"); });
  it("rejects non-SOL positions", () => { const s = eligible(); s.snapshot.subaccounts[0].positions[0].symbol = "BTC"; const r = parseTraderState(s, 65); expect(!r.ok && r.rejections.map((x) => x.code)).toContain("not_sol"); });
  it("rejects resting orders", () => { const s = eligible(); s.snapshot.subaccounts[0].orders = [{}]; const r = parseTraderState(s, 65); expect(!r.ok && r.rejections.map((x) => x.code)).toContain("open_orders"); });
  it("rejects extra positions", () => { const s = eligible(); s.snapshot.subaccounts[0].positions.push({ ...s.snapshot.subaccounts[0].positions[0], symbol: "ETH" }); const r = parseTraderState(s, 65); expect(!r.ok && r.rejections.map((x) => x.code)).toContain("multiple_positions"); });
  it("empty / no position", () => {
    expect((parseTraderState({ snapshot: { subaccounts: [] } }, 65) as any).rejections[0].code).toBe("no_account");
    const s = eligible(); s.snapshot.subaccounts[0].positions = []; expect((parseTraderState(s, 65) as any).rejections[0].code).toBe("no_position");
  });
  it("refuses to guess between two accounts holding SOL longs", () => {
    const s = eligible(); const b = clone(s.snapshot.subaccounts[0]); b.subaccountIndex = 3; s.snapshot.subaccounts.push(b);
    const r = parseTraderState(s, 65); expect(!r.ok && r.rejections[0].code).toBe("ambiguous_accounts");
    expect(parseTraderState(s, 65, 2, { subaccountIndex: 3 }).ok).toBe(true);
  });
  it("falls back to the local model (and says so) when Phoenix returns no liquidation price", () => {
    const s = eligible(); delete s.snapshot.subaccounts[0].margin.positions.SOL.liquidationPrice;
    const r = parseTraderState(s, 65); expect(r.ok && r.position.liqSource).toBe("model");
  });
  it("notes conditional orders on the position", () => {
    const s = eligible(); s.snapshot.subaccounts[0].positions[0].conditionalStopLossTriggers = [{}];
    const r = parseTraderState(s, 65); expect(r.ok && r.notes.join(" ")).toMatch(/conditional/);
  });
});

// decoders: real Rise decoders (little-endian u64 at the start of the data for both instructions)
import { getDepositFundsDecoder, getEmberDepositDecoder } from "@ellipsis-labs/rise";
const decoders = { ember: (d: Uint8Array) => (getEmberDepositDecoder() as any).decode(d) as bigint, deposit: (d: Uint8Array) => (getDepositFundsDecoder() as any).decode(d) as bigint };
const real = (): IxLike[] => dep.ixs.map((i: any) => ({ programAddress: i.programAddress, accounts: i.accounts, data: Uint8Array.from(i.data.__u8 ?? i.data) }));
const expectOk = { authority: dep.authority, amountMicro: 5_000_000n, traderKey: dep.trader.traderKey };

describe("verifyDepositIxs (against instructions built by the real Rise SDK)", () => {
  it("accepts the genuine SDK output", () => { expect(() => verifyDepositIxs(real(), expectOk, decoders)).not.toThrow(); });
  it("rejects a different authorized amount", () => { expect(() => verifyDepositIxs(real(), { ...expectOk, amountMicro: 5_000_001n }, decoders)).toThrow(/amount/); });
  it("rejects the wrong trader account", () => { expect(() => verifyDepositIxs(real(), { ...expectOk, traderKey: "11111111111111111111111111111111" }, decoders)).toThrow(/trader account/); });
  it("rejects a different signer / authority", () => { expect(() => verifyDepositIxs(real(), { ...expectOk, authority: "So11111111111111111111111111111111111111112" }, decoders)).toThrow(/signer/); });
  it("rejects an extra (e.g. drain) instruction", () => {
    const x = real(); x.push({ programAddress: "11111111111111111111111111111111", accounts: [], data: new Uint8Array() });
    expect(() => verifyDepositIxs(x, expectOk, decoders)).toThrow(/expected 3/);
  });
  it("rejects a substituted program", () => { const x = real(); x[2] = { ...x[2], programAddress: "11111111111111111111111111111111" }; expect(() => verifyDepositIxs(x, expectOk, decoders)).toThrow(/Phoenix program/); });
  it("rejects a tampered amount inside the instruction data", () => {
    const x = real(); const d = Uint8Array.from(x[2].data as Uint8Array); d[d.length - 1] ^= 0x01; x[2] = { ...x[2], data: d };
    expect(() => verifyDepositIxs(x, expectOk, decoders)).toThrow(/amount/);
    const y = real(); const e = Uint8Array.from(y[2].data as Uint8Array); e[0] ^= 0xff; y[2] = { ...y[2], data: e };
    expect(() => verifyDepositIxs(y, expectOk, decoders)).toThrow(/decoded/);
  });
  it("program constants match the SDK output", () => { expect(real().map((i) => i.programAddress)).toEqual([PROGRAMS.ata, PROGRAMS.ember, PROGRAMS.phoenix]); });
});
describe("credit reconciliation", () => {
  it("requires the full delta", () => { expect(isCredited(100n, 150n, 50n)).toBe(true); expect(isCredited(100n, 149n, 50n)).toBe(false); expect(isCredited(100n, 100n, 1n)).toBe(false); });
});

describe("route contract: Rise getTraderStateSnapshot output goes to the parser unchanged", () => {
  it("the real mainnet snapshot fixture (full object) parses to a specific rejection, not no_account", async () => {
    const { readFileSync } = await import("node:fs");
    const raw = JSON.parse(readFileSync(new URL("./fixtures/trader-one-position.json", import.meta.url), "utf8"));
    const r = parseTraderState(raw, 60);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.rejections.map((x) => x.code)).not.toContain("no_account");
  });
});
