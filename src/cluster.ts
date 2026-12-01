/** Cluster is env-driven. Wokhardt defaults to Solana mainnet, where the Lean Percolator program is deployed. */
export type Cluster = "devnet" | "mainnet-beta";

function readCluster(): Cluster {
  const raw = (typeof import.meta !== "undefined" && (import.meta as any).env?.VITE_CLUSTER)
    || (typeof process !== "undefined" && process.env?.CLUSTER)
    || (typeof process !== "undefined" && process.env?.VITE_CLUSTER)
    || "mainnet-beta";
  const v = String(raw).toLowerCase();
  if (v === "devnet" || v === "dev") return "devnet";
  return "mainnet-beta";
}

export const CLUSTER: Cluster = readCluster();
export const IS_MAINNET = CLUSTER === "mainnet-beta";
export const CLUSTER_LABEL = IS_MAINNET ? "Mainnet" : "Devnet";
export const explorerQs = IS_MAINNET ? "" : "?cluster=devnet";

export const explorer = (sig: string) => `https://explorer.solana.com/tx/${sig}${explorerQs}`;
export const explorerAddr = (a: string) => `https://explorer.solana.com/address/${a}${explorerQs}`;
