/** Live rescue monitoring: turns (mark, liquidation, strike, contract bid) into one actionable status. Pure. */
export type Level = "idle" | "ok" | "watch" | "act" | "critical";
export interface MonitorIn { mark: number; liq: number; strike: number | null; bidUsd: number | null; hasContracts: boolean }
export interface Assessment { level: Level; title: string; detail: string; distToLiqPct: number; distToStrikePct: number | null }

export const ACT_PROXIMITY_PCT = 2; // within 2% of the strike
export const ACT_BID = 0.85; // or the contract bid has risen to 85¢ (the replay's alert rule)
export const CRITICAL_PCT = 1.5; // within 1.5% of liquidation

export function assess(i: MonitorIn): Assessment {
  const toLiq = ((i.mark - i.liq) / i.mark) * 100, toStrike = i.strike !== null ? ((i.mark - i.strike) / i.mark) * 100 : null;
  const base = { distToLiqPct: toLiq, distToStrikePct: toStrike };
  if (!i.hasContracts) return { level: "idle", title: "No protection held", detail: `Liquidation is ${toLiq.toFixed(1)}% below the mark. You hold no Jupiter contract for this position.`, ...base };
  if (toLiq <= CRITICAL_PCT) return { level: "critical", title: "Liquidation is imminent", detail: `Only ${Math.max(0, toLiq).toFixed(1)}% above liquidation. If your contract has value, sell it and deposit the USDC now. Signing takes time you may not have.`, ...base };
  const near = toStrike !== null && toStrike <= ACT_PROXIMITY_PCT, rich = i.bidUsd !== null && i.bidUsd >= ACT_BID;
  if (near || rich) return { level: "act", title: "Rescue now: sell, then deposit", detail: `${rich ? `The contract now bids ${Math.round((i.bidUsd as number) * 100)}¢. ` : ""}${near ? `SOL is within ${ACT_PROXIMITY_PCT}% of your strike. ` : ""}Step 2 sells the contract; step 3 deposits the USDC. Each needs your signature.`, ...base };
  if (toStrike !== null && toStrike <= 5) return { level: "watch", title: "Getting close to the strike", detail: `SOL is ${toStrike.toFixed(1)}% above your strike.`, ...base };
  return { level: "ok", title: "Watching", detail: `SOL is ${toStrike === null ? "n/a" : toStrike.toFixed(1) + "%"} above your strike; liquidation is ${toLiq.toFixed(1)}% below the mark.`, ...base };
}
