/**
 * Operation tickets: bind a signed transaction to the exact operation the user authorized.
 *
 * When the server builds a transaction (after validating and simulating it) it issues a ticket: an HMAC-signed record of
 * the owner, the operation, the amount, a short expiry and a fingerprint of the transaction's instructions. When the
 * wallet-signed transaction comes back, `verifyTicket` checks the HMAC, the expiry (stale quote), the single use (no
 * duplicate submission) and that the signed instructions are the ones that were built. Wallet-injected assertion
 * instructions (Phantom's Lighthouse program) are ignored; any other change is rejected.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { DecodedTx } from "./tx-guard";

export const LIGHTHOUSE_PROGRAM = "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95";
export const TICKET_TTL_MS = 90_000;

export type Op = "jupiter_buy" | "jupiter_sell";
export interface TicketBody { id: string; owner: string; op: Op; ref: string; amountMicro: string; fp: string; exp: number }

const secret = () => {
  const s = process.env.WICKLIFT_TICKET_SECRET ?? process.env.HELIUS_API_KEY ?? (process.env.NODE_ENV === "production" ? "" : "dev-only");
  if (!s) throw new Error("ticket secret not configured");
  return createHash("sha256").update("wicklift-ticket:" + s).digest();
};
const b64u = (b: Buffer) => b.toString("base64url");

/** Fingerprint of what the transaction does: fee payer + every instruction (program, accounts, data), minus wallet guards. */
export function fingerprint(d: DecodedTx): string {
  const h = createHash("sha256"); h.update(d.feePayer);
  for (const ix of d.ixs) {
    if (ix.programAddress === LIGHTHOUSE_PROGRAM) continue;
    h.update("|" + ix.programAddress); for (const a of ix.accounts) h.update(`,${a.address}:${a.signer ? 1 : 0}${a.writable ? 1 : 0}`); h.update("#" + Buffer.from(ix.data).toString("hex"));
  }
  return h.digest("hex");
}
export function issueTicket(o: { owner: string; op: Op; ref: string; amountMicro: bigint; tx: DecodedTx }, now = Date.now()): { ticket: string; id: string; exp: number } {
  const body: TicketBody = { id: randomBytes(12).toString("hex"), owner: o.owner, op: o.op, ref: o.ref, amountMicro: o.amountMicro.toString(), fp: fingerprint(o.tx), exp: now + TICKET_TTL_MS };
  const p = b64u(Buffer.from(JSON.stringify(body))); const mac = b64u(createHmac("sha256", secret()).update(p).digest());
  return { ticket: `${p}.${mac}`, id: body.id, exp: body.exp };
}
export class TicketError extends Error { constructor(public code: "bad_ticket" | "expired" | "mismatch" | "duplicate", m: string) { super(m); } }

const used = new Map<string, number>(); // per-instance single-use memory; the provider requestId is the cross-instance backstop
const sweep = (now: number) => { for (const [k, t] of used) if (t < now) used.delete(k); };

export function verifyTicket(ticket: string, signed: DecodedTx, now = Date.now()): TicketBody {
  const [p, mac] = String(ticket).split("."); if (!p || !mac) throw new TicketError("bad_ticket", "Malformed ticket.");
  const want = createHmac("sha256", secret()).update(p).digest(), got = Buffer.from(mac, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw new TicketError("bad_ticket", "Ticket was not issued by this server.");
  let body: TicketBody; try { body = JSON.parse(Buffer.from(p, "base64url").toString()); } catch { throw new TicketError("bad_ticket", "Malformed ticket."); }
  if (now > body.exp) throw new TicketError("expired", "The quote is stale. Prepare the order again.");
  if (signed.feePayer !== body.owner) throw new TicketError("mismatch", "The signed transaction is not from the wallet that was authorized.");
  if (fingerprint(signed) !== body.fp) throw new TicketError("mismatch", "The signed transaction differs from the operation that was prepared and checked. Nothing was sent.");
  sweep(now); if (used.has(body.id)) throw new TicketError("duplicate", "This operation was already submitted. Check its status instead of sending it again.");
  used.set(body.id, body.exp + 60_000);
  return body;
}
