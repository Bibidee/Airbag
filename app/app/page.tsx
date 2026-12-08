import type { Metadata } from "next";
import LiveApp from "@/components/LiveApp";
export const metadata: Metadata = { title: "App · Wicklift", description: "Read your Phoenix SOL long, see how close liquidation is, and what protection would cost." };
export default function AppPage() {
  return (
    <div className="space-y-8">
      <header className="space-y-3"><p className="eyebrow">Your position</p><h1 className="h-xl text-5xl sm:text-6xl">How close is <em>the wick?</em></h1></header>
      <LiveApp />
    </div>
  );
}
