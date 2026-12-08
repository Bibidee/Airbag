"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { getWallets } from "@wallet-standard/app";

export type Acct = { address: string; label: string; readOnly: boolean };
type Ctx = { acct: Acct | null; wallets: any[]; err: string | null; modal: boolean; openModal: () => void; closeModal: () => void; connect: (w: any) => Promise<void>; watch: (addr: string) => void; disconnect: () => void };
const C = createContext<Ctx | null>(null);
export const useWallet = () => { const c = useContext(C); if (!c) throw new Error("WalletProvider missing"); return c; };
export const isAddr = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim());
export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [acct, setAcct] = useState<Acct | null>(null);
  const [wallets, setWallets] = useState<any[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [modal, setModal] = useState(false);
  useEffect(() => {
    const api = getWallets(); const pick = () => setWallets(api.get().filter((w: any) => w.features["standard:connect"] && w.chains.some((c: string) => c.startsWith("solana:"))));
    pick(); const off = api.on("register", pick); return () => { off(); };
  }, []);
  // Only public, read-only addresses are remembered (session only). Wallet sessions are never restored without a fresh approval.
  useEffect(() => { try { const a = sessionStorage.getItem("airbag:watch"); if (a && isAddr(a)) setAcct({ address: a, label: "Read-only address", readOnly: true }); } catch {} }, []);
  const connect = useCallback(async (w: any) => {
    setErr(null);
    try { const { accounts } = await w.features["standard:connect"].connect(); const a = accounts[0]; if (!a) throw new Error("No account returned"); setAcct({ address: a.address, label: w.name, readOnly: false }); setModal(false); }
    catch (e) { setErr(`Wallet connection ${/reject|denied|cancel/i.test(String((e as Error).message)) ? "was declined" : "failed"}.`); }
  }, []);
  const watch = useCallback((addr: string) => { const a = addr.trim(); if (!isAddr(a)) return; setAcct({ address: a, label: "Read-only address", readOnly: true }); try { sessionStorage.setItem("airbag:watch", a); } catch {} setModal(false); }, []);
  const disconnect = useCallback(() => { setAcct(null); try { sessionStorage.removeItem("airbag:watch"); } catch {} }, []);
  const v = useMemo(() => ({ acct, wallets, err, modal, openModal: () => { setErr(null); setModal(true); }, closeModal: () => setModal(false), connect, watch, disconnect }), [acct, wallets, err, modal, connect, watch, disconnect]);
  return <C.Provider value={v}>{children}</C.Provider>;
}
