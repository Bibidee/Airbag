import Planner from "@/components/Planner";

export const metadata = { title: "Planner — Wicklift" };

export default function Page() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="eyebrow">Planner · estimates</p>
        <h1 className="h-xl text-4xl sm:text-5xl">What would protection cost?</h1>
        <p className="max-w-2xl text-ink-2">Try any long position and a budget. Wicklift lists the real touch contracts across every open expiry, the margin you would need for the nearest usable strike, and compares spending the same budget on margin alone.</p>
      </div>
      <Planner />
    </div>
  );
}
