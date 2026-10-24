import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, computed, inject, input, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { Subscription } from 'rxjs';
import { ChainState, ChainBlock, ProjectedBlock } from '../models';
import { FleetSocketService } from '../services/fleet-socket.service';
import { BLOCK_COLORS, feeColor, formatAgo } from '../lib/format';

/**
 * Blockchain strip: projected blocks (left) | mined blocks (right).
 * Projected blocks are filled with the fee colour of their median fee,
 * mined blocks with a teal→steel-blue gradient; the empty part of a block
 * shows how far it is from full.
 *
 * projected[0] is the block being mined: it carries id="mining-block" – the
 * target of every share stream – and pulses when a stream lands.
 */
@Component({
  selector: 'app-chain-strip',
  standalone: true,
  imports: [DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="strip" [attr.aria-label]="(socket.network()?.chain ?? 'The') + ' blockchain'">
      <div class="half projected">
        @for (b of projectedReversed(); track b.index) {
          <div class="block-wrap" [class.mining]="b.index === 0">
            <div class="above">{{ b.index === 0 ? 'Mining now' : '' }}</div>
            <div class="cube" [attr.id]="b.index === 0 ? 'mining-block' : null">
              <div class="face front" [style.background]="projectedBg(b)">
                @if (socket.network()?.logo; as logo) {
                  <img class="cube-coin" [src]="logo" alt="" />
                }
                <div class="txt">
                  <span class="fee">~{{ b.medianFee | number: '1.0-0' }} {{ unit() }}</span>
                  <span class="range">{{ b.feeRange[0] | number: '1.0-0' }} - {{ b.feeRange[b.feeRange.length - 1] | number: '1.0-0' }} {{ unit() }}</span>
                  <span class="size">{{ b.bytes !== undefined ? sizeLabel(b.bytes) : (b.vsize / 1e6 | number: '1.2-2') + ' MvB' }}</span>
                  <span class="txs">{{ b.nTx ? (b.nTx | number) + ' transactions' : '' }}</span>
                  <span class="time">in ~{{ (b.index + 1) * 10 }} minutes</span>
                </div>
              </div>
              <div class="face top"></div>
              <div class="face side"></div>
            </div>
            <div class="below">
              @if (b.index === 0) {
                <span class="fleet-shares" title="Shares your node accepted from your miner since it started submitting. They stay when you change page or refresh, and start again when the miner goes offline, restarts or stops submitting.">your shares <b>{{ sessionShares() | number }}</b></span>
                @if (sessionClock(); as clock) {
                  <span class="fleet-timer" title="How long your miner has been submitting shares to your node">submitting <b>{{ clock }}</b></span>
                }
              }
            </div>
          </div>
        }
      </div>

      <div class="divider" aria-hidden="true"></div>

      <div class="half mined">
        @for (b of chain()?.blocks ?? []; track b.hash) {
          <a class="block-wrap enter" [class.datum]="b.datum === 'compatible'" [class.datum-verified]="b.datum === 'verified'" [class.datum-central]="b.datum === 'centralised'" [attr.title]="b.datum ? datumTitle[b.datum] : null" [attr.href]="explorer() && !b.partial ? explorer() + b.hash : null" target="_blank" rel="noopener">
            <div class="above height">{{ b.height | number: '1.0-0' }}</div>
            <div class="cube">
              <div class="face front" [style.background]="minedBg(b)">
                @if (socket.network()?.logo; as logo) {
                  <img class="cube-coin" [src]="logo" alt="" />
                }
                @if (b.partial) {
                  <!-- Electrum only: no size, fees or tx count -->
                  <div class="txt">
                    <span class="fee">Block found</span>
                    <span class="range">via Electrum</span>
                    <span class="size">{{ b.height | number: '1.0-0' }}</span>
                    <span class="txs">add node RPC for details</span>
                    <span class="time">{{ ago(b.timestamp) }}</span>
                  </div>
                } @else {
                  <div class="txt">
                    <span class="fee">~{{ b.medianFee | number: '1.0-0' }} {{ unit() }}</span>
                    <span class="range">{{ b.feeRange[0] | number: '1.0-0' }} - {{ b.feeRange[b.feeRange.length - 1] | number: '1.0-0' }} {{ unit() }}</span>
                    <span class="size">{{ sizeLabel(b.size) }}</span>
                    <span class="txs">{{ b.txCount | number }} transactions</span>
                    <span class="time">{{ ago(b.timestamp) }}</span>
                  </div>
                }
              </div>
              <div class="face top"></div>
              <div class="face side"></div>
            </div>
            <div class="below">
              {{ b.pool ?? '' }}
              @if (b.datum === 'verified') {
                <span class="datum-badge verified"><span aria-hidden="true">✓</span> Decentralised</span>
              } @else if (b.datum === 'compatible') {
                <span class="datum-badge"><span aria-hidden="true">◆</span> DATUM Compatible</span>
              } @else if (b.datum === 'centralised') {
                <span class="datum-badge central">Centralised</span>
              }
            </div>
          </a>
        }
      </div>
    </section>
  `,
  styleUrl: './chain-strip.component.scss',
})
export class ChainStripComponent implements AfterViewInit, OnDestroy {
  readonly datumTitle = {
    verified: 'Decentralised: mined by a DATUM Gateway verified solominer of a 100% DATUM pool',
    compatible: 'DATUM Compatible: mined by a pool that accepts miners with their own node and DATUM Gateway',
    centralised: 'Centralised: mined by a pool that builds the block template for its miners',
  };
  readonly chain = input<ChainState | null>(null);

  readonly socket = inject(FleetSocketService);
  private zone = inject(NgZone);
  private host = inject(ElementRef<HTMLElement>);
  private subs = new Subscription();
  private tick = signal(0);

  /** block page link of the stream shown; none for your own node */
  readonly explorer = computed(() => this.socket.network()?.explorerBlockUrl);
  /** your node's accepted shares of the miner's current session (kept on the server, so they survive page changes and refreshes) */
  readonly sessionShares = computed(() => this.socket.miner()?.session?.shares ?? 0);
  private readonly nowMs = signal(Date.now());
  /** how long the miner has been submitting shares: 12m 03s, 1h 02m 03s */
  readonly sessionClock = computed(() => {
    const since = this.socket.miner()?.session?.since;
    if (!since) return '';
    const t = Math.max(0, Math.floor((this.nowMs() - since) / 1000));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const sec = String(t % 60).padStart(2, '0');
    return h ? `${h}h ${String(m).padStart(2, '0')}m ${sec}s` : `${m}m ${sec}s`;
  });
  readonly projectedReversed = computed(() => [...(this.chain()?.projected ?? [])].slice(0, 6).reverse());

  constructor() {
    // the session timer
    const clock = setInterval(() => this.nowMs.set(Date.now()), 1000);
    this.subs.add(() => clearInterval(clock));
    // refresh "x minutes ago" labels
    const t = setInterval(() => this.tick.update((n) => n + 1), 15_000);
    this.subs.add(() => clearInterval(t));
  }

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      // pulse the mining block when a share stream lands in it
      const onArrive = (e: Event) => {
        const el = e.target as HTMLElement;
        el.classList.remove('hit');
        void el.offsetWidth; // restart the CSS animation
        el.classList.add('hit');
      };
      this.host.nativeElement.addEventListener('share-arrived', onArrive);
      this.subs.add(() => this.host.nativeElement.removeEventListener('share-arrived', onArrive));
    });
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  /** "sat/vB", or the chain's own fee unit (Monero: nXMR/B) */
  unit(): string {
    return this.chain()?.feeUnit ?? 'sat/vB';
  }

  /** 1.62 MB, or 86 kB for small (Monero) blocks */
  sizeLabel(bytes: number): string {
    return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(2)} MB` : `${Math.round(bytes / 1e3)} kB`;
  }

  /** empty part dark grey, filled part in the median-fee colour */
  projectedBg(b: ProjectedBlock): string {
    const empty = 100 - Math.max(4, Math.min(100, (b.vsize / 1_000_000) * 100));
    const c = feeColor(b.medianFee * (this.chain()?.feeColorScale ?? 1));
    return `linear-gradient(${BLOCK_COLORS.projectedEmpty}, ${BLOCK_COLORS.projectedEmpty} ${empty}%, ${c} ${empty}%, ${c} 100%)`;
  }

  /** empty part dark slate, filled part teal → steel blue */
  minedBg(b: ChainBlock): string {
    const empty = 100 - Math.max(4, Math.min(100, (b.weight / 4_000_000) * 100));
    const [from, to] = BLOCK_COLORS.mined;
    return `repeating-linear-gradient(${BLOCK_COLORS.minedEmpty}, ${BLOCK_COLORS.minedEmpty} ${empty}%, ${from} ${empty}%, ${to} 100%)`;
  }

  ago(ts: number): string {
    this.tick();
    return formatAgo(ts * 1000);
  }
}
