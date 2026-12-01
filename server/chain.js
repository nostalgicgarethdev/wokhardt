/**
 * Read-only on-chain trade history for Wokhardt, decoded from Percolator's structured `sol_log_64_` events
 * (percolator-lean Layout.lean EvtTag): tag 2 trade = (2, marketId<<8|mode, qty, execPrice, markPrice),
 * tag 3 liquidate = (3, marketId<<8|mode, rawClose, liqFee, shortfall), tag 4 deposit = (4, pid, amount, newCapital, 0).
 * Side + taker come from the TradeWithMatcher instruction (op 23: [op, n, {mode u8, takerIsLong u8, maxQty u64, limit u64}..],
 * accounts [dex, takerPortfolio, taker, lp, matcher, ctx, market...]). Nothing here is estimated: missing data stays null.
 */
import { PublicKey } from "@solana/web3.js";
import { freshFetch } from "./http.js";
import { env, ensureCluster } from "./env.js";
import CFG from "../src/config.js";
const PROG = CFG.percolator;
const OP_TRADE = 23;
const SYM_BY_MARKET = Object.fromEntries(Object.entries(CFG.markets).map(([s, m]) => [m.address, s]));
const FEE_BPS = BigInt(CFG.params.tradeFeeBps ?? 0);
async function rpc(method, params) {
    const r = await freshFetch(env().devnetUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }, 15_000);
    const j = await r.json();
    if (j.error)
        throw new Error(`${method}: ${j.error.message ?? "rpc error"}`);
    return j.result;
}
async function rpcBatch(calls) {
    if (!calls.length)
        return [];
    const r = await freshFetch(env().devnetUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }))) }, 20_000);
    const j = await r.json();
    if (!Array.isArray(j))
        throw new Error("batch rpc unsupported");
    const out = [];
    for (const x of j)
        out[x.id] = x.error ? null : x.result;
    return out;
}
/** All successful signatures touching `addr`, newest first, back to `sinceSec` (or `maxPages` pages). `complete` is false if we stopped early. */
export async function signatures(addr, sinceSec, maxPages = 6) {
    const out = [];
    let before;
    let complete = false;
    for (let page = 0; page < maxPages; page++) {
        const r = await rpc("getSignaturesForAddress", [addr, { limit: 1000, before, commitment: "confirmed" }]);
        for (const s of r) {
            if (s.blockTime != null && s.blockTime < sinceSec) {
                complete = true;
                break;
            }
            if (!s.err)
                out.push(s);
        }
        if (complete || r.length < 1000) {
            complete = true;
            break;
        }
        before = r[r.length - 1].signature;
    }
    return { sigs: out, complete };
}
const txCache = new Map();
function decode(sig, tx) {
    if (!tx || tx.meta?.err)
        return [];
    const msg = tx.transaction.message;
    const keys = [...msg.accountKeys, ...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])].map((k) => (typeof k === "string" ? k : k.pubkey));
    const ixs = msg.instructions;
    // attribute event logs to the top-level instruction that emitted them
    const evts = [];
    let ix = -1;
    let depth = 0;
    for (const l of tx.meta.logMessages ?? []) {
        let m = /^Program (\w+) invoke \[(\d+)\]/.exec(l);
        if (m) {
            depth = Number(m[2]);
            if (depth === 1)
                ix++;
            continue;
        }
        m = /^Program (\w+) (success|failed)/.exec(l);
        if (m) {
            depth = Math.max(0, depth - 1);
            continue;
        }
        const e = /^Program log: (0x[0-9a-f]+), (0x[0-9a-f]+), (0x[0-9a-f]+), (0x[0-9a-f]+), (0x[0-9a-f]+)$/.exec(l);
        if (e && ix >= 0 && keys[ixs[ix]?.programIdIndex] === PROG)
            evts.push({ ix, v: e.slice(1).map((x) => BigInt(x)) });
    }
    const deposit = evts.filter((e) => e.v[0] === 4n).reduce((s, e) => s + e.v[2], 0n);
    const out = [];
    const perIx = new Map();
    for (const e of evts) {
        const ins = ixs[e.ix];
        const acc = ins.accounts.map((i) => keys[i]);
        const data = Buffer.from(bs58decode(ins.data));
        const base = { sig, time: tx.blockTime ?? null, slot: tx.slot, deposit: deposit > 0n ? deposit.toString() : null };
        if (e.v[0] === 2n && data[0] === OP_TRADE) {
            const k = perIx.get(e.ix) ?? 0;
            perIx.set(e.ix, k + 1);
            const off = 2 + k * 18;
            const isLong = data[off + 1] === 1;
            const mode = Number(e.v[1] & 0xffn);
            const qty = e.v[2], mark = e.v[4];
            const fee = mode === 0 && FEE_BPS > 0n ? ceilDiv(ceilDiv(qty * mark, 1000000n) * FEE_BPS, 10000n) : 0n; // Program.lean: opens pay tradeFeeBps on qty*mark; closes pay none
            out.push({ ...base, kind: "trade", sym: SYM_BY_MARKET[acc[6 + k]] ?? null, mode, isLong, qty: qty.toString(), exec: e.v[3].toString(), mark: mark.toString(),
                taker: acc[2] ?? null, portfolio: acc[1] ?? null, fee: fee.toString() });
        }
        else if (e.v[0] === 3n) {
            out.push({ ...base, kind: "liquidation", sym: SYM_BY_MARKET[acc[1]] ?? null, mode: Number(e.v[1] & 0xffn), isLong: null, qty: e.v[2].toString(), exec: null, mark: null,
                taker: null, portfolio: acc[2] ?? null, fee: e.v[3].toString() });
        }
    }
    return out;
}
const ceilDiv = (a, b) => (a + b - 1n) / b;
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function bs58decode(s) {
    let n = 0n;
    for (const c of s) {
        const i = B58.indexOf(c);
        if (i < 0)
            throw new Error("bad b58");
        n = n * 58n + BigInt(i);
    }
    const bytes = [];
    while (n > 0n) {
        bytes.unshift(Number(n & 0xffn));
        n >>= 8n;
    }
    for (const c of s) {
        if (c === "1")
            bytes.unshift(0);
        else
            break;
    }
    return Uint8Array.from(bytes);
}
export async function fillsFor(sigs) {
    const need = sigs.map((s) => s.signature).filter((s) => !txCache.has(s));
    for (let i = 0; i < need.length; i += 50) {
        const chunk = need.slice(i, i + 50);
        const txs = await rpcBatch(chunk.map((s) => ["getTransaction", [s, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]]));
        chunk.forEach((s, j) => { if (txs[j])
            txCache.set(s, decode(s, txs[j])); });
    }
    return sigs.flatMap((s) => txCache.get(s.signature) ?? []);
}
/** Market-wide feed: every TradeWithMatcher touches the PropAMM context, and nothing else does, so its history is the trade tape. */
let feedCache = null;
let feedInflight = null;
export async function feed() {
    if (feedCache && Date.now() - feedCache.at < 15_000)
        return feedCache.body;
    if (!feedInflight)
        feedInflight = (async () => {
            await ensureCluster();
            const now = Math.floor(Date.now() / 1000);
            const all = await signatures(CFG.matcherCtx, 0, 8); // full tape while it is small; marked incomplete otherwise
            const fills = (await fillsFor(all.sigs)).filter((f) => f.kind === "trade");
            const day = fills.filter((f) => f.time != null && f.time >= now - 86_400);
            const dayComplete = all.complete || (all.sigs.length > 0 && (all.sigs[all.sigs.length - 1].blockTime ?? now) < now - 86_400);
            const vol = (xs) => xs.reduce((s, f) => s + BigInt(f.qty) * BigInt(f.exec) / 1000000n, 0n);
            const body = {
                updated: now,
                trades24h: dayComplete ? day.length : null, volume24h: dayComplete ? vol(day).toString() : null,
                tradesAll: all.complete ? fills.length : null, volumeAll: all.complete ? vol(fills).toString() : null,
                recent: fills.slice(0, 12).map(({ sig, time, sym, mode, isLong, qty, exec }) => ({ sig, time, sym, mode, isLong, qty, exec })),
            };
            feedCache = { at: Date.now(), body };
            return body;
        })().finally(() => { feedInflight = null; });
    return feedInflight;
}
/** One wallet's fills (its deterministic Percolator portfolio), with realized PnL on closes from average entry. */
export async function history(owner) {
    await ensureCluster();
    const pfl = (await PublicKey.createWithSeed(new PublicKey(owner), "wokhardt-v1", new PublicKey(PROG))).toBase58();
    const s = await signatures(pfl, 0, 3);
    const fills = (await fillsFor(s.sigs)).filter((f) => f.portfolio === pfl).reverse(); // oldest first
    const book = {};
    const rows = fills.map((f) => {
        const key = `${f.sym}:${f.isLong}`;
        const b = (book[key] ??= { qty: 0n, cost: 0n, margin: 0n, fees: 0n });
        const qty = BigInt(f.qty);
        let pnl = null, entry = null, margin = null, lev = null;
        if (f.kind === "trade" && f.mode === 0) {
            if (b.qty === 0n) {
                b.margin = 0n;
                b.fees = 0n;
            }
            b.qty += qty;
            b.cost += qty * BigInt(f.exec);
            b.fees += BigInt(f.fee ?? "0");
            if (b.margin != null)
                b.margin = f.deposit ? b.margin + BigInt(f.deposit) : null; // margin only known if each open carried its deposit
            margin = f.deposit ? BigInt(f.deposit) : null;
            if (margin && margin > 0n)
                lev = Number(qty * BigInt(f.exec) / 1000000n) / Number(margin);
        }
        else if (f.kind === "trade" && f.mode === 1 && b.qty > 0n) {
            entry = b.cost / b.qty;
            const part = qty > b.qty ? b.qty : qty;
            const sign = f.isLong ? 1n : -1n;
            const feeShare = b.fees * part / b.qty;
            pnl = sign * (BigInt(f.exec) - entry) * part / 1000000n - feeShare;
            margin = b.margin != null && b.margin > 0n ? b.margin * part / b.qty : null;
            if (margin)
                lev = Number(part * entry / 1000000n) / Number(margin);
            b.cost -= entry * part;
            b.qty -= part;
            b.fees -= feeShare;
            if (b.margin != null)
                b.margin -= margin ?? 0n;
        }
        else if (f.kind === "liquidation") {
            for (const k of Object.keys(book))
                if (k.startsWith(`${f.sym}:`))
                    book[k] = { qty: 0n, cost: 0n, margin: 0n, fees: 0n };
        }
        return { sig: f.sig, time: f.time, kind: f.kind, sym: f.sym, mode: f.mode, isLong: f.isLong, qty: f.qty, exec: f.exec,
            entry: entry?.toString() ?? null, pnl: pnl?.toString() ?? null, margin: margin?.toString() ?? null, lev, fee: f.fee };
    });
    const open = Object.entries(book).filter(([, b]) => b.qty > 0n).map(([k, b]) => ({ sym: k.split(":")[0], isLong: k.endsWith("true"), qty: b.qty.toString(), entry: (b.cost / b.qty).toString(), margin: b.margin?.toString() ?? null, fees: b.fees.toString() }));
    return { owner, portfolio: pfl, complete: s.complete, rows: rows.reverse(), open };
}
