"use client";
import { formatUsdc, MICRO } from "@/lib/money";
import type { PhoenixPosition } from "@/lib/phoenix";
import type { SizeResult, StrikeQuote, PickResult } from "@/lib/wicklift";
import type { Perp } from "@/lib/liq";
import { liqPriceLong } from "@/lib/liq";

export const usd = (n: number, d = 2) => `$${n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
export const Tag = ({ kind, children }: { kind: "demo" | "live" | "model" | "real" | "warn"; children: React.ReactNode }) => {
  const c = { demo: "bg-model-bg text-model", live: "bg-safe-bg text-safe", model: "bg-model-bg text-model", real: "bg-safe-bg text-safe", warn: "bg-warn-bg text-warn" }[kind];
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${c}`}>{children}</span>;
};
export const Card = ({ title, aside, children, tone }: { title?: string; aside?: React.ReactNode; children: React.ReactNode; tone?: "signal" }) => (
  <section className={`themed min-w-0 break-words rounded-2xl border bg-card p-4 sm:p-5 ${tone === "signal" ? "border-signal" : "border-line"}`}>
    {(title || aside) && <div className="mb-3 flex items-center justify-between gap-2"><h2 className="disp text-xl">{title}</h2>{aside}</div>}
    {children}
  </section>
);
export const Row = ({ k, v, strong, hint }: { k: string; v: React.ReactNode; strong?: boolean; hint?: string }) => (
  <div className="flex items-baseline justify-between gap-3 border-t border-line py-2 first:border-t-0">
    <dt className="text-sm text-ink-2">{k}{hint && <span className="block text-[11px] text-ink-3">{hint}</span>}</dt>
    <dd className={`num text-right ${strong ? "text-lg font-semibold" : "text-sm"}`}>{v}</dd>
  </div>
);
export const Age = ({ ms, stale }: { ms: number; stale?: boolean }) => (
  <span className={`num text-[11px] ${stale || ms > 60_000 ? "font-semibold text-danger" : ms > 20_000 ? "text-warn" : "text-ink-3"}`} aria-label={`data age ${Math.round(ms / 1000)} seconds`}>{stale ? "STALE · " : ""}{Math.round(ms / 1000)}s old</span>
);

/** Horizontal gauge: liquidation … mark … strike, to scale. */
export function Gauge({ liq, mark, strike }: { liq: number; mark: number; strike?: number }) {
  const lo = Math.min(liq, strike ?? liq) * 0.97, hi = mark * 1.03, pos = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  return (
    <div className="relative mt-2 h-[88px] select-none" role="img" aria-label={`Liquidation ${usd(liq)}, ${strike ? `strike ${usd(strike)}, ` : ""}mark ${usd(mark)}`}>
      <div className="absolute inset-x-0 top-[38px] h-2 rounded-full bg-paper-2" />
      <div className="absolute top-[38px] h-2 rounded-l-full bg-danger-bg" style={{ left: 0, width: pos(liq) }} />
      {[{ v: liq, l: "liq", c: "var(--color-danger)" }, ...(strike ? [{ v: strike, l: "strike", c: "var(--color-model)" }] : []), { v: mark, l: "mark", c: "var(--color-ink)", down: true }].map((m: any) => (
        <div key={m.l} className="absolute top-0 -translate-x-1/2 text-center" style={{ left: pos(m.v) }}>
          {!m.down && <div className="num text-[10px] font-semibold leading-tight" style={{ color: m.c }}>{m.l}<br />{usd(m.v, 2)}</div>}
          <div className={`mx-auto w-0.5 ${m.down ? "mt-[22px] h-5" : "mt-0.5 h-5"}`} style={{ background: m.c }} /><div className="mx-auto -mt-0.5 h-2.5 w-2.5 rounded-full" style={{ background: m.c }} />
          {m.down && <div className="num text-[10px] font-semibold leading-tight" style={{ color: m.c }}>{m.l}<br />{usd(m.v, 2)}</div>}
        </div>))}
    </div>
  );
}

export function PositionCard({ perp, mark, liq, leverage, source, tag }: { perp: Perp; mark: number; liq: number; leverage: number; source: string; tag: React.ReactNode }) {
  const dist = ((mark - liq) / mark) * 100;
  return (
    <Card title="Your SOL long" aside={tag}>
      <dl>
        <Row k="Size" v={`${perp.sizeSol.toFixed(2)} SOL`} />
        <Row k="Entry" v={usd(perp.entry)} />
        <Row k="Margin (USDC)" v={usd(perp.collateral)} />
        <Row k="Leverage" v={`${leverage.toFixed(1)}×`} />
        <Row k="Liquidation price" v={<span className="text-danger">{usd(liq)}</span>} strong hint={source} />
        <Row k="Distance to liquidation" v={`${dist.toFixed(1)}%`} />
      </dl>
    </Card>
  );
}

const fm = (m: bigint, dp = 2) => formatUsdc(m, dp);
export function QuoteCard({ pick, size, perp, ageMs, stale, tag, mode = "live" }: { pick: PickResult; size: SizeResult | null; perp: Perp; ageMs: number; stale?: boolean; tag?: React.ReactNode; mode?: "live" | "demo" }) {
  if (!pick.ok) return (
    <Card title="Protection quote" aside={tag}>
      <p role="status" className="rounded-xl bg-warn-bg p-3 text-sm text-warn"><b>No protection offered.</b> {pick.message}</p>
      <p className="mt-2 text-xs text-ink-3">Looked for a strike between {usd(pick.windowLow)} (liquidation + 3%) and {usd(pick.windowHigh)} (just under the mark). Wicklift says no rather than selling you something that cannot trigger in time.</p>
    </Card>
  );
  const s = pick.strike;
  return (
    <Card title="Protection quote" aside={<div className="flex items-center gap-2">{tag}<Age ms={ageMs} stale={stale} /></div>} tone="signal">
      <p className="text-sm text-ink-2">Contract: <b className="text-ink">“SOL falls to {usd(s.strikeUsd, 0)}”</b> <span className="num text-[11px] text-ink-3">{s.ticker}</span></p>
      {!size ? <p className="mt-2 text-sm text-ink-3">Sizing…</p> : !size.ok ? <p role="status" className="mt-2 rounded-xl bg-warn-bg p-3 text-sm text-warn">{size.message}</p> : (
        <>
          <p role="note" className="mt-2 rounded-xl bg-paper p-3 text-xs text-ink-2"><b className="text-ink">{mode === "live" ? "Estimate, not an executable quote." : "Simulated."}</b> {mode === "live" ? "Priced from Kalshi's public order book. Nothing has been bought, and a real fill could differ or be unavailable." : "Demo numbers; no real market, no real funds."}</p>
          <dl className="mt-2">
            <Row k="Contracts" v={size.contracts.toString()} hint={`avg ask ${fm(size.avgAskMicro)} (${mode === "live" ? "from Kalshi's public book" : "simulated"})`} />
            <Row k="Premium (cost + Kalshi fee)" v={fm(size.premium)} strong hint={`${size.premiumPctOfMargin.toFixed(1)}% of your margin. Lost if SOL never gets close.`} />
            <Row k={mode === "live" ? "Kalshi bid (indicative)" : "Simulated bid"} v={s.yesBid[0] ? `${fm(s.yesBid[0].priceMicro)} × ${s.yesBid[0].qty}` : "none"} hint={mode === "live" ? "Top of Kalshi's book. Not an executable fill: no purchase route is available here." : "Top of a simulated book. Deeper levels fill worse."} />
            <Row k="If sold at the alert (≈$0.85)" v={fm(size.netProceeds)} hint={size.saleDepthVerified ? "Depth at that price is observed today." : "Not verifiable today: today's bid is far below 0.85; this is an estimate."} />
            <Row k="Liquidation price" v={<><span className="text-ink-3 line-through">{usd(size.currentLiq)}</span> → <span className="text-safe">{usd(size.newLiq)}</span></>} strong />
          </dl>
          <div className="mt-3 rounded-xl bg-paper p-3 text-xs text-ink-2">
            <b className="text-ink">Compare before you buy.</b> Posting the same {fm(size.premium)} as margin <i>today</i> moves liquidation to <b className="num">{usd(size.newLiqIfPremiumAsMargin)}</b>. Closing {size.reduceInstead.pctClosed.toFixed(0)}% of the position instead reaches <b className="num">{usd(size.reduceInstead.liqPrice)}</b> with no premium, but that realizes P&L, pays taker fees and permanently reduces your exposure. Wicklift only wins if SOL dips <i>and</i> the contract pays more than it cost.
          </div>
          {size.warnings.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-warn">{size.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
        </>)}
    </Card>
  );
}
export { liqPriceLong, MICRO };
