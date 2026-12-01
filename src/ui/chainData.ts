/** On-chain tape + per-wallet history, decoded server-side from Percolator's event logs (server/chain.ts). */
import { useEffect, useState, useCallback } from "react";

export interface TapeFill { sig: string; time: number | null; sym: string | null; mode: number; isLong: boolean | null; qty: string; exec: string | null }
export interface Feed { updated: number; trades24h: number | null; volume24h: string | null; tradesAll: number | null; volumeAll: string | null; recent: TapeFill[] }
export interface HistRow { sig: string; time: number | null; kind: "trade" | "liquidation"; sym: string | null; mode: number; isLong: boolean | null; qty: string; exec: string | null; entry: string | null; pnl: string | null; margin: string | null; lev: number | null; fee: string | null }
export interface OpenFromChain { sym: string; isLong: boolean; qty: string; entry: string; margin: string | null; fees: string }
export interface History { owner: string; portfolio: string; complete: boolean; rows: HistRow[]; open: OpenFromChain[] }

export const solscanTx = (sig: string) => `https://solscan.io/tx/${sig}`;
export function ago(t: number | null, now = Date.now() / 1000) {
  if (t == null) return "—";
  const s = Math.max(0, Math.round(now - t));
  if (s < 60) return `${s}s ago`; if (s < 3600) return `${Math.floor(s / 60)}m ago`; if (s < 86400) return `${Math.floor(s / 3600)}h ago`; return `${Math.floor(s / 86400)}d ago`;
}

export function useFeed(ms = 20_000) {
  const [feed, setFeed] = useState<Feed | null>(null); const [err, setErr] = useState(false);
  useEffect(() => {
    let live = true;
    const go = async () => { try { const r = await fetch("/api/feed"); if (!r.ok) throw 0; const j = await r.json(); if (live) { setFeed(j); setErr(false); } } catch { if (live) setErr(true); } };
    go(); const id = setInterval(go, ms); return () => { live = false; clearInterval(id); };
  }, [ms]);
  return { feed, err };
}

export function useHistory(owner: string | null, ms = 20_000) {
  const [hist, setHist] = useState<History | null>(null); const [err, setErr] = useState(false);
  const load = useCallback(async () => {
    if (!owner) { setHist(null); return null; }
    try { const r = await fetch(`/api/history?owner=${owner}&t=${Math.floor(Date.now() / 5000)}`); if (!r.ok) throw 0; const j: History = await r.json(); setHist(j); setErr(false); return j; } catch { setErr(true); return null; }
  }, [owner]);
  useEffect(() => { setHist(null); load(); if (!owner) return; const id = setInterval(load, ms); return () => clearInterval(id); }, [owner, ms, load]);
  return { hist, err, reload: load };
}
