import { freshFetch } from "./http.js";
import { Connection, Keypair } from "@solana/web3.js";
import { assertCluster } from "../src/lean/cluster.js";
const kp = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} not configured`);
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(v)));
};
let cache: any = null;
const tfetch = ((url: any, init: any) => freshFetch(url, init, 8000)) as any;

/** Trading cluster. Default devnet. Set CLUSTER or VITE_CLUSTER to mainnet-beta when going live. */
export function clusterName(): "devnet" | "mainnet-beta" {
  const v = String(process.env.CLUSTER || process.env.VITE_CLUSTER || "mainnet-beta").toLowerCase();
  return v === "mainnet" || v === "mainnet-beta" ? "mainnet-beta" : "devnet";
}

export function env() {
  const cluster = clusterName();
  // Mainnet has no oracle key: markets are owned by the oracle adapter PDA and priced from Pyth by permissionless cranks.
  // Without KEEPER_SECRET on mainnet the server holds no signing key (paused mode: read-only RPC proxy, feed and history keep working).
  const keys = cache ?? (cache = { keeper: (cluster === "mainnet-beta" && !process.env.KEEPER_SECRET ? null : kp("KEEPER_SECRET")) as Keypair | null, oracle: cluster === "mainnet-beta" ? null : kp("ORACLE_SECRET") });
  const tradingUrl = cluster === "mainnet-beta"
    ? (process.env.MAINNET_RPC_URL || "https://api.mainnet-beta.solana.com")
    : (process.env.DEVNET_RPC_URL || "https://api.devnet.solana.com");
  return {
    ...keys,
    cluster,
    // `devnet` / `devnetUrl` are the trading cluster (devnet today, mainnet when CLUSTER is switched).
    devnet: new Connection(tradingUrl, { commitment: "confirmed", fetch: tfetch, httpAgent: false, disableRetryOnRateLimit: true }),
    mainnet: new Connection(process.env.MAINNET_RPC_URL || "https://api.mainnet-beta.solana.com", { commitment: "confirmed", fetch: tfetch, httpAgent: false, disableRetryOnRateLimit: true }),
    devnetUrl: tradingUrl,
  };
}

/** Genesis-hash guard, checked once per process: the trading RPC must be the configured cluster before anything is sent or cranked. */
let guarded: Promise<void> | null = null;
export function ensureCluster(): Promise<void> {
  if (!guarded) {
    const e = env();
    guarded = assertCluster(e.devnet, e.cluster).catch((err) => { guarded = null; throw err; });
  }
  return guarded;
}
