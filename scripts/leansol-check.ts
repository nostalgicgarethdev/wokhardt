/**
 * Cross-check a Wokhardt-built open-position transaction on two independent runtimes, without sending it:
 *   1. Solana RPC simulateTransaction (Agave), signature checks off.
 *   2. leansol tx — the Lean 4 sBPF virtual machine from MidTermDev/lean-solana-client (MIT),
 *      fed the same transaction, the same account state read at one slot, and the on-chain program binaries.
 * No key is loaded and nothing is signed or sent. The owner is a public wallet address used only as a simulation input.
 *
 *   npx tsx scripts/leansol-check.ts <OWNER_PUBKEY> [LEANSOL_BIN]
 */
import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { snapshot, buildOpen, CFG } from "../src/engine/client";

const RPC = process.env.CHECK_RPC ?? "https://api.mainnet-beta.solana.com";
const owner = new PublicKey(process.argv[2]);
const LEANSOL = process.argv[3] ?? "leansol";
const conn = new Connection(RPC, "confirmed");
const UPGRADEABLE = "BPFLoaderUpgradeab1e11111111111111111111111";
const BUILTIN = new Set(["11111111111111111111111111111111", "ComputeBudget111111111111111111111111111111", "Sysvar1nstructions1111111111111111111111111", "SysvarC1ock11111111111111111111111111111111", "SysvarRent111111111111111111111111111111111"]);

async function main() {
  const s = await snapshot(conn, owner);
  const m = s.markets.BTC;
  const mark = m.markPrice;
  const qty = BigInt(CFG.matcherParams?.maxFillQty ?? 1) > 0n ? 1n : 1n;
  const ixs = await buildOpen(conn, s, owner, { sym: "BTC", isLong: true, qty, limitPrice: (mark * 102n) / 100n, deposit: s.portfolio ? 0n : 100_000n });
  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  const tx = new Transaction(); tx.add(...ixs); tx.feePayer = owner; tx.recentBlockhash = blockhash;
  const wire = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
  const b64 = wire.toString("base64");

  // Agave
  const sim: any = await (conn as any)._rpcRequest("simulateTransaction", [b64, { encoding: "base64", sigVerify: false, commitment: "confirmed" }]);
  const agave = sim.result.value; const simSlot = sim.result.context.slot;

  // Same accounts, one slot
  const keys = tx.compileMessage().accountKeys;
  const infos = (await conn.getMultipleAccountsInfoAndContext(keys, { commitment: "confirmed", minContextSlot: simSlot })).value;
  const dir = mkdtempSync(join(tmpdir(), "leansol-"));
  const args = ["tx", b64, "--no-verify", "--slot", String(simSlot)];
  // Mainnet's current Rent sysvar (5,080 lamports per byte-year, threshold 1.0). leansol's default is the older 3,480 x 2.
  const rent = await conn.getAccountInfo(new PublicKey("SysvarRent111111111111111111111111111111111"), "confirmed");
  // Needs the --rent option (a 10-line addition to client/RunTx.lean, see scripts/leansol-rent.patch).
  args.push("--rent", String(Buffer.from(rent!.data).readBigUInt64LE(0)));
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i].toBase58(), a = infos[i];
    if (!a || BUILTIN.has(k)) continue;
    if (a.executable) {
      let elf = Buffer.from(a.data);
      if (a.owner.toBase58() === UPGRADEABLE) {
        const pd = new PublicKey(elf.subarray(4, 36));
        const pdi = await conn.getAccountInfo(pd, "confirmed");
        elf = Buffer.from(pdi!.data).subarray(45);
      }
      const f = join(dir, `${k}.so`); writeFileSync(f, elf); args.push("--program", `${k}=${f}`);
      continue;
    }
    const ownerStr = a.owner.toBase58() === "11111111111111111111111111111111" ? "system" : a.owner.toBase58();
    args.push("--account", `${k}:${ownerStr}:${a.lamports}:${Buffer.from(a.data).toString("hex")}`);
  }
  let lean = "";
  try { lean = execFileSync(LEANSOL, args, { encoding: "utf8", maxBuffer: 64 << 20 }); }
  catch (e: any) { lean = (e.stdout ?? "") + (e.stderr ?? "") + `\n(exit ${e.status})`; }

  const leanLogs = lean.split("\n").filter((l) => l.startsWith("log ")).map((l) => l.slice(4).trim());
  const agaveLogs = (agave.logs ?? []).filter((l: string) => l.startsWith("Program log: ")).map((l: string) => l.slice(13).trim());
  const leanUnits = Number((lean.match(/units\s+([\d,]+)/)?.[1] ?? "0").replace(/,/g, ""));
  const leanResult = lean.match(/result\s+(.+)/)?.[1]?.trim();
  console.log("SUMMARY " + JSON.stringify({ slot: simSlot, agave: { ok: agave.err == null, units: agave.unitsConsumed }, leansol: { result: leanResult, units: leanUnits }, sameUnits: leanUnits === agave.unitsConsumed, sameProgramLogs: JSON.stringify(leanLogs) === JSON.stringify(agaveLogs) }));
  console.log(JSON.stringify({ slot: simSlot, instructions: ixs.length, bytes: wire.length, agave: { err: agave.err, units: agave.unitsConsumed, logs: agave.logs?.length } }, null, 1));
  console.log("--- agave logs (tail) ---\n" + (agave.logs ?? []).slice(-8).join("\n"));
  console.log("--- leansol ---\n" + lean.split("\n").filter((l) => !/^account .*\(unchanged\)/.test(l)).slice(0, 60).join("\n"));
}
main().catch((e) => { console.error(e); process.exit(1); });
