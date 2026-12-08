import Link from "next/link";
import LiveApp from "@/components/LiveApp";

const btnP = "inline-flex items-center rounded-full bg-signal px-5 py-3 text-[15px] font-semibold text-on-signal transition-opacity hover:opacity-85";
const btnS = "inline-flex items-center rounded-full border border-line px-5 py-3 text-[15px] font-semibold transition-opacity hover:opacity-85";

const steps = [
  ["01", "Quote", "Airbag reads your Phoenix liquidation price and prices a Kalshi KXSOLMINMON touch contract below it."],
  ["02", "Buy", "You sign the purchase of DFlow outcome tokens within a budget you set."],
  ["03", "Watch", "Mark price vs liquidation is tracked. Alerts fire as the gap narrows."],
  ["04", "Rescue", "You sign the sale, we confirm USDC arrived, then you sign the Phoenix deposit. We verify the credit."],
];
// Liquidations out of 245 entries per leverage, and average final value (model-priced replay; see /replay).
const rows = [
  ["3×", ["1", "$380.84"], ["0", "$381.18"], ["0", "$357.16"]],
  ["5×", ["21", "$246.18"], ["16", "$245.54"], ["7", "$243.83"]],
  ["10×", ["96", "$145.93"], ["61", "$145.82"], ["92", "$142.08"]],
] as const;
const limits = [
  ["Not guaranteed", "A touch contract can pay less than your loss, or expire worthless. It lowers risk; it does not remove it."],
  ["Live buying is off", "DFlow’s prediction-market metadata endpoints were unreachable, so purchases are disabled in the live app. Demo and Replay carry the proposition."],
  ["Not audited", "No security audit has been done. Noncustodial: Airbag never sees keys, and no transaction moves without your wallet signature."],
  ["Narrow scope", "One Phoenix SOL long, USDC collateral, cross subaccount 0. No shorts, no other assets."],
];

export default function Home() {
  return (
    <div className="space-y-24 sm:space-y-28">
      <section className="flex flex-wrap items-center gap-x-14 gap-y-12 pt-10 sm:pt-16">
        <div className="min-w-[300px] flex-1 space-y-7">
          <p className="eyebrow !text-signal-ink">Liquidation protection · one Phoenix SOL long</p>
          <h1 className="disp text-[3.1rem] leading-[0.98] sm:text-[4.75rem]">Buy the airbag before the wick.</h1>
          <p className="max-w-[520px] text-lg leading-relaxed text-ink-3">Airbag prices a Kalshi touch contract on SOL’s monthly low, buys it through DFlow, and watches your position. If the wick comes, you rescue it in one tap. Every step is signed by you.</p>
          <div className="flex flex-wrap gap-3">
            <Link href="/demo" className={btnP}>Try the demo</Link>
            <Link href="/replay" className={btnS}>See Wick Replay</Link>
          </div>
          <p className="num text-xs text-ink-3">Not guaranteed protection · model-priced data is labeled</p>
        </div>
        <div className="min-w-[300px] max-w-[440px] flex-1 space-y-5 rounded-[20px] border border-line bg-card p-7 shadow-[0_12px_32px_rgba(0,0,0,.35)]">
          <div className="flex items-center justify-between">
            <span className="eyebrow !text-ink">SOL-PERP long</span>
            <span className="eyebrow rounded-full border border-line px-2.5 py-1 !text-[11px] !text-signal-ink">Demo data</span>
          </div>
          {[["Mark price", "$142.00", ""], ["Liquidation", "$118.40", "text-danger"], ["Distance", "16.6%", ""]].map(([k, v, c]) => (
            <div key={k} className="flex items-center justify-between"><span className="text-sm text-ink-3">{k}</span><span className={`num text-xl ${c}`}>{v}</span></div>
          ))}
          <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-2 w-[62%] bg-signal" /></div>
          <p className="text-xs leading-relaxed text-ink-3">Illustrative numbers. Real values come from Phoenix’s snapshot of your account.</p>
        </div>
      </section>

      <section id="how" className="space-y-10">
        <p className="eyebrow !text-signal-ink">How it works</p>
        <h2 className="disp max-w-[720px] text-4xl leading-[1.02] sm:text-5xl">Four steps. You sign the two that move money.</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(([n, t, d]) => (
            <div key={n} className="space-y-3.5 rounded-2xl border border-line bg-card p-6"><p className="eyebrow !text-signal-ink">{n}</p><h3 className="disp text-3xl leading-none">{t}</h3><p className="text-sm leading-relaxed text-ink-3">{d}</p></div>
          ))}
        </div>
        <p className="rounded-xl border border-dashed border-line px-5 py-4 text-sm text-ink-3">Sale and deposit are separate user-signed transactions, never atomic. A position counts as rescued only after Phoenix credits the deposit and it is still alive.</p>
      </section>

      <section id="replay" className="space-y-8">
        <p className="eyebrow !text-signal-ink">Wick Replay · model-priced simulation</p>
        <h2 className="disp max-w-[760px] text-4xl leading-[1.02] sm:text-5xl">Same $33 budget, three ways to survive.</h2>
        <p className="max-w-[720px] text-ink-3">245 historical entries per leverage level, replayed against the same path: no hedge, a margin top-up, and Airbag. Counts are liquidations out of 245. Option prices are modeled, not fills.</p>
        <div className="overflow-hidden rounded-2xl border border-line bg-card">
          <div className="grid grid-cols-[56px_repeat(3,1fr)] gap-2 px-4 py-4 sm:grid-cols-[72px_repeat(3,1fr)] sm:gap-4 sm:px-6">
            {["Leverage", "No hedge", "Margin top-up", "Airbag"].map((h) => <span key={h} className="eyebrow !text-[11px]">{h}</span>)}
          </div>
          {rows.map(([lev, ...cells]) => (
            <div key={lev} className="grid grid-cols-[56px_repeat(3,1fr)] items-center gap-2 border-t border-line px-4 py-5 sm:grid-cols-[72px_repeat(3,1fr)] sm:gap-4 sm:px-6">
              <span className="disp text-3xl">{lev}</span>
              {cells.map(([n, a], i) => (
                <div key={i}><p className={`num text-xl font-medium sm:text-3xl ${i === 2 ? "text-signal-ink" : ""}`}>{n}</p><p className="num text-xs text-ink-3">{a}</p></div>
              ))}
            </div>
          ))}
        </div>
        <p className="max-w-[760px]">What it shows: at 5× Airbag cut liquidations from 21 to 7, better than a margin top-up (16). At 10× the top-up wins (61 vs 92) and Airbag only trims 96 to 92. Airbag’s average final value is lower in every row because the premium is a real cost.</p>
        <Link href="/replay" className={btnS}>Explore the full replay</Link>
      </section>

      <section id="limits" className="space-y-10">
        <p className="eyebrow !text-signal-ink">Honest limits</p>
        <h2 className="disp text-4xl leading-[1.02] sm:text-5xl">What Airbag is not.</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {limits.map(([t, d]) => <div key={t} className="space-y-2.5 rounded-2xl border border-line p-6"><h3 className="disp text-[26px] leading-[1.05]">{t}</h3><p className="text-sm leading-relaxed text-ink-3">{d}</p></div>)}
        </div>
      </section>

      <section id="live" className="space-y-6">
        <p className="eyebrow !text-signal-ink">Live check</p>
        <LiveApp />
      </section>

      <section className="space-y-8 pb-4">
        <h2 className="disp text-5xl leading-[1.02] sm:text-6xl">See it work on demo data.</h2>
        <div className="flex flex-wrap gap-3"><Link href="/demo" className={btnP}>Run the demo</Link><Link href="/replay" className={btnS}>Open Wick Replay</Link></div>
      </section>
    </div>
  );
}
