import fs from 'fs';
import path from 'path';

/**
 * The proof-of-work networks this dashboard can show, from networks.json (NETWORKS_FILE).
 *
 * hashes.space works with any proof-of-work hash function: SHA-256, Scrypt, Blake2b,
 * kHeavyHash, Equihash, RandomX, … Each network says which hash function (algo) it is
 * validated with, which blockchain it is and where its blocks come from:
 *   mempool    a mempool-style WebSocket (litecoinspace.org, the hashes.space explorers, your own mempool)
 *   node       a node's JSON-RPC (Bitcoin Core / Knots style: getblocktemplate, getblock)
 *   evm        an Ethereum-style JSON-RPC (Ethereum Classic: core-geth, Besu, Fukuii)
 *   xmrchain   a Monero onion-blockchain-explorer API (xmrchain.net or your own), fed by a synced monerod
 *   simulated  made-up blocks, for classrooms without internet or chains without an explorer
 * A miner only counts as "Connected and hashing" on a network of its own hash function.
 */
export interface NetworkConfig {
  /** unique id, e.g. "sha256" or "litecoin" ("own" is reserved for "Your node") */
  id: string;
  /** the hash function, e.g. "sha256", "scrypt", "blake2b", "kheavyhash" */
  algo: string;
  /** how the hash function is written: "SHA-256" */
  label: string;
  chain: string;
  ticker: string;
  source: 'mempool' | 'node' | 'evm' | 'xmrchain' | 'simulated';
  /** mempool: the WebSocket, e.g. wss://btcb2.hashes.space/api/v1/ws */
  wsUrl?: string;
  /** xmrchain: an onion-monero-blockchain-explorer API, e.g. https://xmr.hashes.space/api (your own) */
  apiUrl?: string;
  /** xmrchain: used only while apiUrl can't be reached, e.g. https://xmrchain.net/api */
  fallbackApiUrl?: string;
  /** shown as the data source, e.g. "btcb2.hashes.space" */
  sourceLabel?: string;
  /**
   * DATUM Compatible: blocks from these pools get an orange glow and a "DATUM Compatible" notice (pools that
   * accept miners with their own DATUM Gateway), e.g. ["OCEAN"] on Bitcoin SHA-256, ["CONVOY"] on Bitcoin Blake2b.
   */
  datumPools?: string[];
  /**
   * DATUM Verified: blocks whose pool or miner name is in this list get a green glow and a "DATUM Verified" notice:
   * DATUM Gateway verified solominers of 100% DATUM pools. Empty for now.
   */
  datumVerified?: string[];
  /** how fees are written when not sat/vB, e.g. "koinu/B" for Dogecoin (mempool sources) */
  feeUnit?: string;
  /** coin logo for the PoW picker: a path under the frontend's public folder (coins/bitcoin.png) or a URL */
  logo?: string;
  /** block page link prefix, e.g. https://btcb2.hashes.space/block/ */
  explorer?: string;
  /** node: JSON-RPC address and login (default: the BITCOIN_RPC_* settings) */
  rpcUrl?: string;
  rpcUser?: string;
  rpcPassword?: string;
  cookieFile?: string;
  /** the chain's height the simulated chain starts at (default: Bitcoin's) */
  startHeight?: number;
  /** average time between blocks, for the simulated chain (default 600) */
  blockSeconds?: number;
}

const BUILT_IN: NetworkConfig[] = [
  { id: 'blake2b', algo: 'blake2b', label: 'Blake2b', chain: 'Bitcoin Blake2b', ticker: 'BTCB2', source: 'mempool', wsUrl: 'wss://btcb2.hashes.space/api/v1/ws', sourceLabel: 'btcb2.hashes.space', explorer: 'https://btcb2.hashes.space/block/', datumPools: ['CONVOY'] },
];

/** labels for hash functions without a network in networks.json (a miner can still be set to them) */
const KNOWN_ALGOS: Record<string, string> = {
  sha256: 'SHA-256',
  scrypt: 'Scrypt',
  blake2b: 'Blake2b',
  kheavyhash: 'kHeavyHash',
  equihash: 'Equihash',
  randomx: 'RandomX',
  x11: 'X11',
  eaglesong: 'Eaglesong',
  kadena: 'Blake2s (Kadena)',
  etchash: 'ETChash',
  kawpow: 'KawPoW',
};

function load(): NetworkConfig[] {
  const file = process.env.NETWORKS_FILE ?? path.join(__dirname, '..', 'networks.json');
  let list: NetworkConfig[];
  try {
    list = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (fs.existsSync(file)) console.warn(`[networks] could not read ${file}: ${(e as Error).message}. Using Bitcoin Blake2b only.`);
    return BUILT_IN;
  }
  const seen = new Set<string>();
  const ok = (Array.isArray(list) ? list : []).filter((n) => {
    const problem =
      !n || typeof n !== 'object' ? 'not an object'
      : !/^[a-z0-9-]{1,32}$/.test(n.id ?? '') || n.id === 'own' ? 'id must be 1–32 lowercase letters, digits or "-" (not "own")'
      : seen.has(n.id) ? 'id used twice'
      : !/^[a-z0-9-]{1,32}$/.test(n.algo ?? '') ? 'algo must be 1–32 lowercase letters, digits or "-"'
      : !['mempool', 'node', 'evm', 'xmrchain', 'simulated'].includes(n.source) ? 'source must be mempool, node, evm, xmrchain or simulated'
      : n.source === 'mempool' && !/^wss?:\/\//.test(n.wsUrl ?? '') ? 'a mempool source needs a wsUrl (wss://…/api/v1/ws)'
      : n.source === 'xmrchain' && !/^https?:\/\//.test(n.apiUrl ?? '') ? 'an xmrchain source needs an apiUrl (https://xmrchain.net/api)'
      : null;
    if (problem) console.warn(`[networks] skipped ${n?.id ?? '?'}: ${problem}`);
    else seen.add(n.id);
    return !problem;
  });
  return ok.length ? ok.map((n) => ({ ...n, label: n.label || KNOWN_ALGOS[n.algo] || n.algo, chain: n.chain || n.id, ticker: n.ticker || n.id.toUpperCase() })) : BUILT_IN;
}

/**
 * MONERO_EXPLORER_URL: read Monero from your own Onion Monero Blockchain Explorer instead of xmrchain.net,
 * e.g. the hashes Monero Explorer app on your Umbrel (http://umbrel.local:4081, or where you publish it).
 */
function withOwnMoneroExplorer(list: NetworkConfig[]): NetworkConfig[] {
  const url = (process.env.MONERO_EXPLORER_URL ?? '').trim().replace(/\/+$/, '');
  if (!url) return list;
  try {
    const host = new URL(url).host;
    return list.map((n) => (n.source === 'xmrchain' ? { ...n, apiUrl: `${url}/api`, explorer: `${url}/block/`, sourceLabel: host } : n));
  } catch {
    console.warn(`[networks] MONERO_EXPLORER_URL is not a URL: ${url}`);
    return list;
  }
}

/**
 * DOGECOIN_EXPLORER_URL: the hashes Dogecoin Explorer app on your Umbrel (http://umbrel.local:4082, or where you publish it):
 * Dogecoin blocks and mempool stream from its mempool-style WebSocket.
 */
function withOwnDogecoinExplorer(list: NetworkConfig[]): NetworkConfig[] {
  const url = (process.env.DOGECOIN_EXPLORER_URL ?? '').trim().replace(/\/+$/, '');
  if (!url) return list;
  try {
    const u = new URL(url);
    const ws = `${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}${u.pathname.replace(/\/+$/, '')}/api/v1/ws`;
    return list.map((n) => (n.id === 'dogecoin' ? { ...n, wsUrl: ws, explorer: `${url}/block/`, sourceLabel: u.host } : n));
  } catch {
    console.warn(`[networks] DOGECOIN_EXPLORER_URL is not a URL: ${url}`);
    return list;
  }
}

/**
 * Find GPUs: Ravencoin (KawPoW) and Ethereum Classic (ETChash) show made-up blocks until you point them at a node:
 *   RAVENCOIN_RPC_URL (+ RAVENCOIN_RPC_USER, RAVENCOIN_RPC_PASSWORD)   a Ravencoin Core node, e.g. http://umbrel.local:8766
 *   ETC_RPC_URL                                                        an Ethereum Classic node, e.g. http://umbrel.local:8545
 */
function withOwnGpuNodes(list: NetworkConfig[]): NetworkConfig[] {
  const rvn = (process.env.RAVENCOIN_RPC_URL ?? '').trim();
  const etc = (process.env.ETC_RPC_URL ?? '').trim();
  return list.map((n) => {
    if (n.id === 'ravencoin' && rvn) return { ...n, source: 'node' as const, rpcUrl: rvn, rpcUser: process.env.RAVENCOIN_RPC_USER, rpcPassword: process.env.RAVENCOIN_RPC_PASSWORD, sourceLabel: 'your Ravencoin node' };
    if (n.id === 'ethereum-classic' && etc) return { ...n, source: 'evm' as const, rpcUrl: etc, rpcUser: process.env.ETC_RPC_USER, rpcPassword: process.env.ETC_RPC_PASSWORD, sourceLabel: 'your Ethereum Classic node' };
    return n;
  });
}

export const NETWORKS: NetworkConfig[] = withOwnGpuNodes(withOwnDogecoinExplorer(withOwnMoneroExplorer(load())));

/** the hash function of miners that don't say (DEFAULT_ALGO, else the first network's) */
export const DEFAULT_ALGO: string = process.env.DEFAULT_ALGO || NETWORKS[0].algo;

/** "SHA-256" for "sha256" */
export function algoLabel(algo: string): string {
  return NETWORKS.find((n) => n.algo === algo)?.label ?? KNOWN_ALGOS[algo] ?? algo.toUpperCase();
}

/** "Bitcoin" for "sha256" (the first network of that hash function) */
export function chainName(algo: string): string {
  return NETWORKS.find((n) => n.algo === algo)?.chain ?? (algo === 'sha256' ? 'Bitcoin' : `${algoLabel(algo)} blockchain`);
}

/** every hash function the dashboard knows: the networks' first, then the other common ones */
export function allAlgos(): { algo: string; label: string }[] {
  const ids = [...new Set([...NETWORKS.map((n) => n.algo), ...Object.keys(KNOWN_ALGOS)])];
  return ids.map((algo) => ({ algo, label: algoLabel(algo) }));
}
