import { chromium } from "playwright";
const [,, url, sel, out, w="390"] = process.argv;
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
const p = await b.newPage({ viewport: { width: +w, height: 844 }, deviceScaleFactor: 2 });
const bad=[]; p.on("response", r => r.status()>=400 && bad.push(r.status()+" "+r.url()));
await p.goto(url, { waitUntil: "domcontentloaded" }); await p.waitForTimeout(1500);
await p.locator(sel).first().screenshot({ path: out }); console.log("bad:", bad); await b.close();
