# Wicklift

> Wicklift was previously named Airbag (rename kept in Git history; the GitHub repo URL and working branch still carry the old name until renamed).

**Contingent margin for Phoenix SOL longs, priced by Kalshi “how low will SOL get” contracts.**

Kalshi’s touch contracts (series `KXSOLMINMON`) become *more* valuable as SOL falls toward your liquidation price. Wicklift sizes one such contract against your Phoenix long; when an alert fires, you sell it (DFlow outcome tokens on Solana), confirm the USDC actually arrived, and deposit it as Phoenix margin. **Two signatures from you; sale and deposit are never atomic; nothing is guaranteed.** Noncustodial, MIT licensed, not independently audited.

* App: https://the-wicklift.vercel.app (verified; see `MORNING-REVIEW.md`)
* Demo (no wallet, no funds): `/demo` · Evidence: `/replay`, `/status`

## What is real, and what is not
| | Status |
|---|---|
| Phoenix account parsing, liquidation price, V1 eligibility, deposit construction + local verification | **Real** (Rise SDK, mainnet snapshot fixtures) |
| Kalshi order books + strike matching + sizing + same-budget alternatives | **Real data**, read-only |
| Jupiter route: Polymarket Solana dip books, order build, guarded signing, order-bound proceeds, JupUSD→USDC swap, Phoenix deposit | **Built and tested with fixtures and real builds; not run with real funds** (`docs/mainnet-roundtrip.md`) |
| Wick Replay on 2026 Coinbase + Kalshi 1-minute data | **Real inputs**, reproducible (`npm run replay`); expiry arm model-priced, latency assumed |
| DFlow quote route | Probed live |
| DFlow outcome-token buy/sell | **Disabled**: Kalshi reportedly restricted DFlow API access (Solflare notice, July 2026) and the metadata host is unreachable; adapter and transaction guard tested against fixtures only; see `docs/dflow-situation.md`; no fills ever simulated in live mode |
| Real-money round trip | **Not done** (needs the owner’s wallet, Proof verification and funds) |
| Demo mode | Fully simulated, clearly labeled, separate from live |

## Wick Replay results (corrected; $1,000 long, $33 budget, 245 daily entries per leverage; simulated)
| Leverage | Baseline (no-hedge) liquidations | Wicklift avoided | Same-$ margin avoided | Expiry comparator (model) avoided | Avg final wealth (none / margin / Wicklift) |
|---|---|---|---|---|---|
| 3× | 1 | 0 | 1 | 0 | $380.39 / $380.72 / $368.05 |
| 5× | 21 | 8 | 5 | 7 | $245.78 / $245.14 / $240.19 |
| 10× | 97 | 3 | 37 | see /replay | $145.03 / $145.71 / $142.84 |

**Corrected 2026-12-08.** The first published run (24 h quote freshness, no sale-bid age check, same-minute-low entry alignment, no perp fee) showed 5×: 14/21 and 10×: Wicklift 4 vs margin 35 of 96. The corrected method (strict alignment, 60 s freshness for quotes and sale bids, 3.5 bps taker fee) gives the numbers above. Stress tests (`/replay`, `public/replay.json` → `robustness`): if only 50% of contracts can be sold at the observed bid, Wicklift avoids 4/21 at 5× (below margin's 5); 25% → 2; 10% → 1; the combined pessimistic case → 4. Entries are daily at 12:00 UTC, not every 12 h. Episodes overlap heavily (about 9 months; only 3 had 5× liquidations), so they are not independent trials. At 5× the shortest alert-to-baseline-liquidation lead is ≈22.8 h; these liquidations are slow grinds, which is why 0 s–15 min latency changes nothing. The replay does **not** prove execution speed, executable liquidity or live rescue performance. Funding is not modelled; the liquidation fee is undocumented.

See `/replay` and `docs/methodology.md`.

**Jupiter hedge route (8 Dec 2026).** DFlow/Kalshi buying is unavailable, so Wicklift also has a Jupiter Prediction route for Solana dip markets (a different contract, Binance-resolved; the replay does not cover it). It is built end to end (buy, fill tracking, sale, proceeds read from the sale order's own confirmed transactions, JupUSD→USDC swap only for that sale's JupUSD, Phoenix deposit, collateral credit check) and verified against real data and mock-wallet browser tests, but has not been run with real funds. See `docs/dflow-situation.md` and `docs/limitations.md`.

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
