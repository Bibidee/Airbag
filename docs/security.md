# Security review (self-review; no independent audit has been performed)

| Area | What we do | Evidence |
|---|---|---|
| Keys / custody | No private keys or seed phrases handled anywhere. Wallet Standard only exposes the public address and signing prompts. | code review; no key-handling code |
| Secrets | `HELIUS_API_KEY` only in server env; routes import `server-only`; e2e asserts the home HTML contains no `api-key=`. | `e2e/app.spec.ts`, `lib/server.ts` |
| RPC proxy | `/api/rpc` allows a fixed method list, ≤10 calls per request, per-IP rate limit, `no-store`. Anything else is rejected. | `app/api/rpc/route.ts`, e2e |
| Deposit integrity | Built with Rise `buildDepositIxs`, then decoded locally: exactly 3 instructions, known program ids, decoded amounts equal the intended amount, sole signer = user, trader PDA matches, USDC mint. A failure is shown as a failure and never offered for signature. | `lib/phoenix.ts verifyDepositIxs`, `test/phoenix.test.ts` (real SDK output) |
| Correct account | Only subaccount 0 (cross) is supported for deposits; ambiguous accounts are rejected. | `parseTraderState` tests |
| Amounts | bigint micro-USDC, strict parsing, floor/ceil helpers, Kalshi quadratic fee with ceil-to-cent. | `test/money.test.ts` |
| Quote integrity | DFlow orders are validated: mints, exact input amount, min out. Quotes older than 60 s are rejected; a rescue re-quotes before signature. | `lib/dflow.ts`, `lib/wicklift.ts` |
| Retries | Uncertain submissions are never retried until the blockhash has expired with the signature absent. | `lib/rescue.ts` tests |
| Over-deposit | Deposit ≤ min(USDC received, user cap). | reducer tests |
| False success | "Rescued" only after Phoenix credit ≥ deposit with position alive. | reducer tests, e2e too-late scenario |
| Input validation | Public keys, signatures, amounts validated by regex/zod on every route. | e2e API test |
| Abuse | Per-IP token bucket per route (per instance); upstream limiter protects third parties. | `lib/server.ts` |
| Headers | CSP-adjacent hardening in `next.config.ts` (nosniff, frame deny, referrer, permissions policy). | `next.config.ts` |
| Dependencies | wallet-adapter/web3.js/spl-token (bigint-buffer advisory chain) deliberately avoided; `npm audit` clean at time of writing. | CI step |
| Live/demo separation | Demo imports no network/wallet modules; clearly labeled; cannot reach a signer. | `components/DemoApp.tsx` |

## Trust assumptions and known gaps
* Per-IP limiting and the upstream limiter are per serverless instance unless a KV budget is configured.
* Kalshi, DFlow and Phoenix responses are trusted after schema validation; a malicious upstream could mislead quotes (the wallet still shows the real transaction).
* The client-side builder relies on the Rise SDK's instruction layout; we verify the decoded amounts and accounts, not the full semantics of the programs.
* Touch resolution depends on Kalshi's index (CF SOLUSD_RTI); Phoenix liquidates on its own mark. These can disagree. Wicklift is contingent margin, not a guarantee.
* Live outcome-token purchase/sale is disabled while DFlow metadata is unreachable; that path is tested against fixtures only.

## Jupiter route controls (added 8 Dec 2026)
* The server builds the transaction; the user's wallet signs it. No keys are handled and nothing is signed server-side.
* Before returning a build, the guard resolves address lookup tables over RPC and checks fee payer, programs (pinned, env-overridable), mints and signers, rejecting unpinned or writable co-signers.
* A simulation bounds the loss: USDC out must not exceed the requested amount and SOL drain must stay under 0.025. Sells must not reduce USDC/JupUSD and must return proceeds.
* The execute route re-guards the signed transaction and forwards it without retry. Orders are limited to an allow-listed open SOL dip market, YES side, USDC, at least $5 and no more than the per-order cap.
* Gaps: program IDs and co-signer were observed, not independently audited; no audit has been done.
