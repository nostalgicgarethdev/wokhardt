/** Wokhardt ⇄ percolator-lean client (commit 9431d62). Builds user-signed transactions against the live Round 4 Lean program. */
import { Connection, PublicKey, SystemProgram, Transaction, TransactionInstruction, ComputeBudgetProgram } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import cfg, { assertLive, IS_MAINNET } from "../config.js";
import {
  PORTFOLIO_SIZE, MktOff, STATUS, TRADE_MODE,
  initPortfolio, depositCollateral, withdrawCollateral, refreshLeg,
  parsePortfolio, parseMarket, openLegs, oracleAmmTradeFresh,
  type Portfolio, type Market,
} from "../lean/index.js";
import { type MarketRisk, type AmmParams } from "./math.js";

export const CFG = cfg;
const pk = (s: string) => (s ? new PublicKey(s) : PublicKey.default);
export const PROG = pk(cfg.percolator);
export const MATCHER = pk(cfg.matcher);
export const DEX = pk(cfg.dex);
export const MINT = pk(cfg.mint);
export const VAULT = pk(cfg.vault);
export const LP = pk(cfg.lpPortfolio);
export const CTX = pk(cfg.matcherCtx);
export const V = { dex: DEX, mint: MINT, vault: VAULT };
export type Sym = "BTC" | "ETH";
export const SYMBOLS = (["BTC", "ETH"] as const).filter((s) => cfg.markets[s]?.address) as Sym[];
export const MARKET: Record<Sym, PublicKey> = Object.fromEntries(SYMBOLS.map((s) => [s, pk(cfg.markets[s].address)])) as any;
export const FEED: Record<Sym, PublicKey> = Object.fromEntries(SYMBOLS.map((s) => [s, pk(cfg.markets[s].feedAccount ?? "")])) as any;
export const symOf = (m: PublicKey): Sym | undefined => SYMBOLS.find((s) => MARKET[s].equals(m));
export const SEED = "wokhardt-v1";
export const AMM: AmmParams = { halfSpreadBps: BigInt(cfg.matcherParams.halfSpreadBps), impactBps: BigInt(cfg.matcherParams.impactBps), maxFillQty: BigInt(cfg.matcherParams.maxFillQty) };

export const riskOf = (m: Market): MarketRisk => ({ imBps: m.imBps, mmBps: m.mmBps, liqFeeBps: m.liqFeeBps, tradeFeeBps: m.tradeFeeBps, maxMoveBps: m.maxMoveBps, minMm: m.minMm });

export function marketOpen(m: Market | undefined | null): boolean {
  return !!m && Number(m.status) === STATUS.ACTIVE;
}

export async function portfolioAddress(owner: PublicKey) { return PublicKey.createWithSeed(owner, SEED, PROG); }
export const userAta = (owner: PublicKey) => getAssociatedTokenAddressSync(MINT, owner);

export interface Snapshot {
  slot: number;
  markets: Record<Sym, Market>;
  lp: Portfolio;
  portfolio: Portfolio | null;
  portfolioAddr: PublicKey | null;
  walletUsdc: bigint;
  walletSol: number;
}

export async function snapshot(conn: Connection, owner: PublicKey | null): Promise<Snapshot> {
  const pAddr = owner ? await portfolioAddress(owner) : null;
  assertLive();
  const keys = [...SYMBOLS.map((s) => MARKET[s]), LP, ...(owner ? [pAddr!, userAta(owner), owner] : [])];
  const N = SYMBOLS.length;
  const res = await conn.getMultipleAccountsInfoAndContext(keys, "confirmed");
  const infos = res.value;
  const markets = Object.fromEntries(SYMBOLS.map((s, i) => {
    const info = infos[i];
    if (!info) throw new Error(`Market account for ${s} was not found on chain`);
    return [s, parseMarket(Buffer.from(info.data))];
  })) as Record<Sym, Market>;
  if (!infos[N]) throw new Error("LP portfolio account was not found on chain");
  const lp = parsePortfolio(Buffer.from(infos[N]!.data));
  let portfolio: Portfolio | null = null, walletUsdc = 0n, walletSol = 0;
  if (owner) {
    const pi = infos[N + 1];
    if (pi && pi.owner.equals(PROG) && pi.data.readUInt32LE(0) !== 0) portfolio = parsePortfolio(Buffer.from(pi.data));
    const ta = infos[N + 2];
    if (ta) walletUsdc = Buffer.from(ta.data).readBigUInt64LE(64);
    walletSol = (infos[N + 3]?.lamports ?? 0) / 1e9;
  }
  return { slot: res.context.slot, markets, lp, portfolio, portfolioAddr: pAddr, walletUsdc, walletSol };
}

export async function ensurePortfolioIxs(conn: Connection, owner: PublicKey, exists: boolean): Promise<TransactionInstruction[]> {
  if (exists) return [];
  const pfl = await portfolioAddress(owner);
  const lamports = await conn.getMinimumBalanceForRentExemption(PORTFOLIO_SIZE);
  return [
    SystemProgram.createAccountWithSeed({ fromPubkey: owner, basePubkey: owner, seed: SEED, newAccountPubkey: pfl, lamports, space: PORTFOLIO_SIZE, programId: PROG }),
    initPortfolio(PROG, { dex: DEX, portfolio: pfl, owner }),
  ];
}

export function refreshIxs(list: { addr: PublicKey; p: Portfolio | null }[]): TransactionInstruction[] {
  const out: TransactionInstruction[] = [];
  for (const { addr, p } of list) if (p) for (const l of openLegs(p)) out.push(refreshLeg(PROG, { dex: DEX, market: l.market, portfolio: addr }));
  return out;
}

const cu = (n: number) => ComputeBudgetProgram.setComputeUnitLimit({ units: n });

function otherMarkets(s: Snapshot, sym: Sym): PublicKey[] {
  const out: PublicKey[] = [];
  const seen = new Set<string>([MARKET[sym].toBase58()]);
  for (const p of [s.portfolio, s.lp]) {
    if (!p) continue;
    for (const l of openLegs(p)) {
      const k = l.market.toBase58();
      if (!seen.has(k)) { seen.add(k); out.push(l.market); }
    }
  }
  return out;
}

async function matcherTrade(conn: Connection, s: Snapshot, owner: PublicKey, a: { sym: Sym; mode: number; isLong: boolean; qty: bigint; limitPrice: bigint }) {
  return oracleAmmTradeFresh(conn, PROG, {
    dex: DEX,
    takerPortfolio: s.portfolioAddr!,
    taker: owner,
    lpPortfolio: LP,
    matcherProgram: MATCHER,
    matcherCtx: CTX,
    leg: { market: MARKET[a.sym], mode: a.mode, takerIsLong: a.isLong, maxQty: a.qty, limitPrice: a.limitPrice },
    otherLegMarkets: otherMarkets(s, a.sym),
  });
}

export async function buildOpen(conn: Connection, s: Snapshot, owner: PublicKey, a: { sym: Sym; isLong: boolean; qty: bigint; limitPrice: bigint; deposit: bigint }) {
  if (!marketOpen(s.markets[a.sym])) throw new Error("This market is not open for trading yet");
  const ixs: TransactionInstruction[] = [cu(1_400_000)];
  ixs.push(...await ensurePortfolioIxs(conn, owner, !!s.portfolio));
  if (a.deposit > 0n) ixs.push(depositCollateral(PROG, V, { portfolio: s.portfolioAddr!, depositor: owner, sourceToken: userAta(owner), amount: a.deposit }));
  // NETTED (mode 4) opens, reduces, or flips against the AMM in one instruction.
  ixs.push(...await matcherTrade(conn, s, owner, { sym: a.sym, mode: TRADE_MODE.NETTED, isLong: a.isLong, qty: a.qty, limitPrice: a.limitPrice }));
  return ixs;
}

export async function buildClose(conn: Connection, s: Snapshot, owner: PublicKey, a: { sym: Sym; isLong: boolean; qty: bigint; limitPrice: bigint }) {
  return [
    cu(1_400_000),
    ...await matcherTrade(conn, s, owner, { sym: a.sym, mode: TRADE_MODE.CLOSE, isLong: a.isLong, qty: a.qty, limitPrice: a.limitPrice }),
  ];
}

/** After a close, a profitable leg can be left FLAT with posPnl; a RefreshLeg pays it into capital. */
export function realizeIxs(s: Snapshot): TransactionInstruction[] {
  if (!s.portfolio) return [];
  return s.portfolio.legs.filter((l) => l.side === 0 && l.posPnl > 0n).map((l) => refreshLeg(PROG, { dex: DEX, market: l.market, portfolio: s.portfolioAddr! }));
}

export async function buildDeposit(conn: Connection, s: Snapshot, owner: PublicKey, amount: bigint) {
  return [...await ensurePortfolioIxs(conn, owner, !!s.portfolio), depositCollateral(PROG, V, { portfolio: s.portfolioAddr!, depositor: owner, sourceToken: userAta(owner), amount })];
}

export function buildWithdraw(s: Snapshot, owner: PublicKey, amount: bigint) {
  return [
    cu(600_000),
    createAssociatedTokenAccountIdempotentInstruction(owner, userAta(owner), owner, MINT),
    ...refreshIxs([{ addr: s.portfolioAddr!, p: s.portfolio }]),
    withdrawCollateral(PROG, V, { portfolio: s.portfolioAddr!, owner, destToken: userAta(owner), amount }),
  ];
}

export function legQty(m: Market, rawBasis: bigint, side: number): bigint {
  const adl = side === 1 ? m.adlLong : m.adlShort;
  return (rawBasis * adl) / 1_000_000_000n;
}

export function pendingPnl(m: Market, leg: { side: number; rawBasis: bigint; entryK: bigint }): bigint {
  const k = leg.side === 1 ? m.kLong : m.kShort;
  if (k >= leg.entryK) return (leg.rawBasis * (k - leg.entryK)) / 1_000_000n;
  return -((leg.rawBasis * (leg.entryK - k) + 999_999n) / 1_000_000n);
}

export function txFor(ixs: TransactionInstruction[], payer: PublicKey, blockhash: string) {
  const tx = new Transaction();
  tx.add(...ixs); tx.feePayer = payer; tx.recentBlockhash = blockhash;
  return tx;
}

export function explain(err: any, logs?: string[] | null): string {
  const code = err?.InstructionError?.[1]?.Custom;
  const map: Record<number, string> = {
    106: "Price feed is refreshing, try again in a second",
    107: "Not enough margin for that size",
    108: "Not enough funds in your account",
    114: "Market open-interest cap reached",
    122: "Position data was stale, try again",
    130: "Price moved past your slippage limit",
    116: "Position is healthy",
    200: "Liquidity provider is paused",
    201: "This market is not enabled on the liquidity provider",
    600: "New positions are paused on the AMM; reducing stays available",
    602: "AMM inventory cap reached for this size",
    603: "AMM utilisation cap reached",
    604: "Oracle and mark have diverged; wait for a crank",
    300: "Price feed is stale; wait a moment",
  };
  if (code !== undefined) return map[code] ?? `Program error ${code}`;
  if (JSON.stringify(err ?? "").includes("InsufficientFundsForRent") || (logs ?? []).some((l) => /insufficient lamports/i.test(l))) return IS_MAINNET ? "Not enough SOL for fees and account rent" : "Not enough devnet SOL for fees";
  if (typeof err === "string") return err;
  return "Transaction failed";
}
export { MktOff, STATUS };
