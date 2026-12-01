/** Devnet keeper: pushes live prices into the configured markets (oracle authority) within the engine's per-update clamp. */
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { updateOracle, adapterCrank, parseMarket, MktOff } from "../src/lean/index.js";
import { pollConfirm } from "./confirm.js";
import { livePrices, parsePythV2, PYTH_MAINNET, MAX_PYTH_AGE_S, type Px } from "./prices.js";
import baseCfg, { IS_MAINNET, type NetworkCfg } from "../src/config.js";

export interface CrankResult { slot: number; pushed: number; markets: Record<string, { mark: string; target: string; source: string; ageS: number; lastOracleSlot: number; stepsLeft: number }> }

export interface CrankOpts { minAgeSlots?: number; maxRounds?: number; budgetMs?: number; mode?: "oracle-key" | "adapter"; cfg?: NetworkCfg }

/**
 * Keeps every market's mark fresh. Two modes:
 *  - "oracle-key" (devnet): the keeper pushes live prices through `UpdateOracle` as the market's oracle authority.
 *  - "adapter" (mainnet): markets belong to the oracle_adapter PDA, so anyone may call `adapterCrank`; the adapter reads Pyth and
 *    applies the on-chain clamp itself. No oracle key exists; the keeper only pays the ~5,000 lamport fee per crank.
 */
export function crank(trading: Connection, mainnet: Connection, keeper: Keypair, oracle: Keypair | null, opts: CrankOpts = {}): Promise<CrankResult> {
  const mode = opts.mode ?? (IS_MAINNET ? "adapter" : "oracle-key");
  if (mode === "adapter") return crankAdapter(trading, keeper, opts);
  if (!oracle) throw new Error("oracle-key crank needs the oracle authority key");
  return crankOracleKey(trading, mainnet, keeper, oracle, opts);
}

async function crankAdapter(conn: Connection, keeper: Keypair, opts: CrankOpts): Promise<CrankResult> {
  const cfg = opts.cfg ?? baseCfg;
  if (!cfg.adapter || !cfg.percolator) throw new Error("adapter crank needs cfg.adapter and cfg.percolator");
  const ADAPTER = new PublicKey(cfg.adapter), PROG = new PublicKey(cfg.percolator);
  const syms = Object.keys(cfg.markets);
  if (!syms.length) throw new Error("no markets configured");
  const mkts = syms.map((s) => new PublicKey(cfg.markets[s].address));
  const feeds = syms.map((s) => new PublicKey(cfg.markets[s].pythAccount ?? PYTH_MAINNET[s]?.account ?? ""));
  const feedIds = syms.map((s) => cfg.markets[s].pythFeedId ?? PYTH_MAINNET[s]?.feedId ?? "");
  const cfgAccts = syms.map((s) => { const a = cfg.markets[s].adapterCfg; if (!a) throw new Error(`market ${s} has no adapterCfg`); return new PublicKey(a); });
  const minAge = opts.minAgeSlots ?? 40;
  const deadline = Date.now() + (opts.budgetMs ?? 20_000);
  let pushed = 0, lastSlot = 0;
  let state: any[] = [];
  let px: ({ priceE6: bigint; ageS: number } | null)[] = [];
  for (let round = 0; round < (opts.maxRounds ?? 6) && (round === 0 || Date.now() < deadline - 3000); round++) {
    const res = await conn.getMultipleAccountsInfoAndContext([...mkts, ...feeds], "confirmed");
    lastSlot = res.context.slot;
    state = res.value.slice(0, mkts.length).map((i) => parseMarket(Buffer.from(i!.data)));
    px = res.value.slice(mkts.length).map((i, j) => parsePythV2(i as any, feedIds[j]));
    const ixs: TransactionInstruction[] = [];
    state.forEach((m, i) => {
      const p = px[i];
      if (!p || p.ageS > MAX_PYTH_AGE_S) return; // adapter would revert feedStale (300); never spend fees on a doomed crank
      const mark: bigint = m.markPrice;
      const diff = p.priceE6 > mark ? p.priceE6 - mark : mark - p.priceE6;
      const need = diff * 10_000n > mark; // >1bp off
      const age = lastSlot - Number(m.lastOracleSlot);
      if (!need && age < minAge) return;
      ixs.push(adapterCrank(ADAPTER, { cfg: cfgAccts[i], market: mkts[i], feed: feeds[i], percolator: PROG }));
    });
    if (!ixs.length) break;
    const tx = new Transaction().add(...ixs);
    tx.feePayer = keeper.publicKey;
    const bh = await conn.getLatestBlockhash("confirmed");
    tx.recentBlockhash = bh.blockhash;
    tx.sign(keeper);
    try {
      const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false, maxRetries: 3 });
      await pollConfirm(conn, sig, Math.max(2000, deadline - Date.now()));
      pushed += ixs.length;
    } catch (e) {
      await new Promise((r) => setTimeout(r, 450)); // same-slot (126), stale feed (300) or a racing cranker: re-read and retry
    }
    if (round > 0) await new Promise((r) => setTimeout(r, 200));
  }
  const out: CrankResult["markets"] = {};
  state.forEach((m, i) => {
    const p = px[i];
    const target: bigint = p?.priceE6 ?? m.markPrice;
    const step: bigint = (BigInt(m.markPrice) * BigInt(m.maxMoveBps)) / 10_000n;
    const gap: bigint = target > m.markPrice ? target - m.markPrice : m.markPrice - target;
    out[syms[i]] = { mark: m.markPrice.toString(), target: target.toString(), source: p ? "pyth" : "none", ageS: p?.ageS ?? -1, lastOracleSlot: Number(m.lastOracleSlot), stepsLeft: step > 0n ? Number(gap / step) : 0 };
  });
  return { slot: lastSlot, pushed, markets: out };
}

async function crankOracleKey(devnet: Connection, mainnet: Connection, keeper: Keypair, oracle: Keypair, opts: CrankOpts): Promise<CrankResult> {
  const cfg = opts.cfg ?? baseCfg;
  const PROG = new PublicKey(cfg.percolator);
  const syms = Object.keys(cfg.markets);
  const mkts = syms.map((s) => new PublicKey(cfg.markets[s].address));
  const prices: Record<string, Px> = await livePrices(mainnet);
  let pushed = 0;
  let lastSlot = 0;
  let state: any[] = [];
  const deadline = Date.now() + (opts.budgetMs ?? 20_000);
  for (let round = 0; round < (opts.maxRounds ?? 8) && (round === 0 || Date.now() < deadline - 3000); round++) {
    const res = await devnet.getMultipleAccountsInfoAndContext(mkts, "confirmed");
    lastSlot = res.context.slot;
    state = res.value.map((i) => parseMarket(Buffer.from(i!.data)));
    const ixs: TransactionInstruction[] = [];
    state.forEach((m, i) => {
      const target = prices[syms[i]].priceE6;
      const mark: bigint = m.markPrice;
      const age = lastSlot - Number(m.lastOracleSlot);
      const step = (mark * m.maxMoveBps) / 10_000n - 1n;
      const diff = target - mark;
      const need = diff !== 0n && (diff > 0n ? diff : -diff) * 10_000n > mark; // >1bp off
      if (!need && age < (opts.minAgeSlots ?? 40)) return; // fresh and close enough
      const clamped = diff > step ? mark + step : diff < -step ? mark - step : target;
      ixs.push(updateOracle(PROG, { market: mkts[i], oracleAuth: oracle.publicKey, price: clamped }));
    });
    if (!ixs.length) break;
    const tx = new Transaction().add(...ixs);
    tx.feePayer = keeper.publicKey;
    const bh = await devnet.getLatestBlockhash("confirmed");
    tx.recentBlockhash = bh.blockhash;
    tx.sign(keeper, oracle);
    try {
      const sig = await devnet.sendRawTransaction(tx.serialize(), { skipPreflight: false, maxRetries: 3 });
      await pollConfirm(devnet, sig, Math.max(2000, deadline - Date.now()));
      pushed += ixs.length;
    } catch (e) {
      // same-slot (126) or a racing keeper: re-read and retry next round
      await new Promise((r) => setTimeout(r, 450));
    }
    if (round > 0) await new Promise((r) => setTimeout(r, 200));
  }
  const out: CrankResult["markets"] = {};
  state.forEach((m, i) => {
    const p = prices[syms[i]];
    const step = (BigInt(m.markPrice) * BigInt(m.maxMoveBps)) / 10_000n;
    const gap = p.priceE6 > m.markPrice ? p.priceE6 - m.markPrice : m.markPrice - p.priceE6;
    out[syms[i]] = { mark: m.markPrice.toString(), target: p.priceE6.toString(), source: p.source, ageS: p.ageS, lastOracleSlot: Number(m.lastOracleSlot), stepsLeft: step > 0n ? Number(gap / step) : 0 };
  });
  return { slot: lastSlot, pushed, markets: out };
}
export { MktOff };
