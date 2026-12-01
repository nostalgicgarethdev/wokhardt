import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { BottleDots } from "./BottleDots";
import { HalftoneBg } from "./HalftoneBg";
import { useReveal } from "./Chrome";
import { conn, explorerAddr } from "./wallet";
import { CFG, SYMBOLS, type Sym } from "../engine/client";
import { parseMarket, STATUS, LEAN_SOURCE_COMMIT } from "../lean/index";
import { fmtPx, fmtUsd } from "./fmt";

const FEATURES = [
  { n: "01", title: "Long or short, with leverage", body: "Pick a side, set a size, and slide leverage up to the market's own initial-margin cap. The desk is built to feel like Flash Trade: one panel, no ceremony." },
  { n: "02", title: "Liquidation price, up front", body: "Before you sign, you see the expected entry, the liquidation price, the fee and the room left to that price. Nothing is hidden behind a confirmation." },
  { n: "03", title: "Positions, and a one-click close", body: "Open legs land in a live table with mark, PnL and liquidation. Close is a single user-signed transaction against the Lean program. Wokhardt never holds the key." },
  { n: "04", title: "Every rule, proven in Lean", body: "The engine is percolator-lean: 444 public theorems, 0 sorry, 0 custom axioms. Formal verification is not an audit. The proofs cover the modelled invariants, not the compiler, the runtime, or this website." },
];

const THEOREMS = [
  { name: "tradeOpen_sound", says: "Opening a trade conserves vault accounting and cannot touch another market's insurance or an untouched portfolio." },
  { name: "tradeReduce_sound", says: "Reducing a position settles only that leg, and cannot drain more from the vault than the position accounts for." },
  { name: "withdrawCollateral_sound", says: "A withdrawal cannot pay out more than the portfolio's free capital after margin is reserved." },
  { name: "cross_margin_isolation_envelope", says: "A permissionless or adversarial market cannot drain other markets, untouched users, or another market's insurance." },
  { name: "matcher_fill_spread_favors_lp", says: "A fill against the AMM is priced at or outside the mark, so the spread favours the liquidity provider." },
  { name: "delegate_cannot_withdraw", says: "A matcher or delegate bound to a portfolio cannot withdraw its collateral." },
];

interface Mkt { status: number; mark: bigint; oiLong: bigint; oiShort: bigint }

export function EnterDesk({ className = "btn" }: { className?: string }) {
  return <a href="/trade" className={className}>Enter the desk</a>;
}

export function Home() {
  const [markets, setMarkets] = useState<Record<string, Mkt> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useReveal(markets);
  useEffect(() => {
    let on = true;
    (async () => {
      try {
        const keys = SYMBOLS.map((s) => new PublicKey(CFG.markets[s].address));
        const res = await conn.getMultipleAccountsInfo(keys, "confirmed");
        const out: Record<string, Mkt> = {};
        SYMBOLS.forEach((s, i) => {
          const acc = res[i];
          if (!acc) return;
          const m = parseMarket(Buffer.from(acc.data));
          out[s] = { status: Number(m.status), mark: m.markPrice, oiLong: m.oiLong, oiShort: m.oiShort };
        });
        if (on) { setMarkets(out); setErr(null); }
      } catch (e: any) {
        if (on) setErr(e?.message ?? "Could not read the markets");
      }
    })();
    return () => { on = false; };
  }, []);

  const active = (s: Sym) => markets?.[s]?.status === STATUS.ACTIVE;
  const anyActive = SYMBOLS.some((s) => active(s));
  const anyKnown = markets != null && SYMBOLS.some((s) => markets[s]);

  return (
    <main className="home">
      <section className="hero home-hero">
        <HalftoneBg />
        <div className="wrap hero-grid">
          <div className="hero-copy">
            <span className="eyebrow">Wokhardt · percolator-lean {LEAN_SOURCE_COMMIT}</span>
            <h1 className="h1">
              <span className="ln"><span>Flash Trade's feel,</span></span>
              <span className="ln"><span>on <em>proven code.</em></span></span>
            </h1>
            <p className="lede">Anatoly Yakovenko asked for Flash Trade's trading UX rebuilt on Percolator. The Rust versions were drained. He rewrote the engine in Lean 4. This desk runs on that live Lean program.</p>
            <div className="hero-cta">
              <EnterDesk className="btn btn-pop" />
              <a href="/proofs" className="btn ghost">Read the proofs</a>
            </div>
          </div>
          <div className="hero-art"><BottleDots /></div>
        </div>
      </section>

      <section className="sec home-features">
        <div className="wrap">
          <div className="sec-head reveal">
            <h2 className="h2">A desk, not a brochure.</h2>
            <p>The trading screen is the product. Proofs and the bounty sit behind it, in the open, for anyone who wants to read what is actually claimed.</p>
          </div>
          <div className="home-feat-grid">
            {FEATURES.map((f) => (
              <article className="home-feat reveal" key={f.n}>
                <span className="home-feat-n">{f.n}</span>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="sec home-theorems">
        <div className="wrap">
          <div className="sec-head reveal">
            <h2 className="h2">What Lean actually <em>proves</em></h2>
            <p>These are real theorem names from percolator-lean, not marketing paraphrases. Formal proofs apply only to the modelled specification.</p>
          </div>
          <ul className="home-thm-grid reveal">
            {THEOREMS.map((t) => (
              <li key={t.name}>
                <strong>{t.name}</strong>
                <p>{t.says}</p>
              </li>
            ))}
          </ul>
          <p className="home-more"><a href="/proofs">The full list, and the live chain read, are on Proven in Lean.</a></p>
        </div>
      </section>

      <section className="sec home-bounty">
        <div className="wrap home-bounty-row reveal">
          <div>
            <span className="eyebrow">Toly's bounty</span>
            <h2 className="h2">$4,206.90 on breaking the live market.</h2>
            <p>Anatoly pinned a bounty to the Lean program itself. Wokhardt is a desk in front of that program, not a custodian and not the bounty sponsor.</p>
          </div>
          <a className="btn btn-pop" href={CFG.bountyPost} target="_blank" rel="noreferrer">Read the bounty post</a>
        </div>
      </section>

      <section className="sec home-status">
        <div className="wrap">
          <div className="sec-head reveal">
            <h2 className="h2">What is actually <em>live</em></h2>
            <p>
              {err && !anyKnown
                ? "The desk could not read the markets just now. On chain, BTC and ETH perpetuals already exist on Toly's Round 4 Lean program; this page will show their status when the read succeeds."
                : anyActive
                  ? "BTC and ETH perpetuals are active on Toly's Round 4 Lean program on Solana mainnet. Wokhardt did not create those markets, and does not hold an admin key or custody funds."
                  : anyKnown
                    ? "The Lean program is on mainnet, but the desk is not treating a market as open right now. Wokhardt did not create these markets."
                    : "Reading Toly's live markets…"}
            </p>
          </div>
          <div className="home-status-grid reveal">
            {SYMBOLS.map((s) => {
              const m = markets?.[s];
              const open = m && m.status === STATUS.ACTIVE;
              const oi = m ? (Number(m.oiLong) + Number(m.oiShort)) / 1e6 * (Number(m.mark) / 1e6) : 0;
              return (
                <article className="home-status-card" key={s}>
                  <span className={`home-dot ${open ? "on" : ""}`}>{open ? "Active" : m ? "Not open" : "…"}</span>
                  <h3>{s}-PERP</h3>
                  <dl>
                    <div><dt>Mark</dt><dd className="num">{m ? fmtPx(s, m.mark) : "—"}</dd></div>
                    <div><dt>Open interest</dt><dd className="num">{m ? fmtUsd(oi, 0) : "—"}</dd></div>
                  </dl>
                </article>
              );
            })}
            <article className="home-status-card note">
              <h3>Read this first</h3>
              <p>Formal verification is not an audit. Books are small. Collateral is real USDC. Trade only what you can afford to lose.</p>
            </article>
          </div>
          <div className="home-status-cta reveal">
            <EnterDesk className="btn btn-pop" />
            <a className="btn ghost" href={explorerAddr(CFG.percolator)} target="_blank" rel="noreferrer">Program on Solana</a>
          </div>
        </div>
      </section>
    </main>
  );
}
