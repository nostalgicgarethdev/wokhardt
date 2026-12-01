import { useEffect, useMemo, useRef, useState } from "react";
import { SYMBOLS, type Sym, type Snapshot } from "../engine/client";
import { fmtPx } from "./fmt";

const NAMES: Record<Sym, string> = { BTC: "Bitcoin", ETH: "Ether" };
export function MarketPicker({ open, onClose, onPick, snap, feed }: { open: boolean; onClose: () => void; onPick: (s: Sym) => void; snap: Snapshot | null; feed: any }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const inp = useRef<HTMLInputElement>(null);
  const list = useMemo(() => SYMBOLS.filter((s) => (s + NAMES[s]).toLowerCase().includes(q.toLowerCase())), [q]);
  useEffect(() => { if (open) { setQ(""); setI(0); setTimeout(() => inp.current?.focus(), 10); } }, [open]);
  if (!open) return null;
  return (
    <div className="scrim" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Select market">
        <input ref={inp} value={q} placeholder="Search markets" onChange={(e) => { setQ(e.target.value); setI(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(list.length - 1, x + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
            if (e.key === "Enter" && list[i]) { onPick(list[i]); onClose(); }
            if (e.key === "Escape") onClose();
          }} />
        <div className="palette-list">
          {list.map((s, k) => {
            const m = snap?.markets[s];
            const src = feed?.markets?.[s]?.source;
            return (
              <button key={s} className={`palette-row ${k === i ? "hl" : ""}`} onMouseEnter={() => setI(k)} onClick={() => { onPick(s); onClose(); }}>
                <span className={`coin coin-${s.toLowerCase()}`}>{s[0]}</span>
                <span className="pr-name"><b>{s}-PERP</b><small>{NAMES[s]}</small></span>
                <span className="pr-src">{src === "pyth" ? "Pyth" : src === "coinbase" ? "Coinbase" : ""}</span>
                <span className="pr-px num">{m ? fmtPx(s, m.markPrice) : "—"}</span>
                <span className="pr-lev">{m ? Math.floor(10000 / Number(m.imBps)) : ""}x</span>
              </button>
            );
          })}
          {!list.length && <div className="palette-empty">No market matches “{q}”.</div>}
        </div>
        <div className="palette-foot"><span><kbd>↑</kbd><kbd>↓</kbd> to move</span><span><kbd>↵</kbd> to select</span><span><kbd>esc</kbd> to close</span></div>
      </div>
    </div>
  );
}
