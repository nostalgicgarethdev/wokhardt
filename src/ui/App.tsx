import { useEffect, useMemo, useRef, useState } from "react";
import { type Sym, SYMBOLS, CFG, buildOpen, buildClose, buildDeposit, buildWithdraw, realizeIxs, snapshot, legQty } from "../engine/client";
import { fromNum } from "../engine/math";
import { Chart } from "./Chart";
import { MarketPicker } from "./MarketPicker";
import { TradePanel, type OpenReq } from "./TradePanel";
import { BottomTabs, shareOf, positionsOf, type PosRow } from "./Positions";
import { useLive, crankNow, recordFill, clearFill, readBook, writeBook, readActivity, pushActivity } from "./store";
import { conn, sendIxs, loadOneClick, createOneClick, connectPhantom, forgetOneClick, phantomProvider, explorer, explorerAddr, type Signer } from "./wallet";
import { fmtPx, fmtUsd, short } from "./fmt";
import { DevStrip, CAStrip, Nav, Footer, usePath } from "./Chrome";
import { Proofs } from "./Proofs";
import { Home, EnterDesk } from "./Home";
import { useHistory } from "./chainData";
import { ShareSheet, type ShareData } from "./Share";
import { Tape } from "./Tape";
import { PAUSED } from "../config";
import { HAS_FAUCET, QUOTE, FUND_TITLE, FUND_COPY, MIN_SOL, requestTestFunds } from "../funding";

type Toast = { id: number; kind: "ok" | "err" | "info"; title: string; body?: string; sig?: string; pour?: "long" | "short"; action?: { label: string; run: () => void } };
type Modal = null | { kind: "deposit" | "withdraw" | "add" | "fund" } | { kind: "risk"; row: PosRow } | { kind: "connect" };

function TradeDesk() {
  const [signer, setSigner] = useState<Signer | null>(() => loadOneClick());
  const [sym, setSym] = useState<Sym>(() => (SYMBOLS.includes((location.hash.slice(1).toUpperCase() as Sym)) ? (location.hash.slice(1).toUpperCase() as Sym) : "BTC"));
  const [picker, setPicker] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [stats, setStats] = useState<Record<string, any>>({});
  const [, force] = useState(0);
  const owner = signer?.publicKey ?? null;
  const { snap, feed, err, refresh, setFeed } = useLive(owner);
  const ownerStr = owner?.toBase58() ?? null;
  const { hist, err: histErr, reload: reloadHist } = useHistory(ownerStr);
  const [share, setShare] = useState<ShareData | null>(null);
  const rows = useMemo(() => positionsOf(snap, ownerStr, hist), [snap, ownerStr, hist]);
  const activity = ownerStr ? readActivity(ownerStr) : [];
  const m = snap?.markets[sym];
  const f = feed?.markets?.[sym];
  const myRow = rows.find((r) => r.sym === sym);

  useEffect(() => { history.replaceState(null, "", `/trade#${sym.toLowerCase()}`); }, [sym]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPicker(true); } };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, []);

  const toast = (t: Omit<Toast, "id">) => { const id = Date.now() + Math.random(); setToasts((l) => [...l.slice(-2), { ...t, id }]); setTimeout(() => setToasts((l) => l.filter((x) => x.id !== id)), t.kind === "err" ? 9000 : t.action ? 15000 : 6500); };
  /** After a close lands, wait for the fill to show up in on-chain history, then offer the share card for it. */
  async function offerShare(sig: string, label: string) {
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, i === 0 ? 1500 : 2500));
      const h = await reloadHist(); const row = h?.rows.find((x) => x.sig === sig && x.mode === 1);
      const sd = row ? shareOf(row, ownerStr) : null;
      if (sd) { toast({ kind: "info", title: `${label} is in the books`, body: sd.pnlUsd != null ? `Realized ${fmtUsd(sd.pnlUsd)}${sd.pnlPct != null ? ` (${sd.pnlPct >= 0 ? "+" : ""}${sd.pnlPct.toFixed(2)}%)` : ""} after fees.` : undefined, sig, action: { label: "Share", run: () => setShare(sd) } }); return; }
    }
  }

  async function run(label: string, fn: () => Promise<string | null>) {
    if (!signer) { setModal({ kind: "connect" }); return null; }
    setBusy(true);
    try {
      const sig = await fn();
      if (sig && ownerStr) pushActivity(ownerStr, { sig, label, at: Date.now(), ok: true });
      await refresh();
      return sig;
    } catch (e: any) {
      toast({ kind: "err", title: `${label} failed`, body: String(e?.message ?? e).slice(0, 160) });
      return null;
    } finally { setBusy(false); setStage(""); }
  }

  async function fresh() {
    setStage("Updating price");
    const fd = await crankNow(); if (fd) setFeed(fd);
    const s = await snapshot(conn, owner);
    return s;
  }

  const onOpen = (r: OpenReq) => PAUSED ? Promise.resolve(null) : run(`${r.isLong ? "Long" : "Short"} ${r.sym}`, async () => {
    const s = await fresh();
    const mark = s.markets[r.sym].markPrice;
    const lim = r.isLong ? mark + (mark * BigInt(r.slippageBps)) / 10_000n + 1n : mark - (mark * BigInt(r.slippageBps)) / 10_000n;
    const ixs = [...realizeIxs(s), ...await buildOpen(conn, s, owner!, { sym: r.sym, isLong: r.isLong, qty: r.qty, limitPrice: lim, deposit: r.deposit })];
    const sig = await sendIxs(signer!, ixs, setStage);
    // the PropAMM quote for this fill is mark ± half-spread at the fill's mark
    const after = await snapshot(conn, owner);
    const fillMark = after.markets[r.sym].markPrice;
    const exec = r.isLong ? fillMark + (fillMark * BigInt(CFG.matcherParams.halfSpreadBps)) / 10_000n : fillMark - (fillMark * BigInt(CFG.matcherParams.halfSpreadBps)) / 10_000n;
    recordFill(ownerStr!, r.sym, r.isLong ? "long" : "short", r.qty, exec);
    if (r.tp || r.sl) { const b = readBook(ownerStr!); const k = `${r.sym}:${r.isLong ? "long" : "short"}`; b[k] = { ...b[k], tp: r.tp?.toString(), sl: r.sl?.toString() }; writeBook(ownerStr!, b); }
    toast({ kind: "ok", title: `${r.isLong ? "Long" : "Short"} ${r.sym} opened`, body: `Filled at ${fmtPx(r.sym, exec)}`, sig, pour: r.isLong ? "long" : "short" });
    return sig;
  });

  const onClose = (row: PosRow, reason = "Close") => run(`${reason} ${row.sym} ${row.isLong ? "long" : "short"}`, async () => {
    const s = await fresh();
    const mark = s.markets[row.sym].markPrice;
    const lim = row.isLong ? mark - mark / 100n : mark + mark / 100n;
    const leg = s.portfolio?.legs.find((l) => l.side === (row.isLong ? 1 : 2) && l.market.toBase58() === (CFG.markets as any)[row.sym].address);
    if (!leg) throw new Error("Position already closed");
    const qty = legQty(s.markets[row.sym], leg.rawBasis, leg.side);
    const ixs = [...realizeIxs(s), ...await buildClose(conn, s, owner!, { sym: row.sym, isLong: row.isLong, qty, limitPrice: lim })];
    const sig = await sendIxs(signer!, ixs, setStage);
    clearFill(ownerStr!, row.sym, row.isLong ? "long" : "short");
    offerShare(sig, `${row.sym} ${row.isLong ? "long" : "short"}`);
    toast({ kind: "ok", title: `${row.sym} ${row.isLong ? "long" : "short"} closed`, sig });
    return sig;
  });

  // devnet: keeper faucet. mainnet: no faucet; show the account address to fund with real USDC + a little SOL.
  const onFaucet = () => {
    if (!HAS_FAUCET) { if (!signer) setModal({ kind: "connect" }); else setModal({ kind: "fund" }); return Promise.resolve(null); }
    return run("Faucet", async () => {
      setStage("Sending test funds");
      const j = await requestTestFunds(owner!.toBase58());
      toast({ kind: "ok", title: j.sig ? "Test funds sent" : "Already funded", body: j.sig ? `${Number(j.gaveUsdc) / 1e6 ? (Number(j.gaveUsdc) / 1e6).toLocaleString() + " dUSDC" : ""}${j.gaveSol ? ` and ${j.gaveSol} devnet SOL` : ""}` : "You have enough test funds.", sig: j.sig ?? undefined });
      return j.sig ?? null;
    });
  };

  // TP/SL watcher (browser-held)
  const firing = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!ownerStr || busy) return;
    for (const r of rows) {
      const markN = Number(r.mark) / 1e6; const key = `${r.sym}:${r.isLong}`;
      const hitTp = r.tp && (r.isLong ? markN >= r.tp : markN <= r.tp);
      const hitSl = r.sl && (r.isLong ? markN <= r.sl : markN >= r.sl);
      if ((hitTp || hitSl) && !firing.current.has(key)) { firing.current.add(key); onClose(r, hitTp ? "Take profit" : "Stop loss").finally(() => firing.current.delete(key)); break; }
    }
  }, [rows, busy]);

  const startOneClick = async () => {
    const s = createOneClick(); setSigner(s);
    if (!HAS_FAUCET) { setModal({ kind: "fund" }); toast({ kind: "info", title: "One-click key created", body: "Stored in this browser. Add USDC and a little SOL to start." }); return; }
    setModal(null);
    toast({ kind: "info", title: "One-click key created", body: "Stored in this browser. Sending test funds." });
    setTimeout(async () => {
      setBusy(true); setStage("Sending test funds");
      try { const j = await requestTestFunds(s.publicKey.toBase58()); toast({ kind: "ok", title: "Ready to trade", body: "10,000 test dUSDC and 0.02 devnet SOL landed.", sig: j.sig ?? undefined }); }
      catch (e: any) { toast({ kind: "err", title: "Faucet failed", body: String(e?.message ?? e) }); }
      finally { setBusy(false); setStage(""); refresh(); }
    }, 50);
  };
  const usePhantom = async () => { try { const s = await connectPhantom(); setSigner(s); setModal(null); } catch (e: any) { toast({ kind: "err", title: "Phantom", body: String(e?.message ?? e) }); } };

  const markN = m ? Number(m.markPrice) / 1e6 : null;
  const st = stats[sym];
  const chg = st && markN ? (markN / Number(st.open) - 1) * 100 : null;
  const oiL = m ? Number(m.oiLong) / 1e6 * (markN ?? 0) : 0;
  const oiS = m ? Number(m.oiShort) / 1e6 * (markN ?? 0) : 0;
  const slotsOld = snap && m ? snap.slot - Number(m.lastOracleSlot) : null;

  const accountBtn = signer ? (
    <button className="acct-btn" onClick={() => setModal({ kind: "connect" })} data-testid="acct-btn">
      <span className={`dot ${signer.kind}`} />{signer.kind === "oneclick" ? "One-click" : "Phantom"} <span className="mono">{short(signer.publicKey.toBase58())}</span>
    </button>
  ) : <button className="btn" onClick={() => setModal({ kind: "connect" })} data-testid="connect-btn">Connect</button>;

  return (
    <>
      <Nav right={accountBtn} />
      <div className="desk">
      <div className="wrap">
      <div className="desk-bar">
        <button className="mkt-btn" onClick={() => setPicker(true)} data-testid="market-btn">
          <span className={`coin coin-${sym.toLowerCase()}`}>{sym[0]}</span><b>{sym}-PERP</b><span className="chev" aria-hidden="true" /><kbd className="hide-sm">⌘K</kbd>
        </button>
        <div className="stats">
          <div className="stat big"><span className="num" data-testid="mark">{m ? fmtPx(sym, m.markPrice) : snap || err ? "—" : "…"}</span><small className={chg == null ? "" : chg >= 0 ? "pos" : "neg"}>{chg == null ? "" : `${chg >= 0 ? "+" : ""}${chg.toFixed(2)}% 24h`}</small></div>
          <div className="stat hide-sm"><small>Oracle</small><span>{f?.source === "pyth" ? `Pyth ${sym}/USD` : f?.source === "coinbase" ? "Coinbase spot" : "On-chain mark"}{slotsOld != null && <em className="num"> {Math.max(0, Math.round(slotsOld * 0.4))}s ago</em>}</span></div>
          <div className="stat hide-md"><small>Open interest</small><span className="num">{m ? <>{fmtUsd(oiL, 0)} <em>long</em> / {fmtUsd(oiS, 0)} <em>short</em></> : "—"}</span></div>
          <div className="stat hide-md"><small>Fee</small><span className="num">{m ? `${Number(m.tradeFeeBps) / 100}%` : "—"}</span></div>
        </div>
      </div>

      <Tape snap={snap} />

      <main className="grid">
        <section className="panel chart-panel">
          <Chart sym={sym} mark={markN} entry={myRow?.entry ? Number(myRow.entry) / 1e6 : null} liq={myRow?.liq ? Number(myRow.liq) / 1e6 : null} onStats={(s) => setStats((x) => ({ ...x, [sym]: s }))} />
        </section>
        <TradePanel snap={snap} sym={sym} connected={!!signer} busy={busy} stage={stage} err={err} onOpen={onOpen} onConnect={() => setModal({ kind: "connect" })} onFaucet={onFaucet} />
        <BottomTabs snap={snap} owner={ownerStr} rows={rows} activity={activity} hist={hist} histErr={histErr} onShare={setShare} busy={busy} onClose={(r) => onClose(r)} onAdd={() => setModal({ kind: "add" })}
          onWithdraw={() => setModal({ kind: "withdraw" })} onDeposit={() => setModal({ kind: "deposit" })} onEditRisk={(row) => setModal({ kind: "risk", row })} onPick={setSym} />
      </main>

      </div>
      </div>

      <MarketPicker open={picker} onClose={() => setPicker(false)} onPick={setSym} snap={snap} feed={feed} />
      {modal?.kind === "connect" && (
        <Sheet title={signer ? "Account" : "Start trading"} onClose={() => setModal(null)}>
          {signer ? (
            <div className="sheet-body">
              <p>Signed in with a <b>{signer.kind === "oneclick" ? (HAS_FAUCET ? "one-click devnet key" : "one-click key") : "Phantom wallet"}</b>.</p>
              <p className="mono addr">{signer.publicKey.toBase58()}</p>
              <p className="fine">{HAS_FAUCET ? "Devnet SOL" : "SOL"} for fees: {snap ? snap.walletSol.toFixed(4) : "—"}</p>
              <div className="sheet-actions">
                <button className="ghost strong" onClick={() => { setModal(null); onFaucet(); }} disabled={busy}>{FUND_TITLE}</button>
                <button className="ghost" onClick={() => { if (signer.kind === "oneclick") forgetOneClick(); else phantomProvider()?.disconnect?.(); setSigner(null); setModal(null); }}>Sign out</button>
              </div>
            </div>
          ) : (
            <div className="sheet-body">
              <button className="choice" onClick={startOneClick} data-testid="oneclick-btn"><b>One-click trading</b><span>{FUND_COPY.oneClickIntro}</span></button>
              <button className="choice" onClick={usePhantom}><b>Phantom</b><span>{HAS_FAUCET ? "Approve each trade in your wallet. Switch Phantom to Solana devnet (Settings, Developer settings, Testnet mode) first." : "Approve each trade in your wallet. Your USDC is deposited from your own wallet; nothing is custodied by Wokhardt."}</span></button>
            </div>
          )}
        </Sheet>
      )}
      {modal?.kind === "fund" && owner && (
        <Sheet title={FUND_TITLE} onClose={() => setModal(null)}>
          <div className="sheet-body">
            <p>{FUND_COPY.fundInstructions(owner.toBase58())}</p>
            <p className="mono addr">{owner.toBase58()}</p>
            <p className="fine">In wallet: {snap ? fmtUsd(snap.walletUsdc) : "—"} {QUOTE} and {snap ? snap.walletSol.toFixed(4) : "—"} SOL (need at least {MIN_SOL} SOL).</p>
            <div className="sheet-actions">
              <button className="ghost strong" onClick={() => navigator.clipboard?.writeText(owner.toBase58())}>Copy address</button>
              <button className="ghost" onClick={() => { refresh(); }}>Check balance</button>
            </div>
          </div>
        </Sheet>
      )}
      {modal && (modal.kind === "deposit" || modal.kind === "withdraw" || modal.kind === "add") && (
        <AmountSheet kind={modal.kind} max={modal.kind === "withdraw" ? snap?.portfolio?.capital ?? 0n : snap?.walletUsdc ?? 0n} busy={busy} onClose={() => setModal(null)}
          onSubmit={async (amt) => {
            setModal(null);
            const withdraw = modal.kind === "withdraw";
            const sig = await run(withdraw ? "Withdraw" : "Deposit", async () => {
              const s = await fresh();
              return sendIxs(signer!, withdraw ? [...realizeIxs(s), ...buildWithdraw(s, owner!, amt)] : await buildDeposit(conn, s, owner!, amt), setStage);
            });
            if (sig) toast({ kind: "ok", title: withdraw ? "Withdrawn to wallet" : "Deposited", body: fmtUsd(amt), sig });
          }} />
      )}
      {modal?.kind === "risk" && (
        <RiskSheet row={modal.row} onClose={() => setModal(null)} onSave={(tp, sl) => {
          const b = readBook(ownerStr!); const k = `${modal.row.sym}:${modal.row.isLong ? "long" : "short"}`;
          b[k] = { ...(b[k] ?? { qty: modal.row.qty.toString(), entry: (modal.row.entry ?? modal.row.mark).toString(), openedAt: Date.now() }), tp: tp?.toString(), sl: sl?.toString() };
          writeBook(ownerStr!, b); setModal(null); force((x) => x + 1); refresh();
        }} />
      )}
      {share && <ShareSheet data={share} onClose={() => setShare(null)} />}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind} ${t.pour ? "has-pour" : ""}`}>
            {t.pour && (
              <svg className={`pour pour-${t.pour}`} viewBox="0 0 44 56" aria-hidden="true">
                <defs><clipPath id={`pc${t.id}`}><path d="M6 22h28l-3 24a6 6 0 0 1-6 5H15a6 6 0 0 1-6-5z" /></clipPath></defs>
                <path className="pour-stream" d="M20 0v40" />
                <g clipPath={`url(#pc${t.id})`}><rect className="pour-fill" x="0" y="22" width="44" height="34" /><rect className="pour-foam" x="0" y="22" width="44" height="3" /></g>
                <path className="pour-cup" d="M6 22h28l-3 24a6 6 0 0 1-6 5H15a6 6 0 0 1-6-5zM34 27h2.5a5 5 0 0 1 0 10H32" />
              </svg>
            )}
            <b>{t.title}</b>{t.body && <span>{t.body}</span>}
            {t.sig && <a href={explorer(t.sig)} target="_blank" rel="noreferrer">View on explorer</a>}
            {t.action && <button className="link toast-act" onClick={() => { t.action!.run(); setToasts((l) => l.filter((x) => x.id !== t.id)); }} data-testid="toast-share">{t.action.label}</button>}
          </div>
        ))}
      </div>
    </>
  );
}

export function App() {
  const path = usePath();
  const onProofs = path.startsWith("/proofs");
  const onTrade = path.startsWith("/trade");
  const enter = <EnterDesk className="btn" />;
  return (
    <>
      <CAStrip />
      <DevStrip />
      {onProofs ? <><Nav right={enter} /><Proofs /></> : onTrade ? <TradeDesk /> : <><Nav right={enter} /><Home /></>}
      <Footer />
    </>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: any }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, []);
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2>{title}</h2><button className="x" onClick={onClose} aria-label="Close" /></div>
        {children}
      </div>
    </div>
  );
}

function AmountSheet({ kind, max, busy, onClose, onSubmit }: { kind: "deposit" | "withdraw" | "add"; max: bigint; busy: boolean; onClose: () => void; onSubmit: (amt: bigint) => void }) {
  const [v, setV] = useState("");
  const amt = fromNum(Number(v) || 0);
  const title = kind === "withdraw" ? "Withdraw to wallet" : kind === "add" ? "Add collateral" : "Deposit";
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="sheet-body">
        {kind === "add" && <p className="fine">Your account is cross-margined, so added collateral backs every open position and pushes liquidation prices further away.</p>}
        <div className="input-row big"><input autoFocus inputMode="decimal" placeholder="0.00" value={v} onChange={(e) => setV(e.target.value.replace(/[^0-9.]/g, ""))} /><span className="unit">{QUOTE}</span></div>
        <div className="field-bot"><span>{kind === "withdraw" ? "Free in account" : "In wallet"} {fmtUsd(max)}</span><button className="link" onClick={() => setV((Number(max) / 1e6).toFixed(6).replace(/\.?0+$/, ""))}>Max</button></div>
        <button className="cta neutral" disabled={busy || amt <= 0n || amt > max} onClick={() => onSubmit(amt)}>{amt > max ? "More than available" : title}</button>
        {kind === "withdraw" && <p className="fine">Withdrawals that would leave open positions under initial margin are refused by the program.</p>}
      </div>
    </Sheet>
  );
}

function RiskSheet({ row, onClose, onSave }: { row: PosRow; onClose: () => void; onSave: (tp?: number, sl?: number) => void }) {
  const [tp, setTp] = useState(row.tp?.toString() ?? "");
  const [sl, setSl] = useState(row.sl?.toString() ?? "");
  const markN = Number(row.mark) / 1e6, liqN = row.liq ? Number(row.liq) / 1e6 : null;
  const tpBad = tp !== "" && (row.isLong ? Number(tp) <= markN : Number(tp) >= markN);
  const slBad = sl !== "" && (row.isLong ? Number(sl) >= markN || (liqN != null && Number(sl) <= liqN) : Number(sl) <= markN || (liqN != null && Number(sl) >= liqN));
  return (
    <Sheet title={`TP / SL for ${row.sym} ${row.isLong ? "long" : "short"}`} onClose={onClose}>
      <div className="sheet-body">
        <p className="fine">Mark {fmtPx(row.sym, row.mark)}{row.liq ? ` · Liquidation ${fmtPx(row.sym, row.liq)}` : ""}</p>
        <div className="tpsl">
          <label className={tpBad ? "bad" : ""}><span>Take profit</span><input inputMode="decimal" placeholder="Price" value={tp} onChange={(e) => setTp(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
          <label className={slBad ? "bad" : ""}><span>Stop loss</span><input inputMode="decimal" placeholder="Price" value={sl} onChange={(e) => setSl(e.target.value.replace(/[^0-9.]/g, ""))} /></label>
        </div>
        <p className="fine">Held in this browser. Percolator has no on-chain trigger orders, so these fire only while this tab is open{row.isLong ? "" : ""}.</p>
        <button className="cta neutral" disabled={tpBad || !!slBad} onClick={() => onSave(tp ? Number(tp) : undefined, sl ? Number(sl) : undefined)}>Save</button>
      </div>
    </Sheet>
  );
}
