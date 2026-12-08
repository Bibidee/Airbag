# Airbag

**Contingent margin for Phoenix SOL longs, priced by Kalshi “how low will SOL get” contracts.**

Kalshi’s touch contracts (series `KXSOLMINMON`) become *more* valuable as SOL falls toward your liquidation price. Airbag sizes one such contract against your Phoenix long; when an alert fires, you sell it (DFlow outcome tokens on Solana), confirm the USDC actually arrived, and deposit it as Phoenix margin. **Two signatures from you; sale and deposit are never atomic; nothing is guaranteed.** Noncustodial, MIT licensed, not independently audited.

* App: https://the-airbag.vercel.app (verified; see `MORNING-REVIEW.md`)
* Demo (no wallet, no funds): `/demo` · Evidence: `/replay`, `/status`

## What is real, and what is not
| | Status |
|---|---|
| Phoenix account parsing, liquidation price, V1 eligibility, deposit construction + local verification | **Real** (Rise SDK, mainnet snapshot fixtures) |
| Kalshi order books + strike matching + sizing + same-budget alternatives | **Real data**, read-only |
| Wick Replay on 2026 Coinbase + Kalshi 1-minute data | **Real inputs**, reproducible (`npm run replay`); expiry arm model-priced, latency assumed |
| DFlow quote route | Probed live |
| DFlow outcome-token buy/sell | **Disabled**: the DFlow metadata API is unreachable from our environment; adapter tested against fixtures only; no fills ever simulated in live mode |
| Real-money round trip | **Not done** (needs the owner’s wallet, Proof verification and funds) |
| Demo mode | Fully simulated, clearly labeled, separate from live |

## Wick Replay results (all episodes, $1,000 long, $33 budget, 245 entries per leverage)
| Leverage | No-hedge liquidated | Airbag / margin / expiry(model) liquidated | Avg final wealth (none / margin / Airbag) |
|---|---|---|---|
| 3× | 1 | 0 / 0 / 0 | $380.84 / $381.18 / $357.16 |
| 5× | 21 | 7 / 16 / 9 | $246.18 / $245.54 / $243.83 |
| 10× | 96 | 92 / 61 / 93 | $145.93 / $145.82 / $142.08 |

Honest reading: at 5× Airbag avoids far more liquidations than plain margin (14 of 21 vs 5 of 21) but costs ≈$2–3 on average; at 10× it is *worse* than plain margin (no strike fits in 191 of 245 episodes). See `/replay` and `docs/methodology.md`.

## Run
```bash
npm ci
cp .env.example .env.local   # add HELIUS_API_KEY
npm run dev
npm test && npm run lint     # 129+ unit/adapter/state-machine/replay tests
npm run replay               # regenerates public/replay.json byte-identically
npx playwright test --trace off   # e2e, mobile + desktop
```
Docs: `docs/architecture.md`, `docs/security.md`, `docs/methodology.md`, `docs/testing.md`, `docs/deployment.md`, `docs/limitations.md`, `SUBMISSION.md`, `MORNING-REVIEW.md`.

## Connect, alerts and sharing

* **Connect** (nav button): Wallet Standard Solana wallets (Phantom, Solflare, Backpack) or a read-only pasted address. Keys never leave your wallet.
* **Email alert list** is *not* a login. It is shown only when `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` and a KV REST store (`KV_REST_API_URL`, `KV_REST_API_TOKEN`) are set; Turnstile is verified server-side and fails closed. Real email login would need an auth provider and is not built.
* **Calculator** on the home page uses the same liquidation math as the app; results are estimates, not advice.
* **Share image**: `/api/card?kind=calc|live&mark=&liq=&lev=` renders a labelled estimate card (inputs validated; 400 on bad input). Not a guarantee.
* **Browser alerts** in the app fire only while the tab is open.
