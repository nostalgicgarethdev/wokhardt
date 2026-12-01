import { useEffect, useRef, useState, useCallback } from "react";
import { PublicKey } from "@solana/web3.js";
import { snapshot, type Snapshot, type Sym } from "../engine/client";
import { conn, ensureCluster } from "./wallet";

export interface Feed { slot: number; markets: Record<string, { mark: string; target: string; source: string; ageS: number; lastOracleSlot: number; stepsLeft: number }> }

export async function crankNow(): Promise<Feed | null> {
  try { const r = await fetch("/api/crank", { method: "POST" }); if (!r.ok) return null; return await r.json(); } catch { return null; }
}

export function useLive(owner: PublicKey | null) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [feed, setFeed] = useState<Feed | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const refresh = useCallback(async () => {
    try { await ensureCluster(); const s = await snapshot(conn, ownerRef.current); setSnap(s); setErr(null); return s; } catch (e: any) { setErr(String(e?.message ?? e)); return null; }
  }, []);
  useEffect(() => { refresh(); }, [owner?.toBase58()]);
  useEffect(() => {
    let alive = true;
    const tick = async () => { if (!alive || document.hidden) return; await refresh(); };
    const crank = async () => { if (!alive || document.hidden) return; const f = await crankNow(); if (f && alive) setFeed(f); };
    crank();
    const a = setInterval(tick, 2500), b = setInterval(crank, 9000);
    return () => { alive = false; clearInterval(a); clearInterval(b); };
  }, []);
  return { snap, feed, err, refresh, setFeed };
}

/** Local entry-price book (Percolator marks legs to the oracle and does not store an entry price). */
export interface EntryRec { qty: string; entry: string; tp?: string; sl?: string; openedAt: number }
const BOOK = "wokhardt.entries.v1";
export function readBook(owner: string): Record<string, EntryRec> {
  try { return JSON.parse(localStorage.getItem(`${BOOK}.${owner}`) ?? "{}"); } catch { return {}; }
}
export function writeBook(owner: string, b: Record<string, EntryRec>) { localStorage.setItem(`${BOOK}.${owner}`, JSON.stringify(b)); }
export function recordFill(owner: string, sym: Sym, side: "long" | "short", qty: bigint, price: bigint) {
  const b = readBook(owner); const k = `${sym}:${side}`; const cur = b[k];
  if (cur && BigInt(cur.qty) > 0n) {
    const q0 = BigInt(cur.qty), e0 = BigInt(cur.entry), q1 = q0 + qty;
    b[k] = { ...cur, qty: q1.toString(), entry: ((q0 * e0 + qty * price) / q1).toString() };
  } else b[k] = { qty: qty.toString(), entry: price.toString(), openedAt: Date.now() };
  writeBook(owner, b);
}
export function clearFill(owner: string, sym: Sym, side: "long" | "short") { const b = readBook(owner); delete b[`${sym}:${side}`]; writeBook(owner, b); }

export interface Activity { sig: string; label: string; at: number; ok: boolean }
const ACT = "wokhardt.activity.v1";
export function readActivity(owner: string): Activity[] { try { return JSON.parse(localStorage.getItem(`${ACT}.${owner}`) ?? "[]"); } catch { return []; } }
export function pushActivity(owner: string, a: Activity) { const l = [a, ...readActivity(owner)].slice(0, 50); localStorage.setItem(`${ACT}.${owner}`, JSON.stringify(l)); }
