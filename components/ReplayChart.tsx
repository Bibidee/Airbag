"use client";
import { useMemo } from "react";

export interface Marker { t: number; label: string; color: string; dash?: boolean }
export interface HLine { y: number; label: string; color: string; dash?: boolean }
interface Props { t: number[]; price: number[]; bid?: (number | null)[]; markers: Marker[]; lines: HLine[]; ariaLabel: string; unit?: "d" | "h" }

const W = 680, H = 250, BH = 56, PAD = { l: 44, r: 10, t: 12, b: 20 };
const fmtT = (s: number, long: boolean) => { const d = new Date(s * 1000); return long ? `${d.getUTCMonth() + 1}/${d.getUTCDate()}` : `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };

export function ReplayChart({ t, price, bid, markers, lines, ariaLabel, unit = "d" }: Props) {
  const g = useMemo(() => {
    const t0 = t[0], t1 = t[t.length - 1];
    const ys = [...price, ...lines.map((l) => l.y)].filter((v) => Number.isFinite(v));
    let lo = Math.min(...ys), hi = Math.max(...ys); const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
    const x = (v: number) => PAD.l + ((v - t0) / (t1 - t0 || 1)) * (W - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b - (bid ? BH + 8 : 0));
    const path = price.map((p, i) => `${i ? "L" : "M"}${x(t[i]).toFixed(1)},${y(p).toFixed(1)}`).join("");
    const by = (v: number) => H - PAD.b - (1 - v) * BH + 0; // bid strip: 0..1
    const bp = bid ? bid.map((v, i) => (v == null ? null : `${x(t[i]).toFixed(1)},${(H - PAD.b - v * BH).toFixed(1)}`)).filter(Boolean) as string[] : [];
    const ticks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
    return { t0, t1, x, y, path, bp, by, ticks };
  }, [t, price, bid, lines]);
  const stripTop = H - PAD.b - BH;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} className="w-full select-none">
      <rect x="0" y="0" width={W} height={H} fill="var(--color-card)" rx="12" />
      {g.ticks.map((v, i) => (<g key={i}><line x1={PAD.l} x2={W - PAD.r} y1={g.y(v)} y2={g.y(v)} stroke="var(--color-line)" strokeWidth="1" /><text x={PAD.l - 6} y={g.y(v) + 3} textAnchor="end" fontSize="10" className="num" fill="var(--color-ink-3)">${v.toFixed(0)}</text></g>))}
      {[0, 0.5, 1].map((f) => { const v = g.t0 + (g.t1 - g.t0) * f; return <text key={f} x={g.x(v)} y={H - 4} textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"} fontSize="10" className="num" fill="var(--color-ink-3)">{fmtT(v, unit === "d")}</text>; })}
      {lines.map((l, i) => (<g key={i}><line x1={PAD.l} x2={W - PAD.r} y1={g.y(l.y)} y2={g.y(l.y)} stroke={l.color} strokeWidth="1.5" strokeDasharray={l.dash ? "5 4" : undefined} /><text x={W - PAD.r - 2} y={g.y(l.y) - 3} textAnchor="end" fontSize="10" fontWeight="600" fill={l.color}>{l.label}</text></g>))}
      <path d={g.path} fill="none" stroke="var(--color-ink)" strokeWidth="1.6" strokeLinejoin="round" />
      {bid && (<g>
        <text x={PAD.l - 6} y={stripTop + 8} textAnchor="end" fontSize="9" fill="var(--color-model)">bid</text>
        <line x1={PAD.l} x2={W - PAD.r} y1={g.by(0.85)} y2={g.by(0.85)} stroke="var(--color-model)" strokeDasharray="2 3" strokeWidth="1" />
        <text x={PAD.l + 2} y={g.by(0.85) - 2} fontSize="9" fill="var(--color-model)">0.85 alert</text>
        <polyline points={g.bp.join(" ")} fill="none" stroke="var(--color-model)" strokeWidth="1.4" />
      </g>)}
      {markers.filter((m) => m.t >= g.t0 && m.t <= g.t1).map((m, i) => (<g key={i}><line x1={g.x(m.t)} x2={g.x(m.t)} y1={PAD.t} y2={H - PAD.b} stroke={m.color} strokeWidth="1.5" strokeDasharray={m.dash ? "3 3" : undefined} /><text x={g.x(m.t) + 3} y={PAD.t + 9 + (i % 3) * 11} fontSize="10" fontWeight="700" fill={m.color}>{m.label}</text></g>))}
    </svg>
  );
}
