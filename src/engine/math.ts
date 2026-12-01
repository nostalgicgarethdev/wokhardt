/**
 * Percolator (percolator-lean e189ef2) trade math, ported 1:1 from Program.lean / Matcher.lean.
 * All amounts are E6 bigints (USD and asset units both scaled by 1e6).
 */
export const E6 = 1_000_000n;
export const BPS = 10_000n;
const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;
/** mulDiv64Ceil(a,b,c) */
export const mulDivCeil = (a: bigint, b: bigint, c: bigint) => ceilDiv(a * b, c);
export const mulDiv = (a: bigint, b: bigint, c: bigint) => (a * b) / c;

export interface MarketRisk { imBps: bigint; mmBps: bigint; liqFeeBps: bigint; tradeFeeBps: bigint; maxMoveBps: bigint; minMm: bigint }
export interface AmmParams { halfSpreadBps: bigint; impactBps: bigint; maxFillQty: bigint }

/** computeMarginReq: ceil(ceil(qty*price/1e6) * bps / 1e4) */
export function marginReq(qty: bigint, price: bigint, bps: bigint): bigint {
  if (qty === 0n) return 0n;
  return mulDivCeil(mulDivCeil(qty, price, E6), bps, BPS);
}
/** computeMarginWithFloor */
export function marginWithFloor(qty: bigint, price: bigint, bps: bigint, floor: bigint): bigint {
  if (qty === 0n) return 0n;
  const r = marginReq(qty, price, bps);
  return r < floor ? floor : r;
}
/** Matcher.quoteBatchOffersLoop (single offer, no hedged discount). */
export function quote(mark: bigint, qty: bigint, buying: boolean, amm: AmmParams, maxMoveBps: bigint) {
  const fill = qty < amm.maxFillQty ? qty : amm.maxFillQty;
  const raw = amm.halfSpreadBps + mulDiv(fill, amm.impactBps, E6);
  const eff = raw > maxMoveBps ? maxMoveBps : raw;
  const delta = mulDiv(mark, eff, BPS);
  const exec = buying ? mark + delta : (mark > delta ? mark - delta : 1n);
  return { exec, fill, effBps: eff };
}
/** applyExecSpread: what the taker pays the LP for crossing the spread. */
export const spreadCost = (qty: bigint, exec: bigint, mark: bigint) => mulDivCeil(qty, exec > mark ? exec - mark : mark - exec, E6);
/** Trade fee each side pays into insurance. */
export const tradeFee = (qty: bigint, mark: bigint, r: MarketRisk) => marginReq(qty, mark, r.tradeFeeBps);

export interface OpenPreview {
  qty: bigint; exec: bigint; notional: bigint; fee: bigint; spread: bigint; im: bigint; mm: bigint;
  capitalAfter: bigint; liqPrice: bigint | null; ok: boolean; reason?: string; effBps: bigint;
}
/**
 * Preview a market open for a portfolio with no other legs in this market.
 * `capital` = free capital already in the account + new collateral being deposited (E6).
 * Liquidation (handleLiquidate): liquidatable when eq < legMm with eq = freeCap + lockedMm + posPnl,
 * after losses are settled from capital at the new mark. For a lone leg that gives, at mark P:
 *   long:  C - q(E - P) < max(minMm, ceil(q*P*mm))   =>  P_liq = (qE - C) / (q(1 - mm))
 *   short: C - q(P - E) < max(minMm, ceil(q*P*mm))   =>  P_liq = (C + qE) / (q(1 + mm))
 * where E is the mark at open (positions are marked to the oracle, the spread is paid up front).
 */
export function previewOpen(a: { capital: bigint; qty: bigint; isLong: boolean; mark: bigint; risk: MarketRisk; amm: AmmParams; otherIm?: bigint }): OpenPreview {
  const { qty, mark, risk } = a;
  const q = quote(mark, qty, a.isLong, a.amm, risk.maxMoveBps);
  const fee = tradeFee(qty, mark, risk);
  const spread = spreadCost(qty, q.exec, mark);
  const C = a.capital - fee - spread;
  const im = marginWithFloor(qty, mark, risk.imBps, risk.minMm);
  const mm = marginWithFloor(qty, mark, risk.mmBps, risk.minMm);
  const notional = mulDivCeil(qty, mark, E6);
  let ok = true, reason: string | undefined;
  if (qty <= 0n) { ok = false; reason = "Enter a size"; }
  else if (C < 0n) { ok = false; reason = "Not enough collateral for fees"; }
  else if (C < im + (a.otherIm ?? 0n)) { ok = false; reason = "Above max leverage"; }
  return { qty, exec: q.exec, notional, fee, spread, im, mm, capitalAfter: C, liqPrice: ok ? liqPrice({ eq: C, qty, mark, isLong: a.isLong, risk }) : null, ok, reason, effBps: q.effBps };
}

/**
 * Liquidation price for a leg given its equity `eq` (E6 USD) at the current `mark`.
 * Exact boundary of `eq(P) < max(minMm, marginReq(q, P, mm))` on the integer grid (searches the
 * closed form ± a few E6 ticks so rounding matches the program).
 */
export function liqPrice(a: { eq: bigint; qty: bigint; mark: bigint; isLong: boolean; risk: MarketRisk }): bigint | null {
  const { eq, qty: q, mark: M, isLong, risk } = a;
  if (q <= 0n) return null;
  // eq at price P (losses settle into capital, gains into posPnl; both count toward eq)
  const eqAt = (P: bigint) => isLong ? eq + mulDivFloorSigned(q, P - M) : eq - mulDivCeilSigned(q, P - M);
  const liq = (P: bigint) => P > 0n && eqAt(P) < marginWithFloor(q, P, risk.mmBps, risk.minMm);
  // closed-form start
  const mm = Number(risk.mmBps) / 1e4, qq = Number(q) / 1e6, m = Number(M), e = Number(eq);
  let guess = isLong ? (qq * m - e) / (qq * (1 - mm)) : (e + qq * m) / (qq * (1 + mm));
  if (!Number.isFinite(guess)) return null;
  if (isLong && guess <= 0) return null;
  let P = BigInt(Math.max(1, Math.round(guess)));
  // walk to the exact boundary: long → highest P that is liquidatable; short → lowest P that is liquidatable
  if (isLong) {
    while (!liq(P) && P > 1n) P -= 1n;
    while (liq(P + 1n)) P += 1n;
  } else {
    while (!liq(P)) P += 1n;
    while (P > 1n && liq(P - 1n)) P -= 1n;
  }
  return P;
}
// PnL settlement rounding in the engine floors gains and ceils losses (conservative to the trader).
function mulDivFloorSigned(q: bigint, d: bigint) { return d >= 0n ? (q * d) / E6 : -ceilDiv(q * -d, E6); }
function mulDivCeilSigned(q: bigint, d: bigint) { return d >= 0n ? ceilDiv(q * d, E6) : -((q * -d) / E6); }

/** Qty from collateral and leverage (Flash-style input): size notional = collateral * lev. */
export function qtyFor(collateralE6: bigint, leverageX100: bigint, price: bigint): bigint {
  if (price <= 0n) return 0n;
  return (collateralE6 * leverageX100 * E6) / (100n * price);
}

export const fmtUsd = (v: bigint | number, dp = 2) => {
  const n = typeof v === "bigint" ? Number(v) / 1e6 : v;
  return n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
};
export const toNum = (v: bigint) => Number(v) / 1e6;
export const fromNum = (n: number) => BigInt(Math.round(n * 1e6));
