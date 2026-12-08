import { describe, it, expect } from "vitest";
import { Upstream, Clock, UpstreamError } from "@/lib/upstream";

function fakeClock(): Clock & { t: number } {
  const c = { t: 1_000_000, now() { return c.t; }, async sleep(ms: number) { c.t += ms; } };
  return c;
}
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const mk = (clock: Clock, rps = 1000) => new Upstream("test", { rps, maxConcurrent: 2, clock, random: () => 1 });

describe("Upstream", () => {
  it("caches within ttl and refetches after", async () => {
    const c = fakeClock(), u = mk(c); let n = 0;
    const f = async () => ok({ n: ++n });
    expect((await u.get("k", 1000, f)).data).toEqual({ n: 1 });
    expect((await u.get("k", 1000, f)).source).toBe("cache");
    c.t += 1001;
    expect((await u.get("k", 1000, f)).data).toEqual({ n: 2 });
  });
  it("deduplicates identical concurrent requests", async () => {
    const c = fakeClock(), u = mk(c); let n = 0;
    const f = async () => { n++; return ok({ v: 1 }); };
    await Promise.all([u.get("k", 1000, f), u.get("k", 1000, f), u.get("k", 1000, f)]);
    expect(n).toBe(1); expect(u.stats.deduped).toBe(2);
  });
  it("on 429 honors Retry-After, serves last valid response flagged stale, and recovers", async () => {
    const c = fakeClock(), u = mk(c);
    await u.get("k", 10, async () => ok({ v: "good" }));
    c.t += 100;
    let calls = 0;
    const limited = async () => { calls++; return new Response("", { status: 429, headers: { "retry-after": "7" } }); };
    const r = await u.get("k", 10, limited);
    expect(r.stale).toBe(true); expect(r.data).toEqual({ v: "good" }); expect(r.source).toBe("stale-on-error");
    expect(u.backoffRemainingMs).toBeGreaterThanOrEqual(7000);
    // while backing off, background polls do not touch the network at all (no retry storm)
    c.t += 100;
    const before = calls;
    for (let i = 0; i < 20; i++) { c.t += 10; await u.get("k", 10, limited); }
    expect(calls).toBe(before);
    // recovery
    c.t += 8000;
    const rec = await u.get("k", 10, async () => ok({ v: "fresh" }));
    expect(rec.stale).toBe(false); expect(rec.data).toEqual({ v: "fresh" });
  });
  it("throws a typed error when rate limited and nothing cached", async () => {
    const c = fakeClock(), u = mk(c);
    await expect(u.get("x", 10, async () => new Response("", { status: 429, headers: { "retry-after": "5" } }))).rejects.toBeInstanceOf(UpstreamError);
  });
  it("backoff grows exponentially (bounded) with consecutive failures", async () => {
    const c = fakeClock(), u = new Upstream("t", { rps: 1000, maxConcurrent: 1, clock: c, random: () => 1, maxBackoffMs: 30_000 });
    const bad = async () => new Response("", { status: 503 });
    const waits: number[] = [];
    for (let i = 0; i < 6; i++) { await u.get("k" + i, 1, bad).catch(() => {}); waits.push(u.backoffRemainingMs); c.t += u.backoffRemainingMs + 1; }
    expect(waits[1]).toBeGreaterThan(waits[0]); expect(Math.max(...waits)).toBeLessThanOrEqual(30_000);
  });
  it("does not retry non-retryable 4xx", async () => {
    const c = fakeClock(), u = mk(c); let n = 0;
    await expect(u.get("k", 1, async () => { n++; return new Response("", { status: 404 }); }, { priority: "high" })).rejects.toMatchObject({ status: 404 });
    expect(n).toBe(1);
  });
  it("high priority retries transient failures, low does not", async () => {
    const c = fakeClock(); let n = 0;
    const flaky = async () => (++n < 3 ? new Response("", { status: 503 }) : ok({ ok: 1 }));
    const u = mk(c);
    const r = await u.get("k", 1, flaky, { priority: "high" });
    expect(r.data).toEqual({ ok: 1 }); expect(n).toBe(3);
    const u2 = mk(c); n = 0;
    await expect(u2.get("k", 1, flaky, { priority: "low" })).rejects.toBeTruthy(); expect(n).toBe(1);
  });
  it("high priority jumps ahead of queued low priority work", async () => {
    const c = fakeClock(); const u = new Upstream("t", { rps: 1000, maxConcurrent: 1, clock: c });
    const order: string[] = [];
    let release!: () => void; const gate = new Promise<void>((r) => (release = r));
    const slow = async () => { await gate; order.push("first"); return ok(1); };
    const p0 = u.get("a", 1, slow);
    await new Promise((r) => setImmediate(r));
    const p1 = u.get("low", 1, async () => { order.push("low"); return ok(1); }, { priority: "low" });
    const p2 = u.get("high", 1, async () => { order.push("high"); return ok(1); }, { priority: "high" });
    release(); await Promise.all([p0, p1, p2]);
    expect(order).toEqual(["first", "high", "low"]);
  });
  it("bounded concurrency", async () => {
    const c = fakeClock(); const u = new Upstream("t", { rps: 1000, maxConcurrent: 2, clock: c });
    let active = 0, peak = 0;
    const f = async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setImmediate(r)); active--; return ok(1); };
    await Promise.all(Array.from({ length: 8 }, (_, i) => u.get("k" + i, 1, f)));
    expect(peak).toBeLessThanOrEqual(2);
  });
});
