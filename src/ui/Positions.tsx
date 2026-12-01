import { explorerQs } from "../cluster";
import { useState } from "react";
import { type Snapshot, type Sym, legQty, pendingPnl, symOf, riskOf } from "../engine/client";
import { liqPrice } from "../engine/math";
import { fmtPx, fmtUsd, fmtQty, short } from "./fmt";
import { readBook, type Activity } from "./store";
import { explorer } from "./wallet";
import { QUOTE } from "../funding";
import { PAUSED } from "../config";
import { type History, type HistRow, solscanTx, ago } from "./chainData";
import type { ShareData } from "./Share";

/** Small amounts keep 4 decimals so a $0.004 fee never reads as $0.00. */
const usdS = (n: number) => (n !== 0 && Math.abs(n) < 1 ? `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(4)}` : fmtUsd(n));

export interface PosRow { sym: Sym; isLong: boolean; qty: bigint; mark: bigint; entry: bigint | null; pnl: number | null; pnlPct: number | null; marginBasis: "deposit" | "initial" | null; liq: bigint | null; notional: number; margin: bigint; tp?: number; sl?: number }

export function positionsOf(snap: Snapshot | null, owner: string | null, hist?: History | null): PosRow[] {
  if (!snap?.portfolio || !owner) return [];
  const book = readBook(owner);
  const p = snap.portfolio;
  return p.legs.filter((l) => l.side !== 0).map((l) => {
    const sym = symOf(l.market)!; const m = snap.markets[sym];
    const isLong = l.side === 1; const qty = legQty(m, l.rawBasis, l.side);
    const rec = book[`${sym}:${isLong ? "long" : "short"}`];
    // entry from the wallet's on-chain fills (average of opens), falling back to what this browser recorded
    const ch = hist && hist.owner === owner ? hist.open.find((o) => o.sym === sym && o.isLong === isLong && BigInt(o.qty) === qty) : undefined;
    const entry = ch ? BigInt(ch.entry) : rec && BigInt(rec.qty) === qty ? BigInt(rec.entry) : null;
    const fees = ch ? Number(ch.fees) / 1e6 : 0;
    const pnl = entry ? (isLong ? 1 : -1) * (Number(m.markPrice - entry) / 1e6) * (Number(qty) / 1e6) - fees : null;
    const depM = ch?.margin ? Number(ch.margin) / 1e6 : null;
    const basis = depM && depM > 0 ? depM : Number(l.cachedIm) / 1e6;
    const pnlPct = pnl != null && basis > 0 ? (pnl / basis) * 100 : null;
    const eq = p.capital + l.lockedMm + l.posPnl + pendingPnl(m, l);
    return { sym, isLong, qty, mark: m.markPrice, entry, pnl, pnlPct, marginBasis: pnl == null ? null : depM ? "deposit" : "initial", liq: liqPrice({ eq, qty, mark: m.markPrice, isLong, risk: riskOf(m) }), notional: Number(qty) * Number(m.markPrice) / 1e12, margin: l.cachedIm, tp: rec?.tp ? Number(rec.tp) : undefined, sl: rec?.sl ? Number(rec.sl) : undefined };
  });
}

export function shareOf(r: HistRow, owner: string | null): ShareData | null {
  if (r.kind !== "trade" || r.mode !== 1 || r.isLong == null || !r.sym) return null;
  const pnl = r.pnl != null ? Number(r.pnl) / 1e6 : null;
  return { sym: r.sym, isLong: r.isLong, lev: r.lev, pnlUsd: pnl, pnlPct: pnl != null && r.margin && Number(r.margin) > 0 ? (pnl / (Number(r.margin) / 1e6)) * 100 : null,
    entry: r.entry ? Number(r.entry) / 1e6 : null, exit: r.exec ? Number(r.exec) / 1e6 : null, time: r.time, sig: r.sig, owner };
}

export function BottomTabs({ snap, owner, rows, activity, hist, histErr, busy, onClose, onAdd, onWithdraw, onDeposit, onEditRisk, onPick, onShare }: {
  snap: Snapshot | null; owner: string | null; rows: PosRow[]; activity: Activity[]; hist: History | null; histErr: boolean; busy: boolean; onShare: (d: ShareData) => void;
  onClose: (r: PosRow) => void; onAdd: () => void; onWithdraw: () => void; onDeposit: () => void; onEditRisk: (r: PosRow) => void; onPick: (s: Sym) => void;
}) {
  const [tab, setTab] = useState<"pos" | "hist" | "acct" | "act">("pos");
  const p = snap?.portfolio;
  const equity = p ? p.capital + p.totalLockedMm + p.legs.reduce((s, l) => s + l.posPnl + pendingPnl(snap!.markets[symOf(l.market)!], l), 0n) : 0n;
  return (
    <section className="panel bottom">
      <div className="tabs" role="tablist">
        <button className={tab === "pos" ? "on" : ""} onClick={() => setTab("pos")}>Positions{rows.length ? <span className="count">{rows.length}</span> : null}</button>
        <button className={tab === "hist" ? "on" : ""} onClick={() => setTab("hist")} data-testid="tab-history">History</button>
        <button className={tab === "acct" ? "on" : ""} onClick={() => setTab("acct")}>Account</button>
        <button className={tab === "act" ? "on" : ""} onClick={() => setTab("act")}>Activity</button>
      </div>
      {tab === "pos" && (rows.length === 0 ? <div className="empty">{owner ? <>No open positions.<small>Open a position and it shows up here, live.</small></> : <>No positions yet.<small>Connect a wallet to see your positions.</small></>}</div> : (
        <div className="table-wrap">
          <table className="pos-table">
            <thead><tr><th>Market</th><th>Size</th><th>Entry</th><th>Mark</th><th>Liq. price</th><th>Unrealized PnL</th><th>TP / SL</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.sym + r.isLong} data-testid={`pos-${r.sym}-${r.isLong ? "long" : "short"}`}>
                  <td data-l="Market"><button className="mkt-cell" onClick={() => onPick(r.sym)}><b>{r.sym}</b><span className={`pill ${r.isLong ? "long" : "short"}`}>{r.isLong ? "Long" : "Short"}</span></button></td>
                  <td data-l="Size" className="num">{fmtQty(r.sym, r.qty)} <small>{fmtUsd(r.notional)}</small></td>
                  <td data-l="Entry" className="num">{r.entry ? fmtPx(r.sym, r.entry) : <span className="muted" title="Entry could not be read from this wallet's fills yet.">—</span>}</td>
                  <td data-l="Mark" className="num">{fmtPx(r.sym, r.mark)}</td>
                  <td data-l="Liq. price" className="num liq">{r.liq ? fmtPx(r.sym, r.liq) : "—"}</td>
                  <td data-l="Unrealized PnL" className={`num ${r.pnl == null ? "" : r.pnl >= 0 ? "pos" : "neg"}`} title={r.marginBasis === "deposit" ? "Mark vs entry, after the opening fee. % is on the margin you deposited with this position." : "Mark vs entry, after the opening fee. % is on initial margin."}>{r.pnl == null ? "—" : <>{usdS(r.pnl)} <small>{r.pnlPct == null ? "" : `${r.pnlPct >= 0 ? "+" : ""}${r.pnlPct.toFixed(2)}%`}</small></>}</td>
                  <td data-l="TP / SL" className="num"><button className="link" onClick={() => onEditRisk(r)}>{r.tp || r.sl ? `${r.tp ? fmtPx(r.sym, r.tp) : "—"} / ${r.sl ? fmtPx(r.sym, r.sl) : "—"}` : "Add"}</button></td>
                  <td className="actions"><button className="ghost" onClick={onAdd} disabled={busy}>Add collateral</button><button className="ghost strong" onClick={() => onClose(r)} disabled={busy} data-testid={`close-${r.sym}`}>Close</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="fine">Liquidation price uses Percolator's own rule for this leg: liquidatable once free collateral plus this leg's locked margin and PnL falls below 3% of size at the mark.</p>
        </div>
      ))}
      {tab === "hist" && (!owner ? <div className="empty">No history to pour.<small>Connect a wallet to see its opens and closes, read straight from Solana.</small></div>
        : !hist ? <div className="empty">{histErr ? <>Couldn't read history just now.<small>It retries on its own every few seconds.</small></> : <>Reading the chain…<small>Fills are decoded from Percolator's on-chain events.</small></>}</div>
        : hist.rows.length === 0 ? <div className="empty">No trades yet.<small>Your opens and closes will be listed here, each linked to Solscan.</small></div> : (
        <div className="table-wrap">
          <table className="pos-table hist-table">
            <thead><tr><th>Time</th><th>Action</th><th>Size</th><th>Price</th><th>Realized PnL</th><th>Tx</th><th /></tr></thead>
            <tbody>
              {hist.rows.map((h) => {
                const sd = shareOf(h, owner); const pnl = h.pnl != null ? Number(h.pnl) / 1e6 : null;
                const pct = sd?.pnlPct;
                return (
                  <tr key={h.sig + h.mode + h.kind} data-testid="hist-row">
                    <td data-l="Time" className="num" title={h.time ? new Date(h.time * 1000).toLocaleString() : ""}>{h.time ? new Date(h.time * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"} <small>{ago(h.time)}</small></td>
                    <td data-l="Action">{h.kind === "liquidation" ? <span className="pill short">Liquidated</span> : <><span className={`pill ${h.isLong ? "long" : "short"}`}>{h.isLong ? "Long" : "Short"}</span> <span className="muted">{h.mode === 0 ? "Open" : "Close"}</span></>}</td>
                    <td data-l="Size" className="num">{(Number(h.qty) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 3 })} {h.sym ?? ""}</td>
                    <td data-l="Price" className="num">{h.exec ? (Number(h.exec) / 1e6).toFixed(3) : "—"}</td>
                    <td data-l="Realized PnL" className={`num ${pnl == null ? "" : pnl >= 0 ? "pos" : "neg"}`}>{pnl == null ? (h.mode === 0 && h.kind === "trade" ? <span className="muted">Fee {h.fee ? usdS(Number(h.fee) / 1e6) : "—"}</span> : "—") : <>{usdS(pnl)} <small>{pct == null ? "" : `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`}</small></>}</td>
                    <td data-l="Tx"><a className="tx-link" href={solscanTx(h.sig)} target="_blank" rel="noreferrer">Solscan</a></td>
                    <td className="actions">{sd && <button className="ghost" onClick={() => onShare(sd)} data-testid="share-btn">Share</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="fine">Read from Percolator's on-chain trade events for this wallet's portfolio. Realized PnL is exit minus average entry, less the opening fee; % is on the margin deposited with the position.{hist.complete ? "" : " Older history beyond the last 3,000 transactions is not shown."}</p>
        </div>
      ))}
      {tab === "acct" && (
        <div className="acct">
          <div className="acct-grid">
            <div><span>In your wallet</span><b className="num">{owner ? fmtUsd(snap?.walletUsdc ?? 0n) : "—"}</b><small>{QUOTE} not yet deposited</small></div>
            <div><span>In your account</span><b className="num">{p ? fmtUsd(p.capital) : owner ? "$0.00" : "—"}</b><small>Free collateral</small></div>
            <div><span>Equity</span><b className="num">{p ? fmtUsd(equity) : "—"}</b><small>Collateral, locked margin and PnL</small></div>
            <div><span>Margin in use</span><b className="num">{p ? fmtUsd(p.totalIm) : "—"}</b><small>Initial margin across positions</small></div>
          </div>
          <div className="acct-actions"><button className="ghost strong" onClick={onDeposit} disabled={!owner || busy || PAUSED} title={PAUSED ? "Trading is paused" : undefined}>Deposit</button><button className="ghost" onClick={onWithdraw} disabled={!p || busy}>Withdraw</button></div>
          {snap?.portfolioAddr && <p className="fine">Percolator portfolio <a className="mono" href={`https://explorer.solana.com/address/${snap.portfolioAddr.toBase58()}${explorerQs}`} target="_blank" rel="noreferrer">{short(snap.portfolioAddr.toBase58())}</a>, cross-margined across every market.</p>}
        </div>
      )}
      {tab === "act" && (activity.length === 0 ? <div className="empty">Nothing yet.<small>Transactions sent from this browser are listed here.</small></div> : (
        <ul className="activity">{activity.map((a) => <li key={a.sig}><span>{a.label}</span><span className="muted">{new Date(a.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span><a className="mono" href={explorer(a.sig)} target="_blank" rel="noreferrer">{short(a.sig)}</a></li>)}</ul>
      ))}
    </section>
  );
}
