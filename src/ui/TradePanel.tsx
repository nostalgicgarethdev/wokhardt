import { useMemo, useState } from "react";
import { type Snapshot, type Sym, AMM, CFG, riskOf, marketOpen } from "../engine/client";
import { previewOpen, qtyFor, fromNum } from "../engine/math";
import { fmtPx, fmtUsd, fmtQty } from "./fmt";
import { HAS_FAUCET, QUOTE, FUND_CTA } from "../funding";
import { IS_MAINNET, PAUSED } from "../config";

export interface OpenReq { sym: Sym; isLong: boolean; qty: bigint; deposit: bigint; slippageBps: number; tp?: number; sl?: number; expectExec: bigint }
/** Max leverage is set by the market's initial margin (devnet 20x at 5%, mainnet launch 10x at 10%). */
const MAX_LEV = Math.max(1.1, Math.floor(10000 / Number(CFG.params.imBps ?? 500)));
const PRESETS = [2, 5, 10, 20].filter((p) => p <= MAX_LEV);
/** Early-access sizing on mainnet: a small default order, and size clamped to the matcher's per-fill limit and the market's open-interest room. */
const DEFAULT_AMT = IS_MAINNET ? "5" : "100";
const DEFAULT_LEV = IS_MAINNET ? Math.min(2, MAX_LEV) : Math.min(10, MAX_LEV);
const FILL_CAP = AMM.maxFillQty;

const fmtCap = (v: bigint) => (Number(v) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 });

export function TradePanel({ snap, sym, connected, busy, stage, err, onOpen, onConnect, onFaucet }: {
  snap: Snapshot | null; sym: Sym; connected: boolean; busy: boolean; stage: string;
  err?: string | null;
  onOpen: (r: OpenReq) => void; onConnect: () => void; onFaucet: () => void;
}) {
  const [side, setSide] = useState<"long" | "short">("long");
  const [amt, setAmt] = useState(DEFAULT_AMT);
  const [lev, setLev] = useState(DEFAULT_LEV);
  const [payFrom, setPayFrom] = useState<"wallet" | "account">("wallet");
  const [slip, setSlip] = useState(50);
  const [showRisk, setShowRisk] = useState(false);
  const [tp, setTp] = useState("");
  const [sl, setSl] = useState("");
  const isLong = side === "long";
  const m = snap?.markets[sym];
  const openMkt = marketOpen(m);
  const mark = m?.markPrice ?? 0n;
  const coll = fromNum(Math.max(0, Number(amt) || 0));
  const freeCap = snap?.portfolio ? snap.portfolio.capital : 0n;
  const walletUsdc = snap?.walletUsdc ?? 0n;
  const deposit = payFrom === "wallet" ? coll : 0n;
  const rawQty = mark > 0n ? qtyFor(coll, BigInt(Math.round(lev * 100)), mark) : 0n;
  // never ask for more than one fill can carry or than the market's open-interest cap still has room for
  const oiRoom = m ? (m.maxOi > m.oiLong ? m.maxOi - m.oiLong : 0n) : FILL_CAP;
  const sizeCap = IS_MAINNET ? (oiRoom < FILL_CAP ? oiRoom : FILL_CAP) : rawQty;
  const capped = IS_MAINNET && rawQty > sizeCap;
  const qty = capped ? sizeCap : rawQty;
  const pv = useMemo(() => {
    if (!m) return null;
    const otherIm = snap?.portfolio ? (snap.portfolio.totalIm > snap.portfolio.totalLockedMm ? snap.portfolio.totalIm - snap.portfolio.totalLockedMm : 0n) : 0n;
    return previewOpen({ capital: freeCap + deposit, qty, isLong, mark, risk: riskOf(m), amm: AMM, otherIm });
  }, [m, qty, isLong, freeCap, deposit, snap?.portfolio]);
  const balance = payFrom === "wallet" ? walletUsdc : freeCap;
  let blocker: string | null = null;
  if (connected && coll > balance) blocker = payFrom === "wallet" ? `Not enough ${QUOTE} in wallet` : "Not enough in account";
  else if (IS_MAINNET && m && oiRoom === 0n) blocker = "Open interest is full for now";
  else if (connected && pv && !pv.ok && coll > 0n) blocker = pv.reason ?? null;
  const tpN = Number(tp), slN = Number(sl), markN = Number(mark) / 1e6;
  const tpBad = tp !== "" && (isLong ? tpN <= markN : tpN >= markN);
  const slBad = sl !== "" && (isLong ? slN >= markN || (pv?.liqPrice && slN <= Number(pv.liqPrice) / 1e6) : slN <= markN || (pv?.liqPrice && slN >= Number(pv.liqPrice) / 1e6));
  const levPct = ((lev - 1.1) / (MAX_LEV - 1.1)) * 100;
  const execN = Number(pv?.exec ?? 0n) / 1e6, liqN = pv?.liqPrice ? Number(pv.liqPrice) / 1e6 : 0;
  const headroom = execN > 0 && liqN > 0 ? Math.abs(execN - liqN) / execN : null;
  // the cup: emptier = more room before liquidation; brims and overflows as you crowd the liquidation price
  const cupFill = headroom == null ? 0.12 : Math.max(0.12, Math.min(1, 1 - headroom / 0.55));
  const overflow = headroom != null && headroom < 0.035;
  const pnlAt = (p: number) => (isLong ? 1 : -1) * (p - Number(pv?.exec ?? 0n) / 1e6) * (Number(qty) / 1e6);

  return (
    <section className="panel trade" aria-label="Trade">
      <div className="side-toggle" role="tablist">
        <button role="tab" aria-selected={isLong} className={`long ${isLong ? "on" : ""}`} onClick={() => setSide("long")}>Long</button>
        <button role="tab" aria-selected={!isLong} className={`short ${!isLong ? "on" : ""}`} onClick={() => setSide("short")}>Short</button>
      </div>
      <div className="order-type"><span className="on">Market</span><span className="muted" title="Percolator matches against the liquidity provider instantly; resting limit orders are not wired up here yet.">Limit soon</span></div>

      <label className="field">
        <div className="field-top">
          <span>Pay</span>
          <span className="pay-from">
            <button className={payFrom === "wallet" ? "on" : ""} onClick={() => setPayFrom("wallet")}>Wallet</button>
            <button className={payFrom === "account" ? "on" : ""} onClick={() => setPayFrom("account")}>Account</button>
          </span>
        </div>
        <div className="input-row">
          <input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} aria-label="Collateral amount" />
          <span className="unit">{QUOTE}</span>
        </div>
        <div className="field-bot">
          <span>{connected ? `Available ${fmtUsd(balance)}` : "Connect to see balance"}</span>
          {connected && <button className="link" onClick={() => setAmt((Number(balance) / 1e6).toFixed(2))}>Max</button>}
        </div>
      </label>

      <div className="field">
        <div className="field-top"><span>Leverage</span><span className="lev-val">{lev.toFixed(1)}<i>×</i></span></div>
        <div className="foam-wrap" style={{ ["--p" as any]: `${levPct}%` }}><div className="foam" aria-hidden="true" /><input className="slider" type="range" min={1.1} max={MAX_LEV} step={0.1} value={lev} onChange={(e) => setLev(Number(e.target.value))} style={{ ["--p" as any]: `${levPct}%` }} aria-label="Leverage" /></div>
        <div className="presets">{PRESETS.map((p) => <button key={p} className={lev === p ? "on" : ""} onClick={() => setLev(p)}>{p}x</button>)}</div>
      </div>

      <div className="size-line">
        <span>Size</span>
        <span className="num">{fmtQty(sym, qty)} {sym}<em>{pv ? fmtUsd(pv.notional) : "—"}</em></span>
      </div>
      {IS_MAINNET && m && (
        <p className={`size-note ${capped ? "on" : ""}`}>
          Early access: max {fmtCap(FILL_CAP)} {sym} per trade{oiRoom < FILL_CAP ? ` (${fmtCap(oiRoom)} ${sym} of open interest left)` : ""}.{capped ? " Size capped; the extra margin stays as collateral." : ""}
        </p>
      )}

      <div className={`liq-cup ${overflow ? "over" : ""}`} aria-label="Room before liquidation">
        <svg viewBox="0 0 64 56" aria-hidden="true">
          <defs><clipPath id="cupclip"><path d="M8 8h40l-4 34a8 8 0 0 1-8 7H20a8 8 0 0 1-8-7z" /></clipPath></defs>
          <g clipPath="url(#cupclip)">
            <rect className="cup-coffee" x="0" y={8 + 41 * (1 - cupFill)} width="64" height="56" />
            <rect className="cup-foam" x="0" y={8 + 41 * (1 - cupFill) - 1} width="64" height="4" />
          </g>
          <path className="cup-line" d="M8 8h40l-4 34a8 8 0 0 1-8 7H20a8 8 0 0 1-8-7zM48 15h3a7 7 0 0 1 0 14h-4.5" />
          {overflow && <g className="drips"><path d="M10 8c-2 4-2 9 0 12" /><path d="M46 8c2 5 2 10 0 15" /></g>}
        </svg>
        <div>
          <b>{headroom == null ? "Room before liquidation" : overflow ? "At the edge" : headroom > 0.25 ? "Plenty of room" : "Getting tight"}</b>
          <span className="num">{headroom == null ? "Set an amount to see it" : `${(headroom * 100).toFixed(1)}% move to liquidation`}</span>
        </div>
      </div>

      <button className={`disclose ${showRisk ? "open" : ""}`} onClick={() => setShowRisk((x) => !x)}>
        <span>Take profit / Stop loss</span><span className="chev" aria-hidden="true" />
      </button>
      {showRisk && (
        <div className="tpsl">
          <label className={tpBad ? "bad" : ""}><span>Take profit</span><input inputMode="decimal" placeholder="Price" value={tp} onChange={(e) => setTp(e.target.value.replace(/[^0-9.]/g, ""))} />{tp && !tpBad && <em className="pos">{fmtUsd(pnlAt(tpN))}</em>}</label>
          <label className={slBad ? "bad" : ""}><span>Stop loss</span><input inputMode="decimal" placeholder="Price" value={sl} onChange={(e) => setSl(e.target.value.replace(/[^0-9.]/g, ""))} />{sl && !slBad && <em className="neg">{fmtUsd(pnlAt(slN))}</em>}</label>
          <p className="fine">Held in this browser and sent as a market close when the on-chain mark crosses your price. Percolator has no on-chain trigger orders, so these only fire while this tab is open.</p>
        </div>
      )}

      <dl className="readout">
        <div><dt>Entry price</dt><dd className="num">{pv ? fmtPx(sym, pv.exec) : "—"}</dd></div>
        <div><dt>Liquidation price</dt><dd className="num liq">{pv?.liqPrice ? fmtPx(sym, pv.liqPrice) : "—"}</dd></div>
        <div><dt>Trading fee</dt><dd className="num">{pv ? fmtUsd(pv.fee) : "—"} <small>{m ? `${Number(m.tradeFeeBps) / 100}%` : ""}</small></dd></div>
        <div><dt>Spread</dt><dd className="num">{pv ? fmtUsd(pv.spread) : "—"} <small>{pv ? `${Number(pv.effBps) / 100}%` : ""}</small></dd></div>
        <div><dt>Funding</dt><dd>On-chain <small>built into the Lean market</small></dd></div>
        <div><dt>Slippage limit</dt><dd><span className="slip">{[25, 50, 100].map((b) => <button key={b} className={slip === b ? "on" : ""} onClick={() => setSlip(b)}>{b / 100}%</button>)}</span></dd></div>
      </dl>

      {!snap && !err ? (
        <button className="cta neutral" disabled>Reading the market…</button>
      ) : err && !snap ? (
        <button className="cta neutral" disabled>Couldn't read the market</button>
      ) : !openMkt ? (
        <button className="cta neutral" disabled>Market opening soon</button>
      ) : PAUSED ? (
        <button className="cta neutral" disabled>Trading paused</button>
      ) : !connected ? (
        <button className="cta neutral" onClick={onConnect}>Start trading</button>
      ) : walletUsdc === 0n && freeCap === 0n ? (
        <button className="cta neutral" onClick={onFaucet} disabled={busy}>{busy ? stage : FUND_CTA}</button>
      ) : (
        <button className={`cta ${isLong ? "long" : "short"}`} disabled={busy || !!blocker || tpBad || !!slBad || !pv?.ok}
          onClick={() => pv && onOpen({ sym, isLong, qty, deposit, slippageBps: slip, tp: tp && !tpBad ? tpN : undefined, sl: sl && !slBad ? slN : undefined, expectExec: pv.exec })}>
          {busy ? stage : blocker ?? `${isLong ? "Long" : "Short"} ${sym}`}
        </button>
      )}
      <p className="fine center">{err && !snap ? "The desk could not read Toly's live markets just now. Try again in a moment." : HAS_FAUCET ? "Devnet. Test dUSDC has no value. " : "Real funds, unaudited software. "}{m ? `Max ${Math.floor(10000 / Number(m.imBps))}x, set by this market's margin rules (${Number(m.imBps) / 100}% initial, ${Number(m.mmBps) / 100}% maintenance).` : ""}</p>
    </section>
  );
}
