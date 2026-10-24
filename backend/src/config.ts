import fs from 'fs';
import path from 'path';
import { Tenant } from './types';

export type ChainSourceKind = 'mempool' | 'node' | 'simulated';

const env = (k: string, d?: string) => process.env[k] ?? d;

export const config = {
  port: Number(env('PORT', '8080')),

  /**
   * The networks and their sources are listed in networks.json (NETWORKS_FILE).
   * CHAIN_SOURCE=simulated makes every network simulated (offline classrooms, development);
   * the default uses each network's own source.
   */
  // The Mempool page only shows a blockchain once you connect YOUR node there (Connect node). Set PUBLIC_CHAINS=true
  // to also stream the public networks in networks.json (explorers on the internet) for everybody, e.g. on a hosted demo.
  publicChains: env('PUBLIC_CHAINS', 'false') === 'true',
  chainSource: env('CHAIN_SOURCE', 'networks') as ChainSourceKind | 'networks',

  /** allow "Connect your own node and Electrum server" (the server then connects to addresses users type in) */
  allowOwnNode: env('ALLOW_OWN_NODE', 'true') === 'true',

  // the server's own node (Bitcoin Core / Knots-style JSON-RPC), for networks with "source": "node" and no rpcUrl of their own
  node: {
    rpcUrl: env('BITCOIN_RPC_URL', 'http://127.0.0.1:8332')!,
    rpcUser: env('BITCOIN_RPC_USER', ''),
    rpcPassword: env('BITCOIN_RPC_PASSWORD', ''),
    cookieFile: env('BITCOIN_RPC_COOKIE', ''), // e.g. ~/.bitcoin/.cookie
    label: env('NODE_LABEL', 'Bitcoin node')!,
    pollMs: Number(env('NODE_POLL_MS', '5000')),
  },

  miners: {
    /** poll cgminer/bmminer/BOSminer API (TCP 4028) every n ms */
    pollMs: Number(env('MINER_POLL_MS', '5000')),
    /** no share within this window => idle */
    idleAfterMs: Number(env('MINER_IDLE_MS', '120000')),
    /** no contact within this window => offline */
    offlineAfterMs: Number(env('MINER_OFFLINE_MS', '60000')),
    /** spawn simulated miners for tenants that have none (demo mode) */
    simulate: env('SIMULATE_MINERS', 'true') === 'true',
  },

  /**
   * Find ASIC: find the miners that are powered on in the local network.
   * Only works when this backend runs on a computer in the miners' network.
   */
  scan: {
    enabled: env('ALLOW_SCAN', 'true') === 'true',
    /** the miner API port that is probed (cgminer-compatible) */
    port: Number(env('SCAN_PORT', '4028')),
    /** extra /24 networks to scan besides this computer's own, e.g. "192.168.2,10.0.5" */
    extraSubnets: (env('SCAN_SUBNETS', '') ?? '').split(',').map((x) => x.trim().replace(/^(\d+\.\d+\.\d+)\.\d+(\/24)?$/, '$1')).filter((x) => /^\d+\.\d+\.\d+$/.test(x)),
    /** HTTP ports where XMRig's API may answer (CPU miners), e.g. "18088,8080"; empty = don't look */
    // GPU mining software APIs: T-Rex 4067, lolMiner 8080, GMiner 10050, NBMiner 22333 (TeamRedMiner uses 4028)
    gpuPorts: (env('SCAN_GPU_PORTS', '4067,8080,10050,22333') ?? '').split(',').map((x) => Number(x.trim())).filter((x) => x > 0 && x < 65536),
    xmrigPorts: (env('SCAN_XMRIG_PORTS', '18088') ?? '').split(',').map((x) => Number(x.trim())).filter((x) => x > 0 && x < 65536),
    /** reuse a scan for this long unless ?refresh=1 */
    cacheMs: Number(env('SCAN_CACHE_MS', '15000')),
  },

  tenantsFile: env('TENANTS_FILE', path.join(__dirname, '..', 'tenants.json'))!,
  minersFile: env('MINERS_FILE', path.join(__dirname, '..', 'miners.json'))!,
  /** firmware plugins: one .js file per firmware (see backend/firmware/README.md) */
  firmwareDir: env('FIRMWARE_DIR', path.join(__dirname, '..', 'firmware'))!,
  frontendDist: env('FRONTEND_DIST', path.join(__dirname, '..', '..', 'frontend', 'dist', 'frontend', 'browser'))!,
};

export function loadJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/** keys that were published in this repository: anyone can look them up */
const KNOWN_KEYS = new Set(['demo-key', 'acme-key-change-me', 'change-me-to-a-long-random-key']);
const MIN_KEY_LENGTH = 24;

/** an account key that is public or short is refused, unless this is a local demo (ALLOW_DEMO_KEYS=true) */
export function checkTenantKeys(tenants: Tenant[]): void {
  const weak = tenants.filter((t) => typeof t.apiKey !== 'string' || KNOWN_KEYS.has(t.apiKey) || t.apiKey.length < MIN_KEY_LENGTH);
  if (!weak.length || env('ALLOW_DEMO_KEYS', 'false') === 'true') return;
  throw new Error(
    `Refusing to start: the API key of ${weak.map((t) => `"${t.id}"`).join(', ')} is public or shorter than ${MIN_KEY_LENGTH} characters. ` +
      `Set a long random key in ${config.tenantsFile} (for example: openssl rand -hex 32). For a local demo only, set ALLOW_DEMO_KEYS=true.`,
  );
}

export function loadTenants(): Tenant[] {
  const demo: Tenant[] = [
    {
      id: 'demo',
      name: 'hashes.space',
      apiKey: 'demo-key',
      accentColor: '#f7931a',
      nodes: { blake2b: 'stratum+tcp://datum.local:23335', randomx: 'stratum+tcp://p2pool.local:3333', kawpow: 'stratum+tcp://ravencoin.local:23337', etchash: 'stratum+tcp://etc.local:3334' },
      expectedPoolHosts: ['127.0.0.1', 'localhost', 'datum'],
    },
  ];
  // no accounts file: the demo account, only when this is explicitly a local demo
  const tenants = loadJson<Tenant[]>(config.tenantsFile, env('ALLOW_DEMO_KEYS', 'false') === 'true' ? demo : []);
  if (!tenants.length) throw new Error(`Refusing to start: no accounts found in ${config.tenantsFile}. Copy tenants.example-home.json there and set your own long random API key.`);
  checkTenantKeys(tenants);
  return tenants;
}
