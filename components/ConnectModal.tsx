"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { isAddr, short, useWallet } from "./WalletProvider";
import { Turnstile } from "./ui/Turnstile";

const SUGGEST = [
  { name: "Phantom", url: "https://phantom.app/download", c: "#AB9FF2" },
  { name: "Solflare", url: "https://solflare.com/download", c: "#FC8F1E" },
  { name: "Backpack", url: "https://backpack.app/downloads", c: "#E33E3F" },
];
const Dot = ({ c }: { c: string }) => <span className="grid h-9 w-9 place-items-center rounded-xl text-sm font-bold text-white" style={{ background: c }} aria-hidden="true" />;

export function ConnectModal() {
  const { modal, closeModal, wallets, connect, watch, acct, disconnect, err } = useWallet();
  const [addr, setAddr] = useState("");
  const [cfg, setCfg] = useState<{ emailSignup: boolean; turnstileSiteKey: string | null } | null>(null);
  const [email, setEmail] = useState(""); const [tok, setTok] = useState<string | null>(null); const [mail, setMail] = useState<{ ok?: boolean; msg?: string; busy?: boolean }>({});
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const onTok = useCallback((t: string | null) => setTok(t), []);
  useEffect(() => { if (modal && !cfg) fetch("/api/config").then((r) => r.json()).then(setCfg).catch(() => setCfg({ emailSignup: false, turnstileSiteKey: null })); }, [modal, cfg]);
  useEffect(() => {
    if (!modal) return; const prev = document.activeElement as HTMLElement | null; document.body.style.overflow = "hidden";
    const f = () => ref.current?.querySelectorAll<HTMLElement>("button, input, a[href]"); setTimeout(() => f()?.[0]?.focus(), 30);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") closeModal(); if (e.key === "Tab") { const n = Array.from(f() ?? []); if (!n.length) return; const first = n[0], last = n[n.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } } };
    document.addEventListener("keydown", key); return () => { document.removeEventListener("keydown", key); document.body.style.overflow = ""; prev?.focus(); };
  }, [modal, closeModal]);
  if (!modal) return null;
  const names = new Set(wallets.map((w) => w.name));
  async function sendEmail(e: React.FormEvent) {
    e.preventDefault(); setMail({ busy: true });
    try { const r = await fetch("/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, token: tok }) }); const j = await r.json();
      setMail(r.ok ? { ok: true, msg: "Saved. Alerts are not live yet; we only store your address and will email you when they launch." } : { ok: false, msg: j.error ?? "Could not save." }); if (r.ok) setEmail(""); }
    catch { setMail({ ok: false, msg: "Network error. Try again." }); }
  }
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center" role="presentation">
      <div className="fade-in absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={closeModal} />
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="cm-title" className="sheet-in themed relative z-10 max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border border-line bg-card p-5 shadow-[var(--shadow-lg)] sm:max-w-md sm:rounded-3xl sm:p-7">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div><h2 id="cm-title" className="h-xl text-3xl">{acct ? "Connected" : "Connect"}</h2><p className="mt-1 text-sm mute">{acct ? acct.label : "Your keys never leave your wallet. We only see your public address."}</p></div>
          <button onClick={closeModal} aria-label="Close" className="btn grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line hover:bg-paper-2"><svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" fill="none"><path d="M5 5l14 14M19 5L5 19" /></svg></button>
        </div>
        {acct ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-line bg-paper p-4"><p className="eyebrow">{acct.readOnly ? "Read-only · no signing possible" : "Wallet"}</p><p className="num mt-1 break-all text-sm">{acct.address}</p></div>
            <div className="flex gap-2">
              <button className="btn flex-1 rounded-full border border-line px-4 py-3 text-sm font-semibold hover:bg-paper-2" onClick={() => { navigator.clipboard?.writeText(acct.address); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied ✓" : `Copy ${short(acct.address)}`}</button>
              <button className="btn flex-1 rounded-full bg-ink px-4 py-3 text-sm font-semibold text-paper" onClick={() => { disconnect(); closeModal(); }}>Disconnect</button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <section aria-label="Wallets" className="space-y-2">
              <p className="eyebrow">Wallets</p>
              {wallets.map((w) => <button key={w.name} onClick={() => connect(w)} className="btn flex w-full items-center gap-3 rounded-2xl border border-line bg-paper px-4 py-3 text-left font-semibold hover:border-ink">{w.icon ? <img src={w.icon} alt="" width={36} height={36} className="rounded-xl" /> : <Dot c="#888" />}<span className="flex-1">{w.name}</span><span className="rounded-full bg-safe-bg px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-safe">Detected</span></button>)}
              {SUGGEST.filter((s) => !names.has(s.name)).map((s) => <a key={s.name} href={s.url} target="_blank" rel="noopener noreferrer" className="btn flex w-full items-center gap-3 rounded-2xl border border-dashed border-line px-4 py-3 text-ink-2 hover:border-ink"><Dot c={s.c} /><span className="flex-1 font-medium">{s.name}</span><span className="text-xs mute">Install ↗</span></a>)}
            </section>
            <section aria-label="Read-only" className="space-y-2">
              <p className="eyebrow">Just look · read-only</p>
              <form onSubmit={(e) => { e.preventDefault(); watch(addr); }} className="flex gap-2">
                <label className="sr-only" htmlFor="cm-addr">Solana address</label>
                <input id="cm-addr" value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="Paste a Solana address" autoComplete="off" spellCheck={false} className="num min-w-0 flex-1 rounded-xl border border-line bg-paper px-3 py-3 text-sm" />
                <button disabled={!isAddr(addr)} className="btn rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-paper disabled:opacity-40">Inspect</button>
              </form>
            </section>
            {cfg?.emailSignup && cfg.turnstileSiteKey && (
              <section aria-label="Email alerts" className="space-y-2 border-t border-line pt-5">
                <p className="eyebrow">Email · alert list</p>
                <p className="text-sm mute">Email is for liquidation-risk alerts later, not a login. Your wallet stays your only signer.</p>
                <form onSubmit={sendEmail} className="space-y-3">
                  <label className="sr-only" htmlFor="cm-email">Email</label>
                  <input id="cm-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" autoComplete="email" className="min-w-0 w-full rounded-xl border border-line bg-paper px-3 py-3 text-sm" />
                  <Turnstile siteKey={cfg.turnstileSiteKey} onToken={onTok} />
                  <button disabled={!tok || !email || mail.busy} className="btn w-full rounded-full bg-signal px-4 py-3 text-sm font-semibold text-on-signal disabled:opacity-40">{mail.busy ? "Saving…" : "Join the alert list"}</button>
                  {mail.msg && <p role="status" className={`rounded-xl p-3 text-sm ${mail.ok ? "bg-safe-bg text-safe" : "bg-danger-bg text-danger"}`}>{mail.msg}</p>}
                </form>
              </section>
            )}
            {err && <p role="alert" className="rounded-xl bg-danger-bg p-3 text-sm text-danger">{err}</p>}
            <p className="text-xs mute">Wicklift is noncustodial. It never asks for a seed phrase or private key, and every transaction is signed in your own wallet.</p>
          </div>
        )}
      </div>
    </div>
  );
}
