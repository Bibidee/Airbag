# Wicklift: submission pack

*Prepared for the owner to review and submit personally. Nothing has been submitted on anyone's behalf.*

**Deadline:** Tue 8 Dec 2026, 4:00 pm ET (10:00 pm Lagos), per the official hackathon page; check the form's exact fields.
**Name:** Wicklift · **Tagline:** More room before liquidation.
**Live app:** https://the-wicklift.vercel.app · **Source:** this repository (MIT; GitHub path `Bibidee/Airbag` until renamed) · **Video:** `docs/video/wicklift-walkthrough.mp4` (about 40 s, real-browser walkthrough of a local build) · script: `docs/video-script.md`

## One-paragraph summary
Wicklift gives a levered Phoenix SOL long more room before liquidation. It prices a prediction-market "SOL touches $X" contract whose strike sits just above your liquidation price; as SOL falls toward you the contract gains value, you sell it, convert the proceeds to USDC if necessary and deposit them as Phoenix margin. Four separate wallet signatures at most, never atomic, never guaranteed, noncustodial, no custom smart contract: it composes existing Jupiter Prediction, Jupiter Swap, Phoenix and Ember programs.

## What is real, what is not
| Kind | Status |
|---|---|
| Mainnet, read-only | Live Phoenix account and liquidation price, live Jupiter books and order builds, `/status` probes. |
| Mainnet, real funds | **Not run.** The full round trip needs the owner's wallet and about $6 USDC + 0.03 SOL (`docs/mainnet-roundtrip.md`). Evidence will be published only if `scripts/verify-roundtrip.ts` passes. |
| Localnet (LiteSVM, test funds) | Real Phoenix/Ember/Hawkeye programs: a deposit of TEST proceeds moves liquidation from $55.75 to $48.65 and the position survives a wick that otherwise liquidates it (`docs/evidence/litesvm-run.json`). Not mainnet, not a Jupiter fill. |
| Historical replay | Real 2026 Coinbase + **Kalshi** history. A different contract from the live route. |
| Fixture-based tests | 214 unit tests, 38 browser tests including a mock-wallet run of the whole workflow. Not fills. |

## What was built
* **Planner** (`/plan`): any position and budget; contracts across every open expiry with real-book cost, fees, depth and estimated rescue proceeds (assumptions explicit); the extra margin that makes the nearest strike eligible; a same-budget comparison of all-margin, hybrid and all-protection.
* **Live Jupiter workflow** (`/app`): guarded buy → confirmed fill → live monitor with actionable alerts → sale → proceeds read from the sale order's confirmed transactions → JupUSD→USDC swap of exactly that JupUSD → Phoenix deposit → collateral and liquidation credit check. Single-use tickets bind each transaction to the reviewed operation; stale quotes, duplicate deposits and blind retries are refused; a per-wallet ledger and chain reconciliation survive refreshes and separate sale orders.
* **Phoenix integration:** Rise SDK trader state, Phoenix's own liquidation price, V1 eligibility, deposit instructions decoded and verified before signing.
* **Wick Replay** (`/replay`): 245 daily entries per leverage on real Kalshi history, with stress tests and every miss shown.
* **Demo** (`/demo`): the whole rescue with pretend numbers, labelled.

## Replay results (Kalshi contract; simulated)
| Leverage | Baseline liquidations | Wicklift avoided | Same-$ margin avoided |
|---|---|---|---|
| 3× | 1 | 0 | 1 |
| 5× | 21 | 8 | 5 |
| 10× | 97 | 3 | 37 |

Plain margin often wins, especially at 10×; if only half the contracts can be sold at the observed bid, Wicklift avoids 4 of 21 at 5×. We publish the misses. See `docs/methodology.md`.

## Honest limits
Not a guarantee; no independent audit; the live route covers only strikes $10–$50 (liquidation below about $48 today); buys are refused from the US, South Korea and Australia; Kalshi via DFlow is unavailable ([history](docs/history/kalshi-dflow-status.md)); rescue-proceeds figures assume buyers at 85¢ after a touch; wallet-extension signing is untested. Full list: `docs/limitations.md`.

## Architecture and security
`docs/architecture.md`, `docs/security.md`. Next.js on Vercel (fra1), pure tested core, noncustodial client-side signing.
