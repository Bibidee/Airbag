"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { pickStrike, sizeCover, type StrikeQuote } from "@/lib/wicklift";
import { formatUsdc, microFromNumber } from "@/lib/money";
import { useWallet } from "./WalletProvider";
import { convertible, depositable } from "@/lib/proceeds";
import { addSig, ensureOrder, ledgerKey, linkedSigs, ordersNewestFirst, parseLedger, type Ledger } from "@/lib/ledger";
import { assess } from "@/lib/monitor";
import { Card, Row, Tag, usd } from "./WickliftParts";

/**
 * The LIVE purchase / sale / deposit flow (Jupiter prediction route). Every step is an explicit tap that opens the user's own
 * wallet. Nothing is auto-retried. Quotes are estimates until a wallet-confirmed fill; "Rescued" is shown only after Phoenix
 * collateral is observed to have risen with the position still open. NOT yet exercised with real funds (see docs).
 */
type Pos = { authority: string; subaccountIndex: number; liqPrice: number; perp: any; collateralMicro: string };
const fm = (m: bigint, d = 2) => formatUsdc(m, d);
const toQuote = (q: any): StrikeQuote => ({ ticker: q.ticker, strikeUsd: q.strikeUsd, status: q.status, quotedAtMs: q.quotedAtMs, executable: null,
  yesBid: q.yesBid.map((l: any) => ({ priceMicro: BigInt(l.p), qty: BigInt(l.q) })), yesAsk: q.yesAsk.map((l: any) => ({ priceMicro: BigInt(l.p), qty: BigInt(l.q) })) });
async function api(path: string, body?: unknown) {
  const r = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.detail ?? j.error ?? `HTTP ${r.status}`), { code: j.error, uncertain: !!j.uncertain }); return j;
}
const short = (s: string) => `${s.slice(0, 6)}…${s.slice(-4)}`;
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", JUPUSD_MINT = "JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD";
type Eff = { confirmed: boolean; ok?: boolean; tokenDeltaMicro?: Record<string, string>; lamportsDelta?: string };
/** Poll chain data for what a submitted transaction really did to this wallet (not balance polling). */
async function confirmEffects(sig: string, owner: string): Promise<Eff> {
  for (let i = 0; i < 12; i++) { await new Promise((r) => setTimeout(r, 3000)); try { const r = await fetch(`/api/tx-effects?sig=${sig}&owner=${owner}`); if (r.status === 404) continue; const j = await r.json(); if (r.ok) return j; } catch { /* keep polling */ } }
  return { confirmed: false };
}
const effLine = (e: Eff) => !e.confirmed ? "Not confirmed on-chain yet. Do not resubmit; check your wallet and a Solana explorer." : !e.ok ? "The transaction was confirmed but FAILED on-chain. No funds moved except the network fee." : `Confirmed on-chain. Your wallet's USDC changed by ${fm(BigInt(e.tokenDeltaMicro?.[USDC_MINT] ?? "0"))}, JupUSD by ${fm(BigInt(e.tokenDeltaMicro?.[JUPUSD_MINT] ?? "0"))}.`;
type Phase = "idle" | "building" | "review" | "signing" | "submitting" | "submitted" | "failed";

export default function LiveProtect({ pos, mark, onRefresh }: { pos: Pos; mark: number; onRefresh: () => void }) {
  const { acct, canSign, signTransaction, signAndSend } = useWallet();
  const [jm, setJm] = useState<any>(null); const [jerr, setJerr] = useState<string | null>(null);
  const loadJ = useCallback(async () => { try { setJm(await api(`/api/jupiter/markets?liq=${pos.liqPrice}&mark=${mark}`)); setJerr(null); } catch (e) { setJerr((e as Error).message); } }, [pos.liqPrice, mark]);
  useEffect(() => { loadJ(); const i = setInterval(loadJ, 30_000); return () => clearInterval(i); }, [loadJ]);

  const quotes = useMemo(() => (jm?.markets ?? []).filter((m: any) => m.quote).map((m: any) => ({ ...toQuote(m.quote), marketId: m.marketId })), [jm]);
  const pick = useMemo(() => quotes.length || jm ? pickStrike(pos.liqPrice, quotes as StrikeQuote[], { markPrice: mark, nowMs: Date.now() }) : null, [quotes, jm, pos.liqPrice, mark]);
  const size = useMemo(() => pick?.ok ? sizeCover({ position: pos.perp, strike: pick.strike, targetLiq: pick.strike.strikeUsd * 0.85, maxBudget: microFromNumber(33) }) : null, [pick, pos.perp]);
  const marketId = pick?.ok ? (pick.strike.ticker.startsWith("JUP:") ? pick.strike.ticker.slice(4) : null) : null;

  // ---- 1. buy
  const [spend, setSpend] = useState<string>("5");
  useEffect(() => { if (size?.ok) setSpend(String(Math.max(5, Math.ceil(Number(size.premium) / 1e6)))); }, [size?.ok && size.premium]); // eslint-disable-line react-hooks/exhaustive-deps
  const [buy, setBuy] = useState<{ phase: Phase; built?: any; err?: string; sig?: string; status?: string; uncertain?: boolean }>({ phase: "idle" });
  const spendMicro = useMemo(() => { const n = Number(spend); return Number.isFinite(n) && n >= 5 ? microFromNumber(n) : null; }, [spend]);

  async function poll(orderPubkey: string, set: (s: string) => void) {
    for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 3000)); try { const j = await api(`/api/jupiter/status?order=${orderPubkey}`); const s = String(j.order?.status ?? j.order?.data?.status ?? "unknown"); set(s); if (/filled|failed/i.test(s) && !/partial/i.test(s)) return; } catch { /* keep polling */ } }
  }
  async function build() {
    if (!acct || !marketId || !spendMicro) return;
    setBuy({ phase: "building" });
    try { const built = await api("/api/jupiter/order", { kind: "buy", owner: acct.address, marketId, usdcMicro: spendMicro.toString() }); setBuy({ phase: "review", built }); }
    catch (e) { setBuy({ phase: "failed", err: (e as Error).message }); }
  }
  async function signBuy() {
    const built = buy.built; if (!built) return;
    if (Date.now() > (built.ticketExpiresAt ?? 0)) { setBuy({ phase: "failed", err: "This quote is stale (older than 90 seconds). Nothing was sent. Prepare the order again." }); return; }
    setBuy({ phase: "signing", built });
    let signed: string; try { signed = await signTransaction(built.transaction); } catch (e) { setBuy({ phase: "failed", built, err: /reject|denied|cancel/i.test((e as Error).message) ? "You declined in your wallet. Nothing was sent." : (e as Error).message }); return; }
    setBuy({ phase: "submitting", built });
    try { const r = await api("/api/jupiter/execute", { signedTransaction: signed, context: built.execution?.context ?? built.execution, ticket: built.ticket }); const sig = r.result?.signature; setBuy({ phase: "submitted", built, sig, status: String(r.result?.status ?? "submitted") });
      void poll(built.order.orderPubkey, (s) => setBuy((b) => ({ ...b, status: s }))); }
    catch (e) { setBuy({ phase: "failed", built, err: `${(e as Error).message}${(e as any).uncertain ? " The result is UNCERTAIN: check your wallet and Jupiter before doing anything else. Wicklift will not resubmit automatically." : ""}`, uncertain: (e as any).uncertain }); }
  }

  // ---- 2. sell
  const [positions, setPositions] = useState<any[] | null>(null); const [perr, setPerr] = useState<string | null>(null);
  const loadPositions = useCallback(async () => { if (!acct) return; try { const j = await api(`/api/jupiter/status?owner=${acct.address}`); const arr = j.positions?.data ?? j.positions ?? []; setPositions(Array.isArray(arr) ? arr : []); setPerr(null); } catch (e) { setPerr((e as Error).message); } }, [acct]);
  useEffect(() => { if (canSign) loadPositions(); }, [canSign, loadPositions, buy.status]);
  const mine = useMemo(() => (positions ?? []).filter((p) => (jm?.markets ?? []).some((m: any) => m.marketId === p.marketId) && p.isYes !== false), [positions, jm]);
  
  const [sell, setSell] = useState<{ phase: Phase; built?: any; err?: string; status?: string; before?: bigint; received?: bigint | null }>({ phase: "idle" });
  const [rec, setRec] = useState<any>(null); const [perr2, setPerr2] = useState<string | null>(null);
  const [ledger, setLedger] = useState<Ledger>({}); const [orderPk, setOrderPk] = useState<string | null>(null);
  const addr = acct?.address ?? null;
  useEffect(() => { if (!addr) { setLedger({}); return; } try { setLedger(parseLedger(localStorage.getItem(ledgerKey(addr)))); } catch { /* storage optional */ } setOrderPk(null); setRec(null); }, [addr]);
  const saveLedger = (l: Ledger) => { setLedger(l); if (addr) try { localStorage.setItem(ledgerKey(addr), JSON.stringify(l)); } catch { /* storage optional */ } };
  const resumable = ordersNewestFirst(ledger);
  const proceeds = rec ? { usdc: BigInt(rec.proceeds.usdcMicro), jusd: BigInt(rec.proceeds.jupusdMicro), sigs: rec.proceeds.sigs as string[] } : null;
  const convertedJusd = rec ? BigInt(rec.convertedJupusdMicro) : 0n, convertedUsdc = rec ? BigInt(rec.convertedUsdcMicro) : 0n;
  const deposited = rec ? BigInt(rec.depositedMicro) + BigInt(rec.unlinkedDepositMicro) : 0n; const pendingTx = !!rec && (rec.convPending > 0 || rec.depPending > 0);
  const bind = (l: Ledger = ledger, o: string | null = orderPk) => ({ orderPubkey: o, convSigs: o ? l[o]?.conv ?? [] : [], depSigs: o ? l[o]?.dep ?? [] : [], knownLinked: linkedSigs(l) });
  const balance = async () => BigInt((await api(`/api/balance?owner=${acct!.address}`)).usdcMicro);
  async function buildSell(pk: string) {
    setSell({ phase: "building" });
    try { const before = await balance(); const built = await api("/api/jupiter/order", { kind: "sell", owner: acct!.address, positionPubkey: pk }); setSell({ phase: "review", built, before }); }
    catch (e) { setSell({ phase: "failed", err: (e as Error).message }); }
  }
  async function signSell() {
    const { built, before } = sell; if (!built) return;
    if (Date.now() > (built.ticketExpiresAt ?? 0)) { setSell({ phase: "failed", err: "This sale is stale (older than 90 seconds). Nothing was sent. Prepare it again." }); return; }
    setSell({ phase: "signing", built, before });
    let signed: string; try { signed = await signTransaction(built.transaction); } catch (e) { setSell({ phase: "failed", built, before, err: /reject|denied|cancel/i.test((e as Error).message) ? "You declined in your wallet. Nothing was sent." : (e as Error).message }); return; }
    setSell({ phase: "submitting", built, before });
    try { await api("/api/jupiter/execute", { signedTransaction: signed, context: built.execution?.context ?? built.execution, ticket: built.ticket }); setSell({ phase: "submitted", built, before, status: "submitted", received: null }); { const o = built.order.orderPubkey as string; saveLedger(ensureOrder(ledger, o)); setOrderPk(o); setRec(null); }
      void poll(built.order.orderPubkey, (s) => setSell((b) => ({ ...b, status: s }))); }
    catch (e) { setSell({ phase: "failed", built, before, err: `${(e as Error).message}${(e as any).uncertain ? " The result is UNCERTAIN: check your wallet before doing anything else." : ""}` }); }
  }
  /** Proceeds = effects of confirmed transactions that touch THIS sale order, not a wallet-balance difference. */
  async function refreshRec(order: string | null = orderPk, l: Ledger = ledger) {
    if (!order || !addr) return; setPerr2(null);
    try { setRec(await api("/api/jupiter/reconcile", { owner: addr, order, ...bind(l, order) })); } catch (e) { setPerr2((e as Error).message); }
  }
  const measure = () => refreshRec();
  function resume(o: string) { setOrderPk(o); void refreshRec(o, ledger); }
  // ---- 2b. convert JupUSD proceeds to USDC (only if the sale paid JupUSD)
  const [walletJusd, setWalletJusd] = useState<bigint | null>(null);
  const jusd = proceeds && walletJusd !== null ? convertible({ saleJupusdMicro: proceeds.jusd, alreadyConvertedMicro: convertedJusd, walletJupusdMicro: walletJusd }) : null;
  const [conv, setConv] = useState<{ phase: Phase; built?: any; err?: string; before?: bigint; sig?: string; eff?: Eff }>({ phase: "idle" });
  const balances = async () => { const j = await api(`/api/balance?owner=${acct!.address}`); return { usdc: BigInt(j.usdcMicro), jusd: BigInt(j.jupusdMicro ?? "0") }; };
  async function checkJusd() { try { await measure(); const b = await balances(); setWalletJusd(b.jusd); } catch (e) { setConv({ phase: "failed", err: (e as Error).message }); } }
  async function buildConv() {
    if (!jusd || jusd <= 0n) return; setConv({ phase: "building" });
    try { const b = await balances(); const built = await api("/api/jupiter/convert", { owner: acct!.address, jupusdMicro: jusd.toString(), ...bind() }); setConv({ phase: "review", built, before: b.usdc }); }
    catch (e) { setConv({ phase: "failed", err: (e as Error).message }); }
  }
  async function signConv() {
    const { built, before } = conv; if (!built) return; setConv({ phase: "signing", built, before });
    try { const sig = await signAndSend(built.transaction); setConv({ phase: "submitted", built, before, sig }); const l2 = orderPk ? addSig(ledger, orderPk, "conv", sig) : ledger; saveLedger(l2); const eff = await confirmEffects(sig, acct!.address); setConv((c) => ({ ...c, eff })); await refreshRec(orderPk, l2); }
    catch (e) { setConv({ phase: "failed", built, before, err: /reject|denied|cancel/i.test((e as Error).message) ? "You declined in your wallet. Nothing was sent." : `${(e as Error).message} The result may be UNCERTAIN: check your wallet before doing anything else. Wicklift will not resubmit automatically.` }); }
  }

  // ---- live monitor: one actionable status from the mark, your liquidation, your held strike and its live bid
  const held = useMemo(() => { const ms: any[] = jm?.markets ?? []; const hs = mine.map((p) => ms.find((m) => m.marketId === p.marketId)).filter(Boolean); if (!hs.length) return null; const m = hs.reduce((a: any, b: any) => (b.strikeUsd > a.strikeUsd ? b : a)); const bid = m.quote?.yesBid?.[0]?.p; return { strike: m.strikeUsd as number, bid: bid ? Number(bid) / 1e6 : null }; }, [mine, jm]);
  const status = useMemo(() => assess({ mark, liq: pos.liqPrice, strike: held?.strike ?? null, bidUsd: held?.bid ?? null, hasContracts: mine.length > 0 }), [mark, pos.liqPrice, held, mine.length]);
  const [alertsOn, setAlertsOn] = useState(false); const lastLevel = useRef("");
  useEffect(() => { if (!alertsOn || status.level === lastLevel.current) return; lastLevel.current = status.level; if (status.level === "act" || status.level === "critical") { try { new Notification(`Wicklift: ${status.title}`, { body: status.detail }); } catch { /* notifications are best-effort */ } } }, [alertsOn, status]);
  async function enableAlerts() { if (typeof Notification === "undefined") return; const p = Notification.permission === "granted" ? "granted" : await Notification.requestPermission(); setAlertsOn(p === "granted"); }
  // ---- 3. deposit
  const saleUsdc = proceeds ? proceeds.usdc : null;
  const received = saleUsdc === null ? null : saleUsdc + convertedUsdc; // attributable only: sale USDC + USDC from the authorized conversion
  const [cap, setCap] = useState<string>("");
  const depositMicro = useMemo(() => { if (saleUsdc === null) return null; const c = cap && Number(cap) > 0 ? microFromNumber(Number(cap)) : null; const d = depositable({ saleUsdcMicro: saleUsdc, convertedUsdcMicro: convertedUsdc, alreadyDepositedMicro: deposited, capMicro: c }); return d > 0n ? d : null; }, [saleUsdc, convertedUsdc, deposited, cap]);
  const [dep, setDep] = useState<{ phase: Phase; built?: any; err?: string; sig?: string; before?: bigint; amount?: bigint; eff?: Eff; uncertain?: boolean }>({ phase: "idle" });
  async function buildDep() {
    if (!depositMicro) return; setDep({ phase: "building" });
    try { const built = await api("/api/phoenix/deposit", { authority: acct!.address, amountMicro: depositMicro.toString(), subaccountIndex: pos.subaccountIndex, ...bind() }); setDep({ phase: "review", built, amount: depositMicro, before: BigInt(pos.collateralMicro) }); }
    catch (e) { setDep({ phase: "failed", err: (e as Error).message }); }
  }
  async function signDep() {
    const { built, amount, before } = dep; if (!built) return; setDep({ phase: "signing", built, amount, before });
    try { const sig = await signAndSend(built.transaction); setDep({ phase: "submitted", built, amount, before, sig }); const l2 = orderPk ? addSig(ledger, orderPk, "dep", sig) : ledger; saveLedger(l2);
      void confirmEffects(sig, acct!.address).then((eff) => { setDep((d) => ({ ...d, eff })); void refreshRec(orderPk, l2); }); for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 4000)); onRefresh(); } }
    catch (e) { const declined = /reject|denied|cancel/i.test((e as Error).message); setDep({ phase: "failed", built, amount, before, uncertain: !declined, err: declined ? "You declined in your wallet. Nothing was sent." : `${(e as Error).message} The result may be UNCERTAIN: check your wallet and Phoenix before doing anything else. Wicklift will not resubmit automatically.` }); }
  }
  const credited = dep.phase === "submitted" && dep.eff?.ok === true && dep.before !== undefined && dep.amount !== undefined && BigInt(pos.collateralMicro) >= dep.before + dep.amount;

  const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (<div className="rounded-xl border border-line p-3"><div className="mb-2 flex items-center gap-2 text-sm font-semibold"><span className="num grid h-6 w-6 place-items-center rounded-full bg-ink text-xs text-paper">{n}</span>{title}</div>{children}</div>);
  const btn = "btn w-full rounded-xl px-4 py-3 font-semibold disabled:opacity-40";

  return (
    <Card title="Buy protection (Jupiter route)" aside={<Tag kind="real">Live · mainnet</Tag>}>
      <div role="note" className="rounded-xl bg-warn-bg p-3 text-xs text-warn"><b>Read first.</b> This route buys a <b>different contract</b> from the Kalshi one the replay studied: a Polymarket “Solana dip” market sold through Jupiter, resolving on Binance SOL/USDT 1-minute lows. Jupiter charges a fee, the minimum order is $5, and buys are blocked from the US, South Korea and Australia. <b>This flow has not yet been run with real funds.</b> Every step opens your own wallet; nothing is automatic and nothing is guaranteed.</div>
      {jerr && <p role="alert" className="mt-2 text-sm text-danger">Jupiter markets unavailable: {jerr}</p>}
      {jm && jm.tradingActive === false && <p className="mt-2 text-sm text-danger">Jupiter reports trading is not active right now.</p>}
      {!jm && !jerr && <p className="mt-2 text-sm text-ink-3" aria-busy="true">Loading Jupiter markets…</p>}
      {pick && !pick.ok && <p role="status" className="mt-3 rounded-xl bg-paper-2 p-3 text-sm text-ink-2"><b>No Jupiter protection offered for this position.</b> {pick.message} Jupiter currently lists SOL dip strikes at $10, $20, $30, $40 and $50 only, so positions with a liquidation price above about $48 cannot be matched.</p>}
      {pick?.ok && size && (
        <div className="mt-3 space-y-3">
          <dl><Row k="Contract" v={<>“SOL touches ${pick.strike.strikeUsd}”</>} hint="Polymarket-sourced; resolves on Binance SOL/USDT 1-minute low" /><Row k="Estimated cost" v={size.ok ? fm(size.premium) : "—"} hint="An estimate from the order book; the exact cost and fee are returned when the order is built." /></dl>
          {!acct && <p className="text-sm text-ink-2">Connect a wallet to continue.</p>}
          {acct && !canSign && <p className="text-sm text-warn">You are in read-only mode (a pasted address). Connect a wallet that can sign to buy.</p>}
          {canSign && (
            <Step n={1} title="Buy the protection contract">
              <label className="block text-xs text-ink-3">Spend (USDC, minimum 5)<input inputMode="decimal" value={spend} onChange={(e) => setSpend(e.target.value)} className="num mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-base text-ink" /></label>
              {buy.phase === "idle" || buy.phase === "failed" ? <button className={`${btn} mt-2 bg-signal text-on-signal`} disabled={!spendMicro || !marketId} onClick={build}>Review order</button> : null}
              {buy.phase === "building" && <p className="mt-2 text-sm text-ink-3" aria-busy="true">Building and checking the transaction…</p>}
              {buy.built && (buy.phase === "review" || buy.phase === "signing" || buy.phase === "submitting" || buy.phase === "submitted") && (<div className="mt-2 space-y-2 text-sm">
                <dl><Row k="Contracts" v={buy.built.order.contractsDecimal} /><Row k="Cost" v={fm(BigInt(buy.built.order.orderCostUsd))} /><Row k="Estimated fee" v={fm(BigInt(buy.built.order.estimatedTotalFeeUsd ?? "0"))} /><Row k="Max price per contract" v={fm(BigInt(buy.built.order.maxBuyPriceUsd ?? "0"), 3)} /></dl>
                <ul className="list-disc space-y-0.5 pl-5 text-xs text-ink-3">{buy.built.checks.map((c: string) => <li key={c}>{c}</li>)}</ul>
                {buy.phase === "review" && <button className={`${btn} bg-ink text-paper`} onClick={signBuy}>Sign purchase in your wallet</button>}
                {buy.phase === "signing" && <p aria-busy="true">Waiting for your wallet…</p>}
                {buy.phase === "submitting" && <p aria-busy="true">Submitting to Jupiter…</p>}
                {buy.phase === "submitted" && <p role="status" className="rounded-lg bg-paper-2 p-2">Order status: <b>{buy.status}</b>{buy.sig ? <> · <span className="num">{short(buy.sig)}</span></> : null}. {/filled/i.test(buy.status ?? "") && !/partial/i.test(buy.status ?? "") ? "Filled." : "Not confirmed as filled yet. Do not assume you hold protection until your positions list shows it."}</p>}
              </div>)}
              {buy.phase === "failed" && buy.err && <p role="alert" className="mt-2 rounded-lg bg-danger-bg p-2 text-sm text-danger">{buy.err}</p>}
            </Step>)}
        </div>)}

      {canSign && mine.length > 0 && (<div role={status.level === "act" || status.level === "critical" ? "alert" : "status"} className={`mt-4 rounded-[2px] border p-3 text-sm ${status.level === "critical" ? "border-danger bg-danger-bg" : status.level === "act" ? "border-ink bg-paper-2" : "border-line"}`}>
        <p className="font-semibold">{status.title}</p><p className="mt-1 text-ink-2">{status.detail}</p>
        <p className="mt-2 text-xs text-ink-3">Checked every 15 s while this page is open. Wicklift cannot act for you while you are away; you sign each step.{typeof Notification !== "undefined" && !alertsOn && <> <button className="underline" onClick={enableAlerts}>Enable browser alerts</button></>}{alertsOn && " Browser alerts on."}</p></div>)}
      {canSign && (
        <div className="mt-4 space-y-3">
          <Step n={2} title="Sell the contract when SOL nears your strike">
            {perr && <p className="text-sm text-danger">Could not load your positions: {perr}</p>}
            {positions === null && !perr && <p className="text-sm text-ink-3">Loading your Jupiter positions…</p>}
            {positions && mine.length === 0 && <p className="text-sm text-ink-2">No SOL dip position found in this wallet yet.</p>}
            {mine.map((p) => { const pk = p.pubkey ?? p.positionPubkey; return (<div key={pk} className="flex items-center justify-between gap-2 py-1 text-sm"><span>{p.contractsDecimal ?? p.contracts} contracts · {p.marketId}</span><button className="btn rounded-full border-2 border-line px-3 py-1.5 font-semibold" onClick={() => buildSell(pk)} disabled={sell.phase === "building" || sell.phase === "signing" || sell.phase === "submitting"}>Prepare sale</button></div>); })}
            {sell.phase === "building" && <p className="text-sm text-ink-3" aria-busy="true">Building and checking the sale…</p>}
            {sell.built && ["review", "signing", "submitting", "submitted"].includes(sell.phase) && (<div className="mt-2 space-y-2 text-sm">
              <p className="text-xs text-ink-3">Estimated proceeds (simulation): {fm(BigInt(sell.built.simulatedProceedsMicro?.usdc ?? "0"))} USDC{BigInt(sell.built.simulatedProceedsMicro?.jupusd ?? "0") > 0n ? ` + ${fm(BigInt(sell.built.simulatedProceedsMicro.jupusd))} JupUSD` : ""}. A quote is not a fill.</p>
              {sell.phase === "review" && <button className={`${btn} bg-ink text-paper`} onClick={signSell}>Sign sale in your wallet</button>}
              {sell.phase === "signing" && <p aria-busy="true">Waiting for your wallet…</p>}
              {sell.phase === "submitting" && <p aria-busy="true">Submitting to Jupiter…</p>}
              {sell.phase === "submitted" && (<div className="space-y-2"><p role="status" className="rounded-lg bg-paper-2 p-2">Sale status: <b>{sell.status}</b>.</p>
</div>)}
            </div>)}
            {orderPk && (<div className="mt-3 space-y-2 rounded-xl border border-line p-3 text-sm" data-testid="sale-order">
              <p className="text-xs text-ink-3">Sale order <span className="num">{short(orderPk)}</span>. Everything below is read from confirmed chain data for this order, so it survives a refresh and cannot be confused with other sales.</p>
                <button className="btn w-full rounded-full border-2 border-line px-4 py-2 font-semibold" onClick={measure}>Check confirmed sale proceeds</button>
                {perr2 && <p role="alert" className="text-sm text-danger">Could not read the sale from chain: {perr2}</p>}
                {proceeds && <p role="status" data-testid="proceeds" className={`rounded-lg p-2 ${proceeds.usdc > 0n || proceeds.jusd > 0n ? "bg-safe-bg text-safe" : "bg-warn-bg text-warn"}`}>{proceeds.usdc > 0n || proceeds.jusd > 0n ? `Confirmed from ${proceeds.sigs.length} on-chain transaction(s) on this sale order: ${fm(proceeds.usdc)} USDC${proceeds.jusd > 0n ? ` + ${fm(proceeds.jusd)} JupUSD` : ""}. Other money in your wallet is not counted.` : "No proceeds are confirmed on this sale order yet. The keeper fills sales asynchronously; check again shortly. Nothing is deposited until proceeds are confirmed."}</p>}
                {proceeds && proceeds.jusd > 0n && (<div className="space-y-2">
                  <button className="btn w-full rounded-full border-2 border-line px-4 py-2 font-semibold" onClick={checkJusd}>Check JupUSD from this sale</button>
                  {jusd !== null && jusd <= 0n && conv.phase === "idle" && <p className="rounded-lg bg-paper-2 p-2 text-xs">No unconverted JupUSD from this sale.</p>}
                  {((jusd !== null && jusd > 0n) || conv.phase === "submitted") && (<div className="space-y-2 rounded-lg bg-paper-2 p-2 text-sm">
                    {conv.phase !== "submitted" && <p>{fm(jusd ?? 0n)} JupUSD came from this sale. Convert exactly that amount to USDC with a separate swap you sign (slippage limit 0.3%). Other JupUSD in your wallet is not touched.</p>}
                    {(conv.phase === "idle" || conv.phase === "failed") && <button className={`${btn} bg-signal text-on-signal`} disabled={pendingTx} onClick={buildConv}>Review conversion</button>}
                    {conv.phase === "building" && <p aria-busy="true">Building and checking the swap…</p>}
                    {conv.built && ["review", "signing", "submitted"].includes(conv.phase) && (<div className="space-y-2">
                      <p className="text-xs text-ink-3">Expected {fm(BigInt(conv.built.quote.expectedOutMicro))} USDC, at least {fm(BigInt(conv.built.quote.minOutMicro))}. A quote is not a fill.</p>
                      <ul className="list-disc space-y-0.5 pl-5 text-xs text-ink-3">{conv.built.checks.map((c: string) => <li key={c}>{c}</li>)}</ul>
                      {conv.phase === "review" && <button className={`${btn} bg-ink text-paper`} onClick={signConv}>Sign swap in your wallet</button>}
                      {conv.phase === "signing" && <p aria-busy="true">Waiting for your wallet…</p>}
                      {conv.phase === "submitted" && <p role="status">{conv.eff ? effLine(conv.eff) : "Swap submitted. Confirming on-chain…"} The USDC it produced is read from the confirmed swap transaction.</p>}
                    </div>)}
                    {conv.phase === "failed" && conv.err && <p role="alert" className="text-danger">{conv.err}</p>}
                  </div>)}
                </div>)}

            </div>)}
            {!orderPk && resumable.length > 0 && (<div className="mt-3 space-y-1 text-sm"><p className="text-xs text-ink-3">Earlier sale orders from this wallet (saved in this browser):</p>{resumable.map((o) => (<button key={o} className="btn w-full rounded-full border-2 border-line px-3 py-1.5 text-left font-semibold" onClick={() => resume(o)}>Resume sale order {short(o)}</button>))}</div>)}
            {sell.phase === "failed" && sell.err && <p role="alert" className="mt-2 rounded-lg bg-danger-bg p-2 text-sm text-danger">{sell.err}</p>}
          </Step>
          <Step n={3} title="Deposit the USDC into Phoenix margin">
            {!received || received <= 0n || (depositMicro === null && deposited === 0n) ? <p className="text-sm text-ink-3">Available after step 2 shows confirmed USDC from your sale.</p> : (<div className="space-y-2">
              {pendingTx && <p role="status" className="rounded-lg bg-warn-bg p-2 text-sm text-warn">An earlier swap or deposit for this sale is not confirmed on-chain yet. Wait for it; do not build another.</p>}
              {rec && BigInt(rec.unlinkedDepositMicro) > 0n && <p role="status" className="text-xs text-ink-3">{fm(BigInt(rec.unlinkedDepositMicro))} USDC was deposited to Phoenix after this sale from outside this browser's record; it is counted against this sale.</p>}
              <p className="text-sm">Wicklift will deposit at most <b>{fm(depositMicro ?? 0n)}</b> (confirmed proceeds from this sale, not yet deposited, and at most your cap).</p>
              <label className="block text-xs text-ink-3">Your cap in USDC (optional)<input inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} placeholder={fm(depositMicro ?? 0n)} className="num mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-base text-ink" /></label>
              {dep.phase === "failed" && dep.uncertain && <button className="btn w-full rounded-full border-2 border-line px-4 py-2 font-semibold" onClick={() => setDep((d) => ({ ...d, uncertain: false }))}>I checked my wallet and Phoenix: the deposit was NOT sent</button>}
              {(dep.phase === "idle" || (dep.phase === "failed" && !dep.uncertain)) && <button className={`${btn} bg-signal text-on-signal`} disabled={!depositMicro || pendingTx} onClick={buildDep}>Review deposit</button>}
              {dep.phase === "building" && <p className="text-sm text-ink-3" aria-busy="true">Building and checking the deposit…</p>}
              {dep.built && ["review", "signing", "submitted"].includes(dep.phase) && (<div className="space-y-2 text-sm">
                <ul className="list-disc space-y-0.5 pl-5 text-xs text-ink-3">{dep.built.checks.map((c: string) => <li key={c}>{c}</li>)}</ul>
                {dep.phase === "review" && <button className={`${btn} bg-ink text-paper`} onClick={signDep}>Sign deposit in your wallet</button>}
                {dep.phase === "signing" && <p aria-busy="true">Waiting for your wallet…</p>}
                {dep.phase === "submitted" && <p role="status" className={`rounded-lg p-2 ${credited ? "bg-safe-bg text-safe" : "bg-paper-2"}`}>{credited ? `Rescued: Phoenix credited the margin and the position is still open. Your liquidation price is now ${usd(pos.liqPrice)}.` : `Deposit submitted (${dep.sig ? short(dep.sig) : ""}). ${dep.eff ? effLine(dep.eff) : "Confirming on-chain…"} Not counted as a rescue until the chain confirms it AND Phoenix shows the credit with your position still open.`}</p>}
              </div>)}
              {dep.phase === "failed" && dep.err && <p role="alert" className="rounded-lg bg-danger-bg p-2 text-sm text-danger">{dep.err}</p>}
            </div>)}
          </Step>
        </div>)}
    </Card>
  );
}
