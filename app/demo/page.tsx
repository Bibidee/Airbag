import DemoApp from "@/components/DemoApp";
export const metadata = { title: "Demo — Wicklift" };
export default function Page() {
  return (<div className="space-y-4"><div><h1 className="disp text-4xl leading-tight">Try the rescue.<br /><span className="text-ink-3">No funds, no wallet.</span></h1></div><DemoApp /></div>);
}
