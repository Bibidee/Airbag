import { heliusUrl } from "./server";

/** Reads the addresses of an on-chain address lookup table (layout: 56-byte header, then 32-byte addresses). Server-side only. */
export async function fetchLookupTable(tableAddress: string): Promise<string[]> {
  const url = heliusUrl() ?? "https://api.mainnet-beta.solana.com";
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [tableAddress, { encoding: "base64", commitment: "confirmed" }] }) });
  const j: any = await r.json(); const b64 = j?.result?.value?.data?.[0]; if (typeof b64 !== "string") throw new Error("lookup table not found");
  const buf = Buffer.from(b64, "base64"); if (buf.length < 56 || (buf.length - 56) % 32 !== 0) throw new Error("unexpected lookup table layout");
  const out: string[] = []; for (let o = 56; o < buf.length; o += 32) out.push(parseAddr(buf.subarray(o, o + 32)));
  return out;
}
const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function parseAddr(b: Uint8Array): string { // base58 encode 32 bytes
  let n = 0n; for (const x of b) n = (n << 8n) | BigInt(x);
  let s = ""; while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; }
  for (const x of b) { if (x === 0) s = "1" + s; else break; }
  return s;
}
