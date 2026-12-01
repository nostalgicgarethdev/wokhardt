import { useEffect, useState, type ReactNode } from "react";
import { Wordmark } from "./Logo";
import { CLUSTER_LABEL, explorerAddr, IS_MAINNET } from "../cluster";
import cfg from "../config";
import { short } from "./fmt";
import { OFFICIAL_COIN } from "../coin";

export function usePath() {
  const [path, setPath] = useState(() => location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener("popstate", on);
    const orig = history.pushState;
    history.pushState = function (...a) { const r = orig.apply(this, a); window.dispatchEvent(new PopStateEvent("popstate")); return r; };
    document.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest("a");
      if (!a || a.target === "_blank" || a.origin !== location.origin || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (a.getAttribute("href")?.startsWith("#")) return;
      e.preventDefault();
      if (a.pathname + a.search + a.hash !== location.pathname + location.search + location.hash) history.pushState({}, "", a.href);
      else window.dispatchEvent(new PopStateEvent("popstate"));
    });
    return () => window.removeEventListener("popstate", on);
  }, []);
  return path;
}

export function useReveal(_dep?: unknown) {
  useEffect(() => {
    const els = document.querySelectorAll(".reveal");
    const io = new IntersectionObserver((ents) => ents.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: 0.12 });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [_dep]);
}

export function CopyCA({ className = "" }: { className?: string }) {
  const [done, setDone] = useState(false);
  if (!OFFICIAL_COIN) return null;
  return <button type="button" className={`ca-copy ${className}`} onClick={() => { navigator.clipboard?.writeText(OFFICIAL_COIN!.mint); setDone(true); setTimeout(() => setDone(false), 1600); }}>{done ? "Copied" : "Copy"}</button>;
}

export function CAStrip() {
  if (!OFFICIAL_COIN) return null;
  return (
    <div className="ca-strip">
      <div className="wrap ca-row">
        <span className="ca-tick">${OFFICIAL_COIN.symbol}</span>
        <code className="ca-addr">{OFFICIAL_COIN.mint}</code>
        <CopyCA />
        <a className="ca-link" href={OFFICIAL_COIN.pump} target="_blank" rel="noreferrer">pump.fun</a>
        <span className="ca-na">Not affiliated with pump.fun</span>
      </div>
    </div>
  );
}

export function DevStrip() {
  return (
    <div className="devstrip">
      <div className="wrap">
        <span>Solana {CLUSTER_LABEL}. Real USDC. The Lean Percolator program is formally verified, not audited. Trade only what you can afford to lose.</span>
      </div>
    </div>
  );
}

export function Nav({ right }: { right?: ReactNode }) {
  const path = usePath();
  const onTrade = path.startsWith("/trade");
  const onProofs = path.startsWith("/proofs");
  return (
    <header className="nav">
      <div className="wrap nav-row">
        <Wordmark />
        <nav className="nav-links">
          <a href="/trade" className={onTrade ? "on" : ""}>Trade</a>
          <a href="/proofs" className={onProofs ? "on" : ""}>Proven in Lean</a>
        </nav>
        <div className="nav-right">{right}</div>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="foot">
      <div className="wrap">
        <Wordmark large />
        <div className="tag">Flash Trade's feel,<br />on <em>Lean Percolator.</em></div>
        <p className="fine">Every open, close and deposit is a user-signed transaction on Solana {CLUSTER_LABEL.toLowerCase()} against percolator-lean ({cfg.leanCommit}). Program <a href={explorerAddr(cfg.percolator)} target="_blank" rel="noreferrer">{short(cfg.percolator)}</a>. Collateral is real USDC. Wokhardt does not hold keys and does not take a site fee. Formally verified is not the same as audited. Educational and experimental software.</p>
        {OFFICIAL_COIN && <p className="fine foot-ca">${OFFICIAL_COIN.symbol} CA <code>{OFFICIAL_COIN.mint}</code> <CopyCA /> <a href={OFFICIAL_COIN.pump} target="_blank" rel="noreferrer">pump.fun</a> · <a href={OFFICIAL_COIN.solscan} target="_blank" rel="noreferrer">Solscan</a>. Not affiliated with pump.fun.</p>}
        <div className="bottom">
          <span>Solana mainnet.</span>
          <a href={cfg.leanRepo} target="_blank" rel="noreferrer">percolator-lean</a>
          <a href={cfg.bountyPost} target="_blank" rel="noreferrer">Toly's bounty</a>
          <span>Not affiliated with Flash Trade, Anatoly Yakovenko or Solana Labs.</span>
          <span>Unaudited software. Trade small. Nothing here is financial advice.</span>
        </div>
      </div>
    </footer>
  );
}
