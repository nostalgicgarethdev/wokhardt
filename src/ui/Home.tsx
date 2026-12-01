import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { BottleDots } from "./BottleDots";
import { HalftoneBg } from "./HalftoneBg";
import { useReveal } from "./Chrome";
import { conn, explorerAddr } from "./wallet";
import { CFG, SYMBOLS, type Sym } from "../engine/client";
import { parseMarket, STATUS, LEAN_SOURCE_COMMIT } from "../lean/index";
import { fmtPx, fmtUsd, short } from "./fmt";
import "../home.css";

const FEATURES = [
  { n: "01", title: "Long or short, with leverage", body: "Pick a side, set a size, slide leverage up to the market's own margin cap. One panel, no ceremony." },
  { n: "02", title: "Liquidation price, up front", body: "Entry, liquidation price, fee and the room left to liquidation are on screen before you sign." },
  { n: "03", title: "One-click close", body: "Open positions sit in a live table with mark and PnL. Closing is a single transaction your wallet signs." },
];

const THEOREMS = [
  { name: "tradeOpen_sound", says: "Opening a trade conserves vault accounting." },
  { name: "withdrawCollateral_sound", says: "A withdrawal cannot pay out more than your free capital after margin." },
  { name: "cross_margin_isolation_envelope", says: "A hostile market cannot drain other markets, other users, or their insurance." },
  { name: "matcher_fill_spread_favors_lp", says: "AMM fills are priced at or outside the mark." },
  { name: "delegate_cannot_withdraw", says: "A matcher or delegate bound to a portfolio cannot withdraw its collateral." },
];

interface Mkt { status: number; mark: bigint; oiLong: bigint; oiShort: bigint }

export function EnterDesk({ className = "btn" }: { className?: string }) {
  return <a href="/trade" className={className}>Enter the desk</a>;
}

export function Home() {
  const [markets, setMarkets] = useState<Record<string, Mkt> | null>(null);
  const [err, setErr] = useState(false);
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
        if (on) setMarkets(out);
      } catch { if (on) setErr(true); }
    })();
    return () => { on = false; };
  }, []);

  const active = (s: Sym) => markets?.[s]?.status === STATUS.ACTIVE;
  const anyActive = SYMBOLS.some((s) => active(s));
  const pill = anyActive ? "BTC and ETH perps live on Solana mainnet" : err ? "Solana mainnet" : markets ? "Markets not open right now" : "Reading Solana mainnet";

  return (
    <main className="lp">
      <section className="lp-hero">
        <HalftoneBg gap={16} />
        <div className="wrap lp-hero-in">
          <div className="lp-mark"><img src="/w3-hero.webp" width={640} height={640} alt="Wokhardt mark: a painted W inside a brushed ring" /></div>
          <span className={`lp-pill ${anyActive ? "on" : ""}`}><i />{pill}</span>
          <h1 className="lp-h1">
            <span className="ln"><span>Flash Trade's feel,</span></span>
            <span className="ln"><span>on <em>proven code.</em></span></span>
          </h1>
          <p className="lp-lede">
            Toly <a href={CFG.flashTradePost} target="_blank" rel="noreferrer">asked</a> for Flash Trade's UX on Percolator. The Rust versions got drained, so he rewrote the engine in Lean 4. Wokhardt is the desk on top of it.
          </p>
          <div className="lp-cta">
            <EnterDesk className="lp-btn primary" />
            <a href="/proofs" className="lp-btn">Read the proofs</a>
          </div>
          <p className="lp-meta">
            <span>Program</span> <a href={explorerAddr(CFG.percolator)} target="_blank" rel="noreferrer">{short(CFG.percolator)}</a>
            <b>·</b><span>percolator-lean</span> <a href={CFG.leanRepo} target="_blank" rel="noreferrer">{LEAN_SOURCE_COMMIT}</a>
          </p>
        </div>
        <div className="wrap lp-shot-wrap">
          <figure className="lp-shot">
            <div className="lp-shot-bar"><span /><span /><span /><em>wokhardt.click/trade</em></div>
            <a href="/trade" aria-label="Open the desk">
              <img src="/desk-preview.webp" srcSet="/desk-preview-sm.webp 1320w, /desk-preview.webp 2640w" sizes="(max-width: 1240px) 100vw, 1200px" width={2640} height={1512} alt="The Wokhardt trading desk: BTC-PERP chart, long and short toggle, leverage slider and liquidation price" />
            </a>
          </figure>
          <figcaption className="lp-cap">The desk, captured from the live site.</figcaption>
        </div>
      </section>

      <section className="lp-sec lp-feat">
        <div className="wrap lp-split">
          <div className="reveal">
            <span className="lp-eyebrow">The desk</span>
            <h2 className="lp-h2">One panel.<br /><em>No ceremony.</em></h2>
          </div>
          <ol className="lp-rows">
            {FEATURES.map((f) => (
              <li className="reveal" key={f.n}>
                <span className="lp-n">{f.n}</span>
                <div><h3>{f.title}</h3><p>{f.body}</p></div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="lp-proof">
        <HalftoneBg gap={18} strength={0.8} />
        <div className="wrap lp-proof-in">
          <div className="lp-proof-art reveal"><BottleDots /></div>
          <div className="lp-proof-copy">
            <span className="lp-eyebrow">Proven in Lean</span>
            <h2 className="lp-h2 reveal">Every rule the engine runs on, <em>proven.</em></h2>
            <dl className="lp-figs reveal">
              <div><dt>public theorems</dt><dd>444</dd></div>
              <div><dt>sorry</dt><dd>0</dd></div>
              <div><dt>custom axioms</dt><dd>0</dd></div>
            </dl>
            <p className="lp-src">Counts as stated in the <a href={CFG.leanRepo} target="_blank" rel="noreferrer">percolator-lean</a> repo. "Sorry" is Lean's word for a skipped proof step.</p>
            <ul className="lp-thms reveal">
              {THEOREMS.map((t) => <li key={t.name}><code>{t.name}</code><p>{t.says}</p></li>)}
            </ul>
            <p className="lp-caveat">Formally verified is not audited. The proofs cover the modelled spec, not the compiler, the runtime, or this website.</p>
            <a className="lp-link" href="/proofs">See all the proofs and the live chain read</a>
          </div>
        </div>
      </section>

      <section className="lp-sec lp-live">
        <div className="wrap">
          <div className="lp-head reveal">
            <span className="lp-eyebrow">On chain now</span>
            <h2 className="lp-h2">Toly's markets. <em>Your wallet.</em></h2>
            <p>BTC and ETH perpetuals run on Toly's Round 4 Lean program on Solana mainnet. Wokhardt didn't create them and holds no admin key.</p>
          </div>
          <div className="lp-mkts reveal">
            {SYMBOLS.map((s) => {
              const m = markets?.[s];
              const open = m && m.status === STATUS.ACTIVE;
              const oi = m ? (Number(m.oiLong) + Number(m.oiShort)) / 1e6 * (Number(m.mark) / 1e6) : 0;
              return (
                <a className="lp-mkt" href="/trade" key={s}>
                  <div className="lp-mkt-top"><h3>{s}-PERP</h3><span className={`lp-st ${open ? "on" : ""}`}>{open ? "Active" : m ? "Not open" : err ? "Unavailable" : "Reading"}</span></div>
                  <div className="lp-mkt-px num">{m ? fmtPx(s, m.mark) : "—"}</div>
                  <div className="lp-mkt-sub"><span>On-chain mark</span><span className="num">OI {m ? fmtUsd(oi, 0) : "—"}</span></div>
                </a>
              );
            })}
          </div>
          <div className="lp-trust reveal">
            <div><h3>No keys held</h3><p>Wokhardt never takes custody. Collateral sits in the program's vault, not with us.</p></div>
            <div><h3>Your wallet signs</h3><p>Every deposit, open and close is a transaction you sign against the Lean program.</p></div>
            <div><h3>Not an audit</h3><p>Books are small and collateral is real USDC. Trade only what you can afford to lose.</p></div>
          </div>
        </div>
      </section>

      <section className="lp-end">
        <div className="wrap lp-end-in reveal">
          <p className="lp-bounty">Toly put <a href={CFG.bountyPost} target="_blank" rel="noreferrer">$4,206.90</a> on breaking the live program.</p>
          <h2 className="lp-h2">Trade on <em>proven code.</em></h2>
          <div className="lp-cta"><EnterDesk className="lp-btn primary" /><a className="lp-btn" href={explorerAddr(CFG.percolator)} target="_blank" rel="noreferrer">Program on Solana</a></div>
        </div>
      </section>
    </main>
  );
}
