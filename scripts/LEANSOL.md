# Second-VM check with leansol

`leansol-check.ts` builds the desk's open-position transaction with Wokhardt's own code, then runs it unsigned and unsent through:

1. Agave, through `simulateTransaction` on a public mainnet RPC (signature checks off), and
2. `leansol tx`, the Lean 4 sBPF virtual machine from [MidTermDev/lean-solana-client](https://github.com/MidTermDev/lean-solana-client) (MIT, see `LICENSE-lean-solana-client`).

It reports both results, compute units and program logs. No key is loaded, nothing is signed or sent.

`leansol-rent.patch` adds a `--rent N` option to `client/RunTx.lean` so the Rent sysvar matches mainnet's current rate (5,080 lamports per byte-year, threshold 1.0). Without it, leansol uses its built-in rate and reports `InsufficientFundsForRent` for the new portfolio account.

    git clone https://github.com/MidTermDev/lean-solana-client && cd lean-solana-client
    git apply /path/to/wokhardt/scripts/leansol-rent.patch
    mkdir -p build && cp bootstrap/leanc build/leanc
    ./build/leanc --whole --proven "" --kernel "" -I rt -I lib -I client -o build/leansol client/Main.lean
    cd /path/to/wokhardt && npx tsx scripts/leansol-check.ts <OWNER_PUBKEY_WITH_SOL_AND_USDC> /path/to/lean-solana-client/build/leansol

`leansol-check-2026-12-01.txt` is the run shown on /proofs, with the owner and its new portfolio address redacted.
