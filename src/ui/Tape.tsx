import { useEffect, useState } from "react";
import { SYMBOLS, type Snapshot } from "../engine/client";
import { useFeed, ago, solscanTx } from "./chainData";
import { fmtUsd } from "./fmt";

const usd = (v: string | null | undefined) => (v == null ? "—" : fmtUsd(Number(v) / 1e6, 0));
const px = (v: string | null) => (v == null ? "—" : (Number(v) / 1e6).toFixed(2));
const qtyS = (v: string) => (Number(v) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 3 });

/** Slim strip of on-chain numbers. Every figure comes from the market account or decoded trade events; unknown stays a dash. */
export function Tape({ snap, variant = "desk" }: { snap: Snapshot | null; variant?: "desk" | "home" }) {
  const { feed } = useFeed();
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 15_000); return () => clearInterval(id); }, []);
  let oiL: number | null = null, oiS: number | null = null;
  if (snap) {
    oiL = 0; oiS = 0;
    for (const s of SYMBOLS) {
      const m = snap.markets[s]; if (!m) continue;
      const markN = Number(m.markPrice) / 1e6;
      oiL += Number(m.oiLong) / 1e6 * markN;
      oiS += Number(m.oiShort) / 1e6 * markN;
    }
  }
  const recent = feed?.recent ?? [];
  return (
    <div className={`tape tape-${variant}`} aria-label="On-chain market stats">
      <dl className="tape-stats">
        <div><dt>Open interest</dt><dd className="num">{oiL == null ? "—" : fmtUsd(oiL, 0)} <em>long</em> · {oiS == null ? "—" : fmtUsd(oiS, 0)} <em>short</em></dd></div>
        <div><dt>24h volume</dt><dd className="num">{usd(feed?.volume24h)}</dd></div>
        <div><dt>24h trades</dt><dd className="num">{feed?.trades24h ?? "—"}</dd></div>
        <div className="hide-sm"><dt>All-time trades</dt><dd className="num">{feed?.tradesAll ?? "—"}</dd></div>
      </dl>
      <div className="tape-ticker" aria-label="Recent trades">
        <span className="tape-label">Recent</span>
        {recent.length === 0 ? <span className="tape-empty">{feed ? "No trades yet. The first one is yours." : "—"}</span> : (
          <ul>
            {recent.map((t) => (
              <li key={t.sig + t.mode}>
                <a href={solscanTx(t.sig)} target="_blank" rel="noreferrer" title="View on Solscan">
                  <b className={t.isLong == null ? "" : (t.isLong === (t.mode === 0)) ? "pos" : "neg"}>{t.mode === 0 ? (t.isLong ? "Long" : "Short") : `Close ${t.isLong ? "long" : "short"}`}</b>
                  <span className="num">{qtyS(t.qty)} {t.sym ?? ""}</span>
                  <span className="num">@ {px(t.exec)}</span>
                  <span className="muted">{ago(t.time)}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
