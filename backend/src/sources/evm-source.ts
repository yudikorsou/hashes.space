import { ChainSource } from './chain-source';
import { ChainBlock, ProjectedBlock } from '../types';

/**
 * Reads an Ethash-family chain (Ethereum Classic, ETChash) from a node's Ethereum JSON-RPC
 * (core-geth, Besu, Fukuii, Nethermind): eth_blockNumber, eth_getBlockByNumber, eth_gasPrice and,
 * when the node has it, txpool_status.
 *
 * The dashboard's block fields mean gas here: a block's size is its bytes, its weight its gas limit,
 * fees are in gwei and a block's "total fees" are the gas it used times the gas price.
 */
export class EvmSource extends ChainSource {
  private timer?: NodeJS.Timeout;
  private lastTip = -1;
  private busy = false;

  constructor(private opts: { rpcUrl: string; pollMs: number; user?: string; password?: string }, label: string) {
    super(label);
  }

  /** Check the RPC address before it is used: "core-geth/v1.12 at height 24,100,000" */
  static async test(rpcUrl: string): Promise<string> {
    const src = new EvmSource({ rpcUrl, pollMs: 0 }, 'test');
    const [client, height] = await Promise.all([src.rpc('web3_clientVersion').catch(() => 'node'), src.rpc('eth_blockNumber')]);
    return `${String(client).split('/').slice(0, 2).join('/')} at height ${parseInt(height, 16).toLocaleString('en-US')}`;
  }

  start(): void {
    this.poll();
    this.timer = setInterval(() => this.poll(), this.opts.pollMs);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async rpc<T = any>(method: string, params: unknown[] = []): Promise<T> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.opts.user) headers.Authorization = 'Basic ' + Buffer.from(`${this.opts.user}:${this.opts.password ?? ''}`).toString('base64');
    const res = await fetch(this.opts.rpcUrl, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(8000) });
    if (res.status === 401 || res.status === 403) throw new Error('the node refused the RPC login');
    const body = await res.json();
    if (body.error) throw new Error(`${method}: ${body.error.message}`);
    return body.result as T;
  }

  private async poll(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const tip = parseInt(await this.rpc('eth_blockNumber'), 16);
      if (tip !== this.lastTip) {
        const first = this.lastTip < 0;
        const from = first ? tip - 7 : this.lastTip + 1;
        this.lastTip = tip;
        const price = await this.gasPriceGwei();
        const blocks: ChainBlock[] = [];
        for (let h = tip; h >= Math.max(0, first ? from : Math.max(from, tip - 7)); h--) blocks.push(await this.readBlock(h, price));
        if (first) this.publish({ blocks, tipHeight: tip });
        else blocks.reverse().forEach((b) => this.pushBlock(b));
      }
      this.publish({ projected: await this.readProjected() });
    } catch (e) {
      console.warn('[evm] poll failed:', (e as Error).message);
    } finally {
      this.busy = false;
    }
  }

  private async gasPriceGwei(): Promise<number> {
    try {
      return Number(BigInt(await this.rpc('eth_gasPrice'))) / 1e9;
    } catch {
      return 1;
    }
  }

  private async readBlock(height: number, priceGwei: number): Promise<ChainBlock> {
    const b = await this.rpc('eth_getBlockByNumber', ['0x' + height.toString(16), false]);
    const used = parseInt(b.gasUsed, 16) || 0;
    const miner = String(b.miner ?? '');
    return {
      height,
      hash: b.hash,
      timestamp: parseInt(b.timestamp, 16),
      txCount: Array.isArray(b.transactions) ? b.transactions.length : 0,
      size: parseInt(b.size ?? '0x0', 16) || 0,
      weight: (parseInt(b.gasLimit, 16) || 0) * 4,
      medianFee: priceGwei,
      feeRange: [priceGwei * 0.5, priceGwei, priceGwei * 2],
      totalFees: Math.round(used * priceGwei), // gwei
      pool: miner ? `${miner.slice(0, 6)}…${miner.slice(-4)}` : undefined,
    };
  }

  private async readProjected(): Promise<ProjectedBlock[]> {
    const price = await this.gasPriceGwei();
    let pending = 0;
    try {
      const t = await this.rpc('txpool_status');
      pending = parseInt(t.pending, 16) || 0;
    } catch {
      /* the node has no txpool API */
    }
    const perBlock = 150; // a typical ETC block holds this many plain transfers worth of gas
    const out: ProjectedBlock[] = [];
    for (let i = 0, left = pending; i < Math.max(1, Math.min(6, Math.ceil(pending / perBlock))); i++, left -= perBlock) {
      const n = Math.max(0, Math.min(perBlock, left));
      out.push({ index: i, nTx: n, vsize: Math.round((n / perBlock) * 1_000_000), medianFee: price, feeRange: [price * 0.5, price, price * 2], totalFees: Math.round(n * 21_000 * price) });
    }
    return out;
  }
}
