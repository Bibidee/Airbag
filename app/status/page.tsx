import StatusView from "@/components/StatusView";
export const metadata = { title: "Evidence — Wicklift" };
export default function Page() { return (<div className="space-y-4"><h1 className="disp text-4xl">Evidence & integration status</h1><p className="max-w-2xl text-ink-2">Probed live, right now, from the server. If something is down or unverified it says so here instead of being quietly simulated.</p><StatusView /></div>); }
