# Smallest legitimate mainnet round trip (NOT yet run; needs the owner)

Nothing here has been executed with real funds. Wicklift never holds keys. Every transaction is signed in your own wallet. No custom smart contract is deployed: it uses the existing Jupiter Prediction, Jupiter Swap and Phoenix/Ember programs.

## What you need
| Item | Amount | Why |
|---|---|---|
| USDC in the wallet | **$6** (Jupiter's minimum order is $5; the extra covers the fee and price slippage) | the purchase |
| SOL in the wallet | **0.03 SOL** (guard caps SOL spent per transaction at 0.025) | network fees, token-account rent (JupUSD account may be created), Phoenix deposit |
| A Phoenix account | an existing SOL long with USDC-only margin and **Phoenix liquidation price below about $48** | a strike must sit ≥3% above liquidation and below the mark. Today SOL ≈ $60 and Jupiter lists dip strikes $10–$50 only; otherwise the app says no contract is eligible |
| Country | not US, South Korea or Australia (Nigeria is fine) | Jupiter rejects buys from those; the app refuses them. Do not use a VPN to get around a restriction that applies to you |
| Credentials | none required | Jupiter keyless works (0.5 requests/s). Optional: `JUPITER_API_KEY` (faster limits) and `WICKLIFT_TICKET_SECRET` in Vercel (tickets fall back to a key derived from `HELIUS_API_KEY`). Helius is already configured |

Expected total cost: spread (about 6–7% between the ~46¢ ask and ~43¢ bid at last check) plus two fees of about 0.07·p·(1−p) per contract, roughly **$0.50 on a $5 order** (an estimate, not guaranteed). Phoenix's minimum deposit size is unverified.

## Signatures, in order (up to four; each is a separate popup in your wallet)
1. **Buy** the "SOL dips to $K" Yes contract ($5–6). The app shows cost, fee and max price first. Wait until the order status is *filled*.
2. **Sell** it back from the Live page ("Prepare sale"). Wait for the keeper fill, then press "Check confirmed sale proceeds": the amount shown is read from confirmed transactions on that sale's order account, never from your wallet balance.
3. **Swap** (only if the proceeds are JupUSD): the app converts exactly the JupUSD that sale delivered, no more. The USDC it produced is read from the confirmed swap.
4. **Deposit** to Phoenix, at most the attributable USDC minus anything already deposited, and at most your cap. "Rescued" appears only after the deposit confirms successfully AND Phoenix shows the higher collateral with the position still open.

If any step says UNCERTAIN, stop and check your wallet and Solscan; the app never resubmits automatically.

## After you finish: independent verification
Collect from the app/your wallet: the **buy** signature and its **order pubkey**, the **sale** signature and its **sale order pubkey**, the **swap** signature (only if the sale paid JupUSD), the **deposit** signature, your Phoenix collateral (and liquidation price) **before** the deposit. Then (reads chain data only, signs nothing):
```
NODE_OPTIONS=--conditions=react-server HELIUS_API_KEY=... npx tsx scripts/verify-roundtrip.ts \
  --owner <wallet> --buy <sig> --buy-order <pubkey> --sale <sig> --sale-order <pubkey> [--swap <sig>] --deposit <sig> \
  --collateral-before <usd> [--liq-before <usd>]
```
It requires the **linked** set and checks (rules in `lib/roundtrip.ts`, unit-tested): every transaction confirmed and not failed; the purchase and sale involve Jupiter's prediction program; the purchase order and sale order are both **filled**; the same market (when Jupiter reports it); strict ordering buy < sale < swap < deposit; the sale order's confirmed proceeds; the swap present and spending no more JupUSD than the sale delivered (and absent if the sale paid USDC); the deposit involving the Phoenix and Ember programs and not exceeding USDC attributable to the sale; Phoenix collateral up by the deposit with the position still open; the liquidation price lower (if `--liq-before` is given). Only if everything passes does it write `docs/evidence/mainnet-roundtrip.json`; signatures are published only then.

## Abort conditions
Quote or ticket older than 90 s, simulation outside bounds, unknown program, unexpected signer, region refusal, any uncertain result.

## What exists instead today (not mainnet)
Real Phoenix/Ember bytecode in LiteSVM with TEST funds: `docs/evidence/litesvm-run.json` (localnet, not mainnet, not a Jupiter fill). Phoenix reported liquidatable at $55.75 where the local model says about $54.85; trust Phoenix's own number. Mock-wallet browser tests (`e2e/wallet-flow.spec.ts`) are fixtures, not evidence of a fill.
