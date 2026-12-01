/**
 * How an account gets funded, per cluster.
 *  - devnet: the keeper-run faucet drops test dUSDC + a pinch of devnet SOL.
 *  - mainnet: there is no faucet. The user brings real USDC (and a little SOL for fees + account rent) from their own wallet.
 */
import { IS_MAINNET } from "./cluster";

export const HAS_FAUCET = !IS_MAINNET;
export const QUOTE = IS_MAINNET ? "USDC" : "dUSDC";
/** First trade creates the 976 B portfolio account: ~0.0056 SOL rent (refundable on close) plus fees. */
export const MIN_SOL = IS_MAINNET ? 0.015 : 0.005;

export const FUND_CTA = HAS_FAUCET ? "Get 10,000 test dUSDC" : "Add USDC";
export const FUND_TITLE = HAS_FAUCET ? "Get test funds" : "Add funds";

export interface FundingNeeds { needSol: boolean; needUsdc: boolean; ready: boolean }
export function fundingNeeds(s: { walletSol: number; walletUsdc: bigint; portfolio?: { capital: bigint } | null } | null): FundingNeeds {
  if (!s) return { needSol: false, needUsdc: false, ready: false };
  const needSol = s.walletSol < MIN_SOL;
  const needUsdc = s.walletUsdc === 0n && (s.portfolio?.capital ?? 0n) === 0n;
  return { needSol, needUsdc, ready: !needSol && !needUsdc };
}

/** Devnet only. Mainnet never calls the server: the server refuses with 403 as well. */
export async function requestTestFunds(address: string): Promise<{ sig?: string; gaveUsdc?: string; gaveSol?: number }> {
  if (!HAS_FAUCET) throw new Error("No faucet on mainnet. Send USDC and a little SOL to your account address.");
  const r = await fetch("/api/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? "Faucet unavailable");
  return j;
}

export const FUND_COPY = {
  oneClickIntro: HAS_FAUCET
    ? "A throwaway devnet key kept in this browser signs for you. We drop 10,000 test dUSDC and a little devnet SOL into it."
    : "A key kept in this browser signs for you, so trades go through without pop-ups. It holds real funds: send only what you are happy to trade with, and withdraw back to your own wallet when you are done.",
  fundInstructions: (address: string) =>
    `Send USDC and about ${MIN_SOL} SOL to ${address} on Solana mainnet. USDC is your trading collateral; SOL pays fees and the one-time account rent.`,
};
