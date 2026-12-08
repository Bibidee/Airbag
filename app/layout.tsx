import type { Metadata, Viewport } from "next";
import { Instrument_Serif, Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
const instrument = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-instrument", display: "swap" });
const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });
import { Nav } from "@/components/Nav";
import { WalletProvider } from "@/components/WalletProvider";
import { ConnectModal } from "@/components/ConnectModal";
const THEME = `(function(){var d=document.documentElement;d.classList.add("js");try{var t=localStorage.getItem("theme");if(!t)t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";d.dataset.theme=t}catch(e){d.dataset.theme="light"}})()`;

export const metadata: Metadata = {
  title: "Wicklift — liquidation protection for Solana perps, priced by prediction markets",
  description: "Contingent margin for Phoenix SOL longs, paid for with Kalshi “how low will SOL get” contracts. Noncustodial. Every number has a replay.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://the-wicklift.vercel.app"),
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f2efe6" }, { media: "(prefers-color-scheme: dark)", color: "#0a0c0b" }] };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${instrument.variable} ${geist.variable} ${geistMono.variable}`}>
      <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head>
      <body className="min-h-dvh">
        <WalletProvider>
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-paper">Skip to content</a>
        <Nav /><ConnectModal />
        <main id="main" className="mx-auto w-full max-w-6xl px-4 pb-24 pt-28 sm:px-6">{children}</main>
        <footer className="mx-auto max-w-6xl border-t border-line px-4 py-8 text-xs text-ink-3 sm:px-6">
          <p className="max-w-3xl leading-relaxed">Wicklift is contingent margin, not a guarantee. It can fail if the price gaps, liquidity is thin, an oracle differs from Kalshi’s index, or transactions are delayed. Noncustodial: every transaction is signed by your own wallet. Not financial advice. Open source (MIT). Not independently audited.</p>
        </footer>
        </WalletProvider>
      </body>
    </html>
  );
}
