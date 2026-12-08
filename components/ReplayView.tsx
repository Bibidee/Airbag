"use client";
import { useEffect, useMemo, useState } from "react";
import { ReplayChart, type HLine, type Marker } from "./ReplayChart";

type Arm = { liquidatedAt: number | null; liqPrice: number; accountEnd: number; cashEnd: number; wealth: number; [k: string]: any };
const usd = (n: number | null | undefined, d = 0) => (n == null ? "—" : `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`);
const when = (s: number | null | undefined) => (s ? new Date(s * 1000).toISOString().slice(5, 16).replace("T", " ") + "Z" : "—");
const OUT: Record<string, { t: string; tone: string }> = {
  rescued_survived: { t: "Rescued, survived", tone: "safe" }, rescued_then_liquidated: { t: "Credited, still liquidated", tone: "danger" },
  too_late_liquidated: { t: "Too late — liquidated", tone: "danger" }, deployed_not_needed_survived: { t: "Deployed, not needed", tone: "warn" },
  never_alerted_survived: { t: "Never alerted, survived", tone: "mute" }, no_match: { t: "No suitable contract", tone: "mute" },
};
const tone = (k: string) => ({ safe: "bg-safe-bg text-safe", danger: "bg-danger-bg text-danger", warn: "bg-warn-bg text-warn", mute: "bg-paper-2 text-ink-2" } as any)[k];

export default function ReplayView() {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [lev, setLev] = useState<"3x" | "5x" | "10x">("5x");
  const [fk, setFk] = useState("saved");
  const [zoom, setZoom] = useState(true);
  useEffect(() => { fetch("/replay.json").then((r) => r.json()).then(setD).catch((e) => setErr(String(e))); }, []);
  const s = d?.summary?.[lev];
  const feat = useMemo(() => d?.featured?.find((f: any) => f.key === fk), [d, fk]);
  if (err) return <p role="alert" className="rounded-xl bg-danger-bg p-4 text-danger">Could not load replay data: {err}</p>;
  if (!d) return <p className="py-16 text-center text-ink-3" aria-busy="true">Loading replay…</p>;
  const ep = feat?.episode;
  const arms: [string, string, Arm | undefined, string][] = ep ? [["No hedge", "none", ep.none, "var(--color-ink-2)"], ["Expiry hedge (model)", "expiry", ep.expiry, "var(--color-model)"], ["Same $ as margin", "margin", ep.margin, "var(--color-warn)"], ["Wicklift", "wicklift", ep.wicklift, "var(--color-signal)"]] : [];
  const ser = ep ? (zoom ? feat.zoom : feat.series) : null;
  const a = ep?.wicklift;
  const markers: Marker[] = ep ? [
    a?.alertTs && { t: a.alertTs, label: "alert", color: "var(--color-model)" },
    a?.saleTs && { t: a.saleTs, label: "sell", color: "var(--color-signal-ink)" },
    a?.creditTs && { t: a.creditTs, label: "credited", color: "var(--color-safe)" },
    ep.none.liquidatedAt && { t: ep.none.liquidatedAt, label: "no-hedge liq", color: "var(--color-danger)", dash: true },
    ep.margin.liquidatedAt && { t: ep.margin.liquidatedAt, label: "margin liq", color: "var(--color-warn)", dash: true },
    a?.liquidatedAt && { t: a.liquidatedAt, label: "wicklift liq", color: "var(--color-danger)" },
  ].filter(Boolean) as Marker[] : [];
  const lines: HLine[] = ep ? [
    { y: ep.originalLiq, label: `liq $${ep.originalLiq.toFixed(1)}`, color: "var(--color-danger)", dash: true },
    ...(a?.newLiq ? [{ y: a.newLiq, label: `liq after Wicklift $${a.newLiq.toFixed(1)}`, color: "var(--color-signal)" }] : []),
    ...(a?.strike ? [{ y: a.strike, label: `strike $${a.strike}`, color: "var(--color-model)", dash: true }] : []),
  ] : [];
  return (
    <div className="space-y-10">
      <section>
        <p className="num text-xs uppercase tracking-widest text-ink-3">Wick Replay · 2026 backtest · real prices</p>
        <h1 className="disp mt-1 text-4xl leading-[1.05] sm:text-5xl">Did it actually help?<br /><span className="text-signal-ink">Sometimes. Here is every miss.</span></h1>
        <p role="note" className="mt-4 max-w-3xl rounded-[2px] border border-line bg-card p-3 text-sm text-ink-2"><b className="text-ink">Evidence scope.</b> Everything on this page is historical Kalshi KXSOLMINMON data (index: CF Benchmarks), modelled with Coinbase SOL minutes. The live route buys a different instrument: Polymarket dip markets on Jupiter, resolved on Binance SOL/USDT 1-minute lows, with different strikes, fees and liquidity. This replay does not measure that instrument.</p>
        <p className="mt-3 max-w-2xl text-ink-2">{d.params.notional ? `A $${d.params.notional} SOL long` : "A SOL long"} opened once a day (12:00 UTC) in each 2026 monthly Kalshi “how low will SOL get” series; four arms, the same ${d.params.budget} budget, the same sell-before-touch rule. Nothing here is cherry-picked: totals are over every episode, and the featured cases below follow a published selection rule.</p>
        <div className="mt-4 flex flex-wrap gap-1.5 text-xs">{d.labels.real.slice(0, 3).map((l: string) => <span key={l} className="rounded-full bg-safe-bg px-2.5 py-1 text-safe">REAL · {l.split("(")[0].trim()}</span>)}<span className="rounded-full bg-model-bg px-2.5 py-1 text-model">MODEL · expiry-hedge prices</span><span className="rounded-full bg-model-bg px-2.5 py-1 text-model">ASSUMED · latency {d.params.tapSec + d.params.fillSec + d.params.depositSec}s</span></div>
      </section>

      <section aria-labelledby="sum">
        <div className="flex items-end justify-between gap-3">
          <h2 id="sum" className="disp text-2xl">Across all {s.episodes} episodes</h2>
          <div role="group" aria-label="Leverage" className="flex rounded-full border border-line bg-card p-0.5 text-sm">
            {(["3x", "5x", "10x"] as const).map((l) => <button key={l} aria-pressed={lev === l} onClick={() => setLev(l)} className={`num rounded-full px-3.5 py-1.5 ${lev === l ? "bg-ink text-paper" : "text-ink-2"}`}>{l}</button>)}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[["No hedge", "none", s.liquidatedByArm.none, s.avgFinalWealth.none], ["Expiry hedge*", "expiryModel", s.liquidatedByArm.expiryModel, s.avgFinalWealth.expiryModel], ["Same $ as margin", "margin", s.liquidatedByArm.margin, s.avgFinalWealth.margin], ["Wicklift", "wicklift", s.liquidatedByArm.wicklift, s.avgFinalWealth.wicklift]].map(([n, k, liq, w]: any) => (
            <div key={k} className={`rounded-2xl border p-4 ${k === "wicklift" ? "border-signal bg-card" : "border-line bg-card"}`}>
              <div className="text-xs text-ink-3">{n}</div>
              <div className="num mt-1 text-3xl">{liq}<span className="text-sm text-ink-3"> liquidated</span></div>
              <div className="num mt-1 text-sm text-ink-2">avg final {usd(w)}</div>
              <div className="num text-xs text-ink-3">median {usd(s.medianFinalWealth[k])}</div>
            </div>))}
        </div>
        <ul className="mt-4 space-y-1.5 text-sm text-ink-2">
          <li>Of {s.noHedgeLiquidated} positions that the no-hedge arm lost, Wicklift avoided <b className="num text-ink">{s.avoided.wicklift}</b>, same-$ margin <b className="num text-ink">{s.avoided.margin}</b>, the modelled expiry hedge <b className="num text-ink">{s.avoided.expiryModel}</b>.</li>
          <li>Wicklift credited margin in {s.creditedRescues} episodes; {s.outcomes.rescued_then_liquidated ?? 0} of those were still liquidated later. {s.outcomes.deployed_not_needed_survived ?? 0} deployed rescues were not needed. {s.noMatch} episodes had no suitable contract.</li>
          <li>Average final wealth: Wicklift <b className="num text-ink">{usd(s.avgFinalWealth.wicklift)}</b> vs no hedge <b className="num text-ink">{usd(s.avgFinalWealth.none)}</b>. Wicklift beat plain margin in {s.wickliftBeatsMargin} episodes and lost to it in {s.marginBeatsWicklift}: <b>it costs money when nothing happens.</b></li>
        </ul>
        <p className="mt-2 text-xs text-ink-3">* Expiry hedge prices are model-generated (no Kalshi history exists for that product). Final wealth = account equity + unspent cash, after the same sell-early rule.</p>
      </section>

      <section aria-labelledby="feat">
        <h2 id="feat" className="disp text-2xl">Featured cases</h2>
        <p className="mt-1 text-sm text-ink-2">Each follows a rule written before looking at results. If the data has no such case, we say so.</p>
        <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-2" role="tablist" aria-label="Featured cases">
          {d.featured.map((f: any) => <button key={f.key} role="tab" aria-selected={fk === f.key} onClick={() => setFk(f.key)} className={`shrink-0 rounded-full border px-3.5 py-2 text-sm ${fk === f.key ? "border-ink bg-ink text-paper" : "border-line bg-card text-ink-2"}`}>{f.title}</button>)}
        </div>
        <p className="mt-2 text-xs text-ink-3"><b>Rule:</b> {feat.rule}</p>
        {!ep ? <p className="mt-4 rounded-xl border border-dashed border-line bg-card p-5 text-ink-2">No episode in this dataset matches that rule. We are not substituting a different one.</p> : (
          <div className="mt-3 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div><span className="num">{ep.event.replace("KXSOLMINMON-SOL-", "")}</span> · {ep.leverage}x · entry {when(ep.entryTs)} @ <span className="num">${ep.entryPrice}</span> · month low <span className="num">${ep.lowestPrice}</span></div>
              <button onClick={() => setZoom(!zoom)} aria-pressed={zoom} className="rounded-full border border-line bg-card px-3 py-1 text-xs">{zoom ? "Zoom: 1-min around the event" : "Zoom: whole month, 30-min"}</button>
            </div>
            {ser && <ReplayChart t={ser.t} price={ser.low ?? ser.price} bid={ser.kalshiBid} markers={markers} lines={lines} unit={zoom ? "h" : "d"} ariaLabel={`SOL price with liquidation lines for ${feat.title}`} />}
            <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-sm">
              <caption className="sr-only">Outcome of the four arms</caption>
              <thead><tr className="text-left text-xs text-ink-3"><th className="py-1 pr-2 font-medium">Arm</th><th className="font-medium">Liquidated</th><th className="font-medium">Account end</th><th className="font-medium">Cash left</th><th className="text-right font-medium">Final</th></tr></thead>
              <tbody>{arms.map(([n, k, v, c]) => v && (<tr key={k} className="border-t border-line"><td className="py-2 pr-2"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: c }} />{n}</td><td className={v.liquidatedAt ? "text-danger" : "text-safe"}>{v.liquidatedAt ? when(v.liquidatedAt) : "no"}</td><td className="num">{usd(v.accountEnd)}</td><td className="num">{usd(v.cashEnd)}</td><td className="num text-right font-semibold">{usd(v.wealth)}</td></tr>))}</tbody>
            </table></div>
            {a && <div className="rounded-2xl border border-line bg-card p-4 text-sm">
              <div className="mb-2 flex items-center gap-2"><span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${tone(OUT[a.outcome]?.tone ?? "mute")}`}>{OUT[a.outcome]?.t ?? a.outcome}</span>{a.ticker && <span className="num text-xs text-ink-3">{a.ticker} · {a.contracts} contracts @ {a.askPaid}</span>}</div>
              <dl className="num grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
                <dt className="text-ink-3">alert</dt><dd>{when(a.alertTs)} ({a.alertReason})</dd>
                <dt className="text-ink-3">sold @ bid</dt><dd>{a.saleTs ? `${when(a.saleTs)} @ ${a.saleBid} → ${usd(a.saleNet, 2)}` : "—"}</dd>
                <dt className="text-ink-3">margin credited</dt><dd>{when(a.creditTs)}</dd>
                <dt className="text-ink-3">market closed (touch)</dt><dd>{when(a.marketClosedTs)}</dd>
                <dt className="text-ink-3">liq: before → after</dt><dd>${ep.originalLiq.toFixed(2)} → {a.newLiq ? `$${a.newLiq.toFixed(2)}` : "—"}</dd>
                <dt className="text-ink-3">premium</dt><dd>{usd(a.premium, 2)}</dd>
              </dl>
            </div>}
          </div>)}
      </section>

      <section aria-labelledby="mon"><h2 id="mon" className="disp text-2xl">2026 months</h2>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-card"><table className="w-full min-w-[560px] text-sm"><thead><tr className="text-left text-xs text-ink-3"><th className="p-3 font-medium">Month</th><th className="font-medium">Start</th><th className="font-medium">Low</th><th className="font-medium">End</th><th className="font-medium">Strikes touched</th><th className="font-medium">Wick month?</th></tr></thead>
          <tbody>{d.months.map((m: any) => (<tr key={m.event} className="border-t border-line"><td className="num p-3">{m.event.replace("KXSOLMINMON-SOL-", "")}</td><td className="num">${m.startPrice}</td><td className="num">${m.monthLow}</td><td className="num">${m.endPrice}</td><td className="num">{m.touchedStrikes.length ? m.touchedStrikes.map((t: any) => `$${t.strike}`).join(", ") : "—"}</td><td>{m.wickMonth ? <span className="rounded-full bg-model-bg px-2 py-0.5 text-xs text-model">wick</span> : "—"}</td></tr>))}</tbody></table></div>
      </section>

      <section aria-labelledby="sens"><h2 id="sens" className="disp text-2xl">How much do the assumptions matter?</h2>
        <p className="mt-1 text-sm text-ink-2">Our 35-second tap→credit latency is an assumption. This grid re-runs all {d.sensitivity[0].episodes} 5x episodes at other latencies and sale slippage.</p>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-card"><table className="w-full min-w-[520px] text-sm"><thead><tr className="text-left text-xs text-ink-3"><th className="p-3 font-medium">Latency</th><th className="font-medium">Sale slippage</th><th className="font-medium">Wicklift avoided</th><th className="font-medium">Margin avoided</th><th className="font-medium">Too late</th><th className="font-medium">Avg final (Wicklift)</th></tr></thead>
          <tbody>{d.sensitivity.map((r: any, i: number) => (<tr key={i} className="border-t border-line"><td className="p-3">{r.latency}</td><td className="num">{(r.saleSlippage * 100).toFixed(0)}c</td><td className="num">{r.wickliftAvoided}/{r.noHedgeLiquidated}</td><td className="num">{r.marginAvoided}/{r.noHedgeLiquidated}</td><td className="num">{r.tooLate}</td><td className="num">{usd(r.avgWealth.wicklift)}</td></tr>))}</tbody></table></div>
      </section>

      <section aria-labelledby="stress"><h2 id="stress" className="disp text-2xl">Stress tests (5x, all {d.robustness[0].byLeverage["5x"].episodes} episodes)</h2>
        <p className="mt-1 text-sm text-ink-2">The headline is the first row. “As first published” is our earlier method, which used 24 h quote freshness, no sale-bid age check, lookahead-prone entry alignment and no fee. The corrected method is weaker for Wicklift, and thinner executable depth weakens it further.</p>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-card"><table className="w-full min-w-[560px] text-sm"><caption className="sr-only">Robustness scenarios at 5x</caption><thead><tr className="text-left text-xs text-ink-3"><th className="p-3 font-medium">Scenario</th><th className="font-medium">Wicklift avoided</th><th className="font-medium">Margin avoided</th><th className="font-medium">Expiry (model)</th></tr></thead>
          <tbody>{d.robustness.map((r: any) => { const x = r.byLeverage["5x"]; return (<tr key={r.id} className="border-t border-line"><td className="p-3">{r.label}</td><td className="num">{x.avoided.wicklift}/{x.noHedgeLiquidated}</td><td className="num">{x.avoided.margin}/{x.noHedgeLiquidated}</td><td className="num">{x.avoided.expiryModel}/{x.noHedgeLiquidated}</td></tr>); })}</tbody></table></div>
      </section>

      <section aria-labelledby="lead" className="space-y-2"><h2 id="lead" className="disp text-2xl">Lead time and overlap</h2>
        <p className="text-sm text-ink-2">At 5x, {d.leadTimes["5x"].withAlertBeforeLiquidation} of {d.leadTimes["5x"].baselineLiquidations} baseline liquidations had an alert first; the shortest alert-to-liquidation gap was {Math.round(d.leadTimes["5x"].leadMinutes.min / 60 * 10) / 10} h (median {Math.round(d.leadTimes["5x"].leadMinutes.median / 60)} h). Those liquidations are slow grinds, which is why 0 s to 15 min of latency changes nothing above. The replay contains no flash wick, so it says nothing about how fast a rescue must be.</p>
        <p className="text-sm text-ink-2">{d.overlap.note} Entries are {d.overlap.entryCadence}. Only {d.overlap.monthsWithAnyBaselineLiquidation5x} of {d.overlap.independentMonths} months had any 5x liquidation.</p>
        <p className="text-sm text-ink-2">Live sizing (cover to a target liquidation price) differs from the replay's fixed ${d.params.budget} budget, so live purchase sizes will not match these rows.</p>
      </section>

      <section aria-labelledby="lim" className="rounded-2xl border border-line bg-card p-5"><h2 id="lim" className="disp text-2xl">What this replay cannot tell you</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-ink-2">{d.labels.modelled.map((l: string) => <li key={l}>{l}</li>)}<li>{d.labels.touchProxy}</li><li>About nine months, three leverage levels, one asset. The 10x result is bad for Wicklift: positions that close to liquidation leave no strike with room to buy.</li><li>Funding is not modelled, the liquidation fee is undocumented, and Phoenix may liquidate only part of a position.</li><li>This replay does not prove execution speed, executable liquidity, or that a live rescue would work.</li></ul>
        <p className="num mt-3 break-all text-[11px] text-ink-3">Regenerate: <code>npm run replay</code> · input hash {d.inputs.sha256["data/kalshi/markets.json"].slice(0, 16)}… (full list in /replay.json)</p>
        <a href="/replay.json" className="mt-2 inline-block text-sm underline underline-offset-4">Download replay.json</a>
      </section>
    </div>
  );
}
