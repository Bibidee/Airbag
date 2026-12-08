# Testing

| Suite | Command | Count | Nature |
|---|---|---|---|
| Unit, adapter, state machine, replay reproducibility | `npm test` (vitest) | 214 | Pure code. Fixtures are real Phoenix SDK output and a mainnet trader snapshot. Jupiter/DFlow order and status shapes are fixtures, not live fills. |
| Type check | `npm run lint` | | `tsc --noEmit` |
| Replay regeneration | `npm run replay && git diff --exit-code public/replay.json` | | deterministic; checked in CI |
| Browser e2e (mobile 390 px and desktop 1280 px) | `npx playwright test --trace off` | 38 (19 × 2) | Built app. Demo flows, replay, status, live-mode refusal, API validation, and `e2e/wallet-flow.spec.ts` |
| Production smoke | `BASE_URL=https://the-wicklift.vercel.app npx playwright test` | | same suite against Vercel |
| Localnet | `litesvm-demo` (`cargo run --release`) | 1 scenario | Real Phoenix/Ember/Hawkeye bytecode in LiteSVM with test funds |

## `e2e/wallet-flow.spec.ts` is fixture-based
A mock Wallet Standard wallet is injected and every `/api/*` call is answered with a canned response. It proves how the signing UI behaves, not that any transaction exists. Covered: the full buy → fill → sale → swap → deposit → credit path with amounts bound to the sale (50 unrelated JupUSD and 80 unrelated USDC in the wallet are never touched); a declined signature and retry; an uncertain submission that is never retried; a stale quote refused before signing; unconfirmed proceeds blocking deposits; a USDC-direct sale with a user cap; an uncertain deposit that locks until acknowledged; a deposit confirmed as failed that is never called a rescue; resuming a saved sale order after a refresh with its deposit not repeatable; and two sale orders that never share proceeds or deposits.

## Unit tests worth knowing
`proceeds`, `ledger`/`reconcile`, `roundtrip` (the mainnet-evidence validator: rejects unfilled orders, different markets, wrong ordering, reused signatures, over-deposits, wrong programs, failed transactions, missing collateral credit), `ticket`, `region`, `planner` (per-level and sale fees, hybrid rows eligible only after margin), `monitor`, `effects`, `tx-guard`, `phoenix`, `replay` (byte-identical regeneration).

## Not covered
Signing with a real Phantom/Solflare extension, a real Jupiter fill, a real Phoenix credit on mainnet, and a KV-backed global rate budget. Set `CHROMIUM_PATH` if your Chromium is not Playwright's default.
