// Records a real browser walkthrough of Replay + Demo + Evidence as frames, then assembles an MP4 with ffmpeg.
// Usage: BASE_URL=http://localhost:3100 CHROMIUM_PATH=... node scripts/record-demo.mjs
import { chromium } from "playwright";
import { mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
const base = process.env.BASE_URL ?? "http://localhost:3100", dir = "docs/video/frames", FPS = 5;
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const p = await ctx.newPage(); const w = (ms) => p.waitForTimeout(ms);
let n = 0, running = true; const t0 = Date.now();
const grab = (async () => { while (running) { const t = Date.now(); try { await p.screenshot({ path: `${dir}/f${String(n++).padStart(5, "0")}.png`, animations: "allow" }); } catch {} const d = 1000 / FPS - (Date.now() - t); if (d > 0) await new Promise((r) => setTimeout(r, d)); } })();
const scroll = async (y, steps = 8) => { for (let i = 0; i < steps; i++) { await p.mouse.wheel(0, y / steps); await w(90); } };
await p.goto(`${base}/replay`); await w(2500); await scroll(700); await w(1500); await scroll(700); await w(2000);
await p.getByRole("tab", { name: "Plain extra margin does better" }).click(); await w(2000); await scroll(600); await w(2000);
await p.goto(`${base}/demo`); await w(2500); await scroll(700); await w(1500);
await p.getByRole("button", { name: /Buy .* contracts/ }).click(); await w(1500);
for (let i = 0; i < 3; i++) { await p.getByRole("button", { name: "SOL -5%" }).click(); await w(1000); }
await p.getByRole("button", { name: "Deploy Wicklift" }).click(); await w(1800);
await p.getByRole("button", { name: /Sign sale/ }).click(); await w(5500);
await p.getByRole("button", { name: /Sign deposit/ }).click({ timeout: 15000 }); await w(5000);
await p.getByText("Margin credited ✓").waitFor(); await w(3000);
await p.goto(`${base}/status`); await w(4500);
running = false; await grab; await b.close(); const fps = Math.max(1, Math.round((n / ((Date.now() - t0) / 1000)) * 10) / 10);
execFileSync("ffmpeg", ["-y", "-framerate", String(fps), "-i", `${dir}/f%05d.png`, "-vf", "scale=390:-2,format=yuv420p", "-c:v", "libx264", "-crf", "26", "docs/video/wicklift-walkthrough.mp4"], { stdio: "ignore" });
rmSync(dir, { recursive: true, force: true }); console.log("frames", n, "fps", fps);
