import { GpuCard, GpuInfo, Miner } from '../types';
import { MinerReading } from './cgminer-poller';
import type { FirmwarePlugin } from './firmware-plugins';

/**
 * GPU miners: rigs of graphics cards that mine Ravencoin (KawPoW) or Ethereum Classic (ETChash).
 *
 * GPU mining software has no cgminer API. Each program has its own small HTTP (or TCP) API; the
 * dashboard reads these, turns them into one picture (the cards, what they hash, how hot they are)
 * and into the same reading every other miner gives:
 *
 *   T-Rex          GET http://<rig>:4067/summary            start it with  --api-bind-http 0.0.0.0:4067
 *   lolMiner       GET http://<rig>:8080/                   start it with  --apiport 8080
 *   GMiner         GET http://<rig>:10050/stat              start it with  --api 10050
 *   NBMiner        GET http://<rig>:22333/api/v1/status     start it with  --api 0.0.0.0:22333
 *   TeamRedMiner   the cgminer API on TCP 4028 (summary, devs, pools)   start it with  --api_listen=0.0.0.0:4028
 *
 * These APIs only read: the dashboard cannot change a GPU rig's pools or restart it, so the settings
 * page says "Saved only" for a GPU rig and its owner sets the rest in the mining software.
 */

/** the HTTP ports the scan looks at, in the order of the programs above (SCAN_GPU_PORTS) */
export const DEFAULT_GPU_PORTS = [4067, 8080, 10050, 22333];

/** what one probe of a GPU miner finds */
export interface GpuFound {
  software: string; // "T-Rex 0.26.8"
  algo?: string; // "kawpow" | "etchash"
  cards: GpuCard[];
  /** total hashrate, MH/s */
  mhs: number;
  poolUrl?: string;
  user?: string;
  accepted: number;
  rejected: number;
  /** the pool's share difficulty, in Bitcoin units (1 = 2^32 hashes) */
  shareDifficulty: number;
}

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? parseFloat(v) : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const opt = (v: unknown): number | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  const n = num(v);
  return n === 0 && !/^\s*0/.test(String(v)) ? undefined : n;
};

/** "KawPoW", "kawpow", "ETCHASH", "Etchash", "ethash" (older programs, for an ETC pool) -> the dashboard's hash function ids */
export function gpuAlgo(raw: unknown, poolUrl?: string, user?: string): string | undefined {
  const a = String(raw ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (a === 'kawpow') return 'kawpow';
  if (a === 'etchash') return 'etchash';
  // older GMiner / lolMiner / NBMiner versions call the ETC algorithm "ethash": an ETC pool says it is Ethereum Classic
  if (a === 'ethash' || a === 'ethashetc') return /(^|[.:/-])etc([.:/-]|$)|classic/i.test(`${poolUrl ?? ''} ${user ?? ''}`) || a === 'ethashetc' ? 'etchash' : 'ethash';
  return undefined;
}

/** the pool's share difficulty in Bitcoin units: KawPoW pools count in units of 2^32 hashes already, ETChash pools in hashes */
function bitcoinDifficulty(algo: string | undefined, diff: number): number {
  if (!diff) return 0;
  return algo === 'etchash' || algo === 'ethash' ? diff / 2 ** 32 : diff;
}

const stratum = (p: unknown, ssl = false): string | undefined => {
  const s = String(p ?? '').trim();
  if (!s) return undefined;
  return /^[a-z+]+:\/\//i.test(s) ? s : `${ssl ? 'stratum+ssl' : 'stratum+tcp'}://${s}`;
};

/** "6× NVIDIA GeForce RTX 3070 + 2× AMD Radeon RX 6800" */
export function rigModel(cards: GpuCard[]): string {
  if (!cards.length) return 'GPU rig';
  const groups = new Map<string, number>();
  for (const c of cards) groups.set(c.name, (groups.get(c.name) ?? 0) + 1);
  return [...groups].map(([n, k]) => `${k}× ${n}`).join(' + ');
}

// ---------- the five programs ----------

/** T-Rex: GET /summary */
export function parseTrex(s: Json): GpuFound | null {
  if (!s || !Array.isArray(s.gpus) || !/t-?rex/i.test(String(s.name ?? s.version ?? '')) && s.gpu_total === undefined) return null;
  const pool = s.active_pool ?? {};
  const cards: GpuCard[] = s.gpus.map((g: Json) => ({
    name: String(g.name ?? g.vendor ?? 'GPU').replace(/^(NVIDIA|GeForce)\s+/i, (m: string) => m).trim(),
    mhs: num(g.hashrate) / 1e6,
    temperatureC: opt(g.temperature),
    memoryTemperatureC: opt(g.memory_temperature),
    fanPct: opt(g.fan_speed),
    powerW: opt(g.power),
    accepted: opt(g.shares?.accepted_count),
    rejected: opt(g.shares?.rejected_count),
  }));
  const algo = gpuAlgo(s.algorithm, pool.url, pool.user);
  const total = num(s.hashrate) / 1e6 || cards.reduce((a, c) => a + c.mhs, 0);
  return {
    software: `T-Rex ${s.version ?? ''}`.trim(),
    algo,
    cards,
    mhs: total,
    poolUrl: stratum(pool.url),
    user: pool.user ? String(pool.user) : undefined,
    accepted: num(s.accepted_count),
    rejected: num(s.rejected_count),
    shareDifficulty: bitcoinDifficulty(algo, num(pool.difficulty)),
  };
}

/** lolMiner: GET / */
export function parseLolMiner(s: Json): GpuFound | null {
  if (!s || !Array.isArray(s.GPUs) || !/lolminer/i.test(String(s.Software ?? ''))) return null;
  const unit = String(s.Session?.Performance_Unit ?? 'mh/s').toLowerCase();
  const toMh = (v: unknown): number => {
    const n = num(v);
    return unit.startsWith('gh') ? n * 1000 : unit.startsWith('kh') ? n / 1000 : unit.startsWith('h/') ? n / 1e6 : n;
  };
  const cards: GpuCard[] = s.GPUs.map((g: Json) => ({
    name: String(g.Name ?? 'GPU').trim(),
    mhs: toMh(g.Performance),
    temperatureC: opt(g['Temp (deg C)']),
    memoryTemperatureC: opt(g['Mem Temp (deg C)']),
    fanPct: opt(g['Fan Speed (%)']),
    powerW: opt(g['Consumption (W)']),
    accepted: opt(g.Session_Accepted),
    rejected: opt(num(g.Session_Submitted) - num(g.Session_Accepted)),
  }));
  const pool = s.Stratum?.Current_Pool, user = s.Stratum?.Current_User;
  const algo = gpuAlgo(s.Mining?.Algorithm ?? s.Algorithms?.[0]?.Algorithm, pool, user);
  const accepted = num(s.Session?.Accepted), submitted = num(s.Session?.Submitted);
  return {
    software: String(s.Software).trim(),
    algo,
    cards,
    mhs: toMh(s.Session?.Performance_Summary) || cards.reduce((a, c) => a + c.mhs, 0),
    poolUrl: stratum(pool),
    user: user ? String(user) : undefined,
    accepted,
    rejected: Math.max(0, submitted - accepted),
    shareDifficulty: 0, // lolMiner does not report the share difficulty
  };
}

/** GMiner: GET /stat */
export function parseGMiner(s: Json): GpuFound | null {
  if (!s || !Array.isArray(s.devices) || s.server === undefined || s.algo === undefined) return null;
  const cards: GpuCard[] = s.devices.map((d: Json) => ({
    name: String(d.name ?? 'GPU').trim(),
    mhs: num(d.speed) / 1e6,
    temperatureC: opt(d.temperature),
    memoryTemperatureC: opt(d.memory_temperature),
    fanPct: opt(d.fan),
    powerW: opt(d.power_usage),
    accepted: opt(d.accepted_shares),
    rejected: opt(d.rejected_shares),
  }));
  const algo = gpuAlgo(s.algo, s.server, s.user);
  return {
    software: 'GMiner',
    algo,
    cards,
    mhs: cards.reduce((a, c) => a + c.mhs, 0),
    poolUrl: stratum(s.server),
    user: s.user ? String(s.user) : undefined,
    accepted: num(s.total_accepted_shares),
    rejected: num(s.total_rejected_shares) + num(s.total_invalid_shares),
    shareDifficulty: 0,
  };
}

/** NBMiner: GET /api/v1/status */
export function parseNbMiner(s: Json): GpuFound | null {
  if (!s || !s.miner || !Array.isArray(s.miner.devices)) return null;
  const cards: GpuCard[] = s.miner.devices.map((d: Json) => ({
    name: String(d.info ?? 'GPU').replace(/\s*\(\d+\s*GB\)\s*$/i, '').trim(),
    mhs: (d.hashrate_raw !== undefined ? num(d.hashrate_raw) : num(d.hashrate)) / 1e6,
    temperatureC: opt(d.temperature),
    fanPct: opt(d.fan),
    powerW: opt(d.power),
    accepted: opt(d.accepted_share),
    rejected: opt(d.rejected_share),
  }));
  const st = s.stratum ?? {};
  const algo = gpuAlgo(st.algorithm, st.url, st.user);
  const total = s.miner.total_hashrate_raw !== undefined ? num(s.miner.total_hashrate_raw) / 1e6 : cards.reduce((a, c) => a + c.mhs, 0);
  return {
    software: `NBMiner ${s.version ?? ''}`.trim(),
    algo,
    cards,
    mhs: total,
    poolUrl: stratum(st.url, !!st.use_ssl),
    user: st.user ? String(st.user) : undefined,
    accepted: num(st.accepted_shares) || cards.reduce((a, c) => a + (c.accepted ?? 0), 0),
    rejected: num(st.rejected_shares) || cards.reduce((a, c) => a + (c.rejected ?? 0), 0),
    shareDifficulty: bitcoinDifficulty(algo, num(st.difficulty)),
  };
}

/** TeamRedMiner: the cgminer API, the commands "version", "summary", "devs" and "pools" (already parsed JSON) */
export function parseTeamRed(version: Json, summary: Json, devs: Json, pools: Json): GpuFound | null {
  const desc = String(version?.VERSION?.[0]?.Description ?? version?.VERSION?.[0]?.Miner ?? '');
  if (!/teamred/i.test(desc)) return null;
  const list: Json[] = devs?.DEVS ?? [];
  const cards: GpuCard[] = list.map((d: Json) => ({
    name: String(d.Name ?? d['Device Name'] ?? `GPU ${d.GPU ?? ''}`).trim(),
    mhs: num(d['MHS 30s'] ?? d['MHS 5s'] ?? d['MHS av'] ?? (num(d['KHS av']) / 1000)),
    temperatureC: opt(d.Temperature),
    fanPct: opt(d['Fan Percent']),
    powerW: opt(d.Power ?? d['GPU Power']),
    accepted: opt(d.Accepted),
    rejected: opt(d.Rejected),
  }));
  const s = summary?.SUMMARY?.[0] ?? {};
  const p = (pools?.POOLS ?? []).find((x: Json) => x['Stratum Active']) ?? pools?.POOLS?.[0] ?? {};
  const algo = gpuAlgo(p.Algorithm ?? s.Algorithm ?? version?.VERSION?.[0]?.Algorithm, p.URL, p.User);
  return {
    software: desc.replace(/^teamredminer\s*/i, 'TeamRedMiner ').trim(),
    algo,
    cards,
    mhs: num(s['MHS 30s'] ?? s['MHS av']) || cards.reduce((a, c) => a + c.mhs, 0),
    poolUrl: p.URL ? String(p.URL) : undefined,
    user: p.User ? String(p.User) : undefined,
    accepted: num(s.Accepted),
    rejected: num(s.Rejected),
    shareDifficulty: bitcoinDifficulty(algo, num(s['Difficulty Accepted']) && num(s.Accepted) ? num(s['Difficulty Accepted']) / num(s.Accepted) : 0),
  };
}

// ---------- asking a rig ----------

async function getJson(ip: string, port: number, path: string, timeoutMs: number): Promise<Json | null> {
  try {
    const res = await fetch(`http://${ip}:${port}${path}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** the endpoints to try on a port, the program that usually listens there first */
const ENDPOINTS: { path: string; parse: (j: Json) => GpuFound | null }[] = [
  { path: '/summary', parse: parseTrex },
  { path: '/', parse: parseLolMiner },
  { path: '/stat', parse: parseGMiner },
  { path: '/api/v1/status', parse: parseNbMiner },
];
const FIRST_FOR_PORT: Record<number, number> = { 4067: 0, 8080: 1, 10050: 2, 22333: 3 };

/** Ask what is listening on this HTTP port; null when it is not a GPU miner */
export async function probeGpuMiner(ip: string, port: number, timeoutMs = 2500): Promise<GpuFound | null> {
  const first = FIRST_FOR_PORT[port] ?? 0;
  const order = [...ENDPOINTS.keys()].sort((a, b) => ((a - first + 4) % 4) - ((b - first + 4) % 4));
  for (const i of order) {
    const j = await getJson(ip, port, ENDPOINTS[i].path, timeoutMs);
    const found = j ? ENDPOINTS[i].parse(j) : null;
    if (found && found.cards.length) return found;
  }
  return null;
}

/** TeamRedMiner speaks the cgminer API; the scanner finds it on port 4028 and asks the commands here */
export async function readTeamRed(host: string, port: number, cg: (host: string, port: number, cmd: string, timeoutMs?: number) => Promise<unknown>): Promise<GpuFound | null> {
  try {
    const [version, summary, devs, pools] = await Promise.all(['version', 'summary', 'devs', 'pools'].map((c) => cg(host, port, c, 3000).catch(() => null)));
    return parseTeamRed(version, summary, devs, pools);
  } catch {
    return null;
  }
}

// ---------- readings ----------

/** what the dashboard shows for a GPU rig */
export function gpuInfo(f: GpuFound): GpuInfo {
  return { cards: f.cards, software: f.software };
}

export function readingFrom(f: GpuFound): MinerReading {
  const temps = f.cards.map((c) => c.temperatureC).filter((t): t is number => t !== undefined);
  const fans = f.cards.map((c) => c.fanPct).filter((t): t is number => t !== undefined);
  return {
    hashrateThs: f.mhs / 1e6, // MH/s to TH/s, like every hashrate here
    sharesAccepted: f.accepted,
    sharesRejected: f.rejected,
    shareDifficulty: f.shareDifficulty || undefined,
    poolUrl: f.poolUrl,
    pools: f.poolUrl ? [{ url: f.poolUrl, user: f.user ?? '' }] : undefined,
    temperatureC: temps.length ? Math.max(...temps) : undefined, // the hottest card
    fanRpm: undefined,
    model: rigModel(f.cards),
    firmwareVersion: f.software,
    kind: 'gpu',
    gpu: gpuInfo(f),
    algo: f.algo,
    // fanPct is per card; the average is shown on the card list
    ...(fans.length ? {} : {}),
  };
}

/** Which program a rig runs, to read it the same way again: the first word of firmwareVersion */
const isTeamRed = (m: Miner) => /teamred/i.test(m.firmwareVersion ?? '');

/** The built-in plugin: reads every GPU rig the scanner registered (kind 'gpu') */
export function gpuPlugin(cg: (host: string, port: number, cmd: string, timeoutMs?: number) => Promise<unknown>): FirmwarePlugin {
  return {
    name: 'GPU miners',
    match: (m) => m.kind === 'gpu',
    // the mining programs' APIs only read: pools and the rest are set in the mining software itself
    capabilities: {},
    async read(m) {
      const host = m.host!;
      const found = isTeamRed(m) || m.port === 4028 ? await readTeamRed(host, m.port ?? 4028, cg) : await probeGpuMiner(host, m.port ?? 4067, 5000);
      if (!found) throw new Error(`No GPU miner answered on ${host}:${m.port ?? 4067}. Is the mining software's API on?`);
      return readingFrom(found);
    },
    async applySettings(_m, group) {
      return { ok: false, message: `Saved. GPU mining software has no remote ${group === 'pools' ? 'pool' : group} setting in its API, so set it in the mining software (its start command or config file) as well.` };
    },
    async runAction(_m, action) {
      return { ok: false, message: `GPU mining software can't ${action} through its API. Do it on the rig itself.` };
    },
  };
}
