"use client";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { pickStrike, sizeCover, type SizeResult } from "@/lib/wicklift";
import { liqPriceLong, leverageAt } from "@/lib/liq";
import { microFromNumber, formatUsdc } from "@/lib/money";
import { newRescue, reduce, timeline, isDone, type Step } from "@/lib/rescue";
import { ALERT_BID, ALERT_PROXIMITY, DEMO_LIQ, DEMO_PERP, DEMO_START_MARK, SCENARIOS, alertReason, demoBid, demoStrikes, type Scenario } from "@/lib/demo";
import { Card, Gauge, PositionCard, QuoteCard, Row, Tag, usd } from "./WickliftParts";

const BUDGET = microFromNumber(33);
const fm = (m: bigint) => formatUsdc(m, 2);
const ts = (n: number) => new Date(n).toISOString().slice(11, 19);

export default function DemoApp() {
  const [epoch, setEpoch] = useState(0);
  return <Demo key={epoch} onReset={() => setEpoch((e) => e + 1)} />;
}

function Demo({ onReset }: { onReset: () => void }) {
  const [mark, setMark] = useState(DEMO_START_MARK);
  const [scenario, setScenario] = useState<Scenario>("clean");
  const [bought, setBought] = useState(false);
  const [credit, setCredit] = useState(0); // USDC added to margin (demo)
  const [r, dispatch] = useReducer(reduce, newRescue(microFromNumber(DEMO_PERP.collateral), 0n));
  const [now0] = useState(() => Date.now());
  const perp = useMemo(() => ({ ...DEMO_PERP, collateral: DEMO_PERP.collateral + credit }), [credit]);
  const liq = liqPriceLong(perp);
  const strikes = useMemo(() => demoStrikes(now0), [now0]);
  const pick = useMemo(() => pickStrike(DEMO_LIQ, strikes, { markPrice: DEMO_START_MARK, nowMs: now0 }), [strikes, now0]);
  const size: SizeResult | null = useMemo(() => (pick.ok ? sizeCover({ position: DEMO_PERP, strike: pick.strike, targetLiq: pick.strike.strikeUsd * 0.85, maxBudget: BUDGET }) : null), [pick]);
  const strikeUsd = pick.ok ? pick.strike.strikeUsd : undefined;
  const bid = strikeUsd ? demoBid(mark, strikeUsd) : 0;
  const reason = strikeUsd ? alertReason(mark, strikeUsd) : null;
  const sig = (p: string) => p + Math.random().toString(36).slice(2, 10) + "DEMO";
  const nowRef = useRef(0);

  // Watcher: alert only while protection is held and nothing is in flight.
  useEffect(() => { if (bought && reason && r.step === "idle") dispatch({ type: "ALERT", reason, at: Date.now() }); }, [bought, reason, r.step]);
  // Liquidation check on the simulated mark.
  useEffect(() => { if (mark <= liq && !isDone(r.step) && (bought || r.step !== "idle")) dispatch({ type: "POSITION_GONE", at: Date.now() }); }, [mark, liq, bought, r.step]);

  const expected = size && size.ok ? size.netProceeds : 0n;
  useEffect(() => { if (r.step === "requoting") { const t = setTimeout(() => dispatch({ type: "QUOTE_READY", at: Date.now(), expectedUsdc: expected, quoteAgeMs: 900 }), 900); return () => clearTimeout(t); } }, [r.step, expected]);
  useEffect(() => { // sale sequence
    if (!r.saleSig) return; let dead = false; const w = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
    (async () => {
      await w(1200); if (dead) return; dispatch({ type: "SALE_STATUS", at: Date.now(), phase: "pending" });
      await w(2000); if (dead) return;
      if (scenario === "sale_fails") { dispatch({ type: "SALE_STATUS", at: Date.now(), phase: "unfilled_returned" }); return; }
      if (scenario === "partial_fill") { dispatch({ type: "SALE_STATUS", at: Date.now(), phase: "partially_filled" }); await w(800); if (!dead) dispatch({ type: "USDC_BALANCE", at: Date.now(), received: (expected * 4n) / 10n }); return; }
      dispatch({ type: "SALE_STATUS", at: Date.now(), phase: "filled" }); await w(900); if (!dead) dispatch({ type: "USDC_BALANCE", at: Date.now(), received: expected });
    })();
    return () => { dead = true; };
  }, [r.saleSig]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (r.step === "usdc_confirmed" && r.depositAmount > 0n) { const t = setTimeout(() => dispatch({ type: "DEPOSIT_VERIFIED", at: Date.now() }), 800); return () => clearTimeout(t); } }, [r.step, r.depositAmount]);
  useEffect(() => { // deposit sequence
    if (!r.depSig) return; let dead = false; const w = (ms: number) => new Promise((ok) => setTimeout(ok, ms)); const dep = r.depositAmount;
    (async () => {
      await w(1500); if (dead) return;
      if (scenario === "deposit_uncertain") { dispatch({ type: "DEPOSIT_TX_ERROR", at: Date.now(), definitive: false }); return; }
      if (scenario === "too_late") { setMark((m) => Math.min(m, liqPriceLong(DEMO_PERP) - 0.5)); return; }
      await w(1500); if (dead) return; const c = Number(dep) / 1e6; setCredit(c);
      dispatch({ type: "COLLATERAL", at: Date.now(), collateral: r.collateralBefore + dep, positionExists: true });
    })();
    return () => { dead = true; };
  }, [r.depSig]); // eslint-disable-line react-hooks/exhaustive-deps

  const [flash, setFlash] = useState<string | null>(null);
  const move = (pct: number) => { const nm = Math.max(40, +(mark * (1 + pct / 100)).toFixed(2)); setMark(nm); setFlash(`SOL ${pct > 0 ? "+" : ""}${pct}% → ${usd(nm)}`); };
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 1600); return () => clearTimeout(t); }, [flash]);
  const act = (e: Parameters<typeof dispatch>[0]) => dispatch(e);
  const step: Step = r.step;
  const lev = leverageAt(perp) ;
  const guide = !bought ? 1 : step === "rescued" ? 5 : step === "idle" ? 2 : step === "alerted" ? 3 : 4;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border-2 border-dashed border-model bg-model-bg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><Tag kind="demo">Demo mode</Tag><span className="text-sm font-semibold text-model">Simulated. No wallet, no funds, no real market.</span></div>
          <button onClick={onReset} className="btn rounded-full bg-model px-4 py-2 text-sm font-semibold text-paper shadow-md hover:shadow-lg">↺ Reset demo</button></div>
        <p className="mt-2 text-xs text-model">Prices, books and fills below are scripted for judging the flow. Real quotes live on the Protect page; real historical evidence lives in Wick Replay. Demo and live never share state.</p>
      </div>

      <section aria-labelledby="how" className="rounded-2xl border border-line bg-card p-4">
        <h2 id="how" className="disp text-xl">What is this demo?</h2>
        <p className="mt-1 text-sm text-ink-2">You hold a leveraged SOL long. If SOL falls to your <b className="text-danger">liquidation price</b>, the position is closed. Wicklift buys a cheap “SOL will touch $X” contract in advance. If SOL falls toward it, the contract becomes valuable: you sell it and the cash goes into your margin, which pushes your liquidation price lower. It is all pretend here: no wallet, no money.</p>
        <ol className="mt-3 grid gap-2 text-sm sm:grid-cols-4">
          {["Buy the protection", "Drop SOL's price with the red buttons", "Tap “Deploy Wicklift” when the alert shows", "Sign twice: sale, then deposit"].map((t, i) => (
            <li key={t} className={`flex items-start gap-2 rounded-xl border p-3 ${guide === i + 1 ? "border-signal bg-signal/20 font-semibold" : guide > i + 1 ? "border-line bg-paper-2 text-ink-3" : "border-line"}`}><span className="num grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink text-xs text-paper">{guide > i + 1 ? "✓" : i + 1}</span>{t}</li>))}
        </ol>
        {guide === 5 && <p className="mt-3 rounded-xl bg-safe-bg p-3 text-sm font-semibold text-safe">Finished. Your liquidation price moved lower. Press “Reset demo” to try a different scenario.</p>}
      </section>

      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-5">
          <PositionCard perp={perp} mark={mark} liq={liq} leverage={lev} source="Demo account (modelled with Phoenix's margin formula)" tag={<Tag kind="demo">Demo</Tag>} />
          <Card title="Simulated market">
            <Gauge liq={liq} mark={mark} strike={strikeUsd} />
            <dl className="mt-1"><Row k="SOL mark" v={usd(mark)} strong /><Row k="Contract bid (modelled)" v={`$${bid.toFixed(2)}`} hint={`Alerts at ≥ ${ALERT_BID.toFixed(2)} or mark within ${ALERT_PROXIMITY * 100}% of strike.`} /></dl>
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              {[-1, -3, -5].map((p) => <button key={p} onClick={() => move(p)} disabled={isDone(step)} className="btn num rounded-full border-2 border-danger bg-danger-bg px-4 py-2 font-semibold text-danger shadow-sm hover:shadow-md disabled:opacity-40">SOL {p}%</button>)}
              <button onClick={() => move(2)} disabled={isDone(step)} className="btn num rounded-full border-2 border-safe bg-safe-bg px-4 py-2 font-semibold text-safe shadow-sm hover:shadow-md disabled:opacity-40">SOL +2%</button>
              {flash && <span role="status" className="fade-in basis-full rounded-lg bg-ink px-3 py-1.5 text-xs text-paper">{flash}</span>}
            </div>
            <label className="mt-4 block text-xs text-ink-3">Scenario for the next rescue
              <select value={scenario} onChange={(e) => setScenario(e.target.value as Scenario)} disabled={step !== "idle" && step !== "alerted"} className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink">
                {SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <span className="mt-1 block">{SCENARIOS.find((s) => s.id === scenario)?.blurb}</span>
            </label>
          </Card>
        </div>

        <div className="space-y-5">
          <QuoteCard mode="demo" pick={pick} size={size} perp={DEMO_PERP} ageMs={2000} tag={<Tag kind="demo">Demo quote</Tag>} />
          {!bought && size?.ok && (
            <Card title="Step 1 · Buy protection">
              <p className="text-sm text-ink-2">In live mode this is a Jupiter order you sign with your own wallet, tracked until it fills. Here it is simulated.</p>
              <button onClick={() => { setBought(true); dispatch({ type: "AUTHORIZE", at: Date.now(), cap: size.netProceeds }); }} className="btn btn-primary mt-3 w-full rounded-xl bg-signal px-4 py-3.5 text-lg font-bold text-on-signal shadow-md">Buy {size.contracts.toString()} contracts for {fm(size.premium)} (demo)</button>
            </Card>)}
          {bought && <Rescue step={step} r={r} act={act} sig={sig} scenario={scenario} expected={expected} liq={liq} />}
        </div>
      </div>
    </div>
  );
}

function Rescue({ step, r, act, sig, scenario, expected, liq }: any) {
  const T = timeline(r);
  const banner: Record<string, [string, string]> = {
    idle: ["Watching", "Protection held. Move SOL down to trigger an alert."],
    alerted: ["Alert", "The contract is pricing in a touch. Selling it now funds margin before the market closes."],
    requoting: ["Requoting…", "Fetching a fresh sale quote. Nothing is signed on stale data."],
    awaiting_sale_signature: ["Sign the sale", "Demo wallet. In live mode your wallet asks you to approve exactly this order."],
    sale_submitted: ["Sale submitted", "Waiting for the order to be accepted."], sale_pending: ["Sale in progress", "A quote is not a fill. Waiting for fills and real USDC."],
    sale_partial: ["Partial fill", "Only some contracts sold. Waiting for the USDC that actually arrived."],
    usdc_confirmed: ["USDC confirmed", "Building and verifying the margin deposit."],
    awaiting_deposit_signature: ["Sign the deposit", "Second signature: deposit the USDC into your Phoenix margin. Sale + deposit are two steps, not atomic."],
    deposit_submitted: ["Deposit submitted", "Rescue counts only when Phoenix credits the margin."],
    rescued: ["Margin credited ✓", "Phoenix credited the deposit and the position is still open."],
    sale_failed: ["Sale failed", "No USDC arrived. Nothing was deposited."], deposit_failed: ["Deposit failed", "Your USDC is safe in your wallet."],
    uncertain_deposit: ["Deposit status uncertain", "Wicklift will not resubmit blindly: that could deposit twice."], liquidated: ["Liquidated", "The position was gone before margin was credited. This is a failed rescue."], cancelled: ["Cancelled", ""],
  };
  const [head, body] = banner[step] ?? [step, ""];
  const bad = ["sale_failed", "deposit_failed", "liquidated", "uncertain_deposit", "sale_partial"].includes(step);
  const good = step === "rescued";
  return (
    <Card title="Step 2 · Rescue" aside={<Tag kind="demo">Demo</Tag>}>
      <div role="status" aria-live="polite" className={`rounded-xl p-3 ${good ? "bg-safe-bg text-safe" : bad ? "bg-danger-bg text-danger" : step === "alerted" ? "bg-warn-bg text-warn pulse" : "bg-paper-2 text-ink"}`}>
        <div className={`font-semibold ${good ? "inflate" : ""}`}>{head}</div><div className="text-sm">{body}</div>
      </div>
      <div className="mt-3 space-y-2">
        {step === "alerted" && <button className="btn btn-primary w-full rounded-xl bg-signal px-4 py-3.5 text-lg font-bold text-on-signal shadow-md" onClick={() => act({ type: "USER_TAP", at: Date.now() })}>Deploy Wicklift</button>}
        {step === "awaiting_sale_signature" && <div className="grid grid-cols-2 gap-2"><button className="btn rounded-xl border-2 border-line px-3 py-3 font-medium" onClick={() => act({ type: "SALE_REJECTED_BY_USER", at: Date.now() })}>Reject</button>
          <button className="btn rounded-xl bg-ink px-3 py-3 font-semibold text-paper shadow-md" onClick={() => act({ type: "SALE_SIGNED_SUBMITTED", at: Date.now(), signature: sig("sale"), lastValidBlockHeight: 1000 })}>Sign sale (demo)</button>
          <p className="col-span-2 text-xs text-ink-3">Selling to estimate {fmUsd(expected)} USDC at ~0.85 bid.</p></div>}
        {step === "awaiting_deposit_signature" && <div className="grid grid-cols-2 gap-2"><button className="btn rounded-xl border-2 border-line px-3 py-3 font-medium" onClick={() => act({ type: "DEPOSIT_REJECTED_BY_USER", at: Date.now() })}>Reject</button>
          <button className="btn rounded-xl bg-ink px-3 py-3 font-semibold text-paper shadow-md" onClick={() => act({ type: "DEPOSIT_SIGNED_SUBMITTED", at: Date.now(), signature: sig("dep"), lastValidBlockHeight: 1000 })}>Sign deposit {fmUsd(r.depositAmount)} (demo)</button>
          <p className="col-span-2 text-xs text-ink-3">Deposit capped at USDC actually received ({fmUsd(r.usdcReceived)}) and your authorization.</p></div>}
        {(step === "sale_failed" || step === "deposit_failed") && <button className="w-full rounded-xl bg-ink px-4 py-3 font-semibold text-paper" onClick={() => act({ type: "USER_TAP", at: Date.now() })}>Try again</button>}
        {step === "uncertain_deposit" && <button className="w-full rounded-xl bg-ink px-4 py-3 font-semibold text-paper" onClick={() => act({ type: "COLLATERAL", at: Date.now(), collateral: r.collateralBefore + r.depositAmount, positionExists: true })}>Check Phoenix balance on-chain</button>}
      </div>
      {step === "rescued" && <p className="mt-3 text-sm">Liquidation price is now <b className="num text-safe">{usd(liq)}</b>.</p>}
      <h3 className="mt-5 text-xs font-semibold uppercase tracking-wide text-ink-3">Event log</h3>
      <ol className="mt-1 space-y-1 text-xs">{r.log.map((l: any, i: number) => <li key={i} className="flex gap-2"><span className="num shrink-0 text-ink-3">{ts(l.at)}</span><span>{l.note}</span></li>)}</ol>
      {(r.times.detected !== undefined) && <><h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-ink-3">Timing</h3>
        <dl>{T.map((t) => <Row key={t.label} k={t.label} v={t.seconds === null ? "—" : `${t.seconds}s`} />)}</dl></>}
    </Card>
  );
}
const fmUsd = (m: bigint) => formatUsdc(m, 2);
