# Testing

| Suite | Command | Nature |
|---|---|---|
| Unit + adapter + state machine + replay reproducibility | `npm test` (vitest) | Pure; fixtures are real Phoenix SDK output and a real mainnet trader snapshot; DFlow order/status fixtures are **mocked** |
| Type check | `npm run lint` | `tsc --noEmit` |
| Replay regeneration | `npm run replay && git diff --exit-code public/replay.json` | deterministic |
| Browser e2e (mobile 390px + desktop 1280px) | `npx playwright test --trace off` | runs against the built app; Demo flows, Replay, Status, live-mode refusal, API validation. Live-mode checks call real public Phoenix/Kalshi |
| Production smoke | `BASE_URL=https://<deployment> npx playwright test` | same suite against Vercel |

No test has been weakened or skipped. Not covered: signing with a real Phantom/Solflare extension (needs the user's wallet), live DFlow outcome-token fills, and a real KV-backed global rate budget. Run `CHROMIUM_PATH=/path/to/chromium` if your Chromium is not Playwright's default.
