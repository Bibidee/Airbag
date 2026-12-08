# PROGRESS

Branch: `claude/airbag-solana-perps-99xvks`. Deadline: Tue 8 Dec 2026, 4:00pm ET (10:00pm Lagos), verified against the official hackathon page.

## Done
* Core libs (money, liq, wicklift, phoenix, dflow, upstream limiter, kalshi, rescue reducer): 129+ tests.
* Replay engine, data fetch, `npm run replay`, byte-identical reproducibility test, `public/replay.json`.
* API routes: rpc (allow-list proxy), status, markets, price, phoenix/trader, dflow/order, dflow/order-status.
* UI: Live (position + Jupiter route with wallet connect; pasted addresses read-only), Planner, Demo (resettable, 5 scenarios), Wick Replay, Evidence/status. Mobile + desktop e2e (16 passing).
* CI workflow, docs set.

## Corrective pass (2026-12-08)
* BigInt DTO bug fixed; route + browser tests; verified on production with a real eligible public account.
* DFlow/Kalshi situation documented (docs/dflow-situation.md); order route and transaction guard hardened; no live purchase is claimed.
* Replay corrected (strict alignment, 60 s freshness, fee) with stress tests, lead times, overlap limits; headline 5x: Wicklift 8 vs margin 5 of 21 (earlier run said 14). UI/docs updated.
* Latest production deploy: commit e28cbca. 156 unit tests, 18 browser tests passing. Screenshots and demo video regenerated from production.

## Blocked / not done
* Live outcome-token buy/sell disabled (Kalshi reportedly restricted DFlow access; metadata host unreachable). No real-money transaction or rescue has occurred. Wallet-extension signing not testable in CI.

## Next
Owner: personal review and hackathon submission. Merge: `main` is an ancestor of the branch (fast-forward, no conflicts).

## Jupiter hedge route (2026-12-08)
* Vercel functions pinned to `fra1`. DFlow metadata host still does not resolve from there, so the DFlow route stays disabled.
* Added Jupiter Prediction as a hedge route: Polymarket "What price will Solana hit" dip markets, quoted from real order books, buy via `POST /orders`, sell via `DELETE /positions/{pubkey}`, then a Phoenix deposit. Server builds each transaction and a fail-closed guard (lookup tables resolved over RPC, plus a simulation that bounds USDC/SOL loss) checks it. The wallet signs; sale and deposit stay separate steps.
* Verified from fra1 on real data without signing: markets, orderbooks, buy build, guard, simulation, Phoenix deposit build. NOT run with real funds: wallet signing, sell, deposit. No real-money rescue has occurred.
* Different contract from the Kalshi one (resolves on Binance SOL/USDT 1-minute low). The replay is Kalshi-based and does not describe it. Coverage: strikes $10-$50, so liquidation below roughly $48.
* New env vars: `JUPITER_API_KEY`, `JUPITER_PROGRAM_IDS`, `JUPITER_COSIGNERS`, `JUPITER_ORDER_CAP_USDC_MICRO`. 171 unit tests, 18 browser tests passing.

## Wicklift rebrand + execution hardening (8 Dec 2026)
* Renamed Airbag → Wicklift across code, files, storage keys, docs, favicon. Remaining "Airbag" strings are only the GitHub repo URL and working branch name (not renamed; renaming would break this session's push target and the Vercel git link). Rename the repo in GitHub settings when convenient.
* Vercel project renamed `wicklift`; production deployment dpl_HyNHq8rzeLTAGWRnsZB8GEbb9nTS (commit 472f01a) READY at https://the-wicklift.vercel.app. Verified via Vercel fetch: `/api/status` 200, `/plan` 200, `/api/jupiter/markets` 200 with live Jupiter books. The old the-airbag.vercel.app alias still points at this deployment.
* Not verified with real funds: wallet signing, Jupiter sell proceeds currency, swap simulation, Phoenix mainnet deposit. See docs/mainnet-roundtrip.md. LiteSVM evidence: docs/evidence/litesvm-run.json (localnet, test funds).

## Review follow-up (8 Dec 2026)
* Proceeds are now reconciled from confirmed transactions on the sale's order account (`lib/proceeds*.ts`, `/api/jupiter/proceeds`); conversion is capped at that sale's JupUSD; deposits at attributable USDC minus already deposited, and a UNCERTAIN deposit locks further deposits until the user confirms it was not sent.
* Planner: per-level buy fees, sale fee, today's bid depth, books for contracts that only become eligible after margin (`/api/jupiter/markets?liqs=`).
* Tests: 200 unit, 34 browser (incl. `e2e/wallet-flow.spec.ts`, mock wallet + fixtures; NOT mainnet evidence).
* `main` fast-forwarded to the finished implementation; production deployment dpl_GqEUiQDkmtqr9i76izi5xVYny46N (commit 8ca8afe) READY at https://the-wicklift.vercel.app; verified via Vercel fetch: new headline, no "Airbag" text, `/api/jupiter/proceeds` returns attributable zero (and flags failed txs) for an unrelated account.
* Blocked: renaming the GitHub repository (the proxy refuses repository-settings writes). Owner action: GitHub → Settings → rename `Airbag` to `Wicklift`; GitHub redirects the old URL and Vercel follows.
* No mainnet round trip has been run. Evidence file `docs/evidence/mainnet-roundtrip.json` does not exist and must not until `scripts/verify-roundtrip.ts` passes.
