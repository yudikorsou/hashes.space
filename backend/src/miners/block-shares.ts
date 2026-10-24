import { ChainState } from '../types';

/**
 * The shares of one block, from the bitsrelay app: "what is my miner submitting on the block being hashed" (live)
 * and "which shares did my miner submit on that block" (every block that was mined while it was relayed).
 *
 * bitsrelay groups its shares by the previous-block hash of the job a share was made on (a "round"). A block's round
 * is the one whose job built on the block before it; the candidate block's round is the one of the newest job. The
 * job's hash comes in the stratum byte order of the pool, so it is compared with the block hash in the three usual
 * orders. Of the hash only the last 26 bytes count (a pooled miner's job has the first 6 zeroed).
 */
export interface RelayRound {
  prev: string;
  count: number;
  rejected?: number;
  stale?: number;
  verified: number;
  first: number;
  last: number;
  work: number;
}

export interface RelayRounds {
  current: string | null;
  rounds: RelayRound[];
}

const SUFFIX = 52; // hex characters: 26 bytes

function orders(hash: string): string[] {
  const h = hash.toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(h)) return [];
  const bytes = h.match(/../g)!;
  const reversed = [...bytes].reverse().join('');
  const words = h.match(/.{8}/g)!.map((w) => w.match(/../g)!.reverse().join('')).join('');
  return [h, reversed, words];
}

/** true when a job's previous-block hash is this block's hash, in any of the usual byte orders */
export function prevMatches(prev: string, blockHash: string): boolean {
  const p = prev.toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(p)) return false;
  return orders(blockHash).some((o) => o.slice(-SUFFIX) === p.slice(-SUFFIX));
}

export interface BlockSharesAnswer {
  height: number;
  /** hashing: the block being hashed now; mined: a block of the chain; unknown: no shares of it were seen */
  state: 'hashing' | 'mined' | 'unknown';
  prev?: string;
  block?: { hash: string; timestamp: number };
  total: number;
  verified: number;
  rejected: number;
  stale: number;
  work: number;
  /** the share difficulty over the block: the pool can change it mid-block */
  difficulty?: { min: number | null; max: number | null; changes: number };
  first: number | null;
  last: number | null;
  shares: { id: number; t: number; miner: string; diff: number; hash: string | null; bits: number | null; verified: boolean; status?: 'accepted' | 'rejected' | 'stale'; reason?: string | null }[];
  /** the heights that have shares, newest first (for the page's list of blocks) */
  heights: { height: number; count: number; work?: number; hash?: string }[];
  note?: string;
  /** only when no shares were found for the block: what was compared, for troubleshooting */
  debug?: string[];
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`bitsrelay answered ${res.status}`);
  return (await res.json()) as T;
}

/**
 * Which round belongs to which mined block. First by the hash (the job's previous-block hash is the hash of the block
 * before). Where that finds nothing (the pool's byte order is not one of the usual three), by time: the shares of a block
 * are submitted between the block before it and the block itself, so the round whose shares overlap that stretch the most.
 */
export function assignRounds(chain: ChainState, r: RelayRounds): Map<number, RelayRound> {
  const out = new Map<number, RelayRound>();
  const used = new Set<string>();
  const blocks = chain.blocks;
  // the block being hashed has its own round: not one of the mined blocks
  const hashing = r.current ?? undefined;
  for (let i = 0; i < blocks.length; i++) {
    const before = blocks[i + 1];
    if (!before) continue;
    const round = r.rounds.find((x) => !used.has(x.prev) && prevMatches(x.prev, before.hash));
    if (round && round.prev !== hashing) {
      out.set(blocks[i].height, round);
      used.add(round.prev);
    }
  }
  const pairs: { height: number; round: RelayRound; overlap: number }[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const before = blocks[i + 1];
    if (!before || out.has(blocks[i].height)) continue;
    const from = before.timestamp - 30; // a block's header time can run a little behind the real time
    const to = blocks[i].timestamp + 90;
    for (const x of r.rounds) {
      if (used.has(x.prev) || x.prev === hashing) continue;
      const overlap = Math.min(to, x.last / 1000) - Math.max(from, x.first / 1000);
      if (overlap > 0) pairs.push({ height: blocks[i].height, round: x, overlap });
    }
  }
  pairs.sort((p, q) => q.overlap - p.overlap);
  for (const p of pairs) {
    if (out.has(p.height) || used.has(p.round.prev)) continue;
    out.set(p.height, p.round);
    used.add(p.round.prev);
  }
  return out;
}

/** which round (previous-block hash) belongs to this height, or undefined */
export function roundFor(height: number, chain: ChainState, r: RelayRounds): { prev?: string; state: 'hashing' | 'mined' | 'unknown'; block?: { hash: string; timestamp: number } } {
  if (height > chain.tipHeight) {
    // the block being hashed: the newest job, when it builds on the tip (else the newest round that does)
    const tip = chain.blocks[0];
    const cur = r.current && tip && prevMatches(r.current, tip.hash) ? r.current : tip ? r.rounds.find((x) => prevMatches(x.prev, tip.hash))?.prev : undefined;
    return { prev: cur ?? r.current ?? undefined, state: 'hashing' };
  }
  const own = chain.blocks.find((b) => b.height === height);
  const block = own ? { hash: own.hash, timestamp: own.timestamp } : undefined;
  const round = assignRounds(chain, r).get(height);
  return round ? { prev: round.prev, state: 'mined', block } : { state: 'unknown', block };
}

export async function blockShares(base: string, chain: ChainState, height: number, after: number, limit: number): Promise<BlockSharesAnswer> {
  const rounds = await getJson<RelayRounds>(`${base}/api/hashes/rounds?limit=100`);
  const heights: BlockSharesAnswer['heights'] = [];
  const assigned = assignRounds(chain, rounds);
  for (const b of chain.blocks) {
    const round = assigned.get(b.height);
    if (round) heights.push({ height: b.height, count: round.count, work: round.work, hash: b.hash });
  }
  const tip = chain.blocks[0];
  const hashing = tip ? rounds.rounds.find((x) => x.prev === rounds.current) : undefined;
  if (hashing || rounds.current) heights.unshift({ height: chain.tipHeight + 1, count: hashing?.count ?? 0, work: hashing?.work ?? 0 });
  const sel = roundFor(height, chain, rounds);
  const base0: BlockSharesAnswer = { height, state: sel.state, block: sel.block, total: 0, verified: 0, rejected: 0, stale: 0, work: 0, first: null, last: null, shares: [], heights };
  if (!sel.prev) {
    const t = (n: number) => new Date(n * 1000).toISOString().slice(11, 19);
    const debug = [
      `tip ${chain.tipHeight}, current job ends ${(rounds.current ?? '-').slice(-8)}`,
      ...chain.blocks.slice(0, 6).map((b) => `block ${b.height} found ${t(b.timestamp)} UTC, hash ends ${b.hash.slice(-8)}`),
      ...rounds.rounds.slice(0, 6).map((x) => `shares ${x.count} from ${t(x.first / 1000)} to ${t(x.last / 1000)} UTC, job prev ends ${x.prev.slice(-8)}`),
    ];
    return { ...base0, debug, note: sel.state === 'unknown' ? 'No shares of this block were relayed by bitsrelay.' : 'Waiting for the first job of this block.' };
  }
  const r = await getJson<{ prev: string; total: number; verified: number; rejected?: number; stale?: number; work: number; difficulty?: BlockSharesAnswer['difficulty']; first: number | null; last: number | null; shares: BlockSharesAnswer['shares'] }>(
    `${base}/api/hashes/round?prev=${sel.prev}&after=${after}&limit=${limit}`,
  );
  return { ...base0, prev: sel.prev, total: r.total, verified: r.verified, rejected: r.rejected ?? 0, stale: r.stale ?? 0, work: r.work, difficulty: r.difficulty, first: r.first, last: r.last, shares: r.shares };
}
