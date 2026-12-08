/** Shared parsing of the ledger signatures a client sends so the server can re-derive reconciliation itself. */
const SIG = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
const list = (a: unknown) => (Array.isArray(a) ? a.filter((s): s is string => typeof s === "string" && SIG.test(s)).slice(0, 20) : []);
export const bindingFrom = (b: any) => ({ convSigs: list(b?.convSigs), depSigs: list(b?.depSigs), knownLinked: list(b?.knownLinked) });
