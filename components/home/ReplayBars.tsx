const D = [{ lev: "3×", a: [1, 0, 1] }, { lev: "5×", a: [21, 16, 13] }, { lev: "10×", a: [97, 60, 94] }] as const;
const ARMS = ["No hedge", "Margin top-up", "Wicklift"]; const COL = ["bg-ink-3", "bg-model", "bg-signal-ink"];
export function ReplayBars() {
  return (
    <div className="themed space-y-8 rounded-[28px] border border-line bg-card p-5 shadow-[var(--shadow-lg)] sm:p-8" role="img" aria-label="Liquidations out of 245 entries by leverage and strategy">
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">{ARMS.map((a, i) => <span key={a} className="inline-flex items-center gap-2"><span className={`h-3 w-3 rounded-full ${COL[i]}`} />{a}</span>)}</div>
      {D.map((g) => (
        <div key={g.lev} className="grid grid-cols-[48px_1fr] items-start gap-4 sm:grid-cols-[72px_1fr]">
          <span className="h-xl text-3xl sm:text-4xl">{g.lev}</span>
          <div className="space-y-2.5">{g.a.map((n, i) => (
            <div key={i} className="flex items-center gap-3"><div className="h-3 flex-1 overflow-hidden rounded-full bg-ink/8"><div className={`h-full rounded-full ${COL[i]}`} style={{ width: `${Math.max(n ? 1.5 : 0, (n / 245) * 100)}%` }} /></div><span className="num w-12 text-right text-lg">{n}</span></div>))}</div>
        </div>))}
      <p className="text-xs mute">Liquidations out of 245 historical entries per leverage, same $33 budget. Corrected replay (strict alignment, 60 s quote freshness, 3.5 bps fee); model-priced, not fills. Generated from public/replay.json. Bars share one scale (0 to 245).</p>
    </div>
  );
}
