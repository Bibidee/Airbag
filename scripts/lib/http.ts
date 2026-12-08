// Polite, cache-friendly HTTP for data scripts: single-flight pacing, 429 backoff honoring Retry-After.
import { EnvHttpProxyAgent, setGlobalDispatcher } from "undici";
if (process.env.HTTPS_PROXY || process.env.https_proxy) setGlobalDispatcher(new EnvHttpProxyAgent());

let last = 0;
export async function getJson<T = any>(url: string, opts: { minGapMs?: number; retries?: number } = {}): Promise<T> {
  const gap = opts.minGapMs ?? 250;
  const retries = opts.retries ?? 8;
  for (let attempt = 0; ; attempt++) {
    const wait = last + gap - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (res.ok) return (await res.json()) as T;
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      const ra = Number(res.headers.get("retry-after"));
      const back = Number.isFinite(ra) && ra > 0 ? ra * 1000 : Math.min(30000, 1000 * 2 ** attempt) * (0.75 + Math.random() * 0.5);
      await new Promise((r) => setTimeout(r, back));
      continue;
    }
    throw new Error(`HTTP ${res.status} for ${url.replace(/api-key=[^&]+/, "api-key=***")}`);
  }
}
