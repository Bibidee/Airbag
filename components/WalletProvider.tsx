"use client";
import { createContext, useRef, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { getWallets } from "@wallet-standard/app";
import { getBase64Decoder, getBase64Encoder, getBase58Decoder } from "@solana/kit";

export type Acct = { address: string; label: string; readOnly: boolean };
type Ctx = { signTransaction: (b64: string) => Promise<string>; signAndSend: (b64: string) => Promise<string>; canSign: boolean; acct: Acct | null; wallets: any[]; err: string | null; modal: boolean; openModal: () => void; closeModal: () => void; connect: (w: any) => Promise<void>; watch: (addr: string) => void; disconnect: () => void };
const C = createContext<Ctx | null>(null);
export const useWallet = () => { const c = useContext(C); if (!c) throw new Error("WalletProvider missing"); return c; };
export const isAddr = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim());
export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [acct, setAcct] = useState<Acct | null>(null);
  const [wallets, setWallets] = useState<any[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [modal, setModal] = useState(false);
  const live = useRef<{ wallet: any; account: any } | null>(null);
  useEffect(() => {
    const api = getWallets(); const pick = () => setWallets(api.get().filter((w: any) => w.features["standard:connect"] && w.chains.some((c: string) => c.startsWith("solana:"))));
    pick(); const off = api.on("register", pick); return () => { off(); };
  }, []);
  // Only public, read-only addresses are remembered (session only). Wallet sessions are never restored without a fresh approval.
  useEffect(() => { try { const a = sessionStorage.getItem("wicklift:watch"); if (a && isAddr(a)) setAcct({ address: a, label: "Read-only address", readOnly: true }); } catch {} }, []);
  const connect = useCallback(async (w: any) => {
    setErr(null);
    try { const { accounts } = await w.features["standard:connect"].connect(); const a = accounts[0]; if (!a) throw new Error("No account returned"); live.current = { wallet: w, account: a }; setAcct({ address: a.address, label: w.name, readOnly: false }); setModal(false); }
    catch (e) { setErr(`Wallet connection ${/reject|denied|cancel/i.test(String((e as Error).message)) ? "was declined" : "failed"}.`); }
  }, []);
  const watch = useCallback((addr: string) => { const a = addr.trim(); if (!isAddr(a)) return; setAcct({ address: a, label: "Read-only address", readOnly: true }); try { sessionStorage.setItem("wicklift:watch", a); } catch {} setModal(false); }, []);
  const disconnect = useCallback(() => { live.current = null; setAcct(null); try { sessionStorage.removeItem("wicklift:watch"); } catch {} }, []);
  const chainOf = (a: any) => ((a.chains as string[] | undefined) ?? []).find((c) => c === "solana:mainnet") ?? "solana:mainnet";
  /** Ask the user's own wallet to sign an unsigned base64 transaction. Returns the signed base64 transaction. Never signs anything silently. */
  const signTransaction = useCallback(async (b64: string) => {
    const l = live.current; const f = l?.wallet.features["solana:signTransaction"]; if (!l || !f) throw new Error("This wallet cannot sign transactions here.");
    const [out] = await f.signTransaction({ account: l.account, transaction: getBase64Encoder().encode(b64), chain: chainOf(l.account) });
    return getBase64Decoder().decode(out.signedTransaction);
  }, []);
  /** Ask the wallet to sign AND submit (used for the Phoenix deposit). Returns the signature (base58). */
  const signAndSend = useCallback(async (b64: string) => {
    const l = live.current; const f = l?.wallet.features["solana:signAndSendTransaction"]; if (!l || !f) throw new Error("This wallet cannot sign and send transactions here.");
    const [out] = await f.signAndSendTransaction({ account: l.account, transaction: getBase64Encoder().encode(b64), chain: chainOf(l.account) });
    return getBase58Decoder().decode(out.signature);
  }, []);
  const canSign = !!acct && !acct.readOnly && !!live.current && !!live.current.wallet.features["solana:signTransaction"];
  const v = useMemo(() => ({ signTransaction, signAndSend, canSign, acct, wallets, err, modal, openModal: () => { setErr(null); setModal(true); }, closeModal: () => setModal(false), connect, watch, disconnect }), [acct, wallets, err, modal, connect, watch, disconnect, signTransaction, signAndSend, canSign]);
  return <C.Provider value={v}>{children}</C.Provider>;
}
