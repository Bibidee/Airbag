# CLAUDE.md: guidance for AI/dev sessions

Wicklift = liquidation protection for one Phoenix SOL long (USDC collateral), priced by prediction-market touch contracts: the live route is Jupiter (Polymarket SOL dip markets); the replay studies Kalshi KXSOLMINMON; the Kalshi/DFlow route is disabled. Do not change the concept or add BTC/shorts/autonomy/AI/tokens.

## Hard rules
* Noncustodial. Never ask for or handle keys/seeds. No real-money trades or mainnet spending without the owner's explicit authorization.
* Never claim guaranteed protection, an audit, or results that were not measured. Label model-priced/simulated data. Never fabricate fills, signatures or URLs.
* Sale and deposit are separate user-signed steps, never "atomic". Deposit only after USDC is observed, ≤ min(received, user cap). "Rescued" only after Phoenix credit with the position alive.
* Never blindly retry an uncertain transaction.
* Do not submit the hackathon entry; no AI co-author trailers; secrets only in env.
* DFlow: dev endpoints, ~1 rps through `lib/upstream.ts`, honor Retry-After, no limit evasion.

## Layout
`lib/` pure core + tests in `test/`; `app/api/*` server routes; `components/` UI; `scripts/` data/replay; `data/` committed replay inputs; `public/replay.json` generated (do not hand-edit).
## Commands
`npm test`, `npm run lint`, `npm run replay`, `npx playwright test --trace off` (set `CHROMIUM_PATH` if needed), `node scripts/shot.mjs <url> <out.png>` for screenshots.
## Resume
Read `PROGRESS.md` first.
