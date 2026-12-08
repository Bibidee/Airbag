# Wicklift: submission pack (for the owner to submit personally; nothing was submitted on your behalf)

**Deadline:** Tue 8 Dec 2026, 4:00 pm ET = 10:00 pm Lagos (confirmed on the official hackathon page). Check the form's exact fields.

**Name:** Wicklift · **Tagline:** Liquidation protection for Solana perps, paid for by a prediction market.
**Live app:** https://the-wicklift.vercel.app (light/dark; `/app` live position + Jupiter route, `/plan` planner, `/demo` sandbox, `/replay`) · **Repo:** https://github.com/Bibidee/Airbag (MIT) · **Video:** `docs/video/wicklift-walkthrough.mp4` (43 s real-browser walkthrough, low frame rate) · script in `docs/video-script.md`

**Short:** Wicklift turns a Kalshi “how low will SOL get” contract into Phoenix margin: when SOL nears your liquidation price the contract is worth more, so you sell it and deposit the USDC. Two signatures, never atomic, never guaranteed.

## Status at a glance (honest)
| Works today (real) | Not live today |
|---|---|
| Reads any Phoenix SOL long and shows the authoritative liquidation price (Phoenix mark price, subaccount selection) | **A verified mainnet round trip.** The Jupiter route (buy → confirmed fill → sale → JupUSD→USDC swap if needed → Phoenix deposit → verified credit) is built, guard-checked against real transaction builds and covered by mock-wallet browser tests, but has NOT been run with real funds. Steps and funds needed: `docs/mainnet-roundtrip.md`.<br>**A live buy through DFlow/Kalshi.** Kalshi restricted API access to DFlow (Solflare notice, July 2026) and the DFlow prediction-markets metadata host does not resolve, including from Vercel's Frankfurt region (tested). Jupiter's guide also says Kalshi markets are legacy with new buys rejected (`kalshi_buys_disabled`). See `docs/dflow-situation.md` |
| Real Kalshi order books, shown as indicative estimates (not executable quotes) | No real-money rescue has occurred. Nothing here has been bought, sold or deposited with real funds |
| Wick Replay on real 2026 Coinbase + Kalshi data, corrected method, stress tests, limits (`/replay`) | |
| Fail-closed transaction guard and server-side order validation | |
| Demo mode: the full buy, alert, sell, deposit flow with simulated numbers, clearly labelled | |

The live page therefore reads your position and prices protection, and a connected wallet can drive the Jupiter route (a Polymarket-sourced Solana dip market resolving on Binance 1-minute lows, a different instrument from the Kalshi contract the replay studied). Pasted addresses are read-only. The Demo shows the whole rescue flow with pretend numbers. Genuine Phoenix/Ember program execution with TEST funds (LiteSVM, not mainnet) is in `docs/evidence/litesvm-run.json`.

**Problem.** Getting liquidated is the loss leveraged traders feel most; extra margin ties up capital whether or not it is needed.
**Product.** Reads one Phoenix SOL long (USDC collateral), computes the liquidation price, matches a Kalshi strike ≥3% above it, quotes premium/fees/executable bid/new liquidation price, and shows the same-budget “just add margin” and “reduce position” alternatives. A watcher alerts at bid ≥ 0.85 or mark within 2% of the strike; one tap starts a requote → sale → confirmed USDC → Phoenix deposit → verified credit flow with a timestamped timeline.
**Why Solana.** Phoenix perps, DFlow outcome tokens and USDC settle on one chain, so sale and deposit are two quick transactions.
**Phoenix integration (real).** Rise SDK trader state, authoritative liquidation price, V1 eligibility rules, deposit instructions built with `buildDepositIxs` and decoded locally before signing (tested on real SDK output and a mainnet snapshot).
**DFlow/Kalshi integration.** Kalshi books and 2026 history are real. DFlow's Trade API quote route is live-probed. DFlow outcome-token buy/sell is **not live** (see the status table); adapters are fixture-tested and live trading stays disabled.
**Interface and extras (all original, no third-party code).** Landing page with a draggable illustrative “wick” scene; liquidation calculator using the same math as the app; real Kalshi bid/ask strip; Connect modal (Wallet Standard wallets or a read-only address; no keys ever handled); in-tab browser alerts when the mark nears liquidation; a labelled share-image route (`/api/card`, estimate only). An optional email *alert list* (not a login) is behind Cloudflare Turnstile and stays hidden unless configured. UI design was prototyped in Framer (https://framer.com/projects/9eIjOiLfnf2epzeCLOsN, unpublished) and then implemented in the Next app.
**Architecture.** Next.js App Router on Vercel; server routes for RPC proxy, Phoenix reads, rate-limited shared DFlow/Kalshi upstream; pure tested core; noncustodial client-side signing. See `docs/architecture.md`.
**Target users.** Levered Phoenix SOL traders; later other perps venues.

## Actual replay results (corrected; simulated, real Coinbase + Kalshi inputs; expiry comparator model-priced; latency assumed)
| Leverage | Baseline (no-hedge) liquidations | Wicklift avoided | Same-$ margin avoided | Expiry comparator (model) avoided | Avg final wealth (none / margin / Wicklift) |
|---|---|---|---|---|---|
| 3× | 1 | 0 | 1 | 0 | $380.39 / $380.72 / $368.05 |
| 5× | 21 | 8 | 5 | 7 | $245.78 / $245.14 / $240.19 |
| 10× | 97 | 3 | 37 | see /replay | $145.03 / $145.71 / $142.84 |

**Corrected 2026-12-08.** The first published run (24 h quote freshness, no sale-bid age check, same-minute-low entry alignment, no perp fee) showed 5×: 14/21 and 10×: Wicklift 4 vs margin 35 of 96. The corrected method (strict alignment, 60 s freshness for quotes and sale bids, 3.5 bps taker fee) gives the numbers above. Stress tests (`/replay`, `public/replay.json` → `robustness`): if only 50% of contracts can be sold at the observed bid, Wicklift avoids 4/21 at 5× (below margin's 5); 25% → 2; 10% → 1; the combined pessimistic case → 4. Entries are daily at 12:00 UTC, not every 12 h. Episodes overlap heavily (about 9 months; only 3 had 5× liquidations), so they are not independent trials. At 5× the shortest alert-to-baseline-liquidation lead is ≈22.8 h; these liquidations are slow grinds, which is why 0 s–15 min latency changes nothing. The replay does **not** prove execution speed, executable liquidity or live rescue performance. Funding is not modelled; the liquidation fee is undocumented.
Reproduce: `npm run replay`.

**Differentiation.** Uses existing prediction-market liquidity rather than a new venue, and publishes the comparison against the obvious alternatives, including where it loses.
**Business model (proposal).** A small fee on rescue proceeds or on premium; no token.
**Roadmap.** Email/social login via an auth provider (e.g. Privy; not built); verified live DFlow route and a user-authorized mainnet round trip; subaccounts; BTC; Phoenix mark-price feed; independent audit.
**Limitations / disclosures.** See `docs/limitations.md`. No real-money transaction was made. Not independently audited. Not financial advice. Contingent margin is not a guarantee. Third-party data from Kalshi, Coinbase, Phoenix, DFlow, Helius.
