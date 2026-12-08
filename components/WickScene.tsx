"use client";
import { useEffect, useMemo, useRef, useState } from "react";

const MARK0 = 142, LIQ = 118.4, STRIKE = 125, LIQ_AFTER = 104.2, LO = 98, HI = 148;
const W = 560, H = 300, PX = 14, PY = 18;
const x = (t: number) => PX + t * (W - 2 * PX);
const y = (p: number) => PY + (1 - (p - LO) / (HI - LO)) * (H - 2 * PY);
/** Illustrative path: a drift down with a sharp wick. Not market data. */
export const priceAt = (t: number) => { const e = t * t * (3 - 2 * t); return MARK0 - 38.5 * e + Math.sin(t * 17) * 1.6 * (1 - t * 0.4) + (t > 0.62 && t < 0.78 ? -((t - 0.62) * 22) * 0.6 : 0); };
export type Stage = "watch" | "alert" | "deployed";
export const stageAt = (p: number): Stage => (p <= STRIKE ? "deployed" : p <= 132 ? "alert" : "watch");
const COPY: Record<Stage, [string, string]> = { watch: ["Watching", "Mark is far from liquidation. Wicklift only listens."], alert: ["Alert", "The gap is narrowing. Your contract is gaining value."], deployed: ["Wicklift armed", "Sell the contract, then deposit the USDC. You sign both."] };

export function WickScene({ t, onScrub, label = true, compact = false }: { t: number; onScrub?: (t: number) => void; label?: boolean; compact?: boolean }) {
  const pts = useMemo(() => Array.from({ length: 81 }, (_, i) => [i / 80, priceAt(i / 80)] as const), []);
  const upto = pts.filter(([k]) => k <= t); const p = priceAt(t); const st = stageAt(p);
  const d = upto.map(([k, v], i) => `${i ? "L" : "M"}${x(k).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const full = pts.map(([k, v], i) => `${i ? "L" : "M"}${x(k).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const liq = st === "deployed" ? LIQ_AFTER : LIQ; const dist = ((p - liq) / p) * 100;
  const tone = st === "watch" ? "text-ink" : st === "alert" ? "text-warn" : "text-signal-ink";
  return (
    <figure className="m-0 space-y-4" aria-label="Illustrative wick simulation">
      <div className="themed relative overflow-hidden rounded-[28px] border border-line bg-card p-4 shadow-[var(--shadow-lg)] sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div><p className="eyebrow">SOL-PERP long · illustrative</p>
            <p className={`h-xl num-roll mt-1 text-5xl sm:text-6xl ${tone}`} style={{ transition: "color .3s" }}>${p.toFixed(2)}</p></div>
          <span className={`mt-1 inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-xs font-semibold ${tone}`} role="status"><span className={`h-2 w-2 rounded-full ${st === "deployed" ? "bg-signal" : st === "alert" ? "bg-warn" : "bg-ink-3"}`} />{COPY[st][0]}</span>
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 h-auto w-full" role="img" aria-label={`Price falling toward liquidation. Mark ${p.toFixed(2)} dollars, liquidation ${liq.toFixed(2)} dollars.`}>
          <defs><linearGradient id="ws-g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--c-signal-ink)" stopOpacity=".22" /><stop offset="1" stopColor="var(--c-signal-ink)" stopOpacity="0" /></linearGradient></defs>
          {[LO + 10, 110, 120, 130, 140].map((g) => <line key={g} x1={PX} x2={W - PX} y1={y(g)} y2={y(g)} stroke="var(--c-line)" strokeWidth="1" />)}
          <path d={full} fill="none" stroke="var(--c-ink-3)" strokeOpacity=".25" strokeWidth="2" strokeDasharray="3 5" />
          <line x1={PX} x2={W - PX} y1={y(STRIKE)} y2={y(STRIKE)} stroke="var(--c-signal-ink)" strokeWidth="1.5" strokeDasharray="6 5" /><text x={W - PX} y={y(STRIKE) - 6} textAnchor="end" fontSize="11" fill="var(--c-signal-ink)" fontFamily="var(--font-geist-mono)">strike ${STRIKE}</text>
          <line x1={PX} x2={W - PX} y1={y(liq)} y2={y(liq)} stroke="var(--c-danger)" strokeWidth="2" style={{ transition: "all .6s cubic-bezier(.2,.8,.2,1)" }} /><text x={PX} y={y(liq) - 6} fontSize="11" fill="var(--c-danger)" fontFamily="var(--font-geist-mono)">liquidation ${liq.toFixed(2)}</text>
          {upto.length > 1 && <><path d={`${d} L${x(t)},${H - PY} L${x(0)},${H - PY} Z`} fill="url(#ws-g)" /><path d={d} fill="none" stroke="var(--c-ink)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></>}
          {st === "deployed" && <circle key="bloom" className="bloom" cx={x(t)} cy={y(p)} r="34" fill="var(--c-signal)" fillOpacity=".55" stroke="var(--c-signal-ink)" strokeWidth="2" />}
          <circle cx={x(t)} cy={y(p)} r="7" fill="var(--c-card)" stroke="var(--c-ink)" strokeWidth="3" />
        </svg>
        <dl className={`mt-2 grid grid-cols-3 gap-2 border-t border-line pt-4 ${compact ? "text-xs" : "text-sm"}`}>
          {[["Mark", `$${p.toFixed(2)}`], ["Liquidation", `$${liq.toFixed(2)}`], ["Distance", `${dist.toFixed(1)}%`]].map(([k, v]) => <div key={k}><dt className="eyebrow">{k}</dt><dd className="num num-roll mt-1 text-lg">{v}</dd></div>)}
        </dl>
        {label && <p className="mt-3 text-sm mute" aria-live="polite">{COPY[st][1]} <span className="text-xs">(Illustrative: numbers are not live data. After a rescue the new liquidation price is an estimate.)</span></p>}
      </div>
      {onScrub && <div><label className="eyebrow" htmlFor="ws-scrub">Drag the wick</label><input id="ws-scrub" className="scrub" type="range" min={0} max={1000} value={Math.round(t * 1000)} onChange={(e) => onScrub(+e.target.value / 1000)} aria-valuetext={`Mark ${p.toFixed(2)} dollars`} /></div>}
    </figure>
  );
}

/** Autoplaying hero version: ping-pongs until the visitor touches the slider. */
export function WickHero() {
  const [t, setT] = useState(0); const user = useRef(false); const raf = useRef(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setT(0.78); return; }
    let start = performance.now();
    const loop = (now: number) => { if (!user.current) { const c = ((now - start) / 11000) % 2; setT(c < 1 ? c : 2 - c); } raf.current = requestAnimationFrame(loop); };
    raf.current = requestAnimationFrame(loop); return () => cancelAnimationFrame(raf.current);
  }, []);
  return <WickScene t={t} onScrub={(v) => { user.current = true; setT(v); }} />;
}
