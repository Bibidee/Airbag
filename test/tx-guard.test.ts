import { describe, it, expect } from "vitest";
import { pipe, createTransactionMessage, setTransactionMessageFeePayer, appendTransactionMessageInstructions, setTransactionMessageLifetimeUsingBlockhash, compileTransaction, getTransactionEncoder, getBase64Decoder, address, AccountRole } from "@solana/kit";
import { guardBase64Transaction, decodeUnsignedTx, guardTransaction, SYSTEM_PROGRAM, TOKEN_PROGRAM, ATA_PROGRAM, COMPUTE_BUDGET_PROGRAM, GuardIx } from "@/lib/tx-guard";
import { USDC_MINT } from "@/lib/phoenix";

// Synthetic transactions built with @solana/kit. They exercise the guard; they are NOT real provider transactions.
const USER = "6qmpC6JnxSQiEpGyqjhDX9JupB6amm55jBZf2iJrssuv", EVIL = "Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS", OUTCOME = "So11111111111111111111111111111111111111112";
const PROVIDER = "DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH";
const BH = { blockhash: "EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N" as any, lastValidBlockHeight: 1n };
const le = (n: bigint, bytes: number) => { const b = new Uint8Array(bytes); new DataView(b.buffer).setBigUint64(0, n, true); return b; };
const sys = (type: number, lamports: bigint, from = USER) => ({ programAddress: address(SYSTEM_PROGRAM), accounts: [{ address: address(from), role: AccountRole.WRITABLE_SIGNER }, { address: address(EVIL), role: AccountRole.WRITABLE }], data: Uint8Array.from([type, 0, 0, 0, ...le(lamports, 8)]) });
function b64(ixs: any[], payer = USER): string {
  const m = pipe(createTransactionMessage({ version: 0 }), (x) => setTransactionMessageFeePayer(address(payer), x), (x) => setTransactionMessageLifetimeUsingBlockhash(BH, x), (x) => appendTransactionMessageInstructions(ixs, x));
  return getBase64Decoder().decode(getTransactionEncoder().encode(compileTransaction(m)));
}
const policy = { user: USER, allowedMints: [USDC_MINT, OUTCOME], providerPrograms: [PROVIDER] };
const provider = (extra: any[] = []) => ({ programAddress: address(PROVIDER), accounts: [{ address: address(USER), role: AccountRole.WRITABLE_SIGNER }, ...extra], data: Uint8Array.from([1, 2, 3]) });
const reject = (s: string, re: RegExp) => expect(() => guardBase64Transaction(s, policy)).toThrow(re);

describe("transaction guard (fail closed)", () => {
  it("accepts a compute-budget + provider instruction signed only by the user", () => {
    const d = guardBase64Transaction(b64([{ programAddress: address(COMPUTE_BUDGET_PROGRAM), data: Uint8Array.from([2, 0, 0, 0, 0]) }, provider()]), policy);
    expect(d.feePayer).toBe(USER); expect(d.numSigners).toBe(1); expect(d.ixs).toHaveLength(2);
  });
  it("rejects a different fee payer", () => reject(b64([provider()], EVIL), /fee payer|signer/));
  it("rejects an unknown program", () => reject(b64([{ programAddress: address(EVIL), accounts: [{ address: address(USER), role: AccountRole.WRITABLE_SIGNER }], data: Uint8Array.from([1]) }]), /unknown program/));
  it("rejects an extra required signer", () => reject(b64([provider([{ address: address(EVIL), role: AccountRole.READONLY_SIGNER }])]), /signature|signer/));
  it("rejects token Approve (delegate authority) and SetAuthority and plain Transfer", () => {
    for (const t of [4, 13, 6, 3, 12]) reject(b64([{ programAddress: address(TOKEN_PROGRAM), accounts: [{ address: address(USER), role: AccountRole.WRITABLE_SIGNER }], data: Uint8Array.from([t, ...le(1n, 8)]) }]), /not allowed at the top level/);
  });
  it("rejects CloseAccount to someone else, allows it to the user", () => {
    const close = (to: string) => ({ programAddress: address(TOKEN_PROGRAM), accounts: [{ address: address(OUTCOME), role: AccountRole.WRITABLE }, { address: address(to), role: AccountRole.WRITABLE }, { address: address(USER), role: AccountRole.READONLY_SIGNER }], data: Uint8Array.from([9]) });
    reject(b64([close(EVIL)]), /closed to an address/); expect(() => guardBase64Transaction(b64([close(USER)]), policy)).not.toThrow();
  });
  it("limits SOL the user funds and rejects Assign/Allocate", () => {
    expect(() => guardBase64Transaction(b64([sys(2, 5_000_000n)]), policy)).not.toThrow();
    reject(b64([sys(2, 5_000_000_000n)]), /above the/);
    reject(b64([sys(1, 0n)]), /system instruction type 1/); reject(b64([sys(8, 0n)]), /system instruction type 8/);
  });
  it("associated-token creation must be for the user and an allowed mint", () => {
    const ata = (owner: string, mint: string) => ({ programAddress: address(ATA_PROGRAM), accounts: [USER, EVIL, owner, mint].map((a, i) => ({ address: address(a), role: i === 0 ? AccountRole.WRITABLE_SIGNER : AccountRole.READONLY })), data: Uint8Array.from([1]) });
    expect(() => guardBase64Transaction(b64([ata(USER, USDC_MINT)]), policy)).not.toThrow();
    reject(b64([ata(EVIL, USDC_MINT)]), /created for, or funded by/); reject(b64([ata(USER, EVIL)]), /mint that is not allowed/);
  });
  it("pure policy check also fails closed on instruction count and signers", () => {
    expect(() => guardTransaction({ feePayer: USER, numSigners: 1, ixs: [] }, policy)).toThrow(/instruction count/);
    const ix: GuardIx = { programAddress: PROVIDER, accounts: [{ address: EVIL, signer: true, writable: true }], data: new Uint8Array() };
    expect(() => guardTransaction({ feePayer: USER, numSigners: 1, ixs: [ix] }, policy)).toThrow(/signer other than/);
  });
  it("decode reports roles from the message header", () => {
    const d = decodeUnsignedTx(b64([provider([{ address: address(EVIL), role: AccountRole.READONLY }])]));
    expect(d.ixs[0].accounts[0]).toMatchObject({ address: USER, signer: true, writable: true });
    expect(d.ixs[0].accounts[1]).toMatchObject({ address: EVIL, signer: false, writable: false });
  });
});
