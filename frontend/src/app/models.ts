import type { MinerAction, MinerSettings, PoolStrategy, SettingsGroupId } from './lib/settings-schema';
export type { MinerAction, MinerSettings, PoolStrategy, SettingsGroupId } from './lib/settings-schema';

// Mirror of backend/src/types.ts – keep the two in sync (or move to a shared package).
// Shared, normalised data model. Every chain source (a mempool-style explorer,
// Bitcoin Core, Bitcoin Knots, simulator) is mapped onto these shapes so the
// frontend never needs to know where the data came from.

/** Proof-of-work hash function a network is validated with. */
/** Proof-of-work hash function, e.g. "sha256", "scrypt", "blake2b" (the backend's networks.json lists them). */
export type HashAlgo = string;

/** Which blockchain stream a page shows: the two public ones, or the account's own node. */
export type NetworkId = string;

export interface NetworkInfo {
  id: NetworkId;
  algo: HashAlgo;
  label: string; // "SHA-256"
  chain: string; // "Bitcoin"
  ticker: string; // "BTC"
  source: string; // "btcb2.hashes.space", "Your node (Bitcoin Knots)"
  /** block page link prefix, if the stream has a public explorer */
  explorerBlockUrl?: string;
  /** coin logo shown in the PoW picker, e.g. coins/bitcoin.png */
  logo?: string;
}

/** "Connect your own node and Electrum server" – per account. */
export interface OwnNodeConfig {
  algo: HashAlgo;
  /** Bitcoin Core / Bitcoin Knots JSON-RPC, e.g. http://192.168.1.20:8332 */
  rpcUrl?: string;
  rpcUser?: string;
  rpcPassword?: string;
  /** Electrum server (Electrs, Fulcrum, ElectrumX) */
  electrumHost?: string;
  electrumPort?: number;
  electrumTls?: boolean;
}

export interface ChainBlock {
  height: number;
  hash: string;
  timestamp: number; // unix seconds
  txCount: number;
  size: number; // bytes
  weight: number; // WU
  medianFee: number; // sat/vB
  feeRange: number[]; // [min, ..., max] sat/vB
  totalFees: number; // sats
  pool?: string;
  /** 'verified': green glow, "DATUM Verified" (verified solominer of a 100% DATUM pool); 'compatible': orange glow, "DATUM Compatible" (OCEAN, CONVOY) */
  datum?: 'verified' | 'compatible' | 'centralised'; // 'centralised': red glow, any other pool
  /** true when the source can't tell size, tx count or fees (Electrum-only) */
  partial?: boolean;
  version?: number;
  bits?: string;
}

export interface ProjectedBlock {
  index: number; // 0 = the block currently being mined
  nTx: number; // 0 when unknown (Electrum fee histogram)
  vsize: number;
  /** real size in bytes, when vsize is only the fill level (Monero) */
  bytes?: number;
  medianFee: number;
  feeRange: number[];
  totalFees: number;
}

export interface ChainState {
  source: string; // human readable, e.g. "btcb2.hashes.space" or "Bitcoin Knots @ 10.0.0.5"
  network: string;
  tipHeight: number;
  blocks: ChainBlock[]; // newest first
  projected: ProjectedBlock[]; // next block first
  updatedAt: number;
  /** the node's block template: the header of the block being hashed and its reward */
  template?: {
    previousblockhash: string; version: number; bits: string; curtime: number; height: number; coinbasevalue: number;
    /** the best transactions the node put in the block, highest fee rate first (only when the node tells them) */
    txs?: { id: string; vsize: number; fee: number; parents: number }[];
  };
  /** how fees are written, e.g. "nXMR/B" for Monero (default "sat/vB") */
  feeUnit?: string;
  /** multiply a fee by this before picking its colour on mempool's sat/vB scale (default 1) */
  feeColorScale?: number;
}

/**
 * The three modes a miner can be in. The backend decides the mode
 * (MinerRegistry.evaluate) every time the miner reports in; the page only shows it.
 *
 *   hashing         green   "Connected and hashing"             hashing for the right blockchain, your node accepts its shares
 *   not-submitting  orange  "Hashing, not submitting shares"    hashrate > 0, but no shares reach your node
 *                                                               (wrong pool, wrong port, rejected shares…)
 *   not-hashing     red     "Not hashing, go to miner settings" unreachable, 0 hashrate or no pool; fan stopped
 */
export type MinerStatus = 'hashing' | 'not-submitting' | 'not-hashing';

/** The processor of a CPU miner, as XMRig reports it. */
export interface CpuInfo {
  brand: string;
  cores: number;
  threads: number;
  /** threads the miner runs on right now */
  miningThreads: number;
  /** hashrate per mining thread, H/s */
  threadHashrates?: number[];
}

/** "16 cores · 32 threads" */
export function cpuLine(c: CpuInfo): string {
  return `${c.cores} ${c.cores === 1 ? 'core' : 'cores'} · ${c.threads} ${c.threads === 1 ? 'thread' : 'threads'}`;
}

/** One graphics card of a GPU rig, as its mining software reports it. */
export interface GpuCard {
  name: string;
  /** MH/s */
  mhs: number;
  temperatureC?: number;
  memoryTemperatureC?: number;
  fanPct?: number;
  powerW?: number;
  accepted?: number;
  rejected?: number;
}

/** A GPU rig (KawPoW, ETChash): its cards and the mining software that runs them. */
export interface GpuInfo {
  cards: GpuCard[];
  software: string;
}

/** "6 GPUs · 168.0 MH/s" */
export function gpuLine(g: GpuInfo): string {
  const mhs = g.cards.reduce((a, c) => a + c.mhs, 0);
  return `${g.cards.length} ${g.cards.length === 1 ? 'GPU' : 'GPUs'} · ${mhs.toFixed(mhs >= 100 ? 1 : 2)} MH/s`;
}

/** Which Find page a miner belongs on */
export function minerKind(m: { kind?: 'asic' | 'cpu' | 'gpu'; cpu?: unknown; gpu?: unknown }): 'asic' | 'cpu' | 'gpu' {
  return m.kind ?? (m.cpu ? 'cpu' : m.gpu ? 'gpu' : 'asic');
}

/** One pool slot as on a Bitmain / Goldshell "Miner configuration" page. */
export interface PoolConfig {
  url: string; // e.g. stratum+tcp://datum.local:23334
  user: string; // worker name, often <address>.<worker>
  pass: string; // usually "x"
}

/** how the miner reaches your node: through hashrelay or straight to the pool address */
export interface MinerRoute {
  source: 'own-node' | 'other-pool';
  via: 'hashrelay' | 'direct';
  /** host:port of the pool it is on */
  pool: string;
}

export interface Miner {
  id: string;
  tenantId: string;
  name: string;
  model: string;
  /** while connected and hashing: when it started submitting shares to your node, and how many your node accepted since (ends when it goes offline, restarts or stops submitting) */
  session?: { since: number; shares: number };
  /** the miner's IP address on its network; unique per account – this is how the page connects to it */
  host?: string;
  port?: number; // cgminer API port, usually 4028
  status: MinerStatus;
  /** one-line explanation of the status, e.g. "No response from 192.168.1.103" */
  statusReason: string;
  poolUrl?: string; // pool the rig reports it is mining on right now
  /** where the work comes from and whether hashrelay is in between, from the pool the miner is on right now */
  route?: MinerRoute;
  /** configured pools: [0] = main pool, [1] = failover pool */
  pools?: PoolConfig[];
  /** hash function the ASIC computes – its shares only land on a chain with the same one */
  algo?: HashAlgo;
  /** still uses the default login (admin / 123456789): the page asks the owner to change it */
  defaultLogin?: boolean;
  /**
   * The blockchain network the dashboard has this miner on (the network dropdown).
   * A miner on a network of another hash function can't hash there: not-hashing.
   */
  network?: { id: NetworkId; algo: HashAlgo; label: string; chain: string };
  /** always 'failover': the miner switches to the failover pool only if the main pool goes down */
  poolStrategy?: PoolStrategy;
  /** every other setting on the Miner settings page (see settings-schema.ts) */
  settings?: MinerSettings;
  /** which settings groups and actions this miner's driver can change remotely */
  capabilities?: Partial<Record<SettingsGroupId | MinerAction | 'pools', boolean>>;
  /** name of the driver that talks to it, e.g. "cgminer API" */
  driver?: string;
  firmwareVersion?: string;
  /** how the miner reaches your network, for the Ethernet or Wi-Fi icon: the Miner settings choice, else what the miner reports, else ethernet */
  connection?: 'ethernet' | 'wifi';
  /** what the miner itself reported (e.g. AxeOS lists its Wi-Fi network); used when the setting is "Detect automatically" */
  connectionDetected?: 'ethernet' | 'wifi';
  /** 'cpu' for CPU miners (XMRig): shown by processor and cores instead of an ASIC model */
  kind?: 'asic' | 'cpu' | 'gpu';
  cpu?: CpuInfo;
  /** GPU rigs (T-Rex, lolMiner, GMiner, NBMiner, TeamRedMiner): the cards and the software */
  gpu?: GpuInfo;
  /** LED blinking ("Find this miner") until this time, ms */
  locateUntil?: number;
  /** rebooting until this time, ms */
  rebootUntil?: number;
  /** turned off under Maintenance: the hashboards and fans are off, the control board still answers */
  poweredOff?: boolean;
  hashrateThs: number;
  nominalThs: number;
  temperatureC?: number;
  fanRpm?: number;
  sharesAccepted: number;
  sharesRejected: number;
  bestShareDiff: number;
  lastShareAt?: number; // ms
  lastSeenAt?: number; // ms
}

export interface ShareEvent {
  minerId: string;
  tenantId: string;
  difficulty: number;
  /** 64-char hex share hash when the firmware reports it, else synthesised */
  hash: string;
  /** the miner's own mining.submit JSON-RPC line for it, when hashrelay saw it */
  raw?: string;
  /** the pool's answer to that submit, as hashrelay saw it */
  reply?: string;
  accepted: boolean;
  ts: number;
}

export interface Tenant {
  id: string;
  name: string; // manufacturer brand name
  apiKey: string; // used by firmware/agents to push telemetry & by dashboards to log in
  accentColor: string;
  logoUrl?: string;
  /** your node's stratum address, offered as "Use my node" on the settings page */
  stratumUrl?: string;
  /** your node's stratum address per hash function */
  /** your node per hash function; a node that takes shares on several ports has a list */
  nodes?: Partial<Record<HashAlgo, string | string[]>>;
  /** substrings a miner's pool URL must contain to count as "connected to your node" */
  expectedPoolHosts: string[];
}

// ---- WebSocket protocol ----
// A page watches ONE miner at a time. It sends {type:'watch', host} to connect
// (a new watch replaces the previous one) and {type:'unwatch'} to disconnect.
// It also picks which blockchain stream to show with {type:'network', id}.
export type ClientMessage = { type: 'watch'; host: string; /** login session for this miner */ session?: string } | { type: 'unwatch' } | { type: 'watch-fleet' } | { type: 'unwatch-fleet' } | { type: 'network'; id: NetworkId };

export type ServerMessage =
  | { type: 'hello'; tenant: Omit<Tenant, 'apiKey'>; networks: NetworkInfo[] }
  | { type: 'networks'; networks: NetworkInfo[] } // list changed (own node connected / removed)
  | { type: 'network'; id: NetworkId } // the stream this page now shows
  | { type: 'chain'; networkId: NetworkId; chain: ChainState }
  | { type: 'watching'; miner: Miner | null } // the connected miner (null = disconnected)
  | { type: 'watch-error'; host: string; message: string }
  | { type: 'login-required'; host: string; minerId: string; defaultLogin: boolean; username: string } // log in to this miner first
  | { type: 'miner'; miner: Miner } // update of the connected miner
  | { type: 'shares'; shares: ShareEvent[] } // shares of the connected miner
  | { type: 'fleet-miners'; miners: Miner[] } // fleet dashboard: updates of fleet miners
  | { type: 'fleet-shares'; shares: ShareEvent[] } // fleet dashboard: shares of fleet miners
  | { type: 'block-found'; networkId: NetworkId; block: ChainBlock };
