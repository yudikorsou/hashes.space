import dns from 'dns/promises';
import http from 'http';
import https from 'https';
import { config } from './config';
import { localSubnets, pool, portOpen } from './miners/scanner';

/** A home server (UmbrelOS or StartOS) found in the local network, and which node apps answer on it. */
export interface HomeServer {
  ip: string;
  /** the name it answers to, e.g. umbrel.local */
  hostname?: string;
  os: 'umbrel' | 'startos';
  name: string;
  /** node apps that accept a connection: the hash function, the port and what it is */
  nodes: { algo: string; port: number; label: string }[];
  /** an Electrum server (Electrs, Fulcrum) answers on 50001 */
  electrum: boolean;
}

/** the usual ports of the node apps on a home server */
const NODE_PORTS: { algo: string; port: number; label: string }[] = [
  { algo: 'sha256', port: 8332, label: 'Bitcoin node (UmbrelOS Bitcoin Core app)' },
  { algo: 'scrypt', port: 22555, label: 'Dogecoin node' },
  { algo: 'blake2b', port: 9332, label: 'Bitcoin Knots node (UmbrelOS Knots app)' },
  { algo: 'scrypt', port: 9332, label: 'Litecoin node' },
  { algo: 'kawpow', port: 8766, label: 'Ravencoin node' },
  { algo: 'etchash', port: 8545, label: 'Ethereum Classic node' },
];

interface Page { status: number; headers: http.IncomingHttpHeaders; body: string }

/** GET / over http or https (a StartOS has a self-signed certificate: only its identity is read here, nothing is sent) */
function getPage(ip: string, port: number, tls: boolean, timeoutMs = 2500): Promise<Page | null> {
  return new Promise((resolve) => {
    const mod = tls ? https : http;
    const req = mod.get({ host: ip, port, path: '/', timeout: timeoutMs, rejectUnauthorized: false, headers: { accept: 'text/html,*/*' } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => { if (body.length < 32_768) body += c; else res.destroy(); });
      res.on('close', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      res.on('error', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}

/** which home server operating system a web page belongs to */
export function osOf(p: Page): { os: 'umbrel' | 'startos'; name: string } | null {
  const text = `${p.body} ${JSON.stringify(p.headers)}`.toLowerCase();
  if (/startos|start9|embassy-os|embassyos/.test(text)) return { os: 'startos', name: 'StartOS' };
  if (/umbrel/.test(text)) return { os: 'umbrel', name: 'UmbrelOS' };
  return null;
}

async function identify(ip: string): Promise<HomeServer | null> {
  for (const [port, tls] of [[80, false], [443, true]] as const) {
    const page = await getPage(ip, port, tls);
    if (!page) continue;
    // http often only redirects (StartOS → https, Umbrel → /): the redirect target names the system too
    const found = osOf(page);
    if (!found) continue;
    const nodes: HomeServer['nodes'] = [];
    for (const n of NODE_PORTS) if (await portOpen(ip, n.port, 500)) nodes.push(n);
    return { ip, os: found.os, name: found.name, nodes, electrum: await portOpen(ip, 50001, 500) };
  }
  return null;
}

let cache: { at: number; servers: HomeServer[] } | undefined;
let running: Promise<HomeServer[]> | undefined;

/**
 * Look for UmbrelOS and StartOS servers in the local network: the names umbrel.local and start.local, and every
 * address of this computer's private /24 networks that serves a web page. Cached for a minute.
 */
export async function findHomeServers(refresh = false): Promise<HomeServer[]> {
  if (!refresh && cache && Date.now() - cache.at < 60_000) return cache.servers;
  running ??= (async () => {
    const candidates = new Set<string>();
    const names = new Map<string, string>();
    for (const n of ['umbrel.local', 'start.local']) {
      try {
        const { address } = await dns.lookup(n, { family: 4 });
        candidates.add(address);
        names.set(address, n);
      } catch {
        /* the name does not resolve here */
      }
    }
    const ips = [...new Set([...localSubnets(), ...config.scan.extraSubnets])].flatMap((s) => Array.from({ length: 254 }, (_, i) => `${s}.${i + 1}`));
    await pool(ips, 96, async (ip) => {
      if ((await portOpen(ip, 80, 350)) || (await portOpen(ip, 443, 350))) candidates.add(ip);
    });
    const out: HomeServer[] = [];
    await pool([...candidates], 12, async (ip) => {
      const h = await identify(ip);
      if (h) out.push({ ...h, hostname: names.get(ip) });
    });
    out.sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }));
    cache = { at: Date.now(), servers: out };
    return out;
  })().finally(() => (running = undefined));
  return running;
}
