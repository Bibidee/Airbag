# MORNING-REVIEW

**Overall: a complete, deployed, honest product with ONE major blocked capability: live DFlow outcome-token buy/sell (Kalshi reportedly restricted DFlow API access; see docs/dflow-situation.md. A Polymarket-sourced Solana dip market sold through Jupiter is integrated as a second, different instrument: the full wallet-signed workflow is built and browser-tested with a mock wallet, but has NOT been run with real funds; see docs/mainnet-roundtrip.md). Everything else feasible is done and tested. No real-money transaction was made. The hackathon entry has NOT been submitted.**

* **Public app:** https://the-wicklift.vercel.app (Vercel project `wicklift`, production, deployment protection off). Verified via Vercel's fetch tool: `/`, `/demo`, `/api/status`, `/api/phoenix/trader`.
* **Repo:** https://github.com/Bibidee/Airbag · branch `claude/airbag-solana-perps-99xvks` · final commit: see `git log -1` / PROGRESS.md.
* **Latest deploy:** commit `e28cbca` (dpl_13B1sqB32kwL1dEXDtg2VoxG3ZCL), production, READY, aliased to the-wicklift.vercel.app. Verified after deploy: `/api/status` (Helius live `getSlot` ok, Phoenix mark price ok, Kalshi 4 open strikes, DFlow live trading off with the Solflare/Kalshi reason) and `/api/phoenix/trader?authority=77ve7F8Q…Vod14` returned a real read-only position (15 SOL, Phoenix liq $53.70 vs model $53.70, mark price source). A mobile real-browser run of the account inspection on production passed (`docs/screenshots/app-account-mobile.png`).
* **Deadline:** Tue 8 Dec 2026, 4:00 pm ET (10:00 pm Lagos), confirmed on the official page.

## Exact actions for you
1. ~~Set `HELIUS_API_KEY`~~ done by you; production status shows Helius ok.
1b. Optional: email alert list needs `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `KV_REST_API_URL`, `KV_REST_API_TOKEN` in Vercel. Without all four the form is hidden. It is an alert list, **not a login**; Turnstile is only a bot check. Real email login (Privy etc.) is NOT built.
2. Review the app and the video (`docs/video/wicklift-walkthrough.mp4`), then **submit personally** using `SUBMISSION.md`.
3. Optional, only if you want a real round trip: tell me; it needs your wallet, DFlow Proof verification and funds, and a verifiable DFlow prediction-market route (currently missing).

## Completion matrix
| Requirement | Status | Evidence |
|---|---|---|
| Financial core (money, liq, strike match, sizing, alternatives) | PASS | 156 vitest tests |
| Phoenix: trader parsing, liq price, deposit build + verify | PASS | real SDK/snapshot fixtures; live route returns real rejections on mainnet accounts |
| Phoenix: eligible live position end-to-end on real data | PASS | CORRECTION: the earlier "none eligible" was caused by a BigInt JSON-serialization bug that made eligible accounts return 503. Fixed with an explicit DTO + route-level regression test; `scripts/scan.ts` found eligible public accounts and production returned a real position. Fixture-based tests are labelled `[fixture]`. |
| Kalshi live books + quotes | PASS | `/api/status`: 4 open strikes |
| DFlow Trade API quote route | PASS | live probe: USDC→SOL quote OK |
| DFlow prediction-market metadata / outcome mints | BLOCKED | host unreachable from container and Vercel; absent from DFlow's current docs index |
| DFlow live buy/sell, async order tracking against real fills | BLOCKED | depends on the above; adapters + status reconciliation tested with mocks only |
| Rescue state machine (partial fill, failures, uncertain tx, liquidated first) | PASS | reducer tests + Demo scenarios + e2e |
| Wick Replay (4 arms, same $33, misses reported) | PASS | `/replay`; `npm run replay` byte-identical (tested; CI diff check) |
| Demo mode (resettable, separate from live) | PASS | `/demo`, e2e |
| Mobile + desktop UI inspected with screenshots | PASS | `docs/screenshots/` |
| Wallet connect (Wallet Standard) + read-only address | PARTIAL | modal and a MOCK wallet drive buy/sell/convert/deposit in browser tests (fixtures, not mainnet); a real extension signing has not been exercised |
| Redesign: light/dark, landing, /app, calculator, markets strip, share card, browser alerts | PASS | screenshots checked (light/dark/mobile); no horizontal overflow at 390px on 5 pages; `/api/card` 200/400 verified locally |
| Email alert list (Turnstile) | BLOCKED on your keys | code + 6 unit tests; hidden/503 until configured; never exercised against real Cloudflare |
| Email / social login | NOT BUILT | needs an auth provider (e.g. Privy) and your app ID |
| Real-money mainnet round trip | NOT DONE | needs your authorization |
| Security review | PASS (self-review) | `docs/security.md`; no independent audit |
| Vercel deployment verified | PASS | URL above; Helius key pending your action |
| CI | PASS (configured) | `.github/workflows/ci.yml`; not yet observed running on GitHub |
| Docs + SUBMISSION.md | PASS | repo root + `docs/` |
| Demo video | PASS (low frame rate) | `docs/video/wicklift-walkthrough.mp4`; script in `docs/video-script.md` |
| Adversarial review | PASS | `docs/adversarial-review.md` |

## Test results (actual)
* `npm test`: 156/156 passed (mocked + fixture-based; DFlow fixtures are mocks).
* `npx playwright test`: 18/18 passed after updating the live-mode test for the new connect flow (9 tests × mobile 390px and desktop 1280px, includes a fixture eligible-position test) against a local production build. Production smoke was done with Vercel's fetch tool because my container's proxy cannot reach `vercel.app`; to run the e2e suite against production: `BASE_URL=https://the-wicklift.vercel.app npx playwright test`.
* `npm run lint` (tsc): clean. `npm run build`: passes (also on Vercel).

## Replay results
| Leverage | Baseline (no-hedge) liquidations | Wicklift avoided | Same-$ margin avoided | Expiry comparator (model) avoided | Avg final wealth (none / margin / Wicklift) |
|---|---|---|---|---|---|
| 3× | 1 | 0 | 1 | 0 | $380.39 / $380.72 / $368.05 |
| 5× | 21 | 8 | 5 | 7 | $245.78 / $245.14 / $240.19 |
| 10× | 97 | 3 | 37 | see /replay | $145.03 / $145.71 / $142.84 |

**Corrected 2026-12-08.** The first published run (24 h quote freshness, no sale-bid age check, same-minute-low entry alignment, no perp fee) showed 5×: 14/21 and 10×: Wicklift 4 vs margin 35 of 96. The corrected method (strict alignment, 60 s freshness for quotes and sale bids, 3.5 bps taker fee) gives the numbers above. Stress tests (`/replay`, `public/replay.json` → `robustness`): if only 50% of contracts can be sold at the observed bid, Wicklift avoids 4/21 at 5× (below margin's 5); 25% → 2; 10% → 1; the combined pessimistic case → 4. Entries are daily at 12:00 UTC, not every 12 h. Episodes overlap heavily (about 9 months; only 3 had 5× liquidations), so they are not independent trials. At 5× the shortest alert-to-baseline-liquidation lead is ≈22.8 h; these liquidations are slow grinds, which is why 0 s–15 min latency changes nothing. The replay does **not** prove execution speed, executable liquidity or live rescue performance. Funding is not modelled; the liquidation fee is undocumented.

## Security findings (self-review)
Documented in `docs/security.md`. Open items: per-instance rate limiting without KV, public-RPC fallback, trust in upstream schemas, Kalshi-index vs Phoenix-mark mismatch, no audit.

## Live transaction evidence
None. No real transaction was attempted. I never fabricated signatures, fills or routes.

## Disclosure
Commit `bb97131` carries a `Co-Authored-By: Claude` trailer that a harness reminder injected before I applied your "no AI co-author trailers" rule; every other commit is clean. I did not force-push to rewrite pushed history. If you want it removed: `git rebase -i bb97131~1` (reword) and force-push the branch, or squash-merge the branch with your own message.
