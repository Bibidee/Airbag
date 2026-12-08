import { ImageResponse } from "next/og";
export const runtime = "nodejs";
const n = (s: string | null, lo: number, hi: number) => { const v = Number(s); return Number.isFinite(v) && v >= lo && v <= hi ? v : null; };
/** Share image for a liquidation-risk reading. Every card says what it is: a calculator estimate or a read-only live reading. Never a promise. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const kind = q.get("kind") === "live" ? "live" : "calc";
  const mark = n(q.get("mark"), 0.01, 1e6), liq = n(q.get("liq"), 0, 1e6), lev = n(q.get("lev"), 0, 1000);
  if (mark === null || liq === null) return new Response("bad params", { status: 400 });
  const dist = liq > 0 ? ((mark - liq) / mark) * 100 : 100;
  const bg = "#f2efe6", ink = "#0d100e", mute = "#59615b", lime = "#c8ff3d", red = "#c73a1b";
  return new ImageResponse((
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: bg, color: ink, padding: 64, fontFamily: "sans-serif", backgroundImage: "radial-gradient(700px 400px at 90% 0%, rgba(200,255,61,.55), transparent 70%)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 34, fontWeight: 700 }}><div style={{ width: 38, height: 38, borderRadius: 40, background: lime, display: "flex", alignItems: "center", justifyContent: "center" }}><div style={{ width: 14, height: 14, borderRadius: 14, background: ink }} /></div>Wicklift</div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 26, color: mute, letterSpacing: 2, textTransform: "uppercase" }}>{kind === "live" ? "SOL-PERP long · read-only live reading" : "SOL-PERP long · calculator estimate"}</div>
        <div style={{ fontSize: 150, fontWeight: 700, letterSpacing: -6, lineHeight: 1.05 }}>{liq > 0 ? `liq $${liq.toFixed(2)}` : "no liquidation"}</div>
        <div style={{ display: "flex", gap: 40, fontSize: 36, marginTop: 8 }}><span>mark ${mark.toFixed(2)}</span><span style={{ color: dist < 8 ? red : ink }}>{liq > 0 ? `${dist.toFixed(1)}% away` : ""}</span>{lev ? <span style={{ color: mute }}>{lev.toFixed(1)}× leverage</span> : null}</div>
      </div>
      <div style={{ fontSize: 22, color: mute, display: "flex", justifyContent: "space-between" }}><span>Not a guarantee. Model estimate; no advice.</span><span>the-wicklift.vercel.app</span></div>
    </div>
  ), { width: 1200, height: 630, headers: { "cache-control": "public, max-age=3600, s-maxage=86400" } });
}
