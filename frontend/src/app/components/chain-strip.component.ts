import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, ViewEncapsulation, computed, inject, input, signal, untracked, viewChild } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { DecimalPipe } from '@angular/common';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { ChainState, ChainBlock, ProjectedBlock } from '../models';
import { FleetSocketService } from '../services/fleet-socket.service';
import { BlockSharesService } from '../services/block-shares.service';
import { BLOCK_COLORS, feeColor, formatAgo, formatHashrate } from '../lib/format';

type StageView = 'fee' | 'pkg' | 'asm' | 'cand';

/**
 * Blockchain strip: what happens inside your miners (left) | the blockchain they build (right).
 * Left, in order: Fee Auction (the unconfirmed transactions sorted by fee rate), Create new block (packages picked),
 * Block assembly (coinbase, picks, limits, finalize) and the Candidate block (the header being hashed). All of it
 * comes from your own node's block template. Right: the mined blocks, newest first.
 *
 * Projected blocks are filled with the fee colour of their median fee,
 * mined blocks with a teal→steel-blue gradient; the empty part of a block
 * shows how far it is from full.
 *
 * projected[0] is the block being mined: it carries id="mining-block" – the
 * target of every share stream – and pulses when a stream lands.
 */
const FAN_SVG = '<svg viewBox="0 0 100 100" aria-hidden="true"><g class="frame"><circle cx="50" cy="50" r="40" stroke-width="4.2"></circle><circle cx="12" cy="12" r="4.6" stroke-width="3"></circle><circle cx="88" cy="12" r="4.6" stroke-width="3"></circle><circle cx="12" cy="88" r="4.6" stroke-width="3"></circle><circle cx="88" cy="88" r="4.6" stroke-width="3"></circle></g><g class="rotor"><g transform="translate(50 50)"><path transform="rotate(0)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9"></path><path transform="rotate(72)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9"></path><path transform="rotate(144)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9"></path><path transform="rotate(216)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9"></path><path transform="rotate(288)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9"></path><circle r="10.5" class="hub"></circle><polygon class="hub-cut" points="0,-5.6 5.3,-1.7 3.3,4.5 -3.3,4.5 -5.3,-1.7"></polygon></g></g></svg>';

const esc = (v: unknown): string => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
const fmt = (n: number, d = 0): string => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const hex8 = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');
const sh4 = (h?: string): string => (h && h.length > 9 ? h.slice(0, 4) + '…' + h.slice(-4) : h || '—');
const easeOut = (x: number): number => 1 - (1 - x) ** 3;
const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
/** the block subsidy halves every 210,000 blocks (Bitcoin and Bitcoin Blake2b) */
const subsidy = (h: number): number => (h >= 6_930_000 ? 0 : 50 / 2 ** Math.floor(h / 210_000));
/** where each fee bar (tall to short) starts before it sorts itself into place */
const FP_ORDER = [3, 0, 5, 2, 6, 1, 4];
const BA_P = 11000;
/** when each brick (coinbase, then the picks that fit) is picked, checked and lands; the rejected pick comes between the second and third */
const BA_EV = [
  { t: 300, pick: 0, check: 0, land: 0 },
  { t: 1800, pick: 350, check: 700, land: 1000 },
  { t: 2900, pick: 350, check: 700, land: 1000 },
  { t: 4800, pick: 350, check: 700, land: 1000 },
  { t: 5900, pick: 350, check: 700, land: 1000 },
];
const BA_REJ = { t: 4000, pick: 300, check: 700 };

@Component({
  selector: 'app-chain-strip',
  standalone: true,
  imports: [DecimalPipe],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="strip" [attr.aria-label]="(socket.network()?.chain ?? 'The') + ' blockchain'">
      <h3 class="strip-head left"><span>Inside your miners</span></h3>
      <h3 class="strip-head right">The Blockchain</h3>

      <div class="half projected">
        <div role="button" tabindex="0" (click)="open('fee')" (keydown.enter)="open('fee')" title="Click to see what your node and miner are doing here" class="clickable block-wrap fee-priority">
          <div class="above"></div>
          <div class="stage" [innerHTML]="feeHtml()"></div>
          <div class="below"><span class="datum-badge plain">Fee Auction</span></div>
        </div>
        <div role="button" tabindex="0" (click)="open('pkg')" (keydown.enter)="open('pkg')" title="Click to see what your node and miner are doing here" class="clickable block-wrap fee-priority">
          <div class="above"></div>
          <div class="stage" [innerHTML]="packageHtml()"></div>
          <div class="below"><span class="datum-badge plain">Create new block</span></div>
        </div>
        <div role="button" tabindex="0" (click)="open('asm')" (keydown.enter)="open('asm')" title="Click to see what your node and miner are doing here" class="clickable block-wrap">
          <div class="above"></div>
          <div class="stage" [innerHTML]="assemblyHtml()"></div>
          <div class="below"><span class="datum-badge plain">Block assembly</span></div>
        </div>
        <div role="button" tabindex="0" (click)="openCandidate()" (keydown.enter)="openCandidate()" [attr.title]="blockShares.available() ? 'Click to see every share your miner submits on this block, live' : 'Click to see what your node and miner are doing here'" class="clickable block-wrap mining">
          <div class="above">Hashing now on {{ nextHeight() | number: '1.0-0' }}</div>
          <div class="stage" [innerHTML]="candidateHtml()"></div>
          <div class="below">
            <span class="datum-badge plain">Candidate block</span>
            <span class="fleet-shares" [attr.title]="blockShares.available() ? 'Every share your miner has submitted and your node accepted on the block being hashed. It starts again at 0 when a block is found.' : 'Shares your node accepted from your miner since it started submitting. They stay when you change page or refresh, and start again when the miner goes offline, restarts or stops submitting.'">your shares <b>{{ candidateShares() | number }}</b></span>
          </div>
        </div>
      </div>

      <div class="gate" aria-hidden="true">
        <div class="fan3d">
          <span class="fan back" [class.hashing]="hashing()" [innerHTML]="fanSvg"></span>
          <span class="fan mid" [class.hashing]="hashing()" [innerHTML]="fanSvg"></span>
          <span class="fan front" [class.hashing]="hashing()" [innerHTML]="fanSvg"></span>
        </div>
      </div>

      @if (connection()) {
        <!-- the ethernet link, centred under the candidate block (the last block of the left half) -->
        <div class="link" aria-label="Ethernet"><img src="/connection-ethernet.svg" alt="" draggable="false" /><span>Ethernet</span></div>
      }

      <div class="half mined">
        @for (b of chain()?.blocks ?? []; track b.hash) {
          <a class="block-wrap enter" [class.datum]="b.datum === 'compatible'" [class.datum-verified]="b.datum === 'verified'" [class.datum-central]="b.datum === 'centralised'" [attr.title]="b.datum ? datumTitle[b.datum] : null" [attr.href]="explorer() && !b.partial ? explorer() + b.hash : null" target="_blank" rel="noopener" (click)="openMined($event, b)">
            <div class="above height"><b>{{ b.height | number: '1.0-0' }}</b></div>
            <div class="cube" [style.--fill]="minedBg(b)">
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
                    @if (blockShares.available()) {
                      <!-- with bitsrelay: the work and the shares of your miner on this block -->
                      <span class="fee">{{ (blockShares.stats().get(b.height)?.work ?? 0) | number: '1.0-0' }}</span>
                      <span class="range">total difficulty</span>
                      <span class="size">{{ (blockShares.stats().get(b.height)?.count ?? 0) | number }} <small>{{ blockShares.stats().get(b.height)?.count === 1 ? 'Share' : 'Shares' }}</small></span>
                    } @else {
                      <span class="fee">~{{ b.medianFee | number: '1.0-0' }} {{ unit() }}</span>
                      <span class="range">{{ b.feeRange[0] | number: '1.0-0' }} - {{ b.feeRange[b.feeRange.length - 1] | number: '1.0-0' }} {{ unit() }}</span>
                      <span class="size">{{ sizeLabel(b.size) }}</span>
                    }
                    <span class="txs">{{ b.txCount | number }} transactions</span>
                    <span class="time">{{ ago(b.timestamp) }}</span>
                  </div>
                }
              </div>
              <div class="face top"></div>
              <div class="face side"></div>
            </div>
            <div class="below">
              {{ b.pool ?? (socket.network()?.id === 'own' ? 'Your node' : '') }}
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

      <dialog #dlg class="stage-dlg" aria-labelledby="stage-title" (click)="backdrop($event)">
        <div class="sd-box">
          <button type="button" class="sd-x" aria-label="Close" (click)="dlg.close()">×</button>
          <p class="sd-src">{{ chain()?.source ?? 'Your node' }} · {{ minerLine() }}</p>
          @switch (view()) {
            @case ('fee') {
              <h2 id="stage-title">Fee Auction</h2>
              <p class="sd-lead">Everyone waiting to be confirmed bids with a fee rate. Your node sorts the {{ fmtN(totalWaiting()) }} unconfirmed transactions it holds by fee rate and cuts them into the blocks below. The block your miner is hashing takes the top.</p>
              <div class="sd-table" role="table">
                <div class="sd-row sd-h" role="row"><span>Block</span><span>Fee rate</span><span>Range ({{ unit() }})</span><span>Txs</span><span>Fees</span></div>
                @for (b of chain()?.projected ?? []; track b.index) {
                  <div class="sd-row" role="row">
                    <span>{{ b.index === 0 ? 'Hashing now' : '+' + b.index }}</span>
                    <span><i class="sd-dot" [style.background]="fee(b.medianFee)"></i>~{{ b.medianFee | number: '1.0-0' }}</span>
                    <span>{{ b.feeRange[0] | number: '1.0-0' }} → {{ b.feeRange[b.feeRange.length - 1] | number: '1.0-0' }}</span>
                    <span>{{ b.nTx | number }}</span>
                    <span>{{ btc(b.totalFees) }}</span>
                  </div>
                }
              </div>
              @if (chain()?.projected?.[0]; as b0) {
                <p class="sd-note">To get into the block your miner is hashing, a transaction must pay at least <b>{{ b0.feeRange[0] | number: '1.0-0' }} {{ unit() }}</b>.</p>
              }
            }
            @case ('pkg') {
              <h2 id="stage-title">Create new block</h2>
              <p class="sd-lead">Your node ranks transactions by the fee rate of the whole package (a transaction together with the unconfirmed parents it needs) and fills the block with the best packages first. This is the block your miner is hashing now.</p>
              @if (chain()?.projected?.[0]; as b0) {
                <div class="sd-stats">
                  <div><i>Best fee rate</i><b>{{ b0.feeRange[b0.feeRange.length - 1] | number: '1.0-0' }} {{ unit() }}</b></div>
                  <div><i>Median</i><b>~{{ b0.medianFee | number: '1.0-0' }} {{ unit() }}</b></div>
                  <div><i>Lowest picked</i><b>{{ b0.feeRange[0] | number: '1.0-0' }} {{ unit() }}</b></div>
                  <div><i>Transactions</i><b>{{ b0.nTx | number }}</b></div>
                </div>
                <p class="sd-sub">Fee-rate spread inside this block, best first</p>
                <div class="sd-bars">
                  @for (r of spread(b0.feeRange); track $index) {
                    <div class="sd-bar"><span class="sd-barv">{{ r.v | number: '1.0-0' }}</span><i [style.height.%]="r.h" [style.background]="fee(r.v)"></i></div>
                  }
                </div>
                @if (template()?.txs; as txs) {
                  <p class="sd-sub">The best {{ txs.length }} transactions your node put in this block ({{ unit() }})</p>
                  <div class="sd-table" role="table">
                    <div class="sd-row sd-tx sd-h" role="row"><span>Transaction</span><span>Size</span><span>Fee</span><span>Fee rate</span></div>
                    @for (t of txs; track t.id) {
                      <div class="sd-row sd-tx" role="row">
                        <span [title]="t.id">{{ shortId(t.id) }}@if (t.parents) { <em title="Picked together with the unconfirmed transactions it depends on">+{{ t.parents }} parent{{ t.parents > 1 ? 's' : '' }}</em> }</span>
                        <span>{{ t.vsize | number }} vB</span>
                        <span>{{ t.fee | number }} sat</span>
                        <span><i class="sd-dot" [style.background]="fee(t.fee / t.vsize)"></i>{{ t.fee / t.vsize | number: '1.0-1' }}</span>
                      </div>
                    }
                  </div>
                } @else {
                  <p class="sd-note">This source only gives fee rates, not the individual transactions.</p>
                }
                @if (chain()?.projected?.[1]; as b1) {
                  <p class="sd-note">The next block starts at <b>{{ b1.feeRange[b1.feeRange.length - 1] | number: '1.0-0' }} {{ unit() }}</b>: everything paying less than {{ b0.feeRange[0] | number: '1.0-0' }} waits for it.</p>
                }
              }
            }
            @case ('asm') {
              <h2 id="stage-title">Block assembly · block {{ nextHeight() | number: '1.0-0' }}</h2>
              <p class="sd-lead">The block your miner is hashing: the coinbase comes first, then the best packages are checked against the weight and sigop limits one by one, then the selection is final.</p>
              @if (chain()?.projected?.[0]; as b0) {
                <div class="sd-stats">
                  <div><i>1 · Coinbase reward</i><b>{{ reward() }} {{ ticker() }}</b></div>
                  <div><i>Block subsidy</i><b>{{ subsidyOf() }} {{ ticker() }}</b></div>
                  <div><i>2 · Transactions picked</i><b>{{ b0.nTx | number }}</b></div>
                  <div><i>Fees collected</i><b>{{ feesOf() }} {{ ticker() }}</b></div>
                  <div><i>3 · Filled</i><b>{{ fillPct() }}%</b></div>
                  <div><i>Size</i><b>{{ sizeLabel(b0.vsize) }}</b></div>
                </div>
                <div class="sd-fill"><i [style.width.%]="fillPct()"></i></div>
                <p class="sd-note">4 · The template is final and goes to your miner. {{ template() ? 'These numbers come straight from the block template of your node.' : 'Your node has no template for this tip yet, so the reward is an estimate.' }}</p>
              }
            }
            @case ('cand') {
              <h2 id="stage-title">Candidate block · {{ nextHeight() | number: '1.0-0' }}</h2>
              <p class="sd-lead">The 80-byte header your miner is hashing. It tries one nonce after the other, and a block is found when the hash falls under the target.</p>
              <div class="sd-kv">
                @for (r of headerRows(); track r.k) {
                  <div><i>{{ r.k }}</i><b [title]="r.v">{{ r.v }}</b></div>
                }
              </div>
              <div class="sd-stats">
                <div><i>Your miner</i><b>{{ minerRate() }}</b></div>
                <div><i>Nonces tried per second</i><b>{{ triesPerSecond() }}</b></div>
                <div><i>Expected time to a block</i><b>{{ expected() }}</b></div>
                <div><i>Accepted by your node</i><b>{{ socket.miner()?.sharesAccepted ?? 0 | number }}</b></div>
              </div>
              <p class="sd-note">A share is a hash that is good enough to prove the work but not good enough for a block: {{ sessionShares() | number }} so far this session.</p>
            }
          }
        </div>
      </dialog>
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
  /** show the ethernet icon under the candidate block (dashboard, once a miner is connected) */
  readonly connection = input(false);

  readonly socket = inject(FleetSocketService);
  private zone = inject(NgZone);
  private host = inject(ElementRef<HTMLElement>);
  private san = inject(DomSanitizer);
  private subs = new Subscription();
  private tick = signal(0);
  private t0 = performance.now();
  private nonce = 0;
  private raf = 0;
  private still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  readonly fanSvg: SafeHtml = this.san.bypassSecurityTrustHtml(FAN_SVG);
  /** the same html is not handed to the page twice: a new string would restart the animations */
  private cache = new Map<string, { key: string; safe: SafeHtml }>();

  /** block page link of the stream shown; none for your own node */
  readonly explorer = computed(() => this.socket.network()?.explorerBlockUrl);
  /** your node's accepted shares of the miner's current session (kept on the server, so they survive page changes and refreshes) */
  readonly sessionShares = computed(() => this.socket.miner()?.session?.shares ?? 0);
  /** with bitsrelay: all accepted shares on the block being hashed (from its round), else the shares since the miner started submitting */
  readonly candidateShares = computed(() => (this.blockShares.available() ? (this.blockShares.stats().get(this.nextHeight())?.count ?? 0) : this.sessionShares()));
  readonly hashing = computed(() => this.socket.miner()?.status === 'hashing');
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

  /** the block being mined: the first block of the node's template */
  private readonly b0 = computed(() => this.chain()?.projected[0] ?? { index: 0, nTx: 0, vsize: 0, medianFee: 1, feeRange: [1, 1], totalFees: 0 });
  readonly nextHeight = computed(() => {
    const c = this.chain();
    return (c?.blocks[0]?.height ?? c?.tipHeight ?? 0) + 1;
  });
  /** the node's template, when it builds on the tip that is shown */
  private readonly template = computed(() => {
    const c = this.chain();
    const t = c?.template;
    return t && c?.blocks[0] && t.previousblockhash === c.blocks[0].hash ? t : null;
  });

  readonly feeHtml = computed(() => this.stable('fee', () => this.feeCube()));
  readonly packageHtml = computed(() => this.stable('pkg', () => this.packageCube()));
  readonly assemblyHtml = computed(() => this.stable('asm', () => this.assemblyCube()));
  readonly candidateHtml = computed(() => this.stable('cand', () => this.candidateCube()));

  constructor() {
    // the session timer
    const clock = setInterval(() => this.nowMs.set(Date.now()), 1000);
    this.subs.add(() => clearInterval(clock));
    this.blockShares.watch(); // is bitsrelay there? then the blocks open their pages of shares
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
      // the stage animations that run on the clock
      const loop = (now: number): void => {
        if (!document.hidden) {
          try {
            this.assemblyFrame(now);
            this.candidateFrame(now);
          } catch {
            /* a frame that fails must not stop the next one */
          }
        }
        this.raf = requestAnimationFrame(loop);
      };
      this.raf = requestAnimationFrame(loop);
      // the nonce is the search itself, trying one value after the other; the header's time moves on with the clock
      const n = setInterval(() => this.nonceStep(), 90);
      const c = setInterval(() => this.patch(), 500);
      this.subs.add(() => {
        cancelAnimationFrame(this.raf);
        clearInterval(n);
        clearInterval(c);
      });
    });
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  /** a stage's markup is built once per network; data that changes goes into the nodes (patch), so a CSS animation is never restarted by new data */
  private stable(slot: string, build: () => string): SafeHtml {
    const key = (this.socket.network()?.id ?? '') + '|' + (this.socket.network()?.logo ?? '');
    const c = this.cache.get(slot);
    if (c && c.key === key) return c.safe;
    const safe = this.san.bypassSecurityTrustHtml(untracked(build));
    this.cache.set(slot, { key, safe });
    return safe;
  }

  private setText(k: string, v: string): void {
    const e = this.el<HTMLElement>(`[data-k="${k}"]`);
    if (e && e.textContent !== v) e.textContent = v;
  }

  /** writes the node's current data into the stages */
  private patch(): void {
    const b = this.b0();
    const unit = this.unit();
    const r = b.feeRange?.length ? b.feeRange : [b.medianFee, b.medianFee];
    this.setText('fee-med', `~${fmt(b.medianFee)} ${unit}`);
    this.setText('fee-range', `${fmt(r[r.length - 1])} → ${fmt(r[0])} ${unit}`);
    this.setText('fee-n', `${fmt(b.nTx)} unconfirmed transactions`);
    // block assembly: what the animation counts up to
    const cube = this.el<HTMLElement>('.baasm')?.closest<HTMLElement>('.cube');
    if (cube) {
      const t = this.template();
      const height = this.nextHeight();
      const tk = this.socket.network()?.ticker ?? 'BTC';
      const fees = b.totalFees;
      const sub = subsidy(height);
      const reward = t ? t.coinbasevalue / 1e8 : typeof fees === 'number' && fees > 0 ? sub + fees / 1e8 : sub;
      const col = feeColor(b.medianFee * (this.chain()?.feeColorScale ?? 1));
      const d = cube.dataset;
      d['sub'] = String(sub);
      d['reward'] = String(reward);
      d['tk'] = tk;
      d['ntx'] = String(b.nTx);
      d['fill'] = String(Math.max(0, Math.min(100, Math.round(b.vsize / 1e4))));
      cube.querySelectorAll<HTMLElement>('.ba-b').forEach((e, i) => {
        if (i > 0) e.style.background = col;
      });
    }
    // candidate block: the header the template gives
    const v = this.candidateValues();
    ['version', 'prev', 'merkle', 'time', 'bits'].forEach((k, i) => this.setText('cand-' + k, v[i]));
    this.setText('cand-algo', this.socket.network()?.label ?? 'Hash');
    const cand = this.el<HTMLElement>('#mining-block');
    if (cand) {
      const bg = this.projectedBg(b);
      const face = cand.querySelector<HTMLElement>('.face.front');
      if (face && face.style.background !== bg) face.style.background = bg;
    }
  }

  private coin(): string {
    const logo = this.socket.network()?.logo;
    return logo ? `<img class="cube-coin" src="${esc(logo)}" alt="">` : '';
  }


  // ---- the details that open when a stage is clicked
  readonly view = signal<StageView>('fee');
  private readonly dlg = viewChild<ElementRef<HTMLDialogElement>>('dlg');

  private readonly router = inject(Router);
  readonly blockShares = inject(BlockSharesService);

  /** the block being hashed: with bitsrelay on your Umbrel its page of live shares, else the details of the stage */
  openCandidate(): void {
    if (this.blockShares.available()) void this.router.navigate(['/block', 'current']);
    else this.open('cand');
  }

  /** a mined block that has shares of your miner opens its page of shares; any other block opens the explorer as before */
  openMined(e: MouseEvent, b: ChainBlock): void {
    if (!this.blockShares.heights().has(b.height)) return;
    e.preventDefault();
    void this.router.navigate(['/block', b.height]);
  }

  open(v: StageView): void {
    this.view.set(v);
    const d = this.dlg()?.nativeElement;
    if (d && !d.open) d.showModal();
  }

  backdrop(e: MouseEvent): void {
    const d = e.target as HTMLElement;
    if (d.tagName === 'DIALOG') (d as HTMLDialogElement).close();
  }

  fee(rate: number): string {
    return feeColor(rate * (this.chain()?.feeColorScale ?? 1));
  }
  btc(sats: number): string {
    return fmt(sats / 1e8, 4) + ' ' + this.ticker();
  }
  shortId(id: string): string {
    return id.length > 17 ? id.slice(0, 8) + '…' + id.slice(-8) : id;
  }
  fmtN(n: number): string {
    return fmt(n);
  }
  ticker(): string {
    return this.socket.network()?.ticker ?? 'BTC';
  }
  readonly totalWaiting = computed(() => (this.chain()?.projected ?? []).reduce((a, b) => a + b.nTx, 0));
  readonly minerLine = computed(() => {
    const m = this.socket.miner();
    return m ? `${m.name || m.model} · ${formatHashrate(m.hashrateThs)} · ${m.status === 'hashing' ? 'hashing' : m.status === 'not-submitting' ? 'not submitting shares' : 'not hashing'}` : 'no miner connected';
  });
  readonly minerRate = computed(() => formatHashrate(this.socket.miner()?.hashrateThs ?? 0));
  readonly triesPerSecond = computed(() => {
    const h = (this.socket.miner()?.hashrateThs ?? 0) * 1e12;
    return h ? fmt(h) : '–';
  });
  /** difficulty from the compact "bits" of the header */
  private readonly difficulty = computed(() => {
    const bits = this.template()?.bits ?? this.chain()?.blocks[0]?.bits;
    if (!bits) return 0;
    const n = parseInt(bits, 16);
    const exp = n >>> 24;
    const mant = n & 0xffffff;
    return mant ? (0xffff * 2 ** (8 * (0x1d - 3))) / (mant * 2 ** (8 * (exp - 3))) : 0;
  });
  readonly expected = computed(() => {
    const h = (this.socket.miner()?.hashrateThs ?? 0) * 1e12;
    const d = this.difficulty();
    if (!h || !d) return '–';
    let t = (d * 2 ** 32) / h;
    const units: [number, string][] = [[31_557_600, 'years'], [86_400, 'days'], [3_600, 'hours'], [60, 'minutes']];
    for (const [sec, name] of units) if (t >= sec) { t /= sec; return `about ${t >= 100 ? fmt(t) : fmt(t, 1)} ${name}`; }
    return `about ${fmt(t)} seconds`;
  });
  readonly headerRows = computed(() => {
    const c = this.chain();
    const t = this.template();
    const tip = c?.blocks[0];
    const version = t?.version ?? tip?.version;
    const bits = t?.bits ?? tip?.bits;
    const d = this.difficulty();
    return [
      { k: 'Version', v: typeof version === 'number' ? '0x' + hex8(version) : '–' },
      { k: 'Previous block', v: tip?.hash ?? '–' },
      { k: 'Merkle root', v: this.candidateValues()[2] + ' (made from the coinbase and the picked transactions)' },
      { k: 'Time', v: new Date((t?.curtime ?? Date.now() / 1000) * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' },
      { k: 'Bits (target)', v: bits ? `${bits}${d ? ' · difficulty ' + fmt(d, d < 100 ? 2 : 0) : ''}` : '–' },
      { k: 'Nonce', v: '32 bits: 4,294,967,296 values to try' },
    ];
  });
  readonly subsidyOf = computed(() => fmt(subsidy(this.nextHeight()), 4));
  readonly feesOf = computed(() => fmt((this.chain()?.projected[0]?.totalFees ?? 0) / 1e8, 4));
  readonly reward = computed(() => {
    const t = this.template();
    return fmt(t ? t.coinbasevalue / 1e8 : subsidy(this.nextHeight()) + (this.chain()?.projected[0]?.totalFees ?? 0) / 1e8, 4);
  });
  readonly fillPct = computed(() => Math.max(0, Math.min(100, Math.round((this.chain()?.projected[0]?.vsize ?? 0) / 1e4))));
  /** the fee-rate spread of a block as bars, best first, heights relative to the best */
  spread(range: number[]): { v: number; h: number }[] {
    const top = Math.max(...range, 1);
    return [...range].reverse().map((v) => ({ v, h: Math.max(8, Math.round((v / top) * 100)) }));
  }

  /** "sat/vB", or the chain's own fee unit (Monero: nXMR/B) */
  unit(): string {
    return this.chain()?.feeUnit ?? 'sat/vB';
  }

  /** the unconfirmed transactions, sorted by fee rate: bars from tall to short sort themselves into place */
  private feeCube(): string {
    const b = this.b0();
    const unit = this.unit();
    const r = b.feeRange?.length ? b.feeRange : [b.medianFee, b.medianFee];
    const hi = r[r.length - 1];
    const lo = r[0];
    const bars = FP_ORDER.map((p, k) => `<i style="--h:${20 - k * 2.6}px;--o:${p - k}"></i>`).join('');
    return `<div class="cube bare"><div class="txt fp">
        <span class="fee" data-k="fee-med">~${fmt(b.medianFee)} ${unit}</span><span class="range" data-k="fee-range">${fmt(hi)} → ${fmt(lo)} ${unit}</span>
        <div class="sortbars" aria-hidden="true">${bars}</div>
        <span class="txs" data-k="fee-n">${fmt(b.nTx)} unconfirmed transactions</span></div></div>`;
  }

  /** Create new block: a transaction is taken together with the ancestors it needs, a package is ranked by the fee rate of the whole, the best packages fill the block first */
  private packageCube(): string {
    const tx = (cls: string, x: number, v: number, w = 16): string => `<rect class="tx ${cls}" x="${x}" y="0" width="${w}" height="15" rx="2"/><text x="${x + w / 2}" y="8">${v}</text>`;
    const pair = (cls: string, lo: number, hi: number, rate: string, lc: string, hc: string): string =>
      `<g class="pk ${cls}"><line class="lnk" x1="16" y1="7.5" x2="52" y2="7.5"/>${tx(lc, 0, lo)}<g class="ch">${tx(hc, 20, hi)}</g><rect class="br" x="-2" y="-2" width="40" height="19" rx="3"/><text class="rate" x="41" y="8">${rate}</text></g>`;
    return `<div class="cube bare"><div class="txt fp pk">
        <span class="fee">Package sorting</span>
        <svg class="pkgsvg" viewBox="0 0 130 82" aria-hidden="true" focusable="false"><rect class="blk" x="83" y="1" width="46" height="80" rx="3"/>
          ${pair('p-c', 4, 16, '10', 'lo', 'hi')}${pair('p-a', 2, 38, '20', 'lo', 'hi')}<g class="pk p-b">${tx('mid', 0, 12, 36)}</g></svg>
        <span class="txs">best fee rate first</span></div></div>`;
  }

  /** Block assembly: coinbase first, then the best packages are picked, checked against the limits and stacked up; then the template is final */
  private assemblyCube(): string {
    const c = this.chain();
    const b = this.b0();
    const t = this.template();
    const tk = this.socket.network()?.ticker ?? 'BTC';
    const height = this.nextHeight();
    const fees = b.totalFees;
    const hasFees = typeof fees === 'number' && fees > 0;
    const fill = Math.max(0, Math.min(100, Math.round(b.vsize / 1e4)));
    const coinbase = t ? t.coinbasevalue / 1e8 : hasFees ? subsidy(height) + fees / 1e8 : null;
    const col = feeColor(b.medianFee * (c?.feeColorScale ?? 1));
    const widths = [100, 94, 98, 90, 96];
    const bricks = widths.map((w, i) => `<i class="ba-b" style="width:${w}%;background:${i === 0 ? '#e0b43c' : col};${i === 0 ? '' : `filter:brightness(${(1.25 - i * 0.07).toFixed(2)})`}"></i>`).join('');
    const sub = subsidy(height);
    const reward = coinbase ?? sub;
    const tip = `Block template: coinbase with the block reward${coinbase === null ? '' : ' of ' + fmt(coinbase, 4) + ' ' + tk}, the best packages are selected one after the other, each is checked against the weight and sigop limits, then the selection is final`;
    return `<div class="cube" data-sub="${sub}" data-reward="${reward}" data-tk="${esc(tk)}" data-ntx="${b.nTx}" data-fill="${fill}" title="${esc(tip)}" style="--fill:${BLOCK_COLORS.projectedEmpty}"><div class="face front" style="background:${BLOCK_COLORS.projectedEmpty}">${this.coin()}<div class="txt hdr asm baasm">
        <div class="ba-ph"><b>1 Coinbase</b></div><div class="ba-dt"><i></i></div>
        <div><i>Transactions</i><b class="ba-tx">0</b></div><div><i>Filled</i><b class="ba-fl">0%</b></div></div>
        <div class="ba-stack" aria-hidden="true">${bricks}<i class="ba-rej"></i></div>
      </div><div class="face top"></div><div class="face side"></div></div>`;
  }

  /** the header the assembly finished: now ready and being hashed (the nonce counts through its 32-bit range) */
  private candidateValues(): string[] {
    const c = this.chain();
    const tip = c?.blocks[0];
    const t = this.template();
    const version = t?.version ?? tip?.version;
    const bits = t?.bits ?? tip?.bits;
    // the node's template has no merkle root before a miner builds its coinbase: a stand-in worked out from the block being built on
    let x = 0x811c9dc5;
    for (const ch of (tip?.hash ?? '') + (c?.projected[0]?.nTx ?? 0)) x = Math.imul(x ^ ch.charCodeAt(0), 0x01000193) >>> 0;
    const stand = hex8(x) + hex8(Math.imul(x, 0x9e3779b1) >>> 0) + hex8(Math.imul(x, 0x85ebca6b) >>> 0) + hex8(Math.imul(x, 0xc2b2ae35) >>> 0);
    return [
      typeof version === 'number' ? '0x' + hex8(version) : '—',
      sh4(tip?.hash),
      sh4(stand),
      new Date((t?.curtime ?? Date.now() / 1000) * 1000).toISOString().slice(11, 19),
      bits ? String(bits) : '—',
      '00000000',
    ];
  }

  private candidateCube(): string {
    const b = this.b0();
    const v = this.candidateValues();
    const algo = this.socket.network()?.label ?? 'Hash';
    const rows: [string, string, string][] = [
      ['Version', esc(v[0]), ' data-k="cand-version"'],
      ['Prev', esc(v[1]), ' data-k="cand-prev"'],
      ['Merkle', esc(v[2]), ' data-k="cand-merkle"'],
      ['Time', esc(v[3]), ' data-k="cand-time"'],
      ['Bits', esc(v[4]), ' data-k="cand-bits"'],
      ['Nonce', '<span id="cand-nonce">00000000</span>', ''],
      [`<span data-k="cand-algo">${esc(algo)}</span>`, '<span id="cand-hash">—</span>', ''],
    ];
    const bg = this.projectedBg(b);
    return `<div class="cube" id="mining-block" title="The 80-byte header from Block assembly, being hashed: the nonce is tried one value after the other, and a block is found when the result falls under the target" style="--fill:${bg}"><div class="face front" style="background:${bg}">${this.coin()}<div class="txt hdr hdrasm candasm">
        <b class="hb ready">ready · 80 B</b>${rows.map(([k, val, at]) => `<div class="hf"><i>${k}</i><b${at}>${val}</b></div>`).join('')}</div>
      </div><div class="face top"></div><div class="face side"></div></div>`;
  }

  private el<T extends Element>(sel: string): T | null {
    return (this.host.nativeElement as HTMLElement).querySelector<T>(sel);
  }

  /** the block assembly, on the clock: coinbase lands, packages are picked / checked / added (one does not fit), then the template is final */
  private assemblyFrame(now: number): void {
    const root = this.el<HTMLElement>('.baasm');
    const cube = root?.closest<HTMLElement>('.cube');
    if (!root || !cube) return;
    const d = cube.dataset;
    const bricks = cube.querySelectorAll<HTMLElement>('.ba-b');
    const rej = cube.querySelector<HTMLElement>('.ba-rej');
    if (!rej) return;
    const t = this.still ? 9000 : (now - this.t0) % BA_P;
    const out = t > BA_P - 700 ? 1 - (t - (BA_P - 700)) / 700 : 1;
    let phase = '1 Coinbase';
    let detail = '';
    let bad = false;
    let acc = 0;
    bricks.forEach((e, i) => {
      const ev = BA_EV[i];
      const u = t - ev.t;
      let o = 0;
      let x = 90;
      let ol = false;
      if (i === 0) {
        const k = easeOut(clamp01(u / 600));
        o = k;
        x = (1 - k) * 90;
        if (u >= 0 && u < 1500) detail = u < 700 ? `subsidy ${fmt(+(d['sub'] ?? 0), 4)}` : `reward ${fmt(+(d['reward'] ?? 0), 4)} ${d['tk'] ?? ''}`;
      } else if (u >= 0) {
        if (u < ev.check) { o = 0.35; x = 12; phase = '2 Select'; detail = 'best package next'; }
        else if (u < ev.land) { o = 0.75; x = 5; ol = true; phase = '3 Check limits'; detail = 'weight ✓ sigops ✓'; }
        else {
          const k = easeOut(Math.min(1, (u - ev.land) / 450));
          o = 0.75 + 0.25 * k;
          x = 5 * (1 - k);
          if (u < ev.land + 450) { phase = '3 Check limits'; detail = 'fits · added ✓'; }
          acc += k;
        }
      }
      e.style.opacity = String(o * out);
      e.style.transform = `translateX(${x.toFixed(1)}px)`;
      e.style.outline = ol ? '1px solid #1bd8f4' : '';
    });
    const ru = t - BA_REJ.t;
    let ro = 0;
    let rx = 12;
    if (ru >= 0 && ru < BA_REJ.check + 500) {
      if (ru < BA_REJ.pick) { ro = 0.35; phase = '2 Select'; detail = 'best package next'; }
      else if (ru < BA_REJ.check) { ro = 0.8; rx = 5; phase = '3 Check limits'; detail = 'weight ✗ too big'; bad = true; }
      else { const k = (ru - BA_REJ.check) / 500; ro = 0.8 * (1 - k); rx = 5 + k * 12; phase = '3 Check limits'; detail = 'skipped, next one'; bad = true; }
    }
    rej.style.opacity = String(ro * out);
    rej.style.transform = `translateX(${rx}px)`;
    if (t >= 6900) { phase = '4 Finalize'; detail = t < 7700 ? 'selection is final' : t < 8800 ? 'merkle root built' : 'template ready ✓'; }
    const fin = t >= 6900 ? Math.min(1, (t - 6900) / 600) : 0;
    bricks.forEach((e) => { e.style.boxShadow = fin ? `0 0 0 1px rgba(27,216,244,${(0.9 * fin * out).toFixed(2)})` : ''; });
    const prog = Math.min(1, acc / 4);
    const ph = root.querySelector<HTMLElement>('.ba-ph b');
    const dt = root.querySelector<HTMLElement>('.ba-dt i');
    const tx = root.querySelector<HTMLElement>('.ba-tx');
    const fl = root.querySelector<HTMLElement>('.ba-fl');
    if (!ph || !dt || !tx || !fl) return;
    if (ph.textContent !== phase) ph.textContent = phase;
    if (dt.textContent !== detail) dt.textContent = detail;
    ph.style.color = bad ? '#ff8a80' : t >= 6900 ? '#1bd8f4' : '';
    dt.style.color = bad ? '#ff8a80' : '';
    tx.textContent = fmt(Math.round(+(d['ntx'] ?? 0) * prog));
    fl.textContent = Math.round(+(d['fill'] ?? 0) * prog) + '%';
  }

  /** when the assembly completes the header slides in again, as the miners receive it */
  private candidateFrame(now: number): void {
    const rows = (this.host.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.candasm .hf');
    if (!rows.length) return;
    const t = this.still ? 0 : (now - this.t0) % BA_P;
    rows.forEach((r, i) => {
      const u = t - 8800 - i * 70;
      const k = u < 0 ? (u > -150 ? 1 + u / 150 : 1) : easeOut(Math.min(1, u / 500));
      r.style.opacity = String(Math.max(0, k));
      r.style.transform = u >= 0 && u < 500 ? `translateX(${(-(1 - k) * 40).toFixed(1)}px)` : '';
    });
  }

  private nonceStep(): void {
    const n = this.el<HTMLElement>('#cand-nonce');
    if (!n || this.still) return;
    this.nonce = (this.nonce + 1_000_003) >>> 0;
    n.textContent = hex8(this.nonce);
    const h = this.el<HTMLElement>('#cand-hash');
    if (h) {
      let x = Math.imul(this.nonce ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
      x ^= x >>> 13;
      x = Math.imul(x, 0xc2b2ae35) >>> 0;
      const y = Math.imul(x ^ this.nonce, 0x27d4eb2f) >>> 0;
      h.textContent = hex8(x).slice(0, 4) + '…' + hex8(y).slice(4);
      h.parentElement?.parentElement?.classList.add('miss');
    }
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
