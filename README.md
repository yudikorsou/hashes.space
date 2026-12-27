# hashes.space

**A live view of how blocks are built and mined, read from your own nodes.**

hashes.space is a mempool website for four proof-of-work chains: Bitcoin SHA-256, Bitcoin BLAKE2b, Monero and Dogecoin. This repository holds the website, the block explorers behind it, and the Umbrel app store to run them yourself.

Looking for the dashboard that shows what your own miners are doing? That is a separate project: [miner-dashboard](https://github.com/yudikorsou/miner-dashboard).

## What the page shows

A fan splits the page in two:

- **Inside the miners** (left): how the next block comes to be, in four live steps, from ranking the waiting transactions to the candidate block that is being hashed.
- **The blockchain** (right): the latest mined blocks. Click one to open it in the explorer.

Below the blocks are the mining pools, the solominers and a hashrate calculator.

### The glow around a block

The glow tells you who built the block's template, the list of transactions inside:

| Glow | Who builds the block | Chains |
|---|---|---|
| Green: Decentralised | solominers on their own node | none awarded yet |
| Blue: DATUM/TIDES | miners in a pool, with DATUM Gateway | Bitcoin SHA-256 (OCEAN), Bitcoin BLAKE2b (CONVOY, Omega Pool) |
| Orange: Stratum V2 | miners in a pool, with their own node | Bitcoin SHA-256 |
| Orange: P2Pool | P2Pool miners on their own Monero node | Monero |
| Red: Centralised | the mining pool | all four |

## Where the data comes from

Every chain has its own node and its own explorer, and the page reads the blocks only from those explorers. While an explorer does not answer, or its node is still syncing, that chain shows simulated blocks and the page says so.

| App | Folder | Runs on | Port | Public address |
|---|---|---|---|---|
| hashes.space (the page) | `hashes-site` | Bitcoin and Monero node apps | 4083 | your choice |
| Bitcoin Explorer | `hashes-bitcoin-explorer` | Bitcoin Node | 4084 | btc.hashes.space |
| Bitcoin BLAKE2b Explorer | `hashes-btcb2-explorer` | Bitcoin Knots | 4085 | btcb2.hashes.space |
| Dogecoin Explorer | `hashes-dogecoin-explorer` | Dogecoin Core | 4082 | doge.hashes.space |
| Monero Explorer | `hashes-monero-explorer` | Monero Node | 4081 | xmr.hashes.space |

A pruned node is enough for both Bitcoin chains.


## License

hashes.space is free software under the **GNU Affero General Public License v3.0** ([LICENSE](LICENSE)). If you run a modified version for others over a network, you must offer them its source code.
