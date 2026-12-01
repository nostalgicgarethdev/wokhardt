import { freshFetch } from "./http.js";
import { PublicKey } from "@solana/web3.js";
import { env, ensureCluster } from "./env.js";
import { OPENING_SOON, IS_MAINNET } from "../src/config.js";
import { crank } from "./keeper.js";
import { drip } from "./faucet.js";
const json = (res, code, body, cache = "no-store") => {
    res.statusCode = code;
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", cache);
    res.end(JSON.stringify(body));
};
async function readBody(req) {
    if (req.body !== undefined)
        return typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body;
    const chunks = [];
    for await (const c of req)
        chunks.push(c);
    const s = Buffer.concat(chunks).toString("utf8");
    return s ? JSON.parse(s) : {};
}
const scrub = (e) => String(e?.message ?? e).replace(/https?:\/\/[^\s"]+/g, "<rpc>").slice(0, 300);
let crankInflight = null;
let lastCrank = null;
export async function crankHandler(req, res) {
    try {
        if (OPENING_SOON)
            return json(res, 503, { error: "Mainnet opening soon" });
        await ensureCluster();
        const e = env();
        if (!e.keeper)
            return json(res, 503, { error: "Trading paused" });
        if (lastCrank && Date.now() - lastCrank.at < 4000)
            return json(res, 200, { ...lastCrank.result, cached: true });
        if (!crankInflight)
            crankInflight = crank(e.devnet, e.mainnet, e.keeper, e.oracle, { minAgeSlots: 25, maxRounds: 6, budgetMs: 20_000 }).finally(() => { crankInflight = null; });
        const result = await Promise.race([crankInflight, new Promise((_, rej) => setTimeout(() => rej(new Error("crank busy, try again")), 24_000))]);
        lastCrank = { at: Date.now(), result };
        json(res, 200, result);
    }
    catch (err) {
        json(res, 500, { error: scrub(err) });
    }
}
const dripSeen = new Map();
export async function faucetHandler(req, res) {
    try {
        if (req.method !== "POST")
            return json(res, 405, { error: "POST only" });
        // No faucet on mainnet: funding is a real USDC (and a little SOL) transfer from the user's own wallet.
        if (IS_MAINNET)
            return json(res, 403, { error: "No faucet on mainnet. Send USDC and a little SOL to your account address." });
        await ensureCluster();
        const body = await readBody(req);
        const to = new PublicKey(String(body.address));
        const last = dripSeen.get(to.toBase58()) ?? 0;
        if (Date.now() - last < 30_000)
            return json(res, 429, { error: "Faucet used a moment ago, try again shortly" });
        dripSeen.set(to.toBase58(), Date.now());
        const r = await drip(env().devnet, env().keeper, to);
        json(res, 200, r);
    }
    catch (err) {
        json(res, 500, { error: scrub(err) });
    }
}
const ALLOWED = new Set(["getAccountInfo", "getMultipleAccounts", "getLatestBlockhash", "sendTransaction", "simulateTransaction", "getSignatureStatuses", "getBalance", "getSlot", "getGenesisHash", "getMinimumBalanceForRentExemption", "getTokenAccountBalance", "getBlockHeight", "getEpochInfo", "getFeeForMessage", "isBlockhashValid", "getRecentPrioritizationFees", "getVersion"]);
export async function rpcHandler(req, res) {
    try {
        if (req.method !== "POST")
            return json(res, 405, { error: "POST only" });
        const body = await readBody(req);
        const list = Array.isArray(body) ? body : [body];
        if (list.length > 10 || list.some((c) => !ALLOWED.has(c?.method)))
            return json(res, 403, { error: "method not allowed" });
        if (OPENING_SOON)
            return json(res, 503, { error: "Mainnet opening soon" });
        if (list.some((c) => c?.method !== "getGenesisHash"))
            await ensureCluster(); // the proxy only ever talks to the configured cluster
        const r = await freshFetch(env().devnetUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, 20_000);
        const text = await r.text();
        res.statusCode = r.status;
        res.setHeader("content-type", "application/json");
        res.setHeader("cache-control", "no-store");
        res.end(text);
    }
    catch (err) {
        json(res, 500, { error: scrub(err) });
    }
}
const PRODUCTS = { SOL: "SOL-USD", BTC: "BTC-USD", ETH: "ETH-USD" };
export async function candlesHandler(req, res) {
    try {
        const u = new URL(req.url ?? "/", "http://x");
        const sym = (u.searchParams.get("sym") ?? "SOL").toUpperCase();
        const g = [60, 300, 900, 3600, 21600, 86400].includes(Number(u.searchParams.get("g"))) ? Number(u.searchParams.get("g")) : 300;
        const p = PRODUCTS[sym];
        if (!p)
            return json(res, 400, { error: "unknown market" });
        const r = await freshFetch(`https://api.exchange.coinbase.com/products/${p}/candles?granularity=${g}`, { headers: { "user-agent": "wokhardt" } });
        if (!r.ok)
            return json(res, 502, { error: `upstream ${r.status}` });
        const rows = await r.json();
        const stats = await freshFetch(`https://api.exchange.coinbase.com/products/${p}/stats`, { headers: { "user-agent": "wokhardt" } }, 6000).then((x) => x.ok ? x.json() : null).catch(() => null);
        json(res, 200, { source: "coinbase", product: p, granularity: g, candles: rows.map(([t, low, high, open, close, vol]) => ({ time: t, open, high, low, close, vol })).reverse(), stats }, "public, s-maxage=20, stale-while-revalidate=60");
    }
    catch (err) {
        json(res, 500, { error: scrub(err) });
    }
}
import { feed, history } from "./chain.js";
export async function feedHandler(_req, res) {
    try {
        if (OPENING_SOON)
            return json(res, 503, { error: "Mainnet opening soon" });
        json(res, 200, await feed(), "public, max-age=5, s-maxage=15, stale-while-revalidate=60");
    }
    catch (err) {
        json(res, 500, { error: scrub(err) });
    }
}
export async function historyHandler(req, res) {
    try {
        if (OPENING_SOON)
            return json(res, 503, { error: "Mainnet opening soon" });
        const owner = new URL(req.url ?? "/", "http://x").searchParams.get("owner") ?? "";
        try {
            new PublicKey(owner);
        }
        catch {
            return json(res, 400, { error: "owner must be a base58 address" });
        }
        json(res, 200, await history(owner), "public, max-age=5, s-maxage=10, stale-while-revalidate=30");
    }
    catch (err) {
        json(res, 500, { error: scrub(err) });
    }
}
