/**
 * Pre-signing transaction guard. NOTHING here signs or sends. It decodes an UNSIGNED transaction a provider (Jupiter, Phoenix SDK, legacy DFlow)
 * handed us and refuses, by throwing, unless it matches a strict policy. Fail closed: anything we cannot positively verify
 * (address-lookup tables, unknown instruction types, unknown programs, extra signers) is rejected.
 *
 * Limits, stated plainly: we cannot know a token account's owner or a program's internal behaviour from the bytes alone.
 * For allow-listed provider programs the guard therefore enforces who signs, who pays, which programs run, which mints are
 * named and that no authority-granting or fund-moving primitive is present at the top level; amounts and prices are enforced
 * separately by validateOrder() on the quote, and the wallet shows the user a simulation before signing.
 */
import { getTransactionDecoder, getCompiledTransactionMessageDecoder, getBase64Encoder } from "@solana/kit";

export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const COMPUTE_BUDGET_PROGRAM = "ComputeBudget111111111111111111111111111111";

export interface GuardAccount { address: string; signer: boolean; writable: boolean }
export interface GuardIx { programAddress: string; accounts: GuardAccount[]; data: Uint8Array }
export interface DecodedTx { feePayer: string; numSigners: number; ixs: GuardIx[] }

export interface GuardPolicy {
  /** the connected wallet: fee payer and the ONLY allowed signer */
  user: string;
  /** provider programs (e.g. DFlow's) in addition to the built-ins; empty = built-ins only. Unknown program => reject. */
  providerPrograms?: readonly string[];
  /** Extra READ-ONLY signers a provider may require (e.g. a keeper authority). They can never be writable or spend. */
  extraSigners?: readonly string[];
  /** mints that may be named by token / ATA instructions (e.g. USDC and the verified outcome mint) */
  allowedMints: readonly string[];
  /** native SOL the user may fund (account rent, fees). Default 0.01 SOL. */
  maxLamportsFromUser?: bigint;
}

const u32 = (d: Uint8Array, o = 0) => new DataView(d.buffer, d.byteOffset, d.byteLength).getUint32(o, true);
const u64 = (d: Uint8Array, o = 0) => new DataView(d.buffer, d.byteOffset, d.byteLength).getBigUint64(o, true);

/** Decode a base64 unsigned transaction. Throws on address-lookup tables (accounts would be unverifiable). */
export function decodeUnsignedTx(b64: string): DecodedTx {
  const raw = getBase64Encoder().encode(b64);
  const tx = getTransactionDecoder().decode(raw);
  const msg: any = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  if ((msg.addressTableLookups ?? []).length > 0) throw new Error("Transaction guard: address lookup tables are not supported; the full account list cannot be verified, so it is rejected.");
  const keys: string[] = msg.staticAccounts.map(String);
  const { numSignerAccounts, numReadonlySignerAccounts, numReadonlyNonSignerAccounts } = msg.header;
  const acct = (i: number): GuardAccount => ({
    address: keys[i], signer: i < numSignerAccounts,
    writable: i < numSignerAccounts ? i < numSignerAccounts - numReadonlySignerAccounts : i < keys.length - numReadonlyNonSignerAccounts,
  });
  const ixs: GuardIx[] = msg.instructions.map((ix: any) => ({ programAddress: keys[ix.programAddressIndex], accounts: (ix.accountIndices ?? []).map(acct), data: Uint8Array.from(ix.data ?? []) }));
  return { feePayer: keys[0], numSigners: numSignerAccounts, ixs };
}

export function guardTransaction(tx: DecodedTx, p: GuardPolicy): void {
  const fail = (m: string): never => { throw new Error(`Transaction guard: ${m}`); };
  const cap = p.maxLamportsFromUser ?? 10_000_000n;
  const mints = new Set(p.allowedMints);
  const providers = new Set(p.providerPrograms ?? []);
  const builtin = new Set([SYSTEM_PROGRAM, TOKEN_PROGRAM, ATA_PROGRAM, COMPUTE_BUDGET_PROGRAM]);

  if (tx.feePayer !== p.user) fail("the fee payer is not the connected wallet");
  const extra = new Set(p.extraSigners ?? []);
  if (tx.numSigners !== 1 + extra.size && tx.numSigners !== 1) fail(`${tx.numSigners} signatures are required; only the connected wallet (and pinned provider co-signers) may sign`);
  if (tx.ixs.length === 0 || tx.ixs.length > 24) fail(`unexpected instruction count ${tx.ixs.length}`);

  for (const ix of tx.ixs) {
    const prog = ix.programAddress;
    for (const a of ix.accounts) if (a.signer && a.address !== p.user) { if (!extra.has(a.address)) fail(`instruction requires a signer other than the connected wallet (${a.address})`); if (a.writable) fail(`pinned co-signer ${a.address} is writable`); }
    if (prog === COMPUTE_BUDGET_PROGRAM) continue;

    if (prog === SYSTEM_PROGRAM) {
      const t = ix.data.length >= 4 ? u32(ix.data) : -1;
      if (t === 0 || t === 2) { // CreateAccount / Transfer
        const from = ix.accounts[0]?.address; const lamports = t === 0 ? u64(ix.data, 4) : u64(ix.data, 4);
        if (from !== p.user) fail("a system instruction spends SOL from an account other than the connected wallet");
        if (lamports > cap) fail(`a system instruction moves ${lamports} lamports, above the ${cap} limit`);
        continue;
      }
      fail(`system instruction type ${t} is not allowed`);
    }

    if (prog === TOKEN_PROGRAM) {
      const t = ix.data[0];
      if (t === 17 || t === 18 || t === 16 || t === 1) continue; // SyncNative, InitializeAccount3, InitializeAccount2, InitializeAccount
      if (t === 9) { // CloseAccount: remaining lamports must return to the user
        if (ix.accounts[1]?.address !== p.user) fail("a token account is closed to an address other than the connected wallet"); continue;
      }
      // Approve(4/13), SetAuthority(6), Transfer(3/12), Burn, MintTo, Revoke...: never at the top level of a transaction we present.
      fail(`token instruction type ${t} (approve/transfer/authority change) is not allowed at the top level`);
    }

    if (prog === ATA_PROGRAM) {
      const [payer, , owner, mint] = ix.accounts;
      if (ix.data.length > 1 || (ix.data[0] ?? 0) > 1) fail("unexpected associated-token instruction");
      if (payer?.address !== p.user || owner?.address !== p.user) fail("an associated token account would be created for, or funded by, an address other than the connected wallet");
      if (!mint || !mints.has(mint.address)) fail("an associated token account is created for a mint that is not allowed");
      continue;
    }

    if (providers.has(prog)) continue; // allow-listed provider program; its effect is bounded by the checks above and validateOrder()
    if (!builtin.has(prog)) fail(`unknown program ${prog}`);
  }
}

/** decode + guard in one call. */
export function guardBase64Transaction(b64: string, p: GuardPolicy): DecodedTx { const d = decodeUnsignedTx(b64); guardTransaction(d, p); return d; }

/** Fetches the address list of an on-chain address lookup table. Injected so the guard stays pure and testable. */
export type LookupFetcher = (tableAddress: string) => Promise<string[]>;

/**
 * Like decodeUnsignedTx, but RESOLVES address lookup tables through `fetchTable`, so the full account list is verified
 * (a lookup-loaded account is never a signer; program ids must be static). Any resolution failure rejects the transaction.
 */
export async function decodeUnsignedTxResolved(b64: string, fetchTable: LookupFetcher): Promise<DecodedTx> {
  const raw = getBase64Encoder().encode(b64);
  const tx = getTransactionDecoder().decode(raw);
  const msg: any = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  const staticKeys: string[] = msg.staticAccounts.map(String);
  const writableLoaded: string[] = [], readonlyLoaded: string[] = [];
  for (const l of msg.addressTableLookups ?? []) {
    let table: string[];
    try { table = await fetchTable(String(l.lookupTableAddress)); } catch { throw new Error("Transaction guard: an address lookup table could not be resolved, so the full account list cannot be verified."); }
    for (const i of l.writableIndexes ?? []) { const a = table[i]; if (!a) throw new Error("Transaction guard: lookup index out of range."); writableLoaded.push(a); }
    for (const i of l.readonlyIndexes ?? []) { const a = table[i]; if (!a) throw new Error("Transaction guard: lookup index out of range."); readonlyLoaded.push(a); }
  }
  const keys = [...staticKeys, ...writableLoaded, ...readonlyLoaded];
  const { numSignerAccounts, numReadonlySignerAccounts, numReadonlyNonSignerAccounts } = msg.header;
  const nStatic = staticKeys.length;
  const acct = (i: number): GuardAccount => {
    if (i < nStatic) return { address: keys[i], signer: i < numSignerAccounts, writable: i < numSignerAccounts ? i < numSignerAccounts - numReadonlySignerAccounts : i < nStatic - numReadonlyNonSignerAccounts };
    return { address: keys[i], signer: false, writable: i < nStatic + writableLoaded.length };
  };
  const ixs: GuardIx[] = msg.instructions.map((ix: any) => {
    if (ix.programAddressIndex >= nStatic) throw new Error("Transaction guard: a program id is loaded from a lookup table; rejected.");
    return { programAddress: keys[ix.programAddressIndex], accounts: (ix.accountIndices ?? []).map(acct), data: Uint8Array.from(ix.data ?? []) };
  });
  return { feePayer: keys[0], numSigners: numSignerAccounts, ixs };
}

export async function guardBase64TransactionResolved(b64: string, p: GuardPolicy, fetchTable: LookupFetcher): Promise<DecodedTx> { const d = await decodeUnsignedTxResolved(b64, fetchTable); guardTransaction(d, p); return d; }
