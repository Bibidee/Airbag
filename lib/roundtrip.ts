/**
 * Pure validation of an owner-run mainnet round trip, from facts the verifier script read off the chain.
 * Evidence is only ever written when `problems` is empty. Nothing here signs or sends anything.
 */
export interface StepFacts { sig: string; ok: boolean; slot: number; usdcMicro: bigint; jupusdMicro: bigint; programs: string[] }
export interface RoundTripFacts {
  jupPrediction: string; phoenix: string; ember: string;
  buy?: StepFacts; buyOrder?: { status: string; marketId?: string; confirmedTxs: number; fillSlot: number | null };
  sale?: StepFacts; saleOrder?: { status: string; marketId?: string; usdcMicro: bigint; jupusdMicro: bigint; fillSlot: number | null; failedTxs: number };
  swap?: StepFacts; deposit?: StepFacts;
  phoenix_?: { collateralBeforeUsd: number; collateralAfterUsd: number | null; liqBeforeUsd?: number; liqAfterUsd?: number | null; positionOpen: boolean };
}
export function validateRoundTrip(f: RoundTripFacts): { problems: string[]; marketLinked: boolean } {
  const p: string[] = []; let marketLinked = false;
  const filled = (s?: string) => !!s && /filled/i.test(s) && !/partial/i.test(s);
  // 1. purchase
  if (!f.buy) p.push("purchase transaction missing"); else {
    if (!f.buy.ok) p.push("purchase transaction failed on-chain");
    if (!f.buy.programs.includes(f.jupPrediction)) p.push("purchase does not involve the Jupiter prediction program");
    if (f.buy.usdcMicro >= 0n && f.buy.jupusdMicro >= 0n) p.push("purchase did not spend USDC or JupUSD");
  }
  // 2. confirmed fill
  if (!f.buyOrder) p.push("purchase order facts missing"); else {
    if (!filled(f.buyOrder.status)) p.push(`purchase order status is "${f.buyOrder.status}", not filled`);
    if (f.buyOrder.confirmedTxs < 1) p.push("no confirmed transaction found on the purchase order account");
  }
  // 3. sale
  if (!f.sale) p.push("sale transaction missing"); else {
    if (!f.sale.ok) p.push("sale transaction failed on-chain");
    if (!f.sale.programs.includes(f.jupPrediction)) p.push("sale does not involve the Jupiter prediction program");
  }
  const so = f.saleOrder;
  if (!so) p.push("sale order facts missing"); else {
    if (!filled(so.status)) p.push(`sale order status is "${so.status}", not filled`);
    if (so.usdcMicro + so.jupusdMicro <= 0n) p.push("no confirmed proceeds on the sale order");
  }
  // linkage: same market, correct order in time, distinct transactions
  if (f.buyOrder?.marketId && so?.marketId) { marketLinked = f.buyOrder.marketId === so.marketId; if (!marketLinked) p.push("purchase and sale are for different markets"); }
  if (f.buy && f.sale && f.sale.slot <= f.buy.slot) p.push("sale is not after the purchase");
  const sigs = [f.buy?.sig, f.sale?.sig, f.swap?.sig, f.deposit?.sig].filter(Boolean) as string[];
  if (new Set(sigs).size !== sigs.length) p.push("the same transaction was supplied for more than one step");
  // 4. conversion when proceeds were JupUSD
  const saleJusd = so?.jupusdMicro ?? 0n, saleUsdc = so?.usdcMicro ?? 0n;
  let convUsdc = 0n;
  if (saleJusd > 0n) {
    if (!f.swap) p.push("the sale paid JupUSD, so the JupUSD→USDC swap transaction is required");
    else {
      if (!f.swap.ok) p.push("swap transaction failed on-chain");
      if (f.swap.jupusdMicro >= 0n || f.swap.usdcMicro <= 0n) p.push("swap did not turn JupUSD into USDC");
      if (-f.swap.jupusdMicro > saleJusd) p.push("swap spent more JupUSD than the sale delivered");
      if (f.sale && f.swap.slot <= f.sale.slot) p.push("swap is not after the sale");
      convUsdc = f.swap.usdcMicro > 0n ? f.swap.usdcMicro : 0n;
    }
  } else if (f.swap) p.push("a swap was supplied although the sale delivered no JupUSD");
  // 5. Phoenix deposit
  if (!f.deposit) p.push("Phoenix deposit transaction missing"); else {
    if (!f.deposit.ok) p.push("deposit transaction failed on-chain");
    if (!f.deposit.programs.includes(f.phoenix) || !f.deposit.programs.includes(f.ember)) p.push("deposit does not involve the Phoenix and Ember programs");
    if (f.deposit.usdcMicro >= 0n) p.push("deposit did not reduce wallet USDC");
    if (-f.deposit.usdcMicro > saleUsdc + convUsdc) p.push(`deposit (${-f.deposit.usdcMicro}) exceeds USDC attributable to the sale (${saleUsdc + convUsdc})`);
    const prev = f.swap ?? f.sale; if (prev && f.deposit.slot <= prev.slot) p.push("deposit is not after the previous step");
  }
  const ph = f.phoenix_;
  if (!ph || !ph.positionOpen) p.push("Phoenix position not readable or no longer open");
  else {
    const dep = f.deposit ? Number(-f.deposit.usdcMicro) / 1e6 : 0;
    if (ph.collateralAfterUsd === null || ph.collateralAfterUsd < ph.collateralBeforeUsd + dep - 0.01) p.push("Phoenix collateral did not rise by the deposited amount");
    if (ph.liqBeforeUsd !== undefined && (ph.liqAfterUsd === null || ph.liqAfterUsd === undefined || ph.liqAfterUsd >= ph.liqBeforeUsd)) p.push("Phoenix liquidation price did not fall");
  }
  return { problems: p, marketLinked };
}
