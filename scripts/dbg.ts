import { createPhoenixClient } from "@ellipsis-labs/rise";
const c = createPhoenixClient({ apiUrl: "https://perp-api.phoenix.trade", rpcUrl: `https://mainnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`, exchangeMetadata: { stream: false } });
await c.exchange.ready();
try { const t: any = await c.api.traders().getTraderStateSnapshot(process.argv[2], { traderPdaIndex: 0 }); console.log(Object.keys(t), Object.keys(t.snapshot ?? {}), JSON.stringify(t, (_k, v) => typeof v === "bigint" ? v.toString() : v).slice(0, 600)); } catch (e: any) { console.log("ERR", e.message, e.status); }
