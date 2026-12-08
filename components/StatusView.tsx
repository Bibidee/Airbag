"use client";
import { useEffect, useState } from "react";
import { Card, Row, Tag } from "./WickliftParts";
const Ok = ({ v }: { v: boolean }) => v ? <Tag kind="live">OK</Tag> : <Tag kind="warn">Unavailable</Tag>;
export default function StatusView() {
  const [s, setS] = useState<any>(null); const [e, setE] = useState<string | null>(null);
  useEffect(() => { fetch("/api/status").then((r) => r.json()).then(setS).catch((x) => setE(String(x))); }, []);
  if (e) return <p role="alert" className="text-danger">{e}</p>;
  if (!s) return <p className="text-ink-3" aria-busy="true">Probing integrations…</p>;
  const d = s.dflow;
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <Card title="Live integration probes" aside={<span className="num text-[11px] text-ink-3">{new Date(s.checkedAt).toISOString().slice(11, 19)}Z</span>}>
        <dl>
          <Row k="Helius RPC" v={<Ok v={s.helius.ok} />} hint={s.helius.detail} />
          <Row k="Phoenix API + Rise SDK" v={<Ok v={s.phoenix.ok} />} hint={s.phoenix.detail} />
          <Row k="Kalshi order books" v={<Ok v={s.kalshi.ok} />} hint={s.kalshi.detail} />
          <Row k="DFlow Trade API (dev)" v={<Ok v={d.tradeApi.ok} />} hint={d.tradeApi.detail} />
          <Row k="DFlow USDC→SOL quote" v={<Ok v={d.quote.ok} />} hint={d.quote.detail} />
          <Row k="DFlow Metadata API (dev)" v={<Ok v={d.metadataApi.ok} />} hint={d.metadataApi.detail} />
          <Row k="Live buy/sell of outcome tokens" v={<Ok v={d.liveTradingEnabled} />} hint={d.reason ?? undefined} />
        </dl>
      </Card>
      <Card title="What is verified, and how">
        <ul className="space-y-3 text-sm text-ink-2">
          <li><b className="text-ink">Real, tested:</b> Phoenix trader state parsing against a mainnet snapshot; the 3-instruction deposit built by the Rise SDK and decoded locally; Kalshi books and 2026 history; the replay.</li>
          <li><b className="text-ink">Fixture-based, labeled:</b> the signing workflow is exercised in browser tests with a mock wallet and canned API answers; DFlow schemas are tested against fixtures. The Demo is entirely simulated. Genuine Phoenix/Ember program execution with test funds (LiteSVM localnet) is in docs/evidence/litesvm-run.json.</li>
          <li><b className="text-ink">Not done:</b> no real-money transaction has been made. The Jupiter round trip needs the owner’s wallet and funds (docs/mainnet-roundtrip.md); Kalshi via DFlow stays disabled while its metadata host is unreachable.</li>
          <li><b className="text-ink">Rate policy:</b> Jupiter keyless 0.5 requests per second (through a shared limiter), DFlow about one per second, 5-minute discovery cache, 10-minute metadata cache, Retry-After honored, stale data flagged. <span className="num text-xs">limiter: {JSON.stringify(s.kalshi.limiter)}</span></li>
        </ul>
        <div className="mt-4 flex flex-wrap gap-3 text-sm underline underline-offset-4"><a href="/replay.json">replay.json</a><a href="https://github.com/Bibidee/Wicklift">Source (MIT)</a><a href="https://github.com/Bibidee/Airbag/blob/main/docs/security.md">Security notes</a></div>
      </Card>
    </div>
  );
}
