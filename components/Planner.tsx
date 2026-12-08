"use client";
import { useEffect, useMemo, useState } from "react";
import { compareStrategies, marginGap, plansByExpiry, ASSUMED_SALE_PRICE, type Level, type PlanContract } from "@/lib/planner";
import { liqPriceLong, type Perp } from "@/lib/liq";
import { Card, Tag, usd } from "./WickliftParts";

const num = (s: string) => { const n = parseFloat(s); return Number.isFinite(n) ? n : NaN; };
const lv = (a: { p: string; q: string }[]): Level[] => (a ?? []).map((l) => ({ price: Number(l.p) / 1e6, qty: Number(l.q) }));
const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
function Field({ id, label, v, set, suffix }: { id: string; label: string; v: string; set: (s: string) => void; suffix: string }) {
  return (
    <label htmlFor={id} className="block">
      <span className="eyebrow">{label}</span>
      <span className="mt-1.5 flex items-center rounded-[2px] border border-line bg-paper px-3 focus-within:border-ink">
        <input id={id} inputMode="decimal" value={v} onChange={(e) => set(e.target.value)} className="num w-full bg-transparent py-2.5 text-lg outline-none" />
        <span className="num text-xs text-ink-3">{suffix}</span>
      </span>
    </label>
  );
}

/** Protection planner: hypothetical position + budget -> contracts across every open expiry, margin gap, and split comparison. All estimates. */
export default function Planner() {
  const [size, setSize] = useState("16"), [entry, setEntry] = useState("60"), [coll, setColl] = useState("100"), [mark, setMark] = useState("60"), [budget, setBudget] = useState("33");
  const [priceLoaded, setPriceLoaded] = useState(false);
  useEffect(() => {
    fetch("/api/price").then((r) => r.json()).then((j) => {
      if (typeof j.price === "number" && !priceLoaded) { setMark(j.price.toFixed(2)); setEntry(j.price.toFixed(2)); setSize(String(Math.round((1000 / j.price) * 100) / 100)); setPriceLoaded(true); }
    }).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const p = useMemo<{ pos: Perp; mark: number; budget: number; liq: number } | null>(() => {
    const s = num(size), e = num(entry), c = num(coll), m = num(mark), b = num(budget);
    if (![s, e, c, m, b].every((x) => x > 0) || s > 1e6 || e > 1e6 || c > 1e9 || b > 1e7) return null;
    const pos = { sizeSol: s, entry: e, collateral: c };
    return { pos, mark: m, budget: b, liq: liqPriceLong(pos) };
  }, [size, entry, coll, mark, budget]);

  const [jm, setJm] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  // every liquidation price a split of the budget could reach: books for contracts that only become eligible after margin is added
  const liqList = useMemo(() => (p ? [0, 25, 50, 75, 100].map((pct) => liqPriceLong({ ...p.pos, collateral: p.pos.collateral + (p.budget * pct) / 100 })).filter((x) => x > 0) : []), [p]);
  const key = p ? `${liqList.map((x) => x.toFixed(1)).join(",")}|${p.mark.toFixed(1)}` : "";
  useEffect(() => {
    if (!p || !liqList.length || p.mark <= Math.min(...liqList)) return;
    let on = true;
    const t = setTimeout(() => {
      fetch(`/api/jupiter/markets?liqs=${liqList.join(",")}&mark=${p.mark}`).then((r) => r.json()).then((j) => { if (!on) return; if (j.error) setErr(j.error); else { setJm(j); setErr(null); } }).catch((e) => on && setErr(String(e)));
    }, 600);
    return () => { on = false; clearTimeout(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const contracts = useMemo<PlanContract[]>(() => (jm?.markets ?? []).filter((m: any) => m.closeTime).map((m: any) => ({
    marketId: m.marketId, strikeUsd: m.strikeUsd, closesAtMs: m.closeTime * 1000, eventTitle: m.eventTitle,
    asks: m.quote ? lv(m.quote.yesAsk) : [], bids: m.quote ? lv(m.quote.yesBid) : [],
  })), [jm]);
  const now = Date.now();
  const withBooks = useMemo(() => contracts.filter((c) => c.asks.length), [contracts]);
  const plans = useMemo(() => (p ? plansByExpiry(p.pos, p.mark, withBooks, p.budget, now) : []), [p, withBooks]); // eslint-disable-line react-hooks/exhaustive-deps
  const gap = useMemo(() => (p && !plans.length && jm ? marginGap(p.pos, p.mark, contracts, now) : null), [p, plans, contracts, jm]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => (p && jm ? compareStrategies(p.pos, p.mark, withBooks, p.budget, now) : []), [p, withBooks, jm]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-5">
      <Card title="Your position (type any numbers)" aside={<Tag kind="model">Hypothetical</Tag>}>
        <div className="grid gap-4 sm:grid-cols-5">
          <Field id="p-size" label="Size" v={size} set={setSize} suffix="SOL" />
          <Field id="p-entry" label="Entry" v={entry} set={setEntry} suffix="USD" />
          <Field id="p-coll" label="USDC margin" v={coll} set={setColl} suffix="USDC" />
          <Field id="p-mark" label="Mark now" v={mark} set={setMark} suffix="USD" />
          <Field id="p-budget" label="Protection budget" v={budget} set={setBudget} suffix="USD" />
        </div>
        <p className="mt-3 text-xs text-ink-3">Long SOL, USDC margin only. The liquidation price here is Wicklift&apos;s local model; a real account always shows Phoenix&apos;s own (it can differ by a few percent). Nothing on this page buys anything.</p>
        {p && <p className="num mt-3 text-sm">Modelled liquidation <b className="text-danger">{usd(p.liq)}</b> · {(p.mark > p.liq ? ((p.mark - p.liq) / p.mark) * 100 : 0).toFixed(1)}% below the mark · leverage {((p.pos.sizeSol * p.pos.entry) / p.pos.collateral).toFixed(1)}×</p>}
        {!p && <p role="alert" className="mt-3 text-sm text-danger">Enter positive numbers.</p>}
      </Card>

      {err && <p role="alert" className="rounded-[2px] border border-line p-3 text-sm text-danger">Could not load prediction markets: {err}</p>}
      {p && !jm && !err && <p className="text-sm text-ink-3" aria-busy="true">Loading real Jupiter order books…</p>}
      {p && jm && (
        <>
          <Card title="Contracts by expiry" aside={<Tag kind="real">Real books · Polymarket via Jupiter</Tag>}>
            {plans.length === 0 ? <p className="text-sm text-ink-2">No open touch contract is eligible for this position (needs a strike at least 3% above liquidation and below the mark).</p> : (
              <div className="overflow-x-auto">
                <table className="lp-table min-w-[900px]">
                  <caption className="sr-only">Eligible contracts by expiry</caption>
                  <thead><tr><th>Expiry</th><th>Strike</th><th>Contracts</th><th>Cost (est. fee)</th><th>Avg price</th><th>Ask depth</th><th>Sale fee</th><th>Rescue proceeds* (net)</th><th>Sellable in today's book</th><th>Liq after rescue</th></tr></thead>
                  <tbody>{plans.map((x) => (
                    <tr key={x.contract.marketId}><td>{date(x.contract.closesAtMs)} · {x.daysToExpiry.toFixed(0)}d</td><td>${x.contract.strikeUsd}</td><td>{x.contracts}</td><td>${x.costUsd.toFixed(2)} (${x.feeUsd.toFixed(2)})</td><td>{x.avgAllInPrice ? `${(x.avgAllInPrice * 100).toFixed(1)}¢` : "–"}</td><td>{x.depthContracts}</td><td>${x.saleFeeUsd.toFixed(2)}</td><td>${x.proceedsConservativeUsd.toFixed(2)}</td><td>{x.bookExitContracts} of {x.contracts} (≈${x.bookExitUsd.toFixed(2)} net)</td><td>{usd(x.liqAfterRescue)}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            )}
            <p className="mt-3 text-xs text-ink-3">* If sold at {Math.round(ASSUMED_SALE_PRICE * 100)}¢ per contract after a touch (an assumption, not a promise; the sale fee is already subtracted; the last column is what today's bids would pay if you sold right now, which is far below the post-touch assumption). Settlement is Binance SOL/USDT 1-minute lows, not Phoenix&apos;s mark. Liquidity assumptions: the rescue column assumes a buyer exists for ALL your contracts at that price after a touch; nothing guarantees it, and a thin book can fill only part of the sale or fill it lower. Today's bids are shown beside it. Minimum order $5. Fees are estimates; the real fee comes with the built order.</p>
          </Card>

          {gap && (
            <Card title="No eligible strike: what would make one eligible?">
              <p className="text-sm">The closest usable contract is <b>${gap.strikeUsd}</b> (expires {date(gap.closesAtMs)}). It only pays before liquidation if you add about <b className="num">{usd(gap.addMarginUsd)}</b> of margin first, which moves liquidation to <b className="num">{usd(gap.liqAfterMargin)}</b>.</p>
              <p className="mt-2 text-xs text-ink-3">That margin is real protection on its own. Compare it with the budget below before deciding the contract is worth buying on top.</p>
            </Card>
          )}

          <Card title={`Same ${usd(p.budget, 0)} budget, five ways to spend it`}>
            <div className="overflow-x-auto">
              <table className="lp-table min-w-[760px]">
                <caption className="sr-only">Budget split comparison</caption>
                <thead><tr><th>Strategy</th><th>Margin</th><th>Contracts</th><th>Strike</th><th>Liq now</th><th>Liq after rescue</th><th>Needs your signature</th></tr></thead>
                <tbody>{rows.map((r) => (
                  <tr key={r.key}><td>{r.label}</td><td>{usd(r.marginUsd)}</td><td>{r.contracts ? `${r.contracts} (${usd(r.contractsUsd)})` : "–"}</td><td>{r.strikeUsd ? `$${r.strikeUsd}` : "–"}</td><td>{usd(r.liqNow)}</td><td>{r.liqAfterRescue ? usd(r.liqAfterRescue) : "–"}</td><td>{r.needsRescueSignature ? "yes, in time" : "no"}</td></tr>
                ))}</tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-ink-3">“All margin” works immediately and needs nothing from you later. A contract only helps if SOL touches the strike, you sell and deposit in time, and the sale fills near the assumed price. If a row&apos;s “Liq now” is higher than all-margin, you are betting the rescue happens.</p>
            {rows.length > 0 && <p className="mt-2 text-xs text-ink-3">{rows[0].note}</p>}
          </Card>
        </>
      )}
    </div>
  );
}
