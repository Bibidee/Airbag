"use client";
import { useEffect, useRef } from "react";
declare global { interface Window { turnstile?: any; __tsLoad?: Promise<void> } }
function load() {
  if (window.turnstile) return Promise.resolve();
  window.__tsLoad ??= new Promise<void>((res, rej) => { const s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; s.async = true; s.onload = () => res(); s.onerror = () => rej(new Error("turnstile")); document.head.appendChild(s); });
  return window.__tsLoad;
}
/** Cloudflare Turnstile widget. Calls onToken(token) when solved, onToken(null) on expiry/error. */
export function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (t: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let id: string | undefined, dead = false;
    load().then(() => { if (dead || !box.current) return; id = window.turnstile.render(box.current, { sitekey: siteKey, theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light", callback: (t: string) => onToken(t), "expired-callback": () => onToken(null), "error-callback": () => onToken(null) }); }).catch(() => onToken(null));
    return () => { dead = true; try { if (id) window.turnstile?.remove(id); } catch {} };
  }, [siteKey, onToken]);
  return <div ref={box} className="min-h-[65px]" />;
}
