"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWallet } from "./WalletProvider";
import { pickStrike, sizeCover, type StrikeQuote } from "@/lib/airbag";
import { microFromNumber } from "@/lib/money";
import { Card, Gauge, PositionCard, QuoteCard, Row, Tag, usd } from "./AirbagParts";

const BUDGET = microFromNumber(33);
const toQuote = (q: any, now: number): StrikeQuote => ({
  ticker: q.ticker, strikeUsd: q.strikeUsd, status: q.status ?? "open", quotedAtMs: q.quotedAtMs ?? now - (q.ageMs ?? 0), executable: q.executable ?? null,
  yesBid: q.yesBid.map((l: any) => ({ priceMicro: BigInt(l.p), qty: BigInt(l.q) })), yesAsk: q.yesAsk.map((l: any) => ({ priceMicro: BigInt(l.p), qty: BigInt(l.q) })),
});
const REJ: Record<string, string> = {
  no_account: "No Phoenix account found for this address.", no_position: "No open position on this account.", not_sol: "Airbag V1 supports SOL only.",
  short: "Airbag V1 supports long positions only.", multiple_positions: "More than one open position: V1 needs exactly one.", open_orders: "Resting orders exist: V1 needs none.",
  spot_collateral: "Non-USDC collateral detected: V1 supports USDC-only margin.", ambiguous_accounts: "Several Phoenix subaccounts hold positions; pick one explicitly.",
};

export default function LiveApp() {
  const { acct, openModal, disconnect } = useWallet();
  const [trader, setTrader] = useState<any>(null);
  const [mk, setMk] = useState<any>(null);
  const [st, setSt] = useState<any>(null); // /api/status: authoritative service readiness (Helius, Phoenix, DFlow, Kalshi)
  const [sub, setSub] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);

  useEffect(() => { const i = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(i); }, []);

  const loadMarkets = useCallback(async () => { try { const r = await fetch("/api/markets"); const j = await r.json(); if (!r.ok) throw new Error(j.error); setMk({ ...j, fetchedAt: Date.now() }); } catch (e) { setErr(`Markets: ${(e as Error).message}`); } }, []);
  const loadStatus = useCallback(async () => { try { const r = await fetch("/api/status"); if (r.ok) setSt(await r.json()); } catch { /* leave readiness unknown */ } }, []);
  const loadTrader = useCallback(async (a: string, s: number | null) => {
    setBusy(true); setErr(null);
    try { const r = await fetch(`/api/phoenix/trader?authority=${a}${s === null ? "" : `&sub=${s}`}`); const j = await r.json(); if (!r.ok) throw new Error(r.status === 429 ? "Rate limited, retry shortly." : "Phoenix is unavailable right now."); setTrader({ ...j, at: Date.now() }); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }, []);
  useEffect(() => { loadMarkets(); const i = setInterval(loadMarkets, 20_000); return () => clearInterval(i); }, [loadMarkets]);
  useEffect(() => { loadStatus(); }, [loadStatus]);
  useEffect(() => { setSub(null); setTrader(null); }, [acct?.address]);
  useEffect(() => { if (!acct) return; loadTrader(acct.address, sub); const i = setInterval(() => loadTrader(acct.address, sub), 15_000); return () => clearInterval(i); }, [acct, sub, loadTrader]);


  const pos = trader?.result?.ok ? trader.result.position : null;
  const now = Date.now();
  const quotes: StrikeQuote[] = useMemo(() => (mk?.quotes ?? []).filter((q: any) => !q.error).map((q: any) => toQuote(q, mk.fetchedAt)), [mk]);
  const pick = useMemo(() => pos ? pickStrike(pos.liqPrice, quotes, { markPrice: trader.price.price, nowMs: now }) : null, [pos, quotes, trader, now]);
  const size = useMemo(() => pos && pick?.ok ? sizeCover({ position: pos.perp, strike: pick.strike, targetLiq: pick.strike.strikeUsd * 0.85, maxBudget: BUDGET }) : null, [pos, pick]);
  const dfl = mk?.dflow;
  const mkAge = mk ? now - mk.fetchedAt + (mk.listAgeMs ?? 0) : 0;

  return (
    <div className="space-y-5">
      <div role="note" className="rounded-2xl border border-line bg-paper-2 p-4 text-sm text-ink-2"><b className="text-ink">Live mode is read-only for now.</b> It shows your real Phoenix position, your real liquidation price and real market prices (estimates). Buying protection is not available yet. Want to see how a rescue works? <a href="/demo" className="font-semibold underline underline-offset-4">Try the pretend demo</a>.</div>
      {acct ? (
        <div className="themed flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card p-4">
          <div className="min-w-0"><div className="flex items-center gap-2"><Tag kind="live">Live · mainnet</Tag><span className="text-xs text-ink-3">{acct.label}{acct.readOnly ? " · no signing possible" : ""}</span></div><div className="num mt-1 truncate text-sm">{acct.address}</div></div>
          <button onClick={() => { disconnect(); setTrader(null); }} className="btn shrink-0 rounded-full border border-line px-4 py-2 text-sm font-semibold hover:border-ink">Disconnect</button>
        </div>
      ) : (
        <div className="themed rounded-[28px] border border-line bg-card p-8 text-center shadow-[var(--shadow-lg)] sm:p-12">
          <h2 className="h-xl text-4xl sm:text-5xl">Connect to <em>look.</em></h2>
          <p className="mx-auto mt-4 max-w-md text-ink-3">Read your Phoenix long and see how close liquidation is. Connecting reveals only your public address; nothing is signed.</p>
          <div className="mt-7 flex flex-wrap justify-center gap-3"><button onClick={openModal} className="btn btn-primary rounded-full bg-signal px-7 py-3.5 font-semibold text-on-signal">Connect wallet</button><a href="/demo" className="btn rounded-full border border-line px-7 py-3.5 font-semibold hover:border-ink">Try the demo</a></div>
        </div>
      )}
      {err && <p role="alert" className="rounded-xl bg-danger-bg p-3 text-sm text-danger">{err}</p>}

      {acct && busy && !trader && <p className="text-center text-ink-3" aria-busy="true">Reading your Phoenix account…</p>}
      {trader?.result && !trader.result.ok && (
        <Card title="This account is not eligible for V1"><ul className="space-y-2">{trader.result.rejections.map((r: any) => <li key={r.code} className="rounded-xl bg-warn-bg p-3 text-sm text-warn"><b>{REJ[r.code] ?? r.code}</b>{r.message && r.message !== REJ[r.code] ? <span className="block text-xs">{r.message}</span> : null}</li>)}</ul>
          {trader.result.rejections.find((r: any) => r.code === "ambiguous_accounts")?.subaccounts && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm"><span className="text-ink-2">Which Phoenix subaccount?</span>
              {trader.result.rejections.find((r: any) => r.code === "ambiguous_accounts").subaccounts.map((i: number) => <button key={i} onClick={() => setSub(i)} className="btn num rounded-full border border-line px-3 py-1.5 hover:border-ink">Subaccount {i}</button>)}</div>)}
          <p className="mt-3 text-xs text-ink-3">V1 protects one SOL long with USDC collateral and no other positions or resting orders. We do not guess about anything else.</p></Card>)}

      {pos && pos.liqPrice <= 0 && trader && (
        <Card title="No liquidation price right now"><p className="text-sm text-ink-2">Phoenix reports this account as not liquidatable at its current state ({pos.collateralUsdc.toLocaleString("en-US", { maximumFractionDigits: 0 })} USDC collateral against {pos.sizeSol} SOL, about {pos.leverage.toFixed(2)}× leverage). There is nothing for Airbag to protect until leverage rises.</p></Card>)}
      {pos && pos.liqPrice > 0 && pick && trader && (
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-5">
            <PositionCard perp={pos.perp} mark={trader.price.price} liq={pos.liqPrice} leverage={pos.leverage} source={pos.liqSource === "phoenix" ? "Phoenix's own liquidation price" : "Computed (Phoenix did not report one)"} tag={<Tag kind="live">Live</Tag>} />
            <Notify liq={pos.liqPrice} mark={trader.price.price} />
            <Card title="Where you stand"><Gauge liq={pos.liqPrice} mark={trader.price.price} strike={pick.ok ? pick.strike.strikeUsd : undefined} />
              <p className="mt-1 text-xs text-ink-3">{trader.price.isMark ? "Price shown is Phoenix's mark price" : <b className="text-warn">Mark price unavailable: showing the last trade print, which can differ from the mark.</b>} About {Math.round((now - trader.at + trader.price.ageMs) / 1000)}s old. Liquidation distance is an estimate from Phoenix's own liquidation price.</p></Card>
          </div>
          <div className="space-y-5">
            <QuoteCard pick={pick} size={size} perp={pos.perp} ageMs={mkAge} stale={mk?.listStale} tag={<Tag kind="real">Kalshi book · estimate</Tag>} />
            <Card title="Buying protection">
              <div role="status" className="rounded-xl bg-warn-bg p-3 text-sm text-warn"><b>Purchase is not available in this build.</b>
                <span className="mt-1 block">Airbag does not yet have a connected transaction flow: it cannot build, sign or submit a purchase, a sale or a Phoenix deposit from this page, whatever the provider probe says.</span>
                <span className="mt-1 block text-xs">{dfl?.liveTradingEnabled ? "The provider probe reports the DFlow routes as reachable, but that alone does not establish a verified, permitted market." : (dfl?.reason ?? "Checking DFlow…")}</span>
                <span className="mt-1 block text-xs">Nothing is simulated here. Try the <a className="underline" href="/demo">Demo</a> (scripted, no funds) for the full flow, or the <a className="underline" href="/replay">Wick Replay</a> for historical evidence.</span></div>
              <button disabled className="mt-3 w-full cursor-not-allowed rounded-xl bg-paper-2 px-4 py-3 font-semibold text-ink-3" aria-disabled="true">Buy protection (not available)</button>
            </Card>
          </div>
        </div>)}

      <Card title="Readiness checks"><dl>
        <Row k="Helius RPC (live getSlot)" v={<Ok v={st ? st.helius.ok : null} />} hint={st && !st.helius.ok ? st.helius.detail : st?.helius.detail} />
        <Row k="Phoenix mark price" v={<Ok v={st ? st.phoenix.ok : null} />} hint={st?.phoenix.detail} />
        <Row k="Kalshi order books" v={<Ok v={mk ? !mk.quotes.every((q: any) => q.error) : null} />} />
        <Row k="DFlow trade route (quotes)" v={<Ok v={dfl ? dfl.quote.ok : null} />} />
        <Row k="DFlow outcome-token metadata" v={<Ok v={dfl ? dfl.metadataApi.ok : null} />} hint={dfl && !dfl.metadataApi.ok ? dfl.metadataApi.detail : undefined} />
        <Row k="Proof / geo eligibility" v={<span className="text-ink-3">checked at signing</span>} hint="Not exempted by dev endpoints; buying outcome tokens may require Proof verification." />
      </dl></Card>
    </div>
  );
}
function Notify({ liq, mark }: { liq: number; mark: number }) {
  const [on, setOn] = useState(false), [thr, setThr] = useState(10), last = useRef(0), supported = typeof Notification !== "undefined";
  const dist = ((mark - liq) / mark) * 100;
  useEffect(() => { if (on && dist < thr && Date.now() - last.current > 600_000) { last.current = Date.now(); try { new Notification("Airbag: liquidation is close", { body: `Mark is ${dist.toFixed(1)}% above liquidation ($${liq.toFixed(2)}).` }); } catch {} } }, [on, dist, thr, liq]);
  async function toggle() { if (on) return setOn(false); if (!supported) return; const p = Notification.permission === "granted" ? "granted" : await Notification.requestPermission(); setOn(p === "granted"); }
  const share = `/api/card?kind=live&mark=${mark.toFixed(2)}&liq=${liq.toFixed(2)}`;
  return (
    <Card title="Alerts and sharing">
      <div className="space-y-3 text-sm">
        <div className="flex items-center justify-between gap-3"><span className="text-ink-2">Browser alert when closer than</span><select aria-label="Alert threshold" value={thr} onChange={(e) => setThr(+e.target.value)} className="rounded-lg border border-line bg-paper px-2 py-1">{[5, 10, 15, 20].map((v) => <option key={v} value={v}>{v}%</option>)}</select></div>
        <button onClick={toggle} disabled={!supported} className={`btn w-full rounded-full px-4 py-2.5 font-semibold ${on ? "bg-ink text-paper" : "border border-line hover:border-ink"} disabled:opacity-40`}>{on ? "Alerts on · tap to turn off" : supported ? "Turn on alerts" : "Alerts not supported in this browser"}</button>
        <p className="text-xs text-ink-3">Works only while this tab is open. No account, no data leaves your browser.</p>
        <a href={share} target="_blank" rel="noopener" className="btn block rounded-full border border-line px-4 py-2.5 text-center font-semibold hover:border-ink">Share a read-only image</a>
      </div>
    </Card>);
}
const Ok = ({ v }: { v: boolean | null }) => v === null ? <span className="text-ink-3">…</span> : v ? <span className="text-safe">OK</span> : <span className="text-danger">unavailable</span>;
export { usd };
