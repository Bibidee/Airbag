export {};
// Dev tool: find real public Phoenix accounts and report how the V1 parser classifies them (read-only).
const key = process.env.HELIUS_API_KEY!; const rpc = `https://mainnet.helius-rpc.com/?api-key=${key}`;
const base = process.env.BASE ?? "http://localhost:3100";
const seen = new Set<string>(); let cursor = "";
for (let page = 0; page < 5 && seen.size < 60; page++) {
  const f: any = await (await fetch(`https://perp-api.phoenix.trade/v1/trades/SOL/fills?limit=40${cursor ? `&cursor=${cursor}` : ""}`)).json().catch(() => ({ data: [], nextCursor: "" })); cursor = f.nextCursor;
  for (const x of f.data) { try {
    const r: any = await (await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [x.transactionSignature, { maxSupportedTransactionVersion: 0, encoding: "json" }] }) })).json();
    const a = r.result?.transaction?.message?.accountKeys?.[0]; if (!a || seen.has(a)) continue; seen.add(a);
    await new Promise((r) => setTimeout(r, 400)); const j: any = await (await fetch(`${base}/api/phoenix/trader?authority=${a}`)).json();
    const res = j.result; console.log(a, res?.ok ? `ELIGIBLE size=${res.position.sizeSol} liq=${res.position.liqPrice.toFixed(2)} lev=${res.position.leverage.toFixed(1)}` : (res?.rejections ?? [j.error]).map((z: any) => z.code ?? z).join(","));
    if (seen.size >= 60) break;
  } catch (e) { console.log("skip:", (e as Error).message.slice(0, 60)); await new Promise((r) => setTimeout(r, 2000)); } }
}
