// Gate-0 probe: finds real public Phoenix traders via recent SOL fills -> tx signer, reads their state via Rise. Read-only.
import { createPhoenixClient } from "@ellipsis-labs/rise";
const key = process.env.HELIUS_API_KEY!;
const rpcUrl = `https://mainnet.helius-rpc.com/?api-key=${key}`;
const client = createPhoenixClient({ apiUrl: "https://perp-api.phoenix.trade", rpcUrl, exchangeMetadata: { stream: false } });
await client.exchange.ready();
const fills: any = await (await fetch("https://perp-api.phoenix.trade/v1/trades/SOL/fills?limit=40")).json();
const seen = new Set<string>();
for (const f of fills.data) {
  const r: any = await (await fetch(rpcUrl, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [f.transactionSignature, { maxSupportedTransactionVersion: 0, encoding: "json" }] }) })).json();
  const signer = r.result?.transaction?.message?.accountKeys?.[0];
  if (!signer || seen.has(signer)) continue; seen.add(signer);
  try {
    const t: any = await client.api.traders().getTraderStateSnapshot(signer, { traderPdaIndex: 0 });
    const subs = t.snapshot?.subaccounts ?? [];
    const summary = subs.map((s: any) => ({ idx: s.subaccountIndex, collateral: s.collateral, pos: Object.keys(s.positions ?? s.markets ?? {}).length }));
    console.log(signer, JSON.stringify(summary));
    if (seen.size === 1) console.log(JSON.stringify(t.snapshot, (_k, v) => typeof v === "bigint" ? v.toString() : v).slice(0, 1500));
  } catch (e: any) { console.log(signer, "ERR", String(e.message).slice(0, 80)); }
  if (seen.size >= 8) break;
}
