"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ThemeToggle } from "./ui/ThemeToggle";
import { short, useWallet } from "./WalletProvider";

const items = [{ href: "/app", label: "Live (read-only)" }, { href: "/demo", label: "Demo" }, { href: "/plan", label: "Planner" }, { href: "/replay", label: "Wick Replay" }, { href: "/status", label: "Evidence" }];
export function Nav() {
  const p = usePathname(); const { acct, openModal } = useWallet(); const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [p]);
  return (
    <header className="fixed inset-x-0 top-3 z-40 px-3 sm:px-6">
      <div className={`glass mx-auto max-w-5xl shadow-[var(--shadow-lg)] ${open ? "rounded-[28px] bg-card! md:rounded-full md:bg-transparent!" : "rounded-full"}`}>
        <div className="flex items-center gap-2 py-2 pl-4 pr-2 sm:gap-3">
          <Link href="/" className="flex items-center gap-2" aria-label="Wicklift home">
            <span className="relative grid h-7 w-7 place-items-center rounded-full bg-signal"><span className="h-2.5 w-2.5 rounded-full bg-on-signal" /></span>
            <span className="h-xl text-[22px]">Wicklift</span>
          </Link>
          <nav aria-label="Primary" className="ml-4 hidden gap-1 md:flex">
            {items.map((i) => { const on = p.startsWith(i.href); return <Link key={i.href} href={i.href} aria-current={on ? "page" : undefined} className={`rounded-full px-3.5 py-2 text-sm font-medium transition-colors ${on ? "bg-ink text-paper" : "text-ink-2 hover:bg-paper-2"}`}>{i.label}</Link>; })}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <button onClick={openModal} className="btn btn-primary flex h-10 items-center gap-2 rounded-full bg-signal px-4 text-sm font-semibold text-on-signal">
              {acct && <span className="h-2 w-2 rounded-full bg-on-signal" aria-hidden="true" />}{acct ? short(acct.address) : "Connect"}
            </button>
            <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Menu" className="btn grid h-10 w-10 place-items-center rounded-full border border-line md:hidden">
              <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">{open ? <path d="M5 5l14 14M19 5L5 19" /> : <path d="M4 8h16M4 16h16" />}</svg>
            </button>
          </div>
        </div>
        {open && <nav aria-label="Mobile" className="fade-in grid gap-1 border-t border-line p-2 md:hidden">{items.map((i) => <Link key={i.href} href={i.href} className="rounded-2xl px-4 py-3 text-base font-medium hover:bg-paper-2">{i.label}</Link>)}</nav>}
      </div>
    </header>
  );
}
