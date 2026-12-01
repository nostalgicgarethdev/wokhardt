# Wokhardt

A Flash Trade-style perpetuals desk on Anatoly Yakovenko's Lean rewrite of Percolator.

Wokhardt is a trading interface. It shows live BTC-PERP and ETH-PERP markets on Solana mainnet, and it builds transactions that you sign in your own wallet: market picker, long and short, size and leverage, a liquidation preview, a positions table with PnL, and one-click close.

It does not hold keys, does not take a site fee, and does not create markets or deposit liquidity for you.

## Built on percolator-lean

[Toly asked](https://x.com/toly/status/2126420705512444033) for Flash Trade's trading UX rebuilt on Percolator. After all 16 Rust versions of Percolator were drained or had loss-of-funds bugs, he rewrote the engine in Lean 4. The legacy Rust v16 program was closed on 30 November 2026.

This desk talks only to that Lean program:

- Program (commit `9431d62`, deployed 29 November 2026): `EUj4Jj8SY3MpkboazJWLeUMmZjCAwwaUhkAGXZQNfLnB`
- Source: [aeyakovenko/percolator-lean](https://github.com/aeyakovenko/percolator-lean)
- Client layouts and instruction builders are adapted from [aeyakovenko/percolator-cli](https://github.com/aeyakovenko/percolator-cli)

The live markets this desk reads are Toly's Round 4 BTC and ETH markets on that program, filled through the Oracle AMM matcher. A [\$4,206.90 bounty](https://x.com/toly/status/2127496047094329744) was pinned on breaking the live market.

## Formally verified is not audited

The Lean repository states 444 public theorems and 0 `sorry`. That means the written proofs have no skipped steps, and the Lean kernel checks them.

It does **not** mean the deployed program has been independently audited, and it does not mean it cannot lose funds. Formal proofs cover the modelled specification and invariants. They do not cover the compiler, the runtime, unverified integrations, or operational keys. The upgrade authority belongs to the program's author, not to Wokhardt. Earlier Percolator bounty markets were drained. USDC can be frozen by its issuer.

This software is educational and experimental. Trade only what you can afford to lose entirely. Nothing here is financial advice.

## Credit and affiliation

- Percolator, percolator-lean, and the Flash Trade prompt are Anatoly Yakovenko's.
- Flash Trade is a separate product. Wokhardt is not affiliated with Flash Trade, Anatoly Yakovenko, Solana Labs, or pump.fun.
- The dotted-bottle mark is an original Lean-violet halftone bottle, labelled Wokhardt. It is not the Wockhardt pharmaceutical mark, and this project has no connection to that company.

## Licence

The percolator-lean TypeScript client code included under `src/lean` follows the licence of [aeyakovenko/percolator-cli](https://github.com/aeyakovenko/percolator-cli). See `LICENSE-percolator-cli`.
