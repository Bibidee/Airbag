# Smallest legitimate mainnet round trip (NOT yet run)

Nothing here has been executed with real funds. Wicklift never holds keys; every step is signed by you in your wallet.

## Prerequisites
* Browser in an allowed country (Jupiter rejects buys from US/KR/AU IPs; the app refuses them too). Do not use a VPN to get around a restriction that applies to you.
* An existing Phoenix account with a small SOL long and low leverage, so its liquidation price is below about $48 (a strike must sit at least 3% above liquidation and below the mark). Otherwise the planner will say no strike is eligible and suggest extra margin instead.
* About $5 minimum order (Jupiter minimum) in USDC or JupUSD, plus ~0.03 SOL for fees and rent (the guard caps SOL spend at 0.025 per transaction).

## Signatures (up to 4, each a separate step)
1. Buy ≥$5 of the "SOL dips to $50" Yes contract (tightest book at last check, ~46¢ ask / 43¢ bid, an estimate that moves).
2. Sell it back (`DELETE /positions/{pubkey}`); the proceeds currency (JupUSD vs USDC) is unverified until a real sell.
3. Only if proceeds are JupUSD: swap to USDC via Jupiter Swap API (max slippage 0.5%).
4. Deposit USDC into Phoenix, at most min(received, your cap). "Rescued" is shown only after the Phoenix credit is observed with the position alive.

## Expected cost (estimate)
Spread (~6–7%) plus two fees of about 0.07·p·(1−p) per contract: roughly $0.50 on $5. Not guaranteed.

## Abort conditions
Quote older than the ticket (90 s), tx simulation outside bounds, unknown program, unexpected signer, region refusal, or any uncertain result. Uncertain transactions are never retried automatically; check the signature on-chain first.

## What is verified instead
Real Phoenix/Ember bytecode in LiteSVM with test funds: `docs/evidence/litesvm-run.json` (localnet, not mainnet, not a Jupiter fill). Note: Phoenix reported liquidatable at $55.75 where the local model says about $54.85; always trust Phoenix's own number.
