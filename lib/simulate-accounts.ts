import { getAddressEncoder, getProgramDerivedAddress, address } from "@solana/kit";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
/** The user's CANONICAL associated token account for each mint (the account a Jupiter buy debits). It may not exist yet. */
export async function tokenAccountsByMint(owner: string, mints: string[]): Promise<{ mint: string; account: string }[]> {
  const enc = getAddressEncoder();
  return Promise.all(mints.map(async (mint) => {
    const [pda] = await getProgramDerivedAddress({ programAddress: address(ATA), seeds: [enc.encode(address(owner)), enc.encode(address(TOKEN)), enc.encode(address(mint))] });
    return { mint, account: String(pda) };
  }));
}
