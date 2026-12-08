# Wick Replay: methodology and provenance

> **Scope.** The replay studies the **Kalshi** KXSOLMINMON contract (CF SOLUSD_RTI). The live route buys a different contract: Jupiter / Polymarket SOL dip markets resolving on Binance 1-minute lows. Nothing below describes that instrument.

**Question.** Over 2026's monthly Kalshi “how low will SOL get” series (KXSOLMINMON), would Wicklift have kept a levered SOL long alive, and what did it cost compared with the alternatives that use the *same* $33?

**Arms** (same entry, same horizon, same $33 budget, same sell-before-touch rule): *no hedge* (budget held as cash), *expiry hedge* (a “SOL above X at month end”-style digital, sold early; **model-priced**), *same $ as margin* (budget posted up front), *Wicklift* (touch contract bought at entry, sold when bid ≥ 0.85 or mark within 2% of the strike, proceeds deposited after a modelled delay).

**Episodes.** A $1,000-notional long opened once a day at 12:00 UTC in each month, at 3×, 5× and 10×. Liquidation uses Phoenix's documented margin formula (maintenance = 2% of notional) on Coinbase 1-minute lows, checked at minute start.

**Real inputs** (committed in `data/`, hashed in `public/replay.json`): Coinbase SOL-USD 1-minute candles; Kalshi market metadata, close/settlement times and results; Kalshi 1-minute yes bid/ask candles.

**Modelled or assumed (always labeled in the UI):** expiry-hedge prices (zero-drift lognormal digital, trailing 14-day vol, ±2c spread); latency (tap 20 s + fill 5 s + deposit 10 s); top-of-book fills only (depth unobserved); Coinbase as proxy for Kalshi's CF index; funding ignored. A sensitivity grid varies latency and sale slippage.

**Reproduce.** `npm run replay` regenerates `public/replay.json` byte-identically from `data/` (tested; CI checks `git diff --exit-code`). `npm run replay:fetch` re-downloads inputs (network, rate-limited, resumable).

**Reading the result.** See the Replay page. Wicklift avoids more liquidations than plain margin at 5× but costs money when nothing happens, and does poorly at 10× where no strike fits between mark and liquidation. We publish these negative results deliberately.
