const QA = [
  ["Does Wicklift hold my money or keys?", "No. It is noncustodial. It never asks for a seed phrase or private key, and every transaction is signed in your own wallet."],
  ["Is protection guaranteed?", "No. A touch contract can pay less than your loss or expire worthless, prices can gap, and transactions can be delayed. Wicklift lowers risk; it does not remove it."],
  ["Why are Demo and Replay labeled so heavily?", "Their prices, books and option values are scripted or model-priced, not real fills. We mark every such number so you never mistake it for a quote."],
  ["Can I buy protection today?", "Connect a wallet on the Live page: the Jupiter route (a Polymarket Solana dip contract resolving on Binance 1-minute lows) builds, checks and submits orders you sign yourself. It has not yet been run with real funds, buys are refused from the US, South Korea and Australia, and Kalshi via DFlow is unavailable. We refuse to fake a fill."],
  ["What does Wicklift support?", "One Phoenix SOL long with USDC collateral on cross subaccount 0 and no resting orders. No shorts and no other assets."],
  ["What does the email alert list do?", "It only stores your address for future liquidation-risk alerts. It is not a login and cannot sign anything."],
];
export function Faq() {
  return (
    <div className="divide-y divide-line rounded-3xl border border-line bg-card themed">
      {QA.map(([q, a]) => (
        <details key={q} className="group px-5 py-1 sm:px-7">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-lg font-semibold [&::-webkit-details-marker]:hidden">{q}<span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-signal text-on-signal transition-transform duration-300 group-open:rotate-45" aria-hidden="true">+</span></summary>
          <p className="fade-in max-w-2xl pb-5 leading-relaxed mute">{a}</p>
        </details>))}
    </div>
  );
}
