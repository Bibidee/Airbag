"use client";
import { useState } from "react";
import { WickScene } from "../WickScene";

const STEPS = [
  { k: "Quote", t: 0.02, sign: false, h: "See the price of the safety net.", b: "Wicklift reads your Phoenix liquidation price, finds a “SOL touches this low” contract just above it (Jupiter route: a Polymarket dip market), and shows the cost and the payoff before you commit." },
  { k: "Buy", t: 0.1, sign: true, h: "Own the contract, nothing else changes.", b: "You sign one purchase through Jupiter, capped by a budget you set. Your perp stays exactly as it was." },
  { k: "Watch", t: 0.52, sign: false, h: "A quiet watcher, loud when it matters.", b: "Mark price against liquidation, updating live. As the gap narrows the contract gains value and you get an alert." },
  { k: "Rescue", t: 0.88, sign: true, h: "Two signatures, in order, verified.", b: "You sign the sale. We read the confirmed proceeds from the chain, you sign a swap only if they arrive as JupUSD, then you sign the Phoenix deposit, and we only call it rescued after Phoenix credits it and the position is alive." },
];
export function HowSteps() {
  const [i, setI] = useState(0); const s = STEPS[i];
  return (
    <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-14">
      <div className="min-w-0">
        <div role="tablist" aria-label="How Wicklift works" className="flex gap-2 overflow-x-auto pb-1">
          {STEPS.map((x, n) => <button key={x.k} role="tab" aria-selected={i === n} onClick={() => setI(n)} className={`btn shrink-0 rounded-full border px-4 py-2.5 text-sm font-semibold ${i === n ? "border-ink bg-ink text-paper" : "border-line hover:border-ink"}`}><span className="num mr-2 opacity-60">0{n + 1}</span>{x.k}</button>)}
        </div>
        <div key={i} className="fade-in mt-8 min-h-[190px]" role="tabpanel">
          <h3 className="h-xl text-3xl sm:text-4xl">{s.h}</h3>
          <p className="mt-4 max-w-md text-lg leading-relaxed mute">{s.b}</p>
          {s.sign && <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-signal px-3.5 py-1.5 text-xs font-bold uppercase tracking-wide text-on-signal">✍︎ You sign this</p>}
        </div>
        <p className="mt-4 rounded-2xl border border-dashed border-line px-4 py-3 text-sm mute">Sale and deposit are separate transactions, never atomic. Nothing here is guaranteed.</p>
      </div>
      <WickScene t={s.t} label={false} compact />
    </div>
  );
}
