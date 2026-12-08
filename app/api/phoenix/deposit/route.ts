import { NextResponse } from "next/server";
import { pipe } from "@solana/kit";
import { address, appendTransactionMessageInstructions, compileTransaction, createTransactionMessage, getBase64EncodedWireTransaction, setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash } from "@solana/kit";
import { getDepositFundsDecoder, getEmberDepositDecoder, getPhoenixTraderSubaccountAddress } from "@ellipsis-labs/rise";
import { phoenixClient } from "@/lib/phoenix-server";
import { PROGRAMS, USDC_MINT, verifyDepositIxs } from "@/lib/phoenix";
import { guardBase64Transaction } from "@/lib/tx-guard";
import { latestBlockhash, simulateUserEffect, tokenBalance } from "@/lib/simulate";
import { tokenAccountsByMint } from "@/lib/simulate-accounts";
import { ipOf, isPubkey, limit } from "@/lib/server";
import { reconcileOrder } from "@/lib/proceeds-server";
import { bindingFrom } from "@/lib/binding";
import { depositable } from "@/lib/proceeds";
export const dynamic = "force-dynamic";

/**
 * Builds the UNSIGNED Phoenix USDC deposit transaction for the user to sign. The instructions come from the Rise SDK and are
 * then verified independently: exact shape and programs, decoded amounts, the sole signer, and the trader account, which is
 * RE-DERIVED here from (authority, pda index, subaccount) and compared with what the instructions target. The transaction is
 * also decoded and simulated: it may take at most the authorized USDC and a little SOL.
 *  body: { authority, amountMicro, subaccountIndex }   Wicklift only ever asks for min(USDC actually received, user cap).
 */
export async function POST(req: Request) {
  if (!limit(ipOf(req), 10)) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  let b: any; try { b = await req.json(); } catch { return NextResponse.json({ error: "bad_request" }, { status: 400 }); }
  const sub = Number(b?.subaccountIndex);
  if (!isPubkey(b?.authority) || !/^[1-9]\d{0,11}$/.test(String(b?.amountMicro)) || !Number.isInteger(sub) || sub < 0 || sub > 8) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const amount = BigInt(b.amountMicro);
  if (!isPubkey(b?.orderPubkey)) return NextResponse.json({ error: "bad_request", detail: "orderPubkey (the sale this deposit comes from) is required." }, { status: 400 });
  try {
    // Bind the deposit to the sale: at most confirmed sale USDC + USDC from its confirmed swaps, minus deposits already made (ledger-linked or not).
    const bd = bindingFrom(b); const rec = await reconcileOrder(b.authority, b.orderPubkey, bd.convSigs, bd.depSigs, bd.knownLinked);
    if (rec.depPending > 0 || rec.convPending > 0) return NextResponse.json({ error: "pending", detail: "An earlier swap or deposit for this sale is not confirmed yet. Wait for it; do not build another." }, { status: 409 });
    const avail = depositable({ saleUsdcMicro: BigInt(rec.proceeds.usdcMicro), convertedUsdcMicro: BigInt(rec.convertedUsdcMicro), alreadyDepositedMicro: BigInt(rec.depositedMicro) + BigInt(rec.unlinkedDepositMicro), capMicro: null });
    if (amount > avail) return NextResponse.json({ error: "not_sale_proceeds", detail: `Only ${avail} micro-USDC of confirmed, not-yet-deposited proceeds from this sale is available.` }, { status: 422 });
    const client: any = await phoenixClient();
    const have = await tokenBalance((await tokenAccountsByMint(b.authority, [USDC_MINT]))[0].account);
    if (have < amount) return NextResponse.json({ error: "insufficient_usdc", detail: `Wallet holds ${have} micro-USDC, less than the ${amount} requested.` }, { status: 422 });
    const d = await client.ixs.buildDepositIxs({ authority: b.authority, amount, traderPdaIndex: 0, traderSubaccountIndex: sub });
    const ixs = d.instructions;
    const traderKey = String(await getPhoenixTraderSubaccountAddress({ authority: address(b.authority), traderPdaIndex: 0, subaccountIndex: sub } as any));
    verifyDepositIxs(ixs, { authority: b.authority, amountMicro: amount, traderKey }, { ember: (x) => (getEmberDepositDecoder() as any).decode(x) as bigint, deposit: (x) => (getDepositFundsDecoder() as any).decode(x) as bigint });
    const { blockhash, lastValidBlockHeight } = await latestBlockhash();
    const msg = pipe(createTransactionMessage({ version: 0 }), (m) => setTransactionMessageFeePayer(address(b.authority), m), (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: blockhash as any, lastValidBlockHeight: BigInt(lastValidBlockHeight) }, m), (m) => appendTransactionMessageInstructions(ixs, m));
    const tx64 = getBase64EncodedWireTransaction(compileTransaction(msg));
    const canonicalMint = String(ixs[0].accounts?.[3]?.address ?? "");
    guardBase64Transaction(tx64, { user: b.authority, providerPrograms: [PROGRAMS.ember, PROGRAMS.phoenix], allowedMints: [USDC_MINT, canonicalMint] });
    const eff = await simulateUserEffect(tx64, b.authority, await tokenAccountsByMint(b.authority, [USDC_MINT]));
    const usdc = eff.tokenDelta[USDC_MINT] ?? 0n;
    if (-usdc > amount) return NextResponse.json({ error: "guard", detail: "Simulation shows more USDC leaving the wallet than authorized." }, { status: 422 });
    if (-eff.lamportsDelta > 25_000_000n) return NextResponse.json({ error: "guard", detail: "Simulation shows more SOL leaving the wallet than allowed." }, { status: 422 });
    return NextResponse.json({ transaction: tx64, lastValidBlockHeight, traderKey, amountMicro: amount.toString(), checks: ["3 instructions, Ember + Phoenix programs only", "decoded amounts equal the authorized amount", "sole signer is your wallet", "trader account re-derived and matched", "simulation: USDC out ≤ amount"] }, { headers: { "cache-control": "no-store" } });
  } catch (e) { return NextResponse.json({ error: "failed", detail: (e as Error).message }, { status: /verification|guard|simulation/i.test((e as Error).message) ? 422 : 502 }); }
}
