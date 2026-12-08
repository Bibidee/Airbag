"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [{ href: "/", label: "Protect" }, { href: "/demo", label: "Demo" }, { href: "/replay", label: "Wick Replay" }, { href: "/status", label: "Evidence" }];
export function Nav() {
  const p = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight" aria-label="Airbag home">
          <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="12" fill="#ff4d1c"/><path d="M6 15.5c1.6-4.6 4.4-7 7-7s5.4 2.4 7 7" fill="none" stroke="#f3efe6" strokeWidth="2.2" strokeLinecap="round"/><circle cx="13" cy="17" r="2.2" fill="#f3efe6"/></svg>
          <span className="disp text-xl">Airbag</span>
        </Link>
        <nav aria-label="Primary" className="flex gap-0 overflow-x-auto text-[13px] sm:gap-0.5 sm:text-sm">
          {items.map((i) => {
            const on = i.href === "/" ? p === "/" : p.startsWith(i.href);
            return <Link key={i.href} href={i.href} aria-current={on ? "page" : undefined} className={`whitespace-nowrap rounded-full px-2.5 py-1.5 transition-colors sm:px-3 ${on ? "bg-ink text-paper" : "text-ink-2 hover:bg-paper-2"}`}>{i.label}</Link>;
          })}
        </nav>
      </div>
    </header>
  );
}
