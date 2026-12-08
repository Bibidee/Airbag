//! Wicklift LiteSVM localnet demo (Phoenix Rise LiteSVM test infrastructure, crate v0.17.0).
//!
//! WHAT THIS IS: the real Phoenix and Ember on-chain programs (deployed mainnet bytecode) run inside LiteSVM, in memory.
//! A test trader opens a SOL long, then deposits USDC into Phoenix margin with the SAME two instructions Wicklift builds on
//! mainnet (Ember deposit + Phoenix deposit_funds). Phoenix's own Hawkeye margin program reports the position state.
//!
//! WHAT THIS IS NOT: no mainnet, no real funds, no prediction market. The "hedge proceeds" are TEST USDC minted by the
//! localnet harness and labelled as such. This proves the margin-deposit half of the rescue; it is NOT evidence of a
//! Jupiter or Kalshi fill.
//!
//! Run: PHOENIX_MAINNET_BPF_PROGRAMS=1 PHOENIX_MAINNET_RPC_URL=<your RPC> cargo run --release   (needs network once to cache programs)

use phoenix_rise_ix::types::Side;
use phoenix_rise_litesvm_test::{SdkLocalnetContext, find_sdk_localnet_program_paths};
use serde_json::json;

const ENTRY: f64 = 60.0; // SOL mark used for the test, USD
const SIZE_SOL: f64 = 16.0; // ≈ 9.6x leverage on 100 USDC of margin
const MARGIN_USDC: u64 = 100_000_000; // $100 (6 decimals)
const TEST_HEDGE_PROCEEDS_USDC: u64 = 110_000_000; // $110 TEST proceeds (the 30c EXAMPLE used on the landing story: 110 contracts)
const USDC_LOT: f64 = 1e-6; // quote lot = 1e-6 USDC (verified below against the $100 deposit)

type R<T> = Result<T, Box<dyn std::error::Error>>;

struct Snap { mark: f64, liquidatable: bool, effective: f64, maintenance: f64, collateral: f64 }

fn snap(ctx: &mut SdkLocalnetContext, who: &phoenix_rise_litesvm_test::FixtureActor, mark: f64) -> R<Snap> {
    ctx.move_market_price_usd("SOL", mark);
    let m = ctx.margin(who)?;
    Ok(Snap { mark, liquidatable: m.is_liquidatable != 0, effective: m.effective_collateral_quote_lots as f64 * USDC_LOT, maintenance: m.maintenance_margin_quote_lots as f64 * USDC_LOT, collateral: m.collateral_quote_lots as f64 * USDC_LOT })
}

/// Lowest-to-highest sweep: the highest mark (0.05 steps below the entry) at which Phoenix reports the trader liquidatable.
fn find_liq(ctx: &mut SdkLocalnetContext, who: &phoenix_rise_litesvm_test::FixtureActor) -> R<Option<f64>> {
    let mut p = ENTRY;
    while p > 5.0 {
        if snap(ctx, who, p)?.liquidatable { return Ok(Some(p)); }
        p = ((p - 0.05) * 100.0).round() / 100.0;
    }
    Ok(None)
}

fn main() -> R<()> {
    let paths = find_sdk_localnet_program_paths().expect("Phoenix and Ember SBF artifacts (set PHOENIX_MAINNET_BPF_PROGRAMS=1 and PHOENIX_MAINNET_RPC_URL)");
    let mut ctx = SdkLocalnetContext::builder(paths).build()?;
    ctx.set_mark_price("SOL", ENTRY)?;
    let me = ctx.add_actor("wicklift_user", MARGIN_USDC)?;

    // 1. open a SOL long through Phoenix (market order against the localnet spline liquidity)
    let ix = ctx.market_order(&me, "SOL", Side::Bid, SIZE_SOL, ENTRY * 1.01)?;
    ctx.try_send(vec![ix], &me)?;
    let open = snap(&mut ctx, &me, ENTRY)?;
    let pos = ctx.position(&me, "SOL")?;
    println!("OPEN  long {SIZE_SOL} SOL @ ~{ENTRY}  base_lots={} collateral=${:.2} effective=${:.2} maintenance=${:.2} liquidatable={}", pos.base_lots, open.collateral, open.effective, open.maintenance, open.liquidatable);
    assert!(pos.base_lots > 0, "a long position must exist");
    assert!((open.collateral - 100.0).abs() < 1.0, "quote lot assumption: collateral should read about $100");

    // 2. WITHOUT WICKLIFT: where does Phoenix say this account becomes liquidatable?
    let liq0 = find_liq(&mut ctx, &me)?.expect("a liquidation price must exist");
    let wick_low = ((liq0 - 0.9) * 100.0).round() / 100.0;
    let at_wick_without = snap(&mut ctx, &me, wick_low)?;
    println!("NO HEDGE  Phoenix first reports liquidatable at mark ${liq0:.2}; at the wick low ${wick_low:.2}: liquidatable={}", at_wick_without.liquidatable);
    assert!(at_wick_without.liquidatable);
    ctx.move_market_price_usd("SOL", ENTRY);

    // 3. WITH A (TEST) HEDGE PAYOUT: mint test USDC to the wallet, then deposit it with the real two-instruction Phoenix path
    let before = snap(&mut ctx, &me, ENTRY)?;
    ctx.airdrop_usdc_to_actor("wicklift_user", TEST_HEDGE_PROCEEDS_USDC);
    let sent = ctx.deposit_collateral(&me, "USDC", TEST_HEDGE_PROCEEDS_USDC)?;
    let n_events = sent.events().instructions.len();
    let after = snap(&mut ctx, &me, ENTRY)?;
    let pos_after = ctx.position(&me, "SOL")?;
    println!("DEPOSIT   +${:.2} TEST hedge proceeds -> collateral ${:.2} -> ${:.2}, position base_lots {} -> {} (events decoded: {n_events})", TEST_HEDGE_PROCEEDS_USDC as f64 * USDC_LOT, before.collateral, after.collateral, pos.base_lots, pos_after.base_lots);
    assert!(after.collateral > before.collateral + 100.0, "the deposit must be credited");
    assert_eq!(pos.base_lots, pos_after.base_lots, "the position must be untouched by the deposit");

    // 4. same wick, now with the margin deposited
    let liq1 = find_liq(&mut ctx, &me)?;
    let at_wick_with = snap(&mut ctx, &me, wick_low)?;
    println!("WITH DEPOSIT  Phoenix first reports liquidatable at mark {}; at the same wick low ${wick_low:.2}: liquidatable={}", liq1.map(|v| format!("${v:.2}")).unwrap_or("never (above $5)".into()), at_wick_with.liquidatable);
    assert!(!at_wick_with.liquidatable, "with the deposit the position must survive the wick");
    ctx.move_market_price_usd("SOL", ENTRY);

    let out = json!({
        "label": "LOCALNET (LiteSVM) · TEST FUNDS · TEST HEDGE PROCEEDS. Not mainnet, not a Jupiter or Kalshi fill, not real money.",
        "harness": "phoenix-rise-litesvm-test =0.17.0 (Phoenix Rise LiteSVM test infrastructure)",
        "programs": "deployed Phoenix Eternal / Ember / Hawkeye bytecode loaded into LiteSVM",
        "entryMarkUsd": ENTRY, "sizeSol": SIZE_SOL, "startingMarginUsd": 100,
        "open": { "baseLots": pos.base_lots, "collateralUsd": open.collateral, "effectiveCollateralUsd": open.effective, "maintenanceMarginUsd": open.maintenance },
        "withoutHedge": { "firstLiquidatableMarkUsd": liq0, "wickLowUsd": wick_low, "liquidatableAtWickLow": at_wick_without.liquidatable },
        "deposit": { "testHedgeProceedsUsd": TEST_HEDGE_PROCEEDS_USDC as f64 * USDC_LOT, "collateralBeforeUsd": before.collateral, "collateralAfterUsd": after.collateral, "positionBaseLotsBefore": pos.base_lots, "positionBaseLotsAfter": pos_after.base_lots, "instructions": ["ember_deposit", "phoenix_deposit_funds"] },
        "withHedgeDeposit": { "firstLiquidatableMarkUsd": liq1, "wickLowUsd": wick_low, "liquidatableAtWickLow": at_wick_with.liquidatable },
    });
    std::fs::create_dir_all("../docs/evidence")?;
    std::fs::write("../docs/evidence/litesvm-run.json", serde_json::to_string_pretty(&out)?)?;
    println!("\nwrote ../docs/evidence/litesvm-run.json");
    Ok(())
}
