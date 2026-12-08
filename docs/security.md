# Security notes

Self-review only. **No independent audit has been performed.** This lists what the code enforces, where the evidence is, and what is still trusted.

## Controls

| Area | What is enforced | Evidence |
|---|---|---|
| Custody | No private keys or seed phrases are handled anywhere. Wallet Standard exposes only the public address and signing prompts. Every transaction is signed in the user's own wallet. | code review; no key-handling code |
| Secrets | `HELIUS_API_KEY`, `JUPITER_API_KEY`, `WICKLIFT_TICKET_SECRET` are server-side only; routes import `server-only`; a browser test asserts the home HTML contains no `api-key=`. | `e2e/app.spec.ts`, `lib/server.ts` |
| RPC proxy | `/api/rpc` allows a fixed method list, at most 10 calls per request, per-IP rate limit, `no-store`; disabled without a Helius key. | `app/api/rpc/route.ts` |
| Transaction guard | Unsigned provider transactions are decoded with address lookup tables resolved over RPC; fee payer, programs, mints and signers are checked (pinned, env-overridable lists; extra signers must be read-only and pinned); unknown programs are rejected. | `lib/tx-guard.ts`, `lib/jupiter-guard.ts`, `test/tx-guard.test.ts` |
| Loss bound | Server-side simulation: USDC out may not exceed the authorized amount, SOL drain stays under 0.025, sells must not reduce balances. | `lib/jupiter-guard.ts`, `app/api/phoenix/deposit/route.ts` |
| Operation binding | A single-use, 90-second HMAC ticket is bound to the instructions (excluding wallet-injected Lighthouse assertions). A different or replayed transaction is refused; the ticket id is the Jupiter request id. | `lib/ticket.ts`, `test/ticket.test.ts` |
| Stale quotes | The UI refuses to ask the wallet to sign past the ticket's expiry; the server refuses an expired ticket. | `test/ticket.test.ts`, `e2e/wallet-flow.spec.ts` |
| Region | Jupiter buys are refused for US, South Korea and Australia, and for unknown country in production (DFlow: US, UK). Deployment regions are never used to change this. | `lib/region.ts`, `test/region.test.ts` |
| Proceeds attribution | Proceeds are the confirmed on-chain effects of transactions touching the sale's order account, never a wallet-balance difference. | `lib/proceeds*.ts`, `test/proceeds.test.ts` |
| Swap / deposit limits | A swap may not exceed the JupUSD that sale delivered minus confirmed swaps; a deposit may not exceed attributable USDC minus confirmed and unlinked deposits, and never the user's cap. Both are enforced by the server, not only the UI. | `app/api/jupiter/convert`, `app/api/phoenix/deposit`, `lib/reconcile.ts` |
| Duplicates and retries | Signatures live in a per-wallet, per-order ledger; reconciliation re-derives all amounts from chain data. Pending swaps/deposits block new ones; an uncertain deposit locks until the user confirms it was not sent. Nothing is retried automatically. | `lib/ledger.ts`, `test/ledger.test.ts`, `e2e/wallet-flow.spec.ts` |
| False success | "Rescued" appears only after a successful on-chain deposit **and** Phoenix showing the higher collateral with the position open. | reducer tests, wallet-flow browser tests |
| Deposit integrity | Built with Rise `buildDepositIxs`, decoded locally: three instructions, known programs, decoded amounts equal the intended amount, sole signer is the user, trader PDA re-derived and matched, USDC mint. | `lib/phoenix.ts`, `test/phoenix.test.ts` |
| Input validation | Public keys, signatures and amounts are validated on every route. | browser API test |
| Abuse | Per-IP token bucket per route (per serverless instance unless a KV budget is set); the upstream limiter protects third parties. | `lib/server.ts`, `lib/upstream.ts` |
| Headers | nosniff, frame deny, referrer, permissions policy. | `next.config.ts` |
| Dependencies | wallet-adapter, web3.js and spl-token are deliberately avoided; `npm audit` runs in CI. | `.github/workflows/ci.yml` |
| Demo isolation | The demo imports no network or wallet modules and is labelled. | `components/DemoApp.tsx` |

## Trust assumptions and known gaps

* Upstream responses (Jupiter, Phoenix, Kalshi) are trusted after schema validation; a malicious upstream could mislead quotes (the wallet still shows the real transaction).
* Jupiter program ids and the keeper co-signer were **observed** on real builds and pinned; they were not independently audited.
* Settlement uses Binance 1-minute lows; Phoenix liquidates on its own mark. They can disagree.
* The Jupiter sell currency (JupUSD or USDC) is unverified until a real sale; both are handled.
* Phoenix deposits made from another browser after a fill are counted against that sale (conservative) rather than ignored; a legitimate second sale from another device may need the user's cap.
* Per-instance rate limiting unless a KV budget is configured.
* Wallet-extension signing has not been exercised; browser tests use a mock wallet.

## Self-review log (summary)

A structured self-review (judge, Phoenix engineer, security researcher, mobile user personas) found and fixed: a route passing the wrong object shape to the Phoenix parser, a zero deposit cap in the demo, overlapping gauge labels, and an over-optimistic first replay (corrected: strict alignment, 60-second freshness, taker fee). Open objections that remain are listed in `limitations.md`: replay depth is assumed, the strike-sizing target (85% of the strike) is a heuristic not tuned on the replay, and plain margin often does better.
