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
  work: number;
  first: number | null;
  last: number | null;
  shares: { id: number; t: number; miner: string; diff: number; hash: string | null; bits: number | null; verified: boolean }[];
  /** the heights that have shares, newest first (for the page's list of blocks) */
  heights: { height: number; count: number; hash?: string }[];
  note?: string;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`bitsrelay answered ${res.status}`);
  return (await res.json()) as T;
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
  const before = chain.blocks.find((b) => b.height === height - 1);
  const block = own ? { hash: own.hash, timestamp: own.timestamp } : undefined;
  if (!before) return { state: 'unknown', block };
  const round = r.rounds.find((x) => prevMatches(x.prev, before.hash));
  return round ? { prev: round.prev, state: 'mined', block } : { state: 'unknown', block };
}

export async function blockShares(base: string, chain: ChainState, height: number, after: number, limit: number): Promise<BlockSharesAnswer> {
  const rounds = await getJson<RelayRounds>(`${base}/api/hashes/rounds?limit=100`);
  const heights: BlockSharesAnswer['heights'] = [];
  for (const b of chain.blocks) {
    const round = rounds.rounds.find((x) => chain.blocks.some((c) => c.height === b.height - 1 && prevMatches(x.prev, c.hash)));
    if (round) heights.push({ height: b.height, count: round.count, hash: b.hash });
  }
  const tip = chain.blocks[0];
  const hashing = tip ? rounds.rounds.find((x) => prevMatches(x.prev, tip.hash)) : undefined;
  if (hashing || rounds.current) heights.unshift({ height: chain.tipHeight + 1, count: hashing?.count ?? 0 });
  const sel = roundFor(height, chain, rounds);
  const base0: BlockSharesAnswer = { height, state: sel.state, block: sel.block, total: 0, verified: 0, work: 0, first: null, last: null, shares: [], heights };
  if (!sel.prev) return { ...base0, note: sel.state === 'unknown' ? 'No shares of this block were relayed by bitsrelay.' : 'Waiting for the first job of this block.' };
  const r = await getJson<{ prev: string; total: number; verified: number; work: number; first: number | null; last: number | null; shares: BlockSharesAnswer['shares'] }>(
    `${base}/api/hashes/round?prev=${sel.prev}&after=${after}&limit=${limit}`,
  );
  return { ...base0, prev: sel.prev, total: r.total, verified: r.verified, work: r.work, first: r.first, last: r.last, shares: r.shares };
}
