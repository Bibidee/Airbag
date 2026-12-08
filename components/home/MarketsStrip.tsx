"use client";
import { useEffect, useState } from "react";
type Q = { ticker: string; strikeUsd: number; yesBid: { p: string }[]; yesAsk: { p: string }[]; error?: string; close?: string };
const cents = (m?: string) => (m ? `${Math.round(Number(m) / 10_000)}¢` : "–");
export function MarketsStrip() {
  const [qs, setQs] = useState<Q[] | null>(null); const [err, setErr] = useState(false);
  useEffect(() => { let on = true; fetch("/api/markets").then((r) => r.json()).then((j) => { if (on) j.quotes ? setQs(j.quotes.filter((q: Q) => !q.error)) : setErr(true); }).catch(() => on && setErr(true)); return () => { on = false; }; }, []);
  return (
    <div>
      {err && <p className="rounded-2xl border border-dashed border-line p-5 text-sm mute">Kalshi quotes are unavailable right now. Nothing is invented here; try again shortly.</p>}
      {!err && !qs && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-paper-2" />)}</div>}
      {qs && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{qs.slice(0, 8).map((q) => (
        <div key={q.ticker} className="themed rounded-2xl border border-line bg-card p-5 transition-transform hover:-translate-y-0.5">
          <p className="eyebrow">SOL falls to</p><p className="h-xl num mt-1 text-4xl">${q.strikeUsd}</p>
          <p className="num mt-3 text-xs mute">bid {cents(q.yesBid[0]?.p)} · ask {cents(q.yesAsk[0]?.p)}</p></div>))}</div>}
      <p className="mt-3 text-xs mute">Real Kalshi KXSOLMINMON order-book prices, read-only through our proxy. These are indicative estimates, not executable quotes: Kalshi contracts cannot be bought through Wicklift. Nothing here is bought or confirmed.</p>
    </div>
  );
}
