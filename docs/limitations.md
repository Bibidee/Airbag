# Limitations and assumptions

## Execution status
* **No real-money mainnet round trip has been run.** Buy, sale, swap and deposit are built, guarded and tested with fixtures, real transaction builds and a mock wallet; the end-to-end run needs the owner's wallet and funds (`mainnet-roundtrip.md`). Evidence is published only if `scripts/verify-roundtrip.ts` passes.
* Wallet-extension signing (Phantom, Solflare, Backpack) has not been exercised; browser tests use a mock Wallet Standard wallet.
* The currency Jupiter pays on a sale (JupUSD or USDC) is unverified until a real sale; both are handled.
* Kalshi via DFlow is unavailable (`history/kalshi-dflow-status.md`).

## Projected rescue liquidity (explicit assumptions)
Every "rescue proceeds" figure in the planner and demo is a projection:
* It assumes a buyer exists for **all** your contracts at **85¢** after SOL touches the strike. Today's bids are far lower (the planner shows what today's book would pay, net of fee). A touch can gap through the book, and a thin book can fill only part of a sale or fill it lower.
* The sale fee (about 0.07·p·(1−p) per contract) is subtracted; the exact fee is returned with the built order.
* Buy cost walks the real ask ladder level by level, including fees, and is capped by displayed depth, but displayed depth can vanish before your order is filled.
* Timing is assumed (alert, your signature, keeper fill, swap, deposit); a fast wick can liquidate before the deposit lands.
* Settlement is Binance SOL/USDT 1-minute lows, Phoenix liquidates on its own mark, and the local liquidation model understates Phoenix's number (LiteSVM: Phoenix liquidatable at $55.75 where the model says about $54.85). Phoenix's figure always takes precedence.

## Scope
* One SOL long, USDC collateral, cross subaccount 0, no other positions or resting orders. No shorts, other assets or autonomy.
* The Jupiter route covers strikes $10–$50 only, so liquidation must be below about $48 at today's mark. Minimum order $5. Buys are refused from US, South Korea and Australia.

## Replay (historical, Kalshi data)
Depth is an assumption (stress tests at 50%, 25%, 10% sellable); funding is unmodelled; the liquidation fee is undocumented; episodes overlap heavily (about nine independent months); Coinbase proxies Kalshi's index; the expiry comparator is model-priced; latency is assumed; one year, one asset; top-of-book only; 10× results are poor. The replay describes the Kalshi contract, **not** the Jupiter/Polymarket one.

## Platform
* Rate limiting and the operation-ticket single-use memory are per serverless instance (unless a KV budget is configured); the Jupiter request id is the cross-instance backstop against replays.
* Not independently audited. Not financial advice. Contingent margin is not a guarantee.
