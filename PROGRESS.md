# Status

Current state of the project and what remains. (Read this first when resuming.)

* **Branch:** `main` is the finished implementation. Production: https://the-wicklift.vercel.app.
* **Tests:** 214 unit, 38 browser (19 × mobile + desktop), type check clean, replay byte-identical.
* **Built:** planner; guarded Jupiter buy/sale/swap and Phoenix deposit with operation tickets, order-bound proceeds, durable ledger and chain reconciliation; live monitor; Phoenix reads; replay; demo; LiteSVM localnet evidence; mainnet round-trip verifier.
* **Not done:** a real-money mainnet round trip (needs the owner), wallet-extension signing in a real browser, Kalshi via DFlow (unavailable), renaming the GitHub repository (settings action).

## Owner actions
1. Rename the GitHub repo `Airbag` → `Wicklift` (Settings); then update the two remaining old-URL references (`SUBMISSION.md`, `components/StatusView.tsx`) and the README note.
2. Optionally set `WICKLIFT_TICKET_SECRET` and `JUPITER_API_KEY` in Vercel (`docs/deployment.md`).
3. Run the round trip in `docs/mainnet-roundtrip.md` if you choose to; then `scripts/verify-roundtrip.ts`.
4. Review and submit the entry yourself (`SUBMISSION.md`).

## Where things are
`README.md` overview · `docs/architecture.md` · `docs/security.md` · `docs/limitations.md` · `docs/testing.md` · `docs/methodology.md` · `docs/evidence/README.md` · `docs/history/kalshi-dflow-status.md`
