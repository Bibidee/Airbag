# History: the Kalshi / DFlow situation (verified 8 Dec 2026)

> **Provenance document.** Wicklift was originally designed to buy Kalshi KXSOLMINMON contracts through DFlow. That route became unavailable, and the live route is now Jupiter (Polymarket dip markets). This file preserves the evidence for that decision. The current integration is described in `../architecture.md`.

**Short version.** Wicklift's originally intended live purchase route (Kalshi KXSOLMINMON touch contracts through DFlow) is not currently available.
This is an upstream access decision, not a rate-limit or a bug on our side. Wicklift keeps everything that is real
(Phoenix reads, live Kalshi order books, replay) and a clearly labelled sandbox. No live purchase exists.

## What the primary sources say

| Source | What it says | Checked |
|---|---|---|
| Solflare, "An Update on Prediction Markets in Solflare" (https://www.solflare.com/blog/solflare-prediction-markets-temporary-pause/), published 3 Jul 2026, updated 7 Jul 2026 | "Kalshi, the underlying predictions platform, has restricted API access to DFlow, the provider powering our current Prediction Markets integration. That restriction makes it impossible to support normal Prediction Markets functionality inside Solflare, so we've disabled new position buys while we work on a resolution." They are "evaluating different Prediction Markets providers". | fetched and read 8 Dec 2026 |
| DFlow API index (https://pond.dflow.net/llms.txt) | 74 entries; the word "prediction" appears 0 times; no Kalshi/outcome-token/metadata endpoint listed. | 8 Dec 2026 |
| `dev-prediction-markets-api.dflow.net` | No DNS answer from this environment or from Vercel ("fetch failed"). | 8 Dec 2026 (twice) |
| DFlow Trade API (`dev-quote-api.dflow.net`) | Reachable; an unrelated USDC to SOL quote works. This proves nothing about outcome tokens. | 8 Dec 2026 |
| Jupiter guide "How to Build a Prediction Market App on Solana" (developers.jup.ag/docs/guides/how-to-build-a-prediction-market-app-on-solana.md; found later on 8 Dec via the docs llms.txt) | **"Kalshi markets are legacy: new buys are rejected with `kalshi_buys_disabled`."** This CONFIRMS the independent reviewer's claim. (An earlier version of this table said no Kalshi mention was found; that was true only of the overview and FAQ pages I had read.) | 8 Dec 2026 |
| Jupiter docs overview pages (developers.jup.ag/docs/prediction; docs.jup.ag/user-docs/trade/predict/*) | Zero mentions of Kalshi in these pages. Markets are "mainly Polymarket" plus Jupiter Forecast short-duration markets. Buy orders from United States, South Korea and Australia IP addresses are rejected (`unsupported_region`). Production use needs an API key. We did not find a Jupiter statement that "Kalshi buys are disabled"; Jupiter's current pages simply no longer describe a Kalshi route. | 8 Dec 2026 |
| World (https://world.xyz) | A single-page app; its docs host (docs.world.xyz) is not reachable from this environment. Press coverage (not primary) describes short-duration BTC up/down and sports markets at launch. We could not establish a SOL price-touch market, its rules, an API, or permissions. **Not established.** | 8 Dec 2026 |

## Is there a legitimate live route for the same mechanism?

**Not one we can claim.** The closest real candidate we found is Jupiter's prediction API listing a **Polymarket-sourced**
event, "What price will Solana hit in December?" (`POLY-1488036`, snapshot in `docs/evidence/jupiter-sol-hit-december-snapshot.json`).
It has "down to $X" markets with live buy/sell prices. It is **not** the same contract and must not be substituted silently:

| | Kalshi KXSOLMINMON (the product's basis, and the replay's) | Jupiter / Polymarket "SOL hit" (candidate) |
|---|---|---|
| Resolves Yes if | the trimmed mean of CF SOLUSD_RTI at any minute is below the strike | any Binance SOL/USDT **1-minute candle low** in the calendar month (ET) is at or below the strike |
| Reference price | CF Benchmarks SOLUSD_RTI (trimmed) | Binance SOL/USDT single exchange |
| Window | to 2027-01-01 | calendar month (December 2026) |
| Access | Kalshi restricted DFlow's API (Solflare notice) | Jupiter API: key needed for production; **buys rejected from US/KR/AU IPs** (so not from our US-hosted server); fee on executed buys and sells (this table first cited 2%; the order builds and Jupiter's docs later showed about 0.07·p·(1−p) per contract, rounded up to the cent) |
| Selling | via DFlow outcome tokens (unavailable) | docs: market sell at current bid, or limit sell |
| Replay evidence | exists (real Kalshi history) | none: different basis risk (Binance low vs RTI), no committed history |

Adopting it would change the financial mechanism (different oracle, window and fee) and invalidate the replay evidence for it,
and it needs a Jupiter API key, region handling, a wallet transaction flow we have not built, and a real-money test only the
owner can authorise. **At the time of this first write-up it was not integrated.** It was integrated later the same day as a separate, clearly labelled route (see "Update" below).

## What Wicklift does about it
* Live purchase through Kalshi/DFlow is **off** and the UI says so. No fill is ever simulated in live mode.
* `/status` reports the DFlow probe result and, since 8 Dec 2026, this explanation.
* The Demo (scripted) and Wick Replay (real Kalshi history, model-priced expiry) are unaffected and labelled.
* No provider restriction is bypassed. No real-money trade has been made.


## Update 8 Dec 2026: what was tested after the first write-up

1. **fra1 region retest.** Functions were pinned to Vercel `fra1` (verified from the `x-vercel-id` header: `iad1::fra1::…`). The DFlow metadata call from the server still fails with `fetch failed`: the host has no DNS record, so a region cannot fix it. DFlow stays disabled.
2. **Jupiter Prediction hedge route (built; not exercised with real funds).**
   * From `fra1`, Jupiter does NOT return `unsupported_region` for a buy build (from our US-based tooling it does).
   * `POST /orders` for a $5 YES buy on an open SOL dip market returned a real unsigned transaction. Decoded (address lookup tables resolved over RPC): compute-budget, create JupUSD ATA, a Jupiter aggregator swap (USDC to JupUSD), and a Jupiter prediction-program order; the user is the fee payer, with a second READ-ONLY signer (a Jupiter keeper). The program ids and the keeper are pinned in `lib/jupiter-guard.ts` and were observed from that response, not from Jupiter's docs.
   * Because aggregator instruction data is not hand-decoded, the server also SIMULATES the unsigned transaction and refuses it unless the user's USDC falls by at most the authorized amount and SOL by at most 0.025.
   * Sell (`DELETE /positions/{pubkey}`) could not be exercised without an open position, so it is guarded the same way but untested against a real response. Proceeds may arrive as JupUSD; the app later gained a separate, guarded JupUSD→USDC swap for exactly the JupUSD that sale delivered, and deposits only attributable USDC.
   * The Phoenix deposit builder (`/api/phoenix/deposit`) builds with the Rise SDK, re-verifies the instructions and the trader account (re-derived independently), and simulates; it was built successfully for a real public account (never signed).
3. **Coverage limit.** Jupiter currently lists SOL dip strikes at $10/$20/$30/$40/$50 (December monthly, a weekly and the 2026 yearly event). The strike must sit between liquidation + 3% and the mark, so only positions with a liquidation price below about $48 can be matched at today's ~$60 mark. The verified example account (liq $53.70) gets "no protection offered".
4. **Different contract.** Polymarket "Solana dip" resolves on a Binance SOL/USDT 1-minute low, not Kalshi's index; fees and the $5 minimum differ. The Wick Replay studied the Kalshi contract and does not describe this one.
