import { freshFetch } from "./http.js";
import { Connection, PublicKey } from "@solana/web3.js";

/** Pyth PriceUpdateV2 accounts on Solana MAINNET (sponsored push feeds, owner rec5EKMG…). Read-only. */
export const PYTH_MAINNET: Record<string, { account: string; feedId: string; coinbase: string }> = {
  SOL: { account: "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE", feedId: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d", coinbase: "SOL-USD" },
  BTC: { account: "4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo", feedId: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", coinbase: "BTC-USD" },
  ETH: { account: "42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC", feedId: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace", coinbase: "ETH-USD" },
};
const RECEIVER = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ";
export const MAX_PYTH_AGE_S = 120;

/** Parse a Pyth PriceUpdateV2 account (owner must be the Pyth receiver). Returns null if it is not a valid update for `feedId`. */
export function parsePythV2(info: { owner: PublicKey; data: Uint8Array } | null | undefined, feedId: string, nowS = Math.floor(Date.now() / 1000)) {
  if (!info || info.owner.toBase58() !== RECEIVER) return null;
  const d = Buffer.from(info.data);
  if (d.length < 134 || d.subarray(41, 73).toString("hex") !== feedId) return null;
  const price = d.readBigInt64LE(73), conf = d.readBigUInt64LE(81), expo = d.readInt32LE(89), pub = Number(d.readBigInt64LE(93));
  if (price <= 0n) return null;
  return { priceE6: toE6(price, expo), conf: Number(conf) * 10 ** expo, publishTime: pub, ageS: nowS - pub };
}

export interface Px { sym: string; priceE6: bigint; source: "pyth" | "coinbase"; ageS: number; conf?: number; account?: string }

function toE6(v: bigint, expo: number): bigint {
  const s = expo + 6;
  return s >= 0 ? v * 10n ** BigInt(s) : v / 10n ** BigInt(-s);
}

async function coinbase(product: string): Promise<bigint> {
  const r = await freshFetch(`https://api.exchange.coinbase.com/products/${product}/ticker`, { headers: { "user-agent": "wokhardt" } }, 5000);
  if (!r.ok) throw new Error(`coinbase ${product} ${r.status}`);
  const j: any = await r.json();
  return BigInt(Math.round(Number(j.price) * 1e6));
}

export async function livePrices(mainnet: Connection): Promise<Record<string, Px>> {
  const syms = Object.keys(PYTH_MAINNET);
  const now = Math.floor(Date.now() / 1000);
  let infos: any[] = [];
  try { infos = await mainnet.getMultipleAccountsInfo(syms.map((s) => new PublicKey(PYTH_MAINNET[s].account)), "confirmed"); } catch { infos = []; }
  const out: Record<string, Px> = {};
  for (let i = 0; i < syms.length; i++) {
    const sym = syms[i], meta = PYTH_MAINNET[sym], info = infos[i];
    if (info && info.owner.toBase58() === RECEIVER) {
      const d = Buffer.from(info.data);
      const fid = d.subarray(41, 73).toString("hex");
      const price = d.readBigInt64LE(73), conf = d.readBigUInt64LE(81), expo = d.readInt32LE(89), pub = Number(d.readBigInt64LE(93));
      if (fid === meta.feedId && now - pub <= MAX_PYTH_AGE_S && price > 0n) {
        out[sym] = { sym, priceE6: toE6(price, expo), source: "pyth", ageS: now - pub, conf: Number(conf) * 10 ** expo, account: meta.account };
        continue;
      }
    }
    out[sym] = { sym, priceE6: await coinbase(meta.coinbase), source: "coinbase", ageS: 0 };
  }
  return out;
}
