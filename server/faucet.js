import { pollConfirm } from "./confirm.js";
/** Devnet faucet: test dUSDC (mint authority = keeper) and a pinch of devnet SOL for fees/rent. */
import { PublicKey, SystemProgram, Transaction, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction } from "@solana/spl-token";
import cfg from "../src/devnet.json";
import { IS_MAINNET } from "../src/config.js";
export const FAUCET_USDC = 10000n * 1000000n;
export const FAUCET_SOL = 0.02;
export async function drip(devnet, keeper, to) {
    if (IS_MAINNET)
        throw new Error("faucet is devnet-only"); // dUSDC mint authority is the devnet keeper; mainnet collateral is real USDC
    const mint = new PublicKey(cfg.mint);
    const ata = getAssociatedTokenAddressSync(mint, to);
    const [solBal, ataInfo] = await Promise.all([devnet.getBalance(to, "confirmed"), devnet.getAccountInfo(ata, "confirmed")]);
    const usdcBal = ataInfo ? Buffer.from(ataInfo.data).readBigUInt64LE(64) : 0n;
    const tx = new Transaction();
    let gaveUsdc = 0n, gaveSol = 0;
    if (!ataInfo)
        tx.add(createAssociatedTokenAccountIdempotentInstruction(keeper.publicKey, ata, to, mint));
    if (usdcBal < 5000n * 1000000n) {
        tx.add(createMintToInstruction(mint, ata, keeper.publicKey, FAUCET_USDC));
        gaveUsdc = FAUCET_USDC;
    }
    if (solBal < 0.012 * LAMPORTS_PER_SOL) {
        tx.add(SystemProgram.transfer({ fromPubkey: keeper.publicKey, toPubkey: to, lamports: Math.round(FAUCET_SOL * LAMPORTS_PER_SOL) }));
        gaveSol = FAUCET_SOL;
    }
    if (!tx.instructions.length)
        return { sig: null, gaveUsdc: "0", gaveSol: 0, note: "already funded" };
    tx.feePayer = keeper.publicKey;
    const bh = await devnet.getLatestBlockhash("confirmed");
    tx.recentBlockhash = bh.blockhash;
    tx.sign(keeper);
    const sig = await devnet.sendRawTransaction(tx.serialize());
    await pollConfirm(devnet, sig, 15_000);
    return { sig, gaveUsdc: gaveUsdc.toString(), gaveSol };
}
