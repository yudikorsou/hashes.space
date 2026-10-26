import { Injectable, inject, signal } from '@angular/core';
import { FleetSocketService } from './fleet-socket.service';

/** one share of a block, as bitsrelay saw it (the miner is only the last 6 characters of its worker) */
export interface BlockShare {
  id: number;
  t: number;
  miner: string;
  diff: number;
  hash: string | null;
  bits: number | null;
  verified: boolean;
  status?: 'accepted' | 'rejected' | 'stale';
  reason?: string | null;
}

export interface BlockShares {
  height: number;
  state: 'hashing' | 'mined' | 'unknown';
  prev?: string;
  block?: { hash: string; timestamp: number };
  total: number;
  verified: number;
  rejected: number;
  stale: number;
  work: number;
  difficulty?: { min: number | null; max: number | null; changes: number };
  first: number | null;
  last: number | null;
  shares: BlockShare[];
  heights: { height: number; count: number; work?: number; hash?: string }[];
  note?: string;
  debug?: string[];
}

/** the pool credit check: what the pool credited to your payout address against hashrelay's own log (see relay.py poolaudit_report) */
export type AuditVerdict = 'ok' | 'missing' | 'extra' | 'collecting' | 'idle' | 'warming' | 'differs' | 'short' | 'dust';
export interface PoolAuditPeriod {
  label: string;
  hours: number | null;
  verdict: AuditVerdict;
  from?: number;
  to?: number;
  relay?: { work: number; shares: number; rejected: number; stale: number; rejectedWork: number };
  pool?: { work: number; shares: number; rejectedWork: number; rejected: number };
  gap?: number;
  gapPercent?: number;
}
export interface PoolAudit {
  configured: boolean;
  address: string | null;
  url: string;
  every: number;
  snapshots: number;
  lastSnapshot: number | null;
  error: string | null;
  verdict: AuditVerdict;
  payoutVerdict: AuditVerdict;
  periods: PoolAuditPeriod[];
  window: { seconds: number; poolWork: number; relayWork: number; percent: number; expectedPercent: number; verdict: AuditVerdict; nextBlockSats: number } | null;
  hashrate: { poolGhs: number; relayGhs: number; shares: number; verdict: AuditVerdict } | null;
  payouts: { hash: string; height: number; t: number; paid: number; expected: number; minerTotal: number; windowPercent: number; outputs: number; verdict: AuditVerdict }[];
}

export type ShareFormat = 'xlsx' | 'pdf' | 'csv';

/**
 * Every share of a block, from the bitsrelay app next to your node (through this dashboard's backend):
 * the block being hashed live, and every block that was mined while the miner was on bitsrelay.
 */
@Injectable({ providedIn: 'root' })
export class BlockSharesService {
  private readonly socket = inject(FleetSocketService);

  /** bitsrelay answered: the blocks can be opened */
  readonly available = signal(false);
  /** the heights that have shares of your miner */
  readonly heights = signal<ReadonlySet<number>>(new Set());
  /** accepted shares and total difficulty per block height, for the mined blocks in the strip */
  readonly stats = signal<ReadonlyMap<number, { count: number; work: number }>>(new Map());
  private timer?: ReturnType<typeof setInterval>;

  private url(path: string, params: Record<string, string | number>): string {
    const q = new URLSearchParams({ network: this.socket.networkId() || 'own', ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
    return `/api/v1/${path}?${q}`;
  }

  async load(height: number | 'current', after = 0): Promise<BlockShares> {
    const res = await fetch(this.url('block-shares', { height, after }), { headers: { 'x-api-key': this.socket.token() } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      this.available.set(false);
      throw new Error(data.error ?? `Request failed (${res.status})`);
    }
    this.available.set(true);
    this.heights.set(new Set((data as BlockShares).heights.filter((h) => h.count > 0).map((h) => h.height)));
    this.stats.set(new Map((data as BlockShares).heights.map((h) => [h.height, { count: h.count, work: h.work ?? 0 }] as const)));
    return data as BlockShares;
  }

  async loadPoolAudit(): Promise<PoolAudit> {
    const res = await fetch(this.url('pool-audit', {}), { headers: { 'x-api-key': this.socket.token() } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
    return data as PoolAudit;
  }

  /** look for hashrelay now and every 4 seconds: until it answers, blocks keep opening the explorer */
  watch(): void {
    if (this.timer) return;
    // no share rows are asked for (after = beyond any id): only the counts per block, so a probe is small and can run every 4 seconds
    const probe = () => void this.load('current', 9e15).catch(() => undefined);
    probe();
    this.timer = setInterval(probe, 4_000);
  }

  /** the shares of one block as a file (the page sends its access key, so this is a download of a blob, not a link) */
  async download(height: number | 'current', format: ShareFormat): Promise<void> {
    const res = await fetch(this.url('block-shares/export', { height, format }), { headers: { 'x-api-key': this.socket.token() } });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      throw new Error(d.error ?? `Download failed (${res.status})`);
    }
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `block-${height}-shares.${format}`;
    const href = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
  }
}
