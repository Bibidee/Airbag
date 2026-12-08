# PROGRESS

Branch: `claude/airbag-solana-perps-99xvks`. Deadline: Tue 8 Dec 2026, 4:00pm ET (10:00pm Lagos), verified against the official hackathon page.

## Done
* Core libs (money, liq, airbag, phoenix, dflow, upstream limiter, kalshi, rescue reducer): 129+ tests.
* Replay engine, data fetch, `npm run replay`, byte-identical reproducibility test, `public/replay.json`.
* API routes: rpc (allow-list proxy), status, markets, price, phoenix/trader, dflow/order, dflow/order-status.
* UI: Protect (live read-only + wallet connect), Demo (resettable, 5 scenarios), Wick Replay, Evidence/status. Mobile + desktop e2e (16 passing).
* CI workflow, docs set.

## Blocked / not done
* DFlow metadata API unreachable from this environment, so live outcome-token buy/sell is disabled (honest state in UI).
* No real-money transaction. Wallet-extension signing not testable in CI.

## Next
Vercel deploy + prod smoke test, security/adversarial review pass, SUBMISSION.md, MORNING-REVIEW.md with matrix, demo video/script.
