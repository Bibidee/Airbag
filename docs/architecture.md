# Architecture

```
Browser (Next.js client)                     Server routes (Vercel functions)                 Upstreams
─────────────────────────                    ───────────────────────────────                  ─────────
Wallet Standard (Phantom/Solflare) ─sign──▶  (never sees keys)
Rescue reducer (lib/rescue.ts)               /api/phoenix/trader  ── Rise SDK ──────────────▶ Phoenix API + Helius RPC
Quote engine (lib/wicklift.ts, lib/liq.ts)     /api/markets         ── lib/upstream.ts ───────▶ Kalshi (books, markets)
Deposit builder (Rise buildDepositIxs)       /api/dflow/order*    ── lib/upstream.ts (1 rps) ▶ DFlow dev Trade API
  + local decode/verify (lib/phoenix.ts)     /api/rpc  (allow-listed JSON-RPC proxy) ───────▶ Helius (key stays server-side)
                                             /api/status, /api/price
```

* **Noncustodial.** The server never holds keys and cannot sign. Every transaction is built client-side, verified locally, shown to the wallet, and signed by the user.
* **One upstream budget.** All DFlow/Kalshi/Phoenix calls go through `lib/upstream.ts`: TTL cache, single-flight dedupe, priority queue (financial polls jump ahead of discovery), bounded concurrency, rate spacing (DFlow ≈1 rps), `Retry-After` + jittered exponential backoff on 429/5xx, stale-while-error with an explicit `stale` flag. Optional Upstash-compatible REST budget (`KV_REST_API_URL`) makes the budget global across serverless instances; without it the budget is per instance plus CDN `s-maxage` caching (documented limitation).
* **Pure core.** `lib/money` (bigint micro-USDC), `lib/liq` (Phoenix margin model), `lib/wicklift` (strike match + sizing), `lib/phoenix` (state parsing + deposit verification), `lib/dflow` (schemas, order validation, reconciliation), `lib/rescue` (state machine). All unit-tested with no network.
* **Rescue is a state machine, not a promise.** Sale and deposit are separate steps. A deposit is only offered after USDC is observed in the wallet, never exceeds `min(received, user cap)`, and "rescued" is only reached when Phoenix's collateral rises by the deposit while the position still exists.
* **Modes.** `/demo` is a fully client-side simulation with fixtures in `lib/demo.ts`. It imports no wallet or network code and shares no state with live mode.
* **Replay.** `scripts/fetch-data.ts` (network, resumable) writes `data/`; `scripts/replay.ts` is a pure function of `data/` → `public/replay.json`.

## Jupiter route (second instrument; Polymarket Solana dip markets)
Different contract from the Kalshi KXSOLMINMON one the replay studied (resolves on Binance SOL/USDT 1-minute lows). Flow, all signed by the user's own wallet:
1. `/api/jupiter/order` builds an unsigned buy/sell, guards it (program allow-list, fee payer, lookup tables resolved, simulation bounds), region-gates it (US/KR/AU refused) and returns a single-use, 90 s operation **ticket** bound to the exact instructions.
2. `/api/jupiter/execute` verifies the ticket against the signed transaction and forwards it once. Never retried.
3. Fill and sale proceeds: `/api/jupiter/proceeds` reads confirmed transactions that touch the sale's **order account** (`lib/proceeds-server.ts`) and reduces them to the owner's token deltas (`lib/proceeds.ts`). Wallet-balance differences are never used.
4. If proceeds are JupUSD, `/api/jupiter/convert` builds a swap capped at the JupUSD that order delivered; the USDC it produced is read from the confirmed swap transaction (`/api/tx-effects`).
5. `/api/phoenix/deposit` builds the deposit, capped at attributable USDC minus what was already deposited and the user's cap. "Rescued" requires the deposit to confirm successfully AND Phoenix to show the higher collateral with the position still open.
`/plan` (planner) fetches order books for the nearest eligible strike per expiry for every liquidation price a budget split could reach, so hybrid margin + contract rows are priced from real books, with sale fees and today's bid depth shown.
