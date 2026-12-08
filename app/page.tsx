import Link from "next/link";
import LiveApp from "@/components/LiveApp";
export default function Home() {
  return (
    <div className="space-y-8">
      <section className="pt-2">
        <p className="num text-xs uppercase tracking-widest text-ink-3">Contingent margin for Phoenix SOL longs</p>
        <h1 className="disp mt-2 text-[2.6rem] leading-[1.02] sm:text-6xl">Don’t buy a hedge.<br /><span className="text-signal">Buy margin that arrives when you need it.</span></h1>
        <p className="mt-4 max-w-2xl text-lg text-ink-2">Kalshi’s “how low will SOL get” contracts get <i>more</i> valuable as SOL falls toward your liquidation price. Airbag holds one, and when the alarm rings, sells it and deposits the USDC into your Phoenix margin: two signatures from you, never atomic, never guaranteed.</p>
        <div className="mt-5 flex flex-wrap gap-3 text-sm font-semibold">
          <Link href="/demo" className="rounded-full bg-signal px-5 py-3 text-white">Try the rescue (no wallet)</Link>
          <Link href="/replay" className="rounded-full border border-ink px-5 py-3">See the replay, misses included</Link>
        </div>
      </section>
      <LiveApp />
    </div>
  );
}
