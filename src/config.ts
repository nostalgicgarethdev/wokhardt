import devnet from "./devnet.json";
import mainnet from "./mainnet.json";
import { CLUSTER, IS_MAINNET } from "./cluster";

export interface MarketCfg {
  address: string;
  id: number;
  adapterCfg?: string;
  pythAccount?: string;
  pythFeedId?: string;
  feedAccount?: string;
  feedProgram?: string;
  insReceipt?: string;
}
export interface NetworkCfg {
  cluster: string; leanCommit: string; percolator: string; matcher: string; mint: string; dex: string; vault: string;
  matcherCtx: string; lpPortfolio: string; keeper: string; oracleAuth: string; keeperToken: string; feeVault: string;
  adapter?: string; admin?: string; oracleAmmMatcher?: string; rewardModule?: string;
  bountyPost?: string; flashTradePost?: string; leanRepo?: string; cliRepo?: string;
  markets: Record<string, MarketCfg>;
  params: Record<string, number>;
  matcherParams: { halfSpreadBps: number; impactBps: number; maxFillQty: number };
  [k: string]: unknown;
}
const cfg: NetworkCfg = IS_MAINNET ? (mainnet as unknown as NetworkCfg) : (devnet as unknown as NetworkCfg);

/** True once every on-chain address this cluster needs is filled in. */
export const LIVE = !!(cfg.percolator && cfg.matcher && cfg.dex && cfg.vault && cfg.matcherCtx && cfg.lpPortfolio && Object.keys(cfg.markets).length > 0
  && Object.values(cfg.markets).every((m) => m.address));
/** Mainnet selected but no market addresses yet. */
export const OPENING_SOON = IS_MAINNET && !LIVE;

/** Do not block the desk: Toly's Round 4 BTC and ETH markets are active. Closing and withdrawing stay available either way. */
export const PAUSED: boolean = false;

export function assertLive(): void {
  if (!LIVE) throw new Error(`Wokhardt is not live on ${CLUSTER} yet`);
}
export default cfg;
export { CLUSTER, IS_MAINNET } from "./cluster";
export { CLUSTER_LABEL, explorerQs } from "./cluster";
