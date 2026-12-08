import Link from "next/link";
import { WickHero } from "@/components/WickScene";
import { Reveal } from "@/components/ui/Reveal";
import { HowSteps } from "@/components/home/HowSteps";
import { Calculator } from "@/components/home/Calculator";
import { MarketsStrip } from "@/components/home/MarketsStrip";
import { Faq } from "@/components/home/Faq";
import { ReplayBars } from "@/components/home/ReplayBars";

const btnP = "btn btn-primary inline-flex items-center gap-2 rounded-full bg-signal px-6 py-3.5 text-base font-semibold text-on-signal";
const btnS = "btn inline-flex items-center rounded-full border border-line bg-card/60 px-6 py-3.5 text-base font-semibold hover:border-ink";
const Head = ({ eyebrow, children, sub }: { eyebrow: string; children: React.ReactNode; sub?: string }) => (
  <div className="space-y-4"><p className="eyebrow">{eyebrow}</p><h2 className="h-xl max-w-3xl text-[2.6rem] sm:text-6xl">{children}</h2>{sub && <p className="max-w-2xl text-lg mute">{sub}</p>}</div>);
const limits = [
  ["Not guaranteed", "A touch contract can pay less than your loss, or expire worthless. It lowers risk; it does not remove it."],
  ["Not run with real funds", "The Jupiter route (a Polymarket Solana dip contract) is built and browser-tested with a mock wallet, but no real-money round trip has been run. Kalshi via DFlow is unavailable."],
  ["Not audited", "No security audit has been done. Noncustodial: no keys, and no transaction moves without your wallet signature."],
  ["Narrow scope", "One Phoenix SOL long, USDC collateral, cross subaccount 0. No shorts, no other assets."],
];

export default function Home() {
  return (
    <div className="space-y-28 sm:space-y-40">
      <section className="grid items-center gap-12 pt-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-16">
        <div className="space-y-8">
          <p className="glass inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold"><span className="h-2 w-2 rounded-full bg-signal-ink" />Liquidation protection · one Phoenix SOL long</p>
          <h1 className="h-xl text-[3.3rem] sm:text-[5.6rem]">More room <em>before</em> liquidation.</h1>
          <p className="max-w-lg text-lg leading-relaxed mute sm:text-xl">Wicklift prices a prediction-market touch contract just above your liquidation price, watches your position, and walks you through the rescue: sell, convert if needed, deposit. You sign every step.</p>
          <div className="flex flex-wrap gap-3"><Link href="/demo" className={btnP}>Try the demo <span aria-hidden="true">→</span></Link><Link href="/app" className={btnS}>Check a real position</Link></div>
          <ol className="max-w-lg space-y-1 text-sm mute"><li><b className="text-ink">1.</b> Try the demo: a pretend rescue, no wallet.</li><li><b className="text-ink">2.</b> Check a real position: paste any Phoenix address.</li><li><b className="text-ink">3.</b> See the replay: did it help on real 2026 prices?</li></ol>
          <dl className="grid max-w-md grid-cols-3 gap-4 border-t border-line pt-6">
            {[["2", "signatures, both yours"], ["0", "keys we hold"], ["245", "replay entries per leverage"]].map(([a, b]) => <div key={b}><dt className="h-xl num text-4xl">{a}</dt><dd className="mt-1 text-xs mute">{b}</dd></div>)}
          </dl>
        </div>
        <WickHero />
      </section>

      <section id="how" className="space-y-12"><Reveal><Head eyebrow="How it works" sub="Click through the four steps. The scene on the right replays what happens to your position.">A safety net that <em>shows its work.</em></Head></Reveal><Reveal delay={80}><HowSteps /></Reveal></section>

      <section id="calc" className="space-y-12"><Reveal><Head eyebrow="Try your numbers" sub="No wallet needed. See where a long would be liquidated and how close the mark is.">How close are <em>you?</em></Head></Reveal><Reveal delay={80}><Calculator /></Reveal></section>

      <section id="markets" className="space-y-10"><Reveal><Head eyebrow="Real Kalshi prices · the replay’s basis, not for sale" sub="These Kalshi “how low will SOL get” contracts are what the replay studied. The live route uses Jupiter’s Polymarket dip markets: see the Planner.">The contracts under <em>your</em> liquidation.</Head></Reveal><Reveal delay={80}><MarketsStrip /></Reveal></section>

      <section id="replay" className="space-y-12">
        <Reveal><Head eyebrow="Wick Replay · model-priced simulation" sub="245 daily historical entries per leverage, same $33 budget, same price path. Misses and stress tests included.">Did it actually <em>help?</em></Head></Reveal>
        <Reveal delay={80}><ReplayBars /></Reveal>
        <Reveal delay={120}><p className="max-w-3xl text-lg leading-relaxed">At 5× Wicklift avoided 8 of 21 baseline liquidations, margin top-up 5. At 10× the top-up is far better (37 vs 3 of 97). At 3× there is almost nothing to avoid (1 liquidation). If only half the contracts can be sold at the observed bid, Wicklift falls to 4 at 5× (below margin). These are simulated, overlapping episodes from about 9 months, not proof of live performance. Average final value is lower in most rows because the premium is a real cost.</p>
          <Link href="/replay" className={`${btnS} mt-6`}>Explore the full replay</Link></Reveal>
      </section>

      <section id="limits" className="space-y-12"><Reveal><Head eyebrow="Honest limits">What Wicklift is <em>not.</em></Head></Reveal>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{limits.map(([t, d], i) => <Reveal key={t} delay={i * 70}><div className="themed h-full space-y-3 rounded-3xl border border-line bg-card p-6"><h3 className="h-xl text-2xl">{t}</h3><p className="text-sm leading-relaxed mute">{d}</p></div></Reveal>)}</div></section>

      <section id="faq" className="space-y-10"><Reveal><Head eyebrow="Quick answers">Before you <em>connect.</em></Head></Reveal><Reveal delay={80}><Faq /></Reveal></section>

      <section className="themed relative overflow-hidden rounded-[36px] border border-line bg-card px-6 py-16 text-center shadow-[var(--shadow-lg)] sm:py-24">
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 left-1/2 h-80 w-[36rem] -translate-x-1/2 rounded-full bg-signal opacity-40 blur-3xl" />
        <h2 className="h-xl relative text-5xl sm:text-7xl">See it work on <em>real data.</em></h2>
        <p className="relative mx-auto mt-5 max-w-lg mute">Connect a wallet to read your own position and use the Jupiter route, or paste any address to look without signing.</p>
        <div className="relative mt-8 flex flex-wrap justify-center gap-3"><Link href="/app" className={btnP}>Launch app →</Link><Link href="/demo" className={btnS}>Run the demo</Link></div>
      </section>
    </div>
  );
}
