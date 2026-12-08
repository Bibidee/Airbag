/**
 * Shared upstream access: TTL cache, single-flight request dedupe, bounded concurrency, a rate budget with
 * priority (pending financial operations jump ahead of background discovery) and 429/5xx backoff that honors
 * Retry-After, uses jitter, and serves the last valid response flagged stale instead of hammering the provider.
 *
 * Scope: in-memory per server instance. On serverless this is NOT a global limit; the optional GlobalBudget
 * (Upstash-compatible REST, free tier) gives a cross-instance per-second budget, and routes also emit
 * Cache-Control s-maxage so the CDN absorbs duplicate browser polling.
 */
export interface GlobalBudget { take(name: string): Promise<boolean> }
export type Priority = "high" | "low";
export interface Clock { now(): number; sleep(ms: number): Promise<void> }
export const realClock: Clock = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

export interface Result<T> { data: T; fetchedAt: number; ageMs: number; stale: boolean; source: "cache" | "network" | "stale-on-error"; error?: string }
export class UpstreamError extends Error { constructor(msg: string, public status?: number, public retryAfterMs?: number) { super(msg); } }

interface Entry { data: unknown; fetchedAt: number }
interface Opts { rps: number; maxConcurrent: number; global?: GlobalBudget; clock?: Clock; maxBackoffMs?: number; random?: () => number }

export class Upstream {
  private cache = new Map<string, Entry>();
  private inflight = new Map<string, Promise<Result<any>>>();
  private queue: { prio: Priority; run: () => void }[] = [];
  private active = 0; private lastStart = 0; private pumping = false;
  private backoffUntil = 0; private consecutiveFailures = 0;
  readonly clock: Clock; private maxBackoff: number; private rnd: () => number;
  stats = { network: 0, cacheHits: 0, deduped: 0, backoffs: 0, staleServed: 0 };
  constructor(public readonly name: string, private o: Opts) { this.clock = o.clock ?? realClock; this.maxBackoff = o.maxBackoffMs ?? 60_000; this.rnd = o.random ?? Math.random; }

  get inBackoff() { return this.clock.now() < this.backoffUntil; }
  get backoffRemainingMs() { return Math.max(0, this.backoffUntil - this.clock.now()); }

  async get<T>(key: string, ttlMs: number, fetcher: () => Promise<Response>, o: { priority?: Priority; maxStaleMs?: number; parse?: (r: Response) => Promise<T> } = {}): Promise<Result<T>> {
    const prio = o.priority ?? "low", maxStale = o.maxStaleMs ?? 15 * 60_000, now = this.clock.now();
    const hit = this.cache.get(key);
    if (hit && now - hit.fetchedAt < ttlMs) { this.stats.cacheHits++; return { data: hit.data as T, fetchedAt: hit.fetchedAt, ageMs: now - hit.fetchedAt, stale: false, source: "cache" }; }
    const dup = this.inflight.get(key);
    if (dup) { this.stats.deduped++; return dup; }
    const p = this.fetchThrough<T>(key, fetcher, prio, maxStale, o.parse).finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  private serveStale<T>(key: string, maxStale: number, err: string): Result<T> | null {
    const hit = this.cache.get(key), now = this.clock.now();
    if (!hit || now - hit.fetchedAt > maxStale) return null;
    this.stats.staleServed++;
    return { data: hit.data as T, fetchedAt: hit.fetchedAt, ageMs: now - hit.fetchedAt, stale: true, source: "stale-on-error", error: err };
  }

  private async fetchThrough<T>(key: string, fetcher: () => Promise<Response>, prio: Priority, maxStale: number, parse?: (r: Response) => Promise<T>): Promise<Result<T>> {
    const attempts = prio === "high" ? 3 : 1;
    let lastErr = "unknown";
    for (let a = 0; a < attempts; a++) {
      // Respect backoff: background requests never wait (serve stale); pending financial ops wait only for short backoffs.
      if (this.inBackoff) {
        const wait = this.backoffRemainingMs;
        if (prio === "low" || wait > 10_000) {
          const s = this.serveStale<T>(key, maxStale, `${this.name} is rate limiting; retry in ${Math.ceil(wait / 1000)}s`);
          if (s) return s;
          throw new UpstreamError(`${this.name} is rate limiting; retry in ${Math.ceil(wait / 1000)}s`, 429, wait);
        }
        await this.clock.sleep(wait);
      }
      try {
        const res = await this.schedule(prio, fetcher);
        if (res.status === 429 || res.status >= 500) {
          const ra = Number(res.headers.get("retry-after"));
          this.noteFailure(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, this.maxBackoff) : null);
          lastErr = `HTTP ${res.status}`; continue;
        }
        if (!res.ok) throw new UpstreamError(`${this.name} HTTP ${res.status}`, res.status);
        const data = parse ? await parse(res) : ((await res.json()) as T);
        this.consecutiveFailures = 0; this.stats.network++;
        const fetchedAt = this.clock.now(); this.cache.set(key, { data, fetchedAt });
        return { data, fetchedAt, ageMs: 0, stale: false, source: "network" };
      } catch (e) {
        if (e instanceof UpstreamError && e.status && e.status < 500) throw e; // 4xx other than 429: not retryable
        lastErr = (e as Error).message; this.noteFailure(null);
      }
    }
    const s = this.serveStale<T>(key, maxStale, lastErr);
    if (s) return s;
    throw new UpstreamError(`${this.name} unavailable: ${lastErr}`, 503, this.backoffRemainingMs);
  }

  private noteFailure(retryAfterMs: number | null) {
    this.consecutiveFailures++; this.stats.backoffs++;
    const exp = Math.min(this.maxBackoff, 1000 * 2 ** Math.min(this.consecutiveFailures, 10));
    const jittered = exp * (0.5 + this.rnd() * 0.5); // 50–100% of the exponential step
    const d = Math.max(retryAfterMs ?? 0, jittered);
    this.backoffUntil = Math.max(this.backoffUntil, this.clock.now() + d);
  }

  private schedule(prio: Priority, fn: () => Promise<Response>): Promise<Response> {
    return new Promise((resolve, reject) => {
      const run = () => { this.active++; this.lastStart = this.clock.now(); fn().then(resolve, reject).finally(() => { this.active--; void this.pump(); }); };
      const item = { prio, run };
      if (prio === "high") { const i = this.queue.findIndex((q) => q.prio === "low"); if (i === -1) this.queue.push(item); else this.queue.splice(i, 0, item); } else this.queue.push(item);
      void this.pump();
    });
  }

  private async pump() {
    if (this.pumping) return; this.pumping = true;
    try {
      while (this.queue.length && this.active < this.o.maxConcurrent) {
        const gap = this.lastStart + 1000 / this.o.rps - this.clock.now();
        if (gap > 0) await this.clock.sleep(gap);
        if (this.o.global && !(await this.o.global.take(this.name))) { await this.clock.sleep(250); continue; }
        const next = this.queue.shift(); if (!next) break;
        next.run();
      }
    } finally { this.pumping = false; if (this.queue.length && this.active < this.o.maxConcurrent) void this.pump(); }
  }
}

/** Upstash-compatible REST budget: at most `perSecond` takes per second across all instances. */
export function restBudget(url: string, token: string, perSecond: number, fetchImpl: typeof fetch = fetch): GlobalBudget {
  return {
    async take(name) {
      const key = `wicklift:${name}:${Math.floor(Date.now() / 1000)}`;
      try {
        const r = await fetchImpl(`${url}/pipeline`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify([["INCR", key], ["EXPIRE", key, "3"]]) });
        const j = (await r.json()) as { result: number }[]; return Number(j?.[0]?.result) <= perSecond;
      } catch { return true; } // fail open to the local limiter; never block financial flows on the budget store
    },
  };
}
