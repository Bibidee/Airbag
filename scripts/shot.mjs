import { chromium } from "playwright";
const [,, url, out, w="390", h="844", full="1"] = process.argv;
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] }); const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
const errs=[]; p.on("console", m => m.type()==="error" && errs.push(m.text())); p.on("pageerror", e => errs.push(String(e)));
await p.goto(url, { waitUntil: "domcontentloaded" }); await p.waitForTimeout(1500);
await p.screenshot({ path: out, fullPage: full==="1" }); console.log("errors:", errs); await b.close();
