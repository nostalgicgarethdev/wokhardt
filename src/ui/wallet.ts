import { explorerQs, CLUSTER } from "../cluster";
import { assertLive } from "../config";
import { assertCluster } from "../lean/cluster";
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { txFor, explain } from "../engine/client";

export const conn = new Connection(`${location.origin}/api/rpc`, { commitment: "confirmed", disableRetryOnRateLimit: false, wsEndpoint: undefined });

/** Genesis-hash guard: the RPC proxy must serve the cluster this build is configured for. Checked once, before any read or signature. */
let clusterChecked: Promise<void> | null = null;
export function ensureCluster(): Promise<void> {
  if (!clusterChecked) clusterChecked = assertCluster(conn, CLUSTER).catch((e) => { clusterChecked = null; throw e; });
  return clusterChecked;
}

export interface Signer { kind: "phantom" | "oneclick"; publicKey: PublicKey; sign(tx: Transaction): Promise<Transaction> }

const BURNER_KEY = "wokhardt.oneclick.v1";
export function loadOneClick(): Signer | null {
  const raw = localStorage.getItem(BURNER_KEY);
  if (!raw) return null;
  try { return oneClickFrom(Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)))); } catch { return null; }
}
export function createOneClick(): Signer {
  const kp = Keypair.generate();
  localStorage.setItem(BURNER_KEY, JSON.stringify(Array.from(kp.secretKey)));
  return oneClickFrom(kp);
}
export function forgetOneClick() { localStorage.removeItem(BURNER_KEY); }
function oneClickFrom(kp: Keypair): Signer {
  return { kind: "oneclick", publicKey: kp.publicKey, async sign(tx) { tx.partialSign(kp); return tx; } };
}

export function phantomProvider(): any { return (window as any).phantom?.solana ?? ((window as any).solana?.isPhantom ? (window as any).solana : null); }
export async function connectPhantom(): Promise<Signer> {
  const p = phantomProvider();
  if (!p) { window.open("https://phantom.app/", "_blank"); throw new Error("Phantom not found"); }
  const r = await p.connect();
  const pk = new PublicKey(r.publicKey.toString());
  return { kind: "phantom", publicKey: pk, async sign(tx) { return await p.signTransaction(tx); } };
}

export class TxError extends Error { constructor(msg: string, public logs?: string[] | null) { super(msg); } }

/** Simulate, sign, send, and poll for confirmation (no websockets: the RPC goes through our proxy). */
export async function sendIxs(signer: Signer, ixs: TransactionInstruction[], onStage?: (s: string) => void): Promise<string> {
  onStage?.("Preparing");
  assertLive();
  await ensureCluster();
  const bh = await conn.getLatestBlockhash("confirmed");
  const tx = txFor(ixs, signer.publicKey, bh.blockhash);
  const sim = await conn.simulateTransaction(tx);
  if (sim.value.err) throw new TxError(explain(sim.value.err, sim.value.logs), sim.value.logs);
  onStage?.(signer.kind === "phantom" ? "Approve in Phantom" : "Signing");
  const signed = await signer.sign(tx);
  const raw = signed.serialize();
  onStage?.("Sending");
  const sig = await conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 });
  const t0 = Date.now();
  let lastSend = t0;
  while (Date.now() - t0 < 45_000) {
    await new Promise((r) => setTimeout(r, 600));
    const st = (await conn.getSignatureStatuses([sig])).value[0];
    if (st?.err) throw new TxError(explain(st.err));
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return sig;
    if (Date.now() - lastSend > 2500) { lastSend = Date.now(); conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {}); }
    const h = await conn.getBlockHeight("confirmed").catch(() => 0);
    if (h && h > bh.lastValidBlockHeight) break;
  }
  throw new TxError("Transaction expired, nothing was changed. Try again.");
}

export const explorer = (sig: string) => `https://explorer.solana.com/tx/${sig}${explorerQs}`;
export const explorerAddr = (a: string) => `https://explorer.solana.com/address/${a}${explorerQs}`;
