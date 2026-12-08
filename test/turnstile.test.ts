import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("server-only", () => ({}));
import { verifyTurnstile } from "@/lib/turnstile";
import { validEmail, saveAlertEmail } from "@/lib/alerts";

const ok = (j: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(j), { status }));
beforeEach(() => { process.env.TURNSTILE_SECRET_KEY = "s3cret"; process.env.KV_REST_API_URL = "https://kv.example"; process.env.KV_REST_API_TOKEN = "tok"; });
describe("turnstile", () => {
  it("accepts only an explicit success from Cloudflare", async () => {
    expect(await verifyTurnstile("x".repeat(30), "1.2.3.4", ok({ success: true }) as any)).toBe(true);
    expect(await verifyTurnstile("x".repeat(30), "1.2.3.4", ok({ success: false }) as any)).toBe(false);
    expect(await verifyTurnstile("x".repeat(30), "1.2.3.4", ok({}, 500) as any)).toBe(false);
  });
  it("rejects missing/oversized tokens and a missing secret without calling out", async () => {
    const f = ok({ success: true }); expect(await verifyTurnstile(undefined, "i", f as any)).toBe(false); expect(await verifyTurnstile("x".repeat(5000), "i", f as any)).toBe(false);
    delete process.env.TURNSTILE_SECRET_KEY; expect(await verifyTurnstile("x".repeat(30), "i", f as any)).toBe(false); expect(f).not.toHaveBeenCalled();
  });
  it("sends the secret in the POST body, never the URL", async () => {
    const f = ok({ success: true }); await verifyTurnstile("x".repeat(30), "9.9.9.9", f as any);
    const [url, init] = f.mock.calls[0] as any; expect(url).not.toContain("s3cret"); expect(String(init.body)).toContain("secret=s3cret"); expect(String(init.body)).toContain("remoteip=9.9.9.9");
  });
  it("network failure fails closed", async () => { expect(await verifyTurnstile("x".repeat(30), "i", (async () => { throw new Error("net"); }) as any)).toBe(false); });
});
describe("alert email", () => {
  it("validates addresses", () => { expect(validEmail("a@b.co")).toBe(true); for (const b of ["", "a@b", "a b@c.com", "@x.com", 5, "a".repeat(300) + "@x.com"]) expect(validEmail(b as any)).toBe(false); });
  it("stores lowercased, url-encoded, with bearer auth; fails closed without a store", async () => {
    const f = ok({ result: 1 }); expect(await saveAlertEmail(" A+b@X.com ", f as any)).toBe(true);
    const [url, init] = f.mock.calls[0] as any; expect(url).toBe("https://kv.example/sadd/wicklift:alert-emails/a%2Bb%40x.com"); expect(init.headers.authorization).toBe("Bearer tok");
    delete process.env.KV_REST_API_URL; expect(await saveAlertEmail("a@b.co", f as any)).toBe(false);
  });
});
