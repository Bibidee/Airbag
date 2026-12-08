# Airbag: submission pack (for the owner to submit personally; nothing was submitted on your behalf)

**Deadline:** Tue 8 Dec 2026, 4:00 pm ET = 10:00 pm Lagos (confirmed on the official hackathon page). Check the form's exact fields.

**Name:** Airbag · **Tagline:** Liquidation protection for Solana perps, paid for by a prediction market.
**Live app:** https://the-airbag.vercel.app (light/dark; `/app` live read-only view, `/demo` sandbox, `/replay`) · **Repo:** https://github.com/Bibidee/Airbag (MIT) · **Video:** `docs/video/airbag-walkthrough.mp4` (43 s real-browser walkthrough, low frame rate) · script in `docs/video-script.md`

**Short:** Airbag turns a Kalshi “how low will SOL get” contract into Phoenix margin: when SOL nears your liquidation price the contract is worth more, so you sell it and deposit the USDC. Two signatures, never atomic, never guaranteed.

**Problem.** Getting liquidated is the loss leveraged traders feel most; extra margin ties up capital whether or not it is needed.
**Product.** Reads one Phoenix SOL long (USDC collateral), computes the liquidation price, matches a Kalshi strike ≥3% above it, quotes premium/fees/executable bid/new liquidation price, and shows the same-budget “just add margin” and “reduce position” alternatives. A watcher alerts at bid ≥ 0.85 or mark within 2% of the strike; one tap starts a requote → sale → confirmed USDC → Phoenix deposit → verified credit flow with a timestamped timeline.
**Why Solana.** Phoenix perps, DFlow outcome tokens and USDC settle on one chain, so sale and deposit are two quick transactions.
**Phoenix integration (real).** Rise SDK trader state, authoritative liquidation price, V1 eligibility rules, deposit instructions built with `buildDepositIxs` and decoded locally before signing (tested on real SDK output and a mainnet snapshot).
**DFlow/Kalshi integration.** Kalshi books and 2026 history are real. DFlow's Trade API quote route is live-probed. DFlow outcome-token buy/sell is **not live**: the prediction-market metadata API is unreachable and absent from DFlow's current docs; adapters are fixture-tested and live trading stays disabled.
**Interface and extras (all original, no third-party code).** Landing page with a draggable illustrative “wick” scene; liquidation calculator using the same math as the app; real Kalshi bid/ask strip; Connect modal (Wallet Standard wallets or a read-only address; no keys ever handled); in-tab browser alerts when the mark nears liquidation; a labelled share-image route (`/api/card`, estimate only). An optional email *alert list* (not a login) is behind Cloudflare Turnstile and stays hidden unless configured. UI design was prototyped in Framer (https://framer.com/projects/9eIjOiLfnf2epzeCLOsN, unpublished) and then implemented in the Next app.
**Architecture.** Next.js App Router on Vercel; server routes for RPC proxy, Phoenix reads, rate-limited shared DFlow/Kalshi upstream; pure tested core; noncustodial client-side signing. See `docs/architecture.md`.
**Target users.** Levered Phoenix SOL traders; later other perps venues.

## Actual replay results (245 entries per leverage, $1,000 notional, $33 budget; real Coinbase + Kalshi data; expiry arm model-priced; latency assumed)
| | No hedge liq. | Airbag liq. | Margin liq. | Avg final: none / margin / Airbag |
|---|---|---|---|---|
| 3× | 1 | 0 | 0 | $380.84 / $381.18 / $357.16 |
| 5× | 21 | 7 | 16 | $246.18 / $245.54 / $243.83 |
| 10× | 96 | 92 | 61 | $145.93 / $145.82 / $142.08 |
At 3× there was only one liquidation to avoid and Airbag and margin each avoided it; at 5× Airbag avoids more (14 vs 5 of 21); at 10× it loses to margin (no strike fits in 191/245 entries), and costs money when nothing happens. Reproduce: `npm run replay`.

**Differentiation.** Uses existing prediction-market liquidity rather than a new venue, and publishes the comparison against the obvious alternatives, including where it loses.
**Business model (proposal).** A small fee on rescue proceeds or on premium; no token.
**Roadmap.** Email/social login via an auth provider (e.g. Privy; not built); verified live DFlow route and a user-authorized mainnet round trip; subaccounts; BTC; Phoenix mark-price feed; independent audit.
**Limitations / disclosures.** See `docs/limitations.md`. No real-money transaction was made. Not independently audited. Not financial advice. Contingent margin is not a guarantee. Third-party data from Kalshi, Coinbase, Phoenix, DFlow, Helius.
