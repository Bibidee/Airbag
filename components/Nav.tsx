"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [{ href: "/demo", label: "Demo" }, { href: "/replay", label: "Wick Replay" }, { href: "/status", label: "Evidence" }];
export function Nav() {
  const p = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight" aria-label="Airbag home">
          <span className="h-5 w-5 rounded-full bg-signal" aria-hidden="true" />
          <span className="disp text-xl">Airbag</span>
        </Link>
        <nav aria-label="Primary" className="ml-auto mr-1 flex min-w-0 gap-0 overflow-x-auto text-[13px] sm:gap-0.5 sm:text-sm">
          {items.map((i) => {
            const on = p.startsWith(i.href);
            return <Link key={i.href} href={i.href} aria-current={on ? "page" : undefined} className={`whitespace-nowrap rounded-full px-2.5 py-1.5 transition-colors sm:px-3 ${on ? "bg-ink text-paper" : "text-ink-2 hover:bg-paper-2"}`}>{i.label}</Link>;
          })}
        </nav>
        <Link href="/#live" className="whitespace-nowrap rounded-full bg-signal px-3.5 py-2 text-[13px] font-semibold text-paper transition-opacity hover:opacity-85 sm:px-4 sm:text-sm">Open the app</Link>
      </div>
    </header>
  );
}
