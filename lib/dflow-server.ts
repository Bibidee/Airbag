// LEGACY / DISABLED PATH: Kalshi outcome tokens via DFlow. Kalshi restricted DFlow API access and the metadata host does not resolve (docs/history/kalshi-dflow-status.md).
// Kept for provenance and fixture tests; the live purchase route is Jupiter (app/api/jupiter/*). Nothing here is reachable for a real purchase while liveTradingEnabled is false.
import "server-only";
import { Upstream } from "./upstream";
import { DFLOW_META, DFLOW_TRADE, DflowStatus, MarketSchema, outcomeInfo, DflowUnavailable, OutcomeInfo } from "./dflow";
import { restBudget } from "./upstream";
import { USDC_MINT } from "./phoenix";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const budget = process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN ? restBudget(process.env.KV_REST_API_URL, process.env.KV_REST_API_TOKEN, 1) : undefined;
/** ~1 upstream request/second across the app (per instance; globally if a KV budget is configured). */
export const dflow = new Upstream("dflow", { rps: 1, maxConcurrent: 2, global: budget });
const headers = (): HeadersInit => ({ accept: "application/json", ...(process.env.DFLOW_API_KEY ? { "x-api-key": process.env.DFLOW_API_KEY } : {}) });

export async function probeDflow(): Promise<DflowStatus> {
  const checkedAt = Date.now();
  let tradeOk = false, latency: number | null = null, tradeDetail = "";
  try { const t0 = Date.now(); const r = await dflow.get("venues", 5 * 60_000, () => fetch(`${DFLOW_TRADE}/venues`, { headers: headers(), signal: AbortSignal.timeout(8000) })); latency = Date.now() - t0; tradeOk = Array.isArray(r.data); tradeDetail = `${(r.data as string[]).length} venues` + (r.stale ? " (stale)" : ""); } catch (e) { tradeDetail = (e as Error).message; }
  let quoteOk = false, quoteDetail = "";
  try {
    const u = `${DFLOW_TRADE}/order?inputMint=${USDC_MINT}&outputMint=${SOL_MINT}&amount=1000000&slippageBps=50`;
    const r = await dflow.get("probe-quote", 60_000, () => fetch(u, { headers: headers(), signal: AbortSignal.timeout(8000) }));
    quoteOk = typeof (r.data as any)?.outAmount === "string"; quoteDetail = quoteOk ? "USDC→SOL quote route available" : "unexpected response";
  } catch (e) { quoteDetail = (e as Error).message; }
  let metaOk = false, metaDetail = "";
  try {
    const r = await dflow.get("meta-probe", 5 * 60_000, () => fetch(`${DFLOW_META}/api/v1/series?limit=1`, { headers: headers(), signal: AbortSignal.timeout(8000) }), { maxStaleMs: 0 });
    metaOk = r.source !== "stale-on-error"; metaDetail = metaOk ? "Metadata API reachable" : "stale";
  } catch (e) { metaDetail = `Prediction Markets Metadata API not reachable: ${(e as Error).message}`; }
  const live = tradeOk && quoteOk && metaOk;
  return { tradeApi: { ok: tradeOk, latencyMs: latency, detail: tradeDetail }, quote: { ok: quoteOk, detail: quoteDetail }, metadataApi: { ok: metaOk, detail: metaDetail }, liveTradingEnabled: live,
    reason: live ? null : !metaOk ? "Live purchase is unavailable. Solflare reported on 3 Jul 2026 (updated 7 Jul) that Kalshi restricted API access to DFlow, the provider of Kalshi outcome tokens; DFlow's current API index (pond.dflow.net/llms.txt) lists no prediction-markets endpoint and the metadata host does not resolve from our servers. Wicklift cannot verify outcome-token mints, so buy/sell is off and nothing is simulated. See docs/history/kalshi-dflow-status.md." : "DFlow trade routing could not be verified.", checkedAt };
}

export async function getOutcomeInfo(ticker: string): Promise<OutcomeInfo> {
  try {
    const r = await dflow.get(`meta-market-${ticker}`, 10 * 60_000, () => fetch(`${DFLOW_META}/api/v1/market/${encodeURIComponent(ticker)}`, { headers: headers(), signal: AbortSignal.timeout(8000) }), { maxStaleMs: 60 * 60_000 });
    return outcomeInfo(MarketSchema.parse(r.data));
  } catch (e) {
    if (e instanceof DflowUnavailable) throw e;
    throw new DflowUnavailable(`Outcome mints for ${ticker} could not be loaded: ${(e as Error).message}`, "unreachable");
  }
}
