# Walkthrough script (about 40 s; recorded from a local production build by `scripts/record-demo.mjs`)

1. **Wick Replay** — "Did it actually help? Sometimes. Here is every miss." 5×: 21 baseline liquidations, Wicklift avoids 8, plain margin 5; the "Plain extra margin does better" tab. State that this is the **Kalshi** contract, historical.
2. **Demo** (labelled simulated) — buy, SOL −5% ×3, alert, deploy, sign sale, sign deposit, "Margin credited ✓". Two separate signatures, never atomic.
3. **Evidence** — live probes; state that no real-money round trip has been run and that the localnet (LiteSVM) run uses test funds.

For a longer live demo: `/plan` (planner), then `/app` with a connected wallet (the Jupiter route), following `docs/mainnet-roundtrip.md`.
