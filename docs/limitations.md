# Known limitations
* **Live DFlow purchase/sale is disabled**: Kalshi reportedly restricted DFlow API access (see `docs/dflow-situation.md`); the DFlow prediction-market metadata endpoint (`dev-prediction-markets-api.dflow.net`) is unreachable both from our build container and from Vercel's network, and DFlow's current public docs index (`pond.dflow.net/llms.txt`, 2026-12-08) lists only the Trading API and an Equities submit API: no prediction-markets endpoint. (Equities docs exist; prediction-market docs do not.) so Kalshi outcome-token mints cannot be verified. No fills were simulated or faked. The Trade API quote route works (probed live).
* **No real-money transaction has been made.** A mainnet round trip needs the user's wallet, Proof verification and funds.
* Replay: depth is an assumption (see the 50%/25%/10% stress tests), funding is unmodelled, liquidation fee undocumented, episodes overlap (about 9 independent months), no flash-wick evidence so it says nothing about execution speed; top-of-book only, Coinbase proxy for Kalshi's index, expiry arm is model-priced, latency is assumed, one year/one asset, 10× results are poor.
* V1 scope: one SOL long, USDC collateral, cross subaccount, no other positions/orders.
* Rate limiting is per instance unless a KV budget is configured.
* Wallet extension signing is untested in CI.
* Not independently audited. Not financial advice. Contingent margin is not a guarantee.

## Jupiter hedge route (added 8 Dec 2026)
* A different instrument: Polymarket-sourced dip markets resolving on Binance SOL/USDT 1-minute lows, not Kalshi's CF Benchmarks index. The replay does not describe it.
* Built and checked against real data from fra1 without signing, but wallet signing, selling and the Phoenix deposit have never been run with real funds.
* Coverage is limited to open strikes ($10-$50), so only positions with liquidation below about $48 get an offer. Minimum order $5. Buys are refused from US, South Korea and Australia IPs.
* A resting order book is not a verified fill. Jupiter charges a fee on buys and sells.
