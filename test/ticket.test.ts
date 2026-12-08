import { describe, it, expect } from "vitest";
import { issueTicket, verifyTicket, fingerprint, TicketError, LIGHTHOUSE_PROGRAM, TICKET_TTL_MS } from "../lib/ticket";
import type { DecodedTx } from "../lib/tx-guard";

const tx = (extra: any[] = [], data = [1, 2, 3]): DecodedTx => ({ feePayer: "OWNER", numSigners: 1, ixs: [{ programAddress: "PROG", accounts: [{ address: "A", signer: true, writable: true }], data: new Uint8Array(data) }, ...extra] });
const issue = (t = tx(), now = 1_000_000) => issueTicket({ owner: "OWNER", op: "jupiter_buy", ref: "POLY-1", amountMicro: 5_000_000n, tx: t }, now);

describe("operation tickets", () => {
  it("accepts the exact transaction once", () => {
    const { ticket } = issue(); expect(verifyTicket(ticket, tx(), 1_000_100).op).toBe("jupiter_buy");
    expect(() => verifyTicket(ticket, tx(), 1_000_200)).toThrow(/already submitted/);
  });
  it("ignores wallet-injected Lighthouse instructions", () => {
    const { ticket } = issue(); const lh = { programAddress: LIGHTHOUSE_PROGRAM, accounts: [], data: new Uint8Array([9]) };
    expect(() => verifyTicket(ticket, tx([lh]), 1_000_100)).not.toThrow();
  });
  it("rejects a changed instruction, another owner, a stale quote and a forged ticket", () => {
    const e = (f: () => void, code: string) => { try { f(); throw new Error("no throw"); } catch (x) { expect((x as TicketError).code).toBe(code); } };
    e(() => verifyTicket(issue().ticket, tx([], [1, 2, 4]), 1_000_100), "mismatch");
    e(() => verifyTicket(issue().ticket, { ...tx(), feePayer: "EVIL" }, 1_000_100), "mismatch");
    e(() => verifyTicket(issue().ticket, tx(), 1_000_000 + TICKET_TTL_MS + 1), "expired");
    const t = issue().ticket.split("."); e(() => verifyTicket(`${t[0]}.${t[1].replace(/.$/, "A")}x`, tx(), 1_000_100), "bad_ticket");
    expect(fingerprint(tx())).toBe(fingerprint(tx()));
  });
});
