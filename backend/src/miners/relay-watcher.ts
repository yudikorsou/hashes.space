import { MinerRegistry } from './registry';

/**
 * Finds the bitsrelay app (Umbrel) next to your node and takes the real share hashes it works out.
 *
 * The relay sits between your miner and your pool port and computes the BLAKE2b hash of every share the
 * pool accepts. This reads its open, read-only list (GET /api/hashes) once a second and hands the hashes to
 * the miner they belong to, so the bits of the share animation are the real bits of the share. Nothing to
 * set up: the Umbrel is the one your node runs on. BITSRELAY_URL (http://host:port) points it elsewhere.
 */
const RELAY_WEB_PORT = 4086;

interface RelayAnswer {
  stratumPort: number;
  seq: number;
  shares: { seq: number; ip: string | null; hash: string; raw?: string; reply?: string }[];
}

export class RelayWatcher {
  private since = new Map<string, number>();
  private quietUntil = new Map<string, number>();
  private timer?: NodeJS.Timeout;

  /** hosts(): the account and the address of the machine its own node runs on */
  constructor(
    private registry: MinerRegistry,
    private hosts: () => { tenantId: string; host: string }[],
    private override = process.env.BITSRELAY_URL?.replace(/\/$/, ''),
  ) {}

  /** where the bitsrelay app of this account's node is (the open, read-only part of its API) */
  baseFor(tenantId: string): string | undefined {
    if (this.override) return this.override;
    const h = this.hosts().find((x) => x.tenantId === tenantId);
    return h ? `http://${h.host}:${RELAY_WEB_PORT}` : undefined;
  }

  start(): void {
    this.timer = setInterval(() => void this.poll(), 1000);
    this.timer.unref();
  }

  private async poll(): Promise<void> {
    for (const { tenantId, host } of this.hosts()) {
      const base = this.override ?? `http://${host}:${RELAY_WEB_PORT}`;
      const key = `${tenantId}|${base}`;
      if ((this.quietUntil.get(key) ?? 0) > Date.now()) continue;
      try {
        const res = await fetch(`${base}/api/hashes?since=${this.since.get(key) ?? 0}`, { signal: AbortSignal.timeout(1500) });
        if (!res.ok) throw new Error(String(res.status));
        const a = (await res.json()) as RelayAnswer;
        if (typeof a.seq !== 'number' || !Array.isArray(a.shares)) throw new Error('not a bitsrelay');
        // the relay was restarted: its numbers start over
        this.since.set(key, a.seq < (this.since.get(key) ?? 0) ? 0 : a.seq);
        const relayHost = new URL(base).hostname;
        this.registry.noteRelay(`${relayHost}:${a.stratumPort}`);
        const mine = this.registry.list(tenantId);
        const by = new Map<string, { hash: string; raw?: string; reply?: string }[]>();
        for (const s of a.shares) {
          // the miner by its address; when the relay cannot see the real address and the account has a single miner, that one
          const m = (s.ip ? this.registry.byHost(tenantId, s.ip) : undefined) ?? (mine.length === 1 ? mine[0] : undefined);
          if (!m || !/^[0-9a-f]{64}$/i.test(s.hash)) continue;
          (by.get(m.id) ?? by.set(m.id, []).get(m.id)!).push({ hash: s.hash, raw: s.raw, reply: s.reply });
        }
        for (const [id, list] of by) this.registry.pushRealHashes(id, list.map((x) => x.hash), undefined, list.map((x) => x.raw), list.map((x) => x.reply));
      } catch {
        // no relay there (yet): look again in 15 seconds
        this.quietUntil.set(key, Date.now() + 15_000);
      }
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
