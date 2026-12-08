# Architecture

Next.js 16 (App Router) on Vercel, TypeScript, Tailwind. A pure, tested core in `lib/`; thin server routes in `app/api/`; client components that only ever ask the user's wallet to sign. No custom on-chain program: Wicklift uses the existing Jupiter Prediction, Jupiter Swap, Phoenix, Ember and token programs.

```
Browser                                       Server routes (fra1)                          Upstreams
───────                                       ────────────────────                          ─────────
Wallet Standard wallet ── signs ─────────▶    never sees keys
Planner / Live position / Demo / Replay       /api/phoenix/trader      ── Rise SDK ───────▶ Phoenix + Helius RPC
Monitor (lib/monitor.ts)                      /api/jupiter/markets     ── shared limiter ─▶ Jupiter Prediction API
Ledger (lib/ledger.ts, localStorage)          /api/jupiter/order       build + guard + ticket   (buy / sell, region gate)
                                              /api/jupiter/execute     verify ticket, forward once
                                              /api/jupiter/reconcile   chain-derived proceeds / swaps / deposits
                                              /api/jupiter/convert     JupUSD→USDC swap build ─▶ Jupiter Swap API
                                              /api/phoenix/deposit     Rise deposit build + verify + bind to the sale
                                              /api/tx-effects          confirmed effects of one transaction ─▶ Helius
                                              /api/status, /api/price, /api/markets (Kalshi, replay basis)
```

## The Jupiter route, step by step

1. **Discover and compare.** `/api/jupiter/markets` lists open SOL dip markets across every expiry. For every liquidation price a budget split could reach (`?liqs=`), and each expiry, it fetches the order book of the nearest eligible strike (≥ liquidation × 1.03 and < mark × 0.99), so contracts that only become eligible after extra margin are priced from real books. `lib/planner.ts` computes per-level buy fees, the sale fee, depth, the margin gap and the hybrid-versus-all-margin comparison.
2. **Build and guard.** `/api/jupiter/order` builds an unsigned transaction (`lib/jupiter.ts`), decodes it with lookup tables resolved over RPC, enforces the program allow-list and signer rules (`lib/tx-guard.ts`, `lib/jupiter-guard.ts`), simulates it to bound USDC and SOL loss, applies the region gate (`lib/region.ts`) and issues a single-use 90-second ticket bound to the instructions (`lib/ticket.ts`).
3. **Submit once.** `/api/jupiter/execute` re-guards the signed transaction, verifies the ticket and forwards it with the ticket id as request id. It never retries.
4. **Reconcile from chain.** `lib/proceeds.ts` (pure) and `lib/proceeds-server.ts` read confirmed transactions that touch the sale's *order account* and reduce them to the owner's token deltas. Wallet-balance differences are never used. `lib/reconcile.ts` does the same for the follow-up swap and deposit signatures, and `lib/ledger.ts` stores only those signatures (per wallet, per sale order) so state survives refreshes; amounts are re-derived on every read. Phoenix deposits made after the fill that no ledger entry links to any order are counted against the sale (conservative).
5. **Convert only what the sale paid.** `/api/jupiter/convert` refuses amounts above the JupUSD delivered by that order minus swaps already confirmed.
6. **Deposit and verify.** `/api/phoenix/deposit` builds with the Rise SDK, re-verifies the three instructions and the re-derived trader account, simulates, and refuses amounts above attributable, not-yet-deposited USDC. The UI calls it a rescue only after the transaction confirms successfully and Phoenix shows higher collateral with the position still open.
7. **Prove it.** After an owner-run round trip, `scripts/verify-roundtrip.ts` (rules in `lib/roundtrip.ts`) checks every linked transaction and writes evidence only if all pass.

## Other parts

* **Phoenix reads** (`lib/phoenix*.ts`): trader state, V1 eligibility (one SOL long, USDC collateral, cross subaccount 0, no resting orders), Phoenix's own liquidation price; the local model (`lib/liq.ts`) is used for what-ifs and is calibrated against Phoenix when available. LiteSVM showed Phoenix liquidating slightly earlier than the model, so Phoenix's number always wins.
* **Rescue monitor** (`lib/monitor.ts`): one actionable status from the mark, your liquidation, your held strike and its live bid (act within 2% of the strike or at a bid of 85¢ or more; critical within 1.5% of liquidation).
* **Wick Replay** (`lib/replay-engine.ts`, `scripts/replay.ts`): deterministic simulation on committed Kalshi and Coinbase data. See `methodology.md`.
* **Legacy Kalshi/DFlow path** (`lib/dflow*.ts`, `app/api/dflow/*`, `lib/kalshi.ts`): quote probes and fixture-tested adapters kept for provenance. Live trading is off. See `history/kalshi-dflow-status.md`.
* **Upstream etiquette** (`lib/upstream.ts`): shared limiter, caching, `Retry-After` honoured, no evasion; Jupiter keyless 0.5 requests per second, DFlow about 1.
* **Demo** (`components/DemoApp.tsx`) imports no network or wallet modules and cannot reach a signer.
* **LiteSVM localnet demo** (`litesvm-demo/`): Rust, Phoenix's official `phoenix-rise-litesvm-test`; separate from the app.

## Deployment

Vercel project `wicklift`, functions pinned to `fra1` (`vercel.json`) for latency. The region is not used, and must never be used, to alter a user's eligibility: the gate reads the visitor's country header and refuses restricted or unknown countries in production.
