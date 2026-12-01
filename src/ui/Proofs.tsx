import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { BottleDots } from "./BottleDots";
import { HalftoneBg } from "./HalftoneBg";
import { useReveal } from "./Chrome";
import { conn, explorerAddr } from "./wallet";
import { CFG, SYMBOLS, type Sym } from "../engine/client";
import { parseMarket, parseDex, STATUS, LEAN_SOURCE_COMMIT } from "../lean/index";
import { fmtPx, fmtUsd, short } from "./fmt";

const THEOREMS: { name: string; file: string; says: string }[] = [
  { name: "tradeOpen_sound", file: "Proofs.lean", says: "Opening a trade conserves vault accounting and cannot touch another market's insurance or an untouched portfolio." },
  { name: "tradeReduce_sound", file: "Proofs.lean", says: "Reducing a position settles only that leg, and cannot drain more from the vault than the position accounts for." },
  { name: "depositCollateral_sound", file: "Proofs.lean", says: "A deposit credits only the depositor's portfolio, by the amount transferred in." },
  { name: "withdrawCollateral_sound", file: "Proofs.lean", says: "A withdrawal cannot pay out more than the portfolio's free capital after margin is reserved." },
  { name: "flat_portfolio_unconditionally_withdrawable", file: "Proofs.lean", says: "A portfolio with no open legs can always withdraw its remaining capital." },
  { name: "cross_margin_isolation_envelope", file: "Proofs.lean", says: "A permissionless or adversarial market cannot drain other markets, untouched users, or another market's insurance." },
  { name: "delegate_cannot_withdraw", file: "Proofs.lean", says: "A matcher or delegate bound to a portfolio cannot withdraw its collateral." },
  { name: "matcher_fill_spread_favors_lp", file: "Matcher.lean", says: "A fill against the AMM is priced at or outside the mark, so the spread favours the liquidity provider." },
  { name: "quoteAsk_ge_mark", file: "Matcher.lean", says: "The ask quote is never below the mark." },
  { name: "quoteBid_le_mark", file: "Matcher.lean", says: "The bid quote is never above the mark." },
  { name: "no_stale_market_freeze_liveness", file: "TraceProofs.lean", says: "A stale oracle cannot freeze a market indefinitely; wind-down and force-close remain reachable." },
  { name: "depositInsurance_preserves_coherent", file: "TraceProofs.lean", says: "An insurance deposit keeps the vault's conservation invariant intact." },
];

const STATUS_NAME: Record<number, string> = { 0: "Active", 1: "Wind-down", 2: "Resolved", 3: "Tombstoned" };

interface Live {
  slot: number;
  programOwner: string;
  programLamports: number;
  dex: { vaultBalance: bigint; totalCapital: bigint; totalInsurance: bigint; nextMarketId: bigint };
  markets: Record<string, { status: number; mark: bigint; oiLong: bigint; oiShort: bigint; insurance: bigint; lastOracleSlot: bigint; tradeFeeBps: bigint; imBps: bigint }>;
}

export function Proofs() {
  const [live, setLive] = useState<Live | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useReveal(live);
  useEffect(() => {
    let on = true;
    const load = async () => {
      try {
        const keys = [new PublicKey(CFG.percolator), new PublicKey(CFG.dex), ...SYMBOLS.map((s) => new PublicKey(CFG.markets[s].address))];
        const res = await conn.getMultipleAccountsInfoAndContext(keys, "confirmed");
        const [prog, dexAcc, ...mktAccs] = res.value;
        if (!prog || !dexAcc) throw new Error("Program or DEX account missing on chain");
        const dex = parseDex(Buffer.from(dexAcc.data));
        const markets: Live["markets"] = {};
        SYMBOLS.forEach((s, i) => {
          const acc = mktAccs[i];
          if (!acc) return;
          const m = parseMarket(Buffer.from(acc.data));
          markets[s] = { status: Number(m.status), mark: m.markPrice, oiLong: m.oiLong, oiShort: m.oiShort, insurance: m.insurance, lastOracleSlot: m.lastOracleSlot, tradeFeeBps: m.tradeFeeBps, imBps: m.imBps };
        });
        if (on) setLive({
          slot: res.context.slot,
          programOwner: prog.owner.toBase58(),
          programLamports: prog.lamports,
          dex: { vaultBalance: dex.vaultBalance, totalCapital: dex.totalCapital, totalInsurance: dex.totalInsurance, nextMarketId: dex.nextMarketId },
          markets,
        });
        if (on) setErr(null);
      } catch (e: any) {
        if (on) setErr(e?.message ?? "Could not read the program");
      }
    };
    load();
    const id = setInterval(load, 12_000);
    return () => { on = false; clearInterval(id); };
  }, []);

  return (
    <main className="proofs">
      <section className="hero proofs-hero">
        <HalftoneBg />
        <div className="wrap hero-grid">
          <div className="hero-copy">
            <span className="eyebrow">Proven in Lean · percolator-lean {LEAN_SOURCE_COMMIT}</span>
            <h1 className="h1">
              <span className="ln"><span>The engine is</span></span>
              <span className="ln"><span>a <em>proof</em>,</span></span>
              <span className="ln"><span>not a promise.</span></span>
            </h1>
            <p className="lede">Anatoly Yakovenko asked for Flash Trade's trading UX rebuilt on Percolator, then rewrote the engine in Lean 4 after every Rust version failed. Wokhardt is that desk, wired to the live Lean program. Formal verification is not an audit. The proofs cover the modelled invariants; they do not make the program safe to trust with funds you cannot lose.</p>
            <div className="hero-cta">
              <a href="/trade" className="btn btn-pop">Open the desk</a>
              <a className="btn ghost" href={CFG.bountyPost} target="_blank" rel="noreferrer">Toly's $4,206.90 bounty</a>
            </div>
          </div>
          <div className="hero-art"><BottleDots /></div>
        </div>
      </section>

      <section className="sec" id="live">
        <div className="wrap">
          <div className="sec-head reveal">
            <h2 className="h2">Live on <em>chain</em></h2>
            <p>Read directly from the Round 4 Lean program on Solana mainnet. Numbers below are account data, not estimates.{err ? ` ${err}.` : ""}</p>
          </div>
          <div className="live-grid reveal">
            <article className="live-card">
              <span className="ing-tag">Program</span>
              <h3>percolator-lean {LEAN_SOURCE_COMMIT}</h3>
              <p><a href={explorerAddr(CFG.percolator)} target="_blank" rel="noreferrer">{CFG.percolator}</a></p>
              <dl className="readout">
                <div><dt>Slot</dt><dd className="num">{live ? live.slot.toLocaleString() : "—"}</dd></div>
                <div><dt>Loader</dt><dd>{live ? "upgradeable BPF" : "—"}</dd></div>
                <div><dt>DEX</dt><dd><a href={explorerAddr(CFG.dex)} target="_blank" rel="noreferrer">{short(CFG.dex)}</a></dd></div>
                <div><dt>Vault USDC</dt><dd className="num">{live ? fmtUsd(live.dex.vaultBalance) : "—"}</dd></div>
                <div><dt>Total capital</dt><dd className="num">{live ? fmtUsd(live.dex.totalCapital) : "—"}</dd></div>
                <div><dt>Insurance</dt><dd className="num">{live ? fmtUsd(live.dex.totalInsurance) : "—"}</dd></div>
              </dl>
            </article>
            {SYMBOLS.map((s: Sym) => {
              const m = live?.markets[s];
              const age = m && live ? Math.max(0, live.slot - Number(m.lastOracleSlot)) : null;
              return (
                <article className="live-card" key={s}>
                  <span className="ing-tag">{m ? STATUS_NAME[m.status] ?? "Unknown" : "…"}</span>
                  <h3>{s}-PERP</h3>
                  <p><a href={explorerAddr(CFG.markets[s].address)} target="_blank" rel="noreferrer">{CFG.markets[s].address}</a></p>
                  <dl className="readout">
                    <div><dt>Mark</dt><dd className="num">{m ? fmtPx(s, m.mark) : "—"}</dd></div>
                    <div><dt>Oracle age</dt><dd className="num">{age == null ? "—" : `${age} slot${age === 1 ? "" : "s"}`}</dd></div>
                    <div><dt>Open interest</dt><dd className="num">{m ? `${fmtUsd((Number(m.oiLong) + Number(m.oiShort)) / 1e6 * (Number(m.mark) / 1e6), 0)}` : "—"}</dd></div>
                    <div><dt>Insurance</dt><dd className="num">{m ? fmtUsd(m.insurance) : "—"}</dd></div>
                    <div><dt>Initial margin</dt><dd className="num">{m ? `${Number(m.imBps) / 100}%` : "—"}</dd></div>
                    <div><dt>Trade fee</dt><dd className="num">{m ? `${Number(m.tradeFeeBps) / 100}%` : "—"}</dd></div>
                  </dl>
                </article>
              );
            })}
          </div>
          <p className="board-foot">Matcher <a href={explorerAddr(CFG.matcher)} target="_blank" rel="noreferrer">{CFG.matcher}</a> · Oracle adapter <a href={explorerAddr(CFG.adapter ?? "")} target="_blank" rel="noreferrer">{short(CFG.adapter ?? "")}</a>. Source: <a href={CFG.leanRepo} target="_blank" rel="noreferrer">aeyakovenko/percolator-lean</a>.</p>
        </div>
      </section>

      <section className="sec light-sec" id="theorems">
        <div className="wrap">
          <div className="sec-head reveal">
            <h2 className="h2">What is actually <em>proven</em></h2>
            <p>The repository states 444 public theorems and 0 sorry (Lean's word for a skipped step), with 0 custom axioms. Names below are the real theorem names in the repo, not marketing paraphrases. Formal proofs apply only to the modelled specification; they do not cover the compiler, the runtime, or unverified integrations.</p>
          </div>
          <ul className="thm-list reveal">
            {THEOREMS.map((t) => (
              <li key={t.name}>
                <code>{t.name}</code>
                <small>{t.file}</small>
                <p>{t.says}</p>
              </li>
            ))}
          </ul>
          <p className="board-foot">Full catalog: Proofs.lean, TraceProofs.lean, Matcher.lean, OracleAmmMatcher.lean, and the other proof modules in the repo. <a href={CFG.bountyPost} target="_blank" rel="noreferrer">Toly pinned a $4,206.90 bounty</a> on breaking the live market.</p>
        </div>
      </section>

      <section className="sec" id="second-vm">
        <div className="wrap">
          <div className="sec-head reveal">
            <h2 className="h2">Checked in a <em>second VM</em></h2>
            <p>We took a transaction built by this desk's own code and ran it, unsigned and never sent, through two different Solana runtimes: Agave's simulator on a public mainnet RPC, and <a href="https://github.com/MidTermDev/lean-solana-client" target="_blank" rel="noreferrer">leansol</a>, the sBPF virtual machine written in Lean 4 by MidTermDev (MIT). Both read the same mainnet accounts and the deployed program binaries.</p>
          </div>
          <div className="vm-grid reveal">
            <div className="vm-card"><small>Transaction</small><p>A first BTC long: create a portfolio, deposit 0.10 USDC, refresh legs, open against Toly's oracle AMM. 7 instructions.</p></div>
            <div className="vm-card"><small>Agave simulator</small><b>Success</b><p className="num">14,756 compute units</p></div>
            <div className="vm-card"><small>leansol (Lean sBPF VM)</small><b>Success</b><p className="num">14,756 compute units</p></div>
            <div className="vm-card"><small>Match</small><b>Same result, units and program logs</b><p>Slot 476,221,930, 1 Dec 2026, 17:48 SAST.</p></div>
          </div>
          <p className="board-foot">What this shows: two independent implementations execute the desk's transaction the same way against real state. What it does not show: that the program is safe, or that leansol is audited. leansol's own README calls it young code. We added a small <code>--rent</code> option to its <code>tx</code> command so it uses mainnet's current rent rate; the script and that patch are in the Wokhardt repo under <code>scripts/</code>.</p>
        </div>
      </section>

      <section className="sec" id="honest">
        <div className="wrap faq">
          <h2 className="h2-sm">Read this <em>first</em></h2>
          <div>
            <details open>
              <summary>Is formally verified the same as audited?</summary>
              <div className="a"><p>No. Lean checks every step of the written proofs. That is not a third-party security audit, and it does not mean the deployed program cannot lose funds. Earlier Percolator bounty markets were drained. The upgrade authority is held by the program's author, not by Wokhardt. USDC can be frozen by its issuer. This is educational, experimental software.</p></div>
            </details>
            <details>
              <summary>What does Wokhardt actually do?</summary>
              <div className="a"><p>Wokhardt is a trading interface. It builds transactions that you sign in your wallet against Toly's live Lean Percolator markets (BTC-PERP and ETH-PERP on Solana mainnet). It does not hold keys, does not take a site fee, and does not create markets or deposit liquidity on your behalf.</p></div>
            </details>
            <details>
              <summary>Where did this desk come from?</summary>
              <div className="a"><p>Toly asked people to rebuild Flash Trade's trading UX on Percolator, then rewrote the engine in Lean 4 after all 16 Rust versions were drained or had loss-of-funds bugs. The legacy Rust v16 program was closed on 30 November 2026. This desk talks only to the Lean program.</p></div>
            </details>
          </div>
        </div>
      </section>
    </main>
  );
}
