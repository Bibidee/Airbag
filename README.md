# Wicklift

**More room before liquidation, for one Phoenix SOL long.**

Wicklift watches a levered SOL long on Phoenix (USDC margin). It finds a prediction-market "SOL touches $X" contract whose strike sits just above your liquidation price. That contract gains value as SOL falls toward you. When the alert fires you **sell it, convert the proceeds to USDC if needed, and deposit them as Phoenix margin**, moving your liquidation price down. Every step is a separate transaction signed in your own wallet.

> **Not a guarantee.** The contract can pay less than your loss, or nothing. Prices can gap, books can be thin, and transactions can be late. Wicklift lowers risk; it does not remove it. Noncustodial. MIT licensed. Not independently audited.

* **App:** https://the-wicklift.vercel.app (`/` overview · `/plan` planner · `/app` live position + Jupiter route · `/demo` simulated rescue · `/replay` historical evidence · `/status` integration probes)
* **Source:** this repository (GitHub path `Bibidee/Airbag` until the repository is renamed; Wicklift was formerly named Airbag, visible in Git history)
* **Status in one line:** the whole flow is built, guarded and tested, but **no real-money mainnet round trip has been run yet**. The exact steps are in [`docs/mainnet-roundtrip.md`](docs/mainnet-roundtrip.md).

![Planner](docs/screenshots/plan-desktop.png)

## What is real, and what is not

Four kinds of evidence exist. They are never mixed.

| Kind | What it shows | Where |
|---|---|---|
| **Mainnet (read-only)** | Live Phoenix account parsing and liquidation price, live Jupiter order books and order builds, on-chain reads. Nothing was bought, sold or deposited with real funds. | `/app`, `/plan`, `/status` |
| **Localnet (LiteSVM)** | The real deployed Phoenix, Ember and Hawkeye programs running in memory: a test trader opens a SOL long, receives **test** hedge proceeds and deposits them with the same two instructions Wicklift builds on mainnet. Phoenix's own margin program reports the position survives a wick that liquidates it without the deposit. Test funds; not mainnet; not a Jupiter fill. | [`docs/evidence/litesvm-run.json`](docs/evidence/litesvm-run.json), [`litesvm-demo/`](litesvm-demo) |
| **Historical replay** | A simulation on real 2026 Coinbase 1-minute prices and real **Kalshi** KXSOLMINMON order-book history. A different contract from the one the live route buys. Expiry arm model-priced, latency assumed. | `/replay`, [`docs/methodology.md`](docs/methodology.md) |
| **Fixture-based tests** | Unit tests on real SDK output and snapshots; browser tests that drive a **mock wallet** through buy → sale → swap → deposit with canned API answers. They prove the UI and guards behave; they are not a fill, a signature or a credit. | `test/`, `e2e/` |

The demo at `/demo` is scripted and labelled as such.

## The two instruments (do not conflate them)

| | Live route (what you can sign) | Replay evidence (history only) |
|---|---|---|
| Venue | Jupiter Prediction API, Polymarket "What price will Solana hit…" dip markets | Kalshi KXSOLMINMON "how low will SOL get" via DFlow |
| Resolves on | Binance SOL/USDT **1-minute candle low** | CF Benchmarks SOLUSD_RTI |
| Strikes today | $10–$50, so only positions with a Phoenix liquidation price below about **$48** can be matched | n/a |
| Availability | Buys refused from US, South Korea, Australia. $5 minimum order. Fee about 0.07·p·(1−p) per contract on buys and sells | Unavailable: Kalshi restricted DFlow's API ([history](docs/history/kalshi-dflow-status.md)) |

## How a rescue works

```mermaid
flowchart LR
  A[Phoenix position<br/>liquidation price] --> B[Planner: contracts across expiries,<br/>fees, depth, margin gap]
  B --> C[1 Buy via Jupiter<br/>you sign]
  C --> D[Watch: alert when SOL nears the strike]
  D --> E[2 Sell the contract<br/>you sign]
  E --> F[Proceeds read from the sale order's<br/>confirmed transactions]
  F -->|paid JupUSD| G[3 Swap exactly that JupUSD to USDC<br/>Jupiter Swap, you sign]
  F -->|paid USDC| H
  G --> H[4 Deposit to Phoenix margin<br/>you sign, never atomic with the sale]
  H --> I[Credit verified:<br/>collateral up, position still open]
```

Safeguards, each enforced in code and covered by tests:

* **Bound to the operation.** Every transaction is built server-side, decoded with address lookup tables resolved, checked against a program allow-list, simulated, and tied to a single-use 90-second ticket for the exact instructions you review. Stale quotes are refused before your wallet is asked.
* **Reconciled from the chain, not from balances.** Sale proceeds are the confirmed effects of transactions touching *that sale's order account*. Only the JupUSD that sale delivered is swapped; only USDC attributable to the sale (minus anything already deposited) can be deposited, and never more than your cap. A saved per-wallet ledger of signatures survives refreshes and sessions; amounts are always re-derived from chain data, and each sale order is accounted separately.
* **No blind retries.** An uncertain submission is reported as uncertain and locks further action until you check.
* **"Rescued" is earned.** Only after the deposit confirms successfully **and** Phoenix shows the higher collateral with your position still open.
* **Provider rules respected.** Region-restricted users are refused; deployment regions are never used to get around eligibility.

## Wick Replay results (historical simulation, Kalshi data)

$1,000 long, $33 budget, 245 daily entries per leverage, corrected method. Simulated; the expiry comparator is model-priced.

| Leverage | Baseline liquidations | Wicklift avoided | Same-$ margin avoided | Expiry comparator (model) | Average final wealth (none / margin / Wicklift) |
|---|---|---|---|---|---|
| 3× | 1 | 0 | 1 | 0 | $380.39 / $380.72 / $368.05 |
| 5× | 21 | 8 | 5 | 7 | $245.78 / $245.14 / $240.19 |
| 10× | 97 | 3 | 37 | 2 | $145.03 / $145.71 / $142.84 |

Plain extra margin often does better, especially at 10×, and the premium is a real cost when nothing happens. If only half the contracts can be sold at the observed bid, Wicklift avoids 4 of 21 at 5×. Episodes overlap heavily (about nine months), so this is not proof of live performance. Full method, stress tests and limits: [`docs/methodology.md`](docs/methodology.md). These numbers describe the **Kalshi** contract, not the Jupiter/Polymarket one.

## Run it

```bash
npm ci
cp .env.example .env.local        # set HELIUS_API_KEY (server-only)
npm run dev                       # http://localhost:3000
npm test                          # 214 unit tests (vitest)
npm run lint                      # tsc --noEmit
npm run replay                    # regenerates public/replay.json byte-identically
npx playwright test --trace off   # 38 browser tests: 19 × mobile + desktop (set CHROMIUM_PATH if needed)
```

LiteSVM localnet demo (needs a Rust toolchain and an RPC URL once to cache the program binaries): see [`litesvm-demo/`](litesvm-demo).

## Repository map

| Path | Contents |
|---|---|
| `lib/` | Pure core with tests in `test/`: money, liquidation model, planner, monitor, Phoenix parsing and deposit verification, Jupiter adapters and guards, tickets, proceeds ledger and reconciliation, round-trip validator, replay engine |
| `app/api/` | Server routes: Phoenix reads, Jupiter markets / order / execute / reconcile / convert, tx effects, deposit builder, status |
| `components/` | UI: landing, planner, live position + signing flow, demo, replay |
| `scripts/` | Data fetch, replay generation, screenshots, the mainnet round-trip verifier |
| `data/`, `public/replay.json` | Committed replay inputs and the generated result (do not hand-edit) |
| `litesvm-demo/` | Rust localnet demo using Phoenix's official LiteSVM crate |
| `docs/` | Architecture, security, methodology, testing, limitations, deployment, evidence, history |

## Documentation

[`docs/architecture.md`](docs/architecture.md) · [`docs/security.md`](docs/security.md) · [`docs/methodology.md`](docs/methodology.md) · [`docs/limitations.md`](docs/limitations.md) · [`docs/testing.md`](docs/testing.md) · [`docs/deployment.md`](docs/deployment.md) · [`docs/mainnet-roundtrip.md`](docs/mainnet-roundtrip.md) · [`docs/evidence/`](docs/evidence/README.md) · [`docs/history/kalshi-dflow-status.md`](docs/history/kalshi-dflow-status.md) · [`SUBMISSION.md`](SUBMISSION.md) · [`PROGRESS.md`](PROGRESS.md)

## Scope

One Phoenix SOL long with USDC collateral on cross subaccount 0 and no resting orders. No shorts, other assets, autonomous trading, or token. Wicklift never holds keys; it never asks for a seed phrase.
