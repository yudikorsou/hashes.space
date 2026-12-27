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

## Run it on Umbrel

1. Install the node apps and let them sync. Dogecoin Core comes from its own Dogecoin community store.
2. In Umbrel, open *App Store, ⋯, Community App Stores* and add `https://github.com/yudikorsou/hashes.space`.
3. Install the explorers, then the hashes.space app. If Bitcoin Node and Bitcoin Knots are both installed, pick Knots for the BLAKE2b explorer.
4. Publish the apps so visitors can reach them, for example with the Cloudflare Tunnel app: point each public address at `http://<your Umbrel's IP>:<port>`.

The page looks for the explorers at the hashes.space addresses above. If you publish yours elsewhere, change those addresses in `demo/mempool.html` and rebuild the page.

The store also has **hashrelay** (`hashes-bitsrelay`): a relay between a miner and its pool port that logs the accepted shares and works out their real hashes. It belongs to the [miner dashboard](https://github.com/yudikorsou/miner-dashboard).

### Payout addresses of OCEAN blocks

On the Bitcoin explorer, the payout addresses of blocks mined by OCEAN are only shown to people who sign in with Discord and hold the DATUM Verified role. To set that up:

1. In the [Discord developer portal](https://discord.com/developers/applications), create an application and add the redirect `https://btc.hashes.space/auth/discord/callback`.
2. Put a file `discord.json` in the app's data folder on your Umbrel (`~/umbrel/app-data/hashes-bitcoin-explorer/`):
   `{"client_id": "…", "client_secret": "…", "guild_id": "<server id>", "role_id": "<DATUM Verified role id>", "public_url": "https://btc.hashes.space"}`
3. Restart the app. Without this file the addresses stay hidden.

## Work on the page

- **Look at it on your computer:** run `./preview.sh` and open http://localhost:4083/mempool.html
- **Change it:** edit `demo/mempool.html`, then run `./tools/build-page.sh`. That writes the page the site serves and pins its SHA-256, so the app never serves a changed or damaged copy.
- **Release it:** raise the version in `hashes-site/umbrel-app.yml` and add a release note.

| Folder | What it is |
|---|---|
| `demo/` | the page's source, its parts, the parked translations and the video narration |
| `hashes-*` | the Umbrel apps; Umbrel needs these folder names |
| `frontend/public/coins/` | the coin icons of the apps |
| `docker/`, `.github/` | the build of the Monero Explorer image |
| `tools/` | the script that builds the page |

### Build the Monero Explorer image

The image compiles the [Onion Monero Blockchain Explorer](https://github.com/moneroexamples/onion-monero-blockchain-explorer) for amd64 and arm64 and publishes it to `ghcr.io/fossmining/hashes-monero-explorer`. Add the repository secret `FOSSMINING_PACKAGES_TOKEN` (a classic personal access token of the `fossmining` account with only `write:packages`), then run *Actions → Monero explorer image → Run workflow*. It takes about an hour. Put the image reference it prints in `hashes-monero-explorer/docker-compose.yml`.

## License

hashes.space is free software under the **GNU Affero General Public License v3.0** ([LICENSE](LICENSE)). If you run a modified version for others over a network, you must offer them its source code.
