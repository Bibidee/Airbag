"use client";
import { useMemo, useState } from "react";
import { liqPriceLong } from "@/lib/liq";

const num = (s: string) => { const n = parseFloat(s); return Number.isFinite(n) ? n : NaN; };
function Field({ id, label, v, set, suffix, step }: { id: string; label: string; v: string; set: (s: string) => void; suffix: string; step: string }) {
  return (<label htmlFor={id} className="block"><span className="eyebrow">{label}</span>
    <span className="mt-1.5 flex items-center rounded-2xl border border-line bg-paper px-4 focus-within:border-ink"><input id={id} inputMode="decimal" value={v} onChange={(e) => set(e.target.value)} step={step} className="num min-w-0 flex-1 bg-transparent py-3.5 text-lg outline-none" /><span className="text-sm mute">{suffix}</span></span></label>);
}
export function Calculator() {
  const [size, setSize] = useState("10"), [entry, setEntry] = useState("142"), [coll, setColl] = useState("300"), [mark, setMark] = useState("142");
  const r = useMemo(() => {
    const s = num(size), e = num(entry), c = num(coll), m = num(mark);
    if (![s, e, c, m].every((x) => x > 0) || s > 1e6 || e > 1e6 || c > 1e9 || m > 1e6) return null;
    const liq = liqPriceLong({ sizeSol: s, entry: e, collateral: c });
    return { liq, lev: (s * e) / c, dist: liq > 0 ? ((m - liq) / m) * 100 : 100, e, m, s, c };
  }, [size, entry, coll, mark]);
  const risk = !r ? null : r.liq <= 0 ? "safe" : r.dist < 8 ? "high" : r.dist < 20 ? "mid" : "low";
  const label = { safe: "Cannot be liquidated", high: "Very close", mid: "Getting tight", low: "Comfortable" } as const;
  const tone = { safe: "text-safe", high: "text-danger", mid: "text-warn", low: "text-safe" } as const;
  const share = r ? `/api/card?kind=calc&mark=${r.m}&liq=${r.liq.toFixed(2)}&lev=${r.lev.toFixed(1)}` : "#";
  return (
    <div className="grid gap-6 rounded-[28px] border border-line bg-card p-5 shadow-[var(--shadow-lg)] themed sm:p-8 lg:grid-cols-2 lg:gap-10">
      <div className="grid grid-cols-2 gap-4 content-start">
        <Field id="c-size" label="Position size" v={size} set={setSize} suffix="SOL" step="0.1" />
        <Field id="c-entry" label="Entry price" v={entry} set={setEntry} suffix="USD" step="0.1" />
        <Field id="c-coll" label="USDC margin" v={coll} set={setColl} suffix="USDC" step="1" />
        <Field id="c-mark" label="Mark price now" v={mark} set={setMark} suffix="USD" step="0.1" />
        <p className="col-span-2 text-xs mute">Uses the same margin model as the demo and replay (Phoenix cross margin, SOL tier 1). For a live account Wicklift shows Phoenix’s own liquidation price instead. Funding is ignored.</p>
      </div>
      <div className="flex flex-col justify-between gap-6 rounded-2xl bg-paper p-5 sm:p-7" aria-live="polite">
        {r ? (<>
          <div><p className="eyebrow">Estimated liquidation price</p><p className="h-xl num-roll mt-2 text-6xl">{r.liq > 0 ? `$${r.liq.toFixed(2)}` : "none"}</p>
            <p className={`mt-2 text-sm font-semibold ${tone[risk!]}`}>{label[risk!]}{r.liq > 0 && <span className="font-normal mute"> · {r.dist.toFixed(1)}% below the mark</span>}</p></div>
          <div className="space-y-2"><div className="h-2.5 overflow-hidden rounded-full bg-ink/10" role="img" aria-label={`Distance to liquidation ${r.dist.toFixed(1)} percent`}><div className="h-full rounded-full bg-signal-ink transition-[width] duration-500" style={{ width: `${Math.max(3, Math.min(100, r.dist * 2.5))}%` }} /></div>
            <div className="flex justify-between text-xs mute"><span>Liquidated</span><span>Leverage {r.lev.toFixed(1)}×</span></div></div>
          <div className="flex flex-wrap gap-2"><a href="/app" className="btn btn-primary rounded-full bg-signal px-5 py-3 text-sm font-semibold text-on-signal">Check my real position</a><a href={share} target="_blank" rel="noopener" className="btn rounded-full border border-line px-5 py-3 text-sm font-semibold hover:border-ink">Share as image</a></div>
        </>) : <p className="text-sm mute">Enter positive numbers to see where this long would be liquidated.</p>}
      </div>
    </div>
  );
}
