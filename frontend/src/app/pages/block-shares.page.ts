import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { FleetSocketService } from '../services/fleet-socket.service';
import { BlockShare, BlockShares, BlockSharesService, ShareFormat } from '../services/block-shares.service';

const KEEP = 1000; // rows kept on the page (the downloads hold every share)

/**
 * Route /block/:height: every share your miner submitted on one block, with its real hash.
 * "current" is the block being hashed now: the list grows live, and starts over when a block is found.
 * Any other height is a block that was mined while your miner was on the bitsrelay app.
 * The data comes from bitsrelay (next to your node) through this dashboard's backend.
 */
@Component({
  selector: 'app-block-shares-page',
  standalone: true,
  imports: [RouterLink, DecimalPipe, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <a class="back" routerLink="/">← Back to the blockchain</a>

      @if (data(); as d) {
        <header>
          <div>
            <h1>
              Block {{ d.height | number: '1.0-0' }}
              @if (d.state === 'hashing') {
                <span class="pill live"><i></i> hashing now · live</span>
              } @else if (d.state === 'mined') {
                <span class="pill">mined</span>
              }
            </h1>
            <p class="sub">
              @if (d.state === 'hashing') {
                Every share your miner submits on this block, with its real hash, as it is accepted. When a block is found this page moves to the next one, and the finished block gets its own page with downloads.
              } @else {
                Every share your miner submitted while this block was being hashed.
              }
              @if (d.block) {
                <span class="mono"> Block hash {{ short(d.block.hash) }}</span>
                @if (explorer(); as ex) {
                  · <a [href]="ex + d.block.hash" target="_blank" rel="noopener">open in the explorer</a>
                }
              }
            </p>
          </div>
          @if (d.state === 'mined') {
            <div class="dl" role="group" aria-label="Download the shares of this block">
              <button type="button" (click)="download('xlsx')" [disabled]="busy() || !d.total">Excel</button>
              <button type="button" (click)="download('pdf')" [disabled]="busy() || !d.total">PDF</button>
              <button type="button" (click)="download('csv')" [disabled]="busy() || !d.total">CSV</button>
            </div>
          }
        </header>
        @if (dlError()) {
          <p class="err">{{ dlError() }}</p>
        }

        <section class="stats">
          <div><b>{{ d.total | number }}</b><span>shares</span></div>
          <div><b>{{ d.verified | number }}</b><span>with a real hash</span></div>
          <div class="bad"><b>{{ d.rejected | number }}</b><span>rejected</span></div>
          <div class="bad"><b>{{ d.stale | number }}</b><span>stale</span></div>
          <div><b>{{ d.work | number: '1.0-0' }}</b><span>total difficulty</span></div>
          @if (d.difficulty; as df) {
            <div [title]="'The pool can change the share difficulty mid-block; each share row shows the difficulty it was made at'">
              <b>{{ df.min | number: '1.0-0' }}@if (df.max !== df.min) { – {{ df.max | number: '1.0-0' }} }</b>
              <span>{{ df.max === df.min ? 'share difficulty' : 'share difficulty, changed ' + df.changes + '×' }}</span>
            </div>
          }
          <div><b>{{ d.first ? (d.first | date: 'HH:mm:ss') : '–' }}</b><span>first share</span></div>
          <div><b>{{ d.last ? (d.last | date: 'HH:mm:ss') : '–' }}</b><span>last share</span></div>
        </section>

        <div class="cols">
          <section class="list">
            <h2>Hashes {{ d.state === 'hashing' ? '(newest first)' : '' }}</h2>
            @if (!rows().length) {
              <p class="muted">{{ d.note ?? 'No shares on this block yet.' }}</p>
              @if (d.debug?.length) {
                <details class="dbg">
                  <summary>Details for troubleshooting</summary>
                  <pre>{{ debugText(d) }}</pre>
                </details>
              }
            } @else {
              <div class="tablewrap">
                <table>
                  <thead>
                    <tr><th>Time</th><th>Hash</th><th>Zero bits</th><th>Difficulty</th><th>Worker</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    @for (r of rows(); track r.id) {
                      <tr [class.fresh]="r.id > seenBefore()" [class.notok]="r.status === 'rejected' || r.status === 'stale'">
                        <td class="nowrap">{{ r.t | date: 'HH:mm:ss' }}</td>
                        <td class="hash">
                          @if (r.hash; as h) {
                            <span class="z">{{ zeros(h) }}</span>{{ rest(h) }}
                          } @else {
                            <span class="muted">hash not verified</span>
                          }
                        </td>
                        <td class="num">{{ r.bits ?? '–' }}</td>
                        <td class="num">{{ r.diff | number: '1.0-0' }}</td>
                        <td class="mono muted">{{ r.miner }}</td>
                        <td class="nowrap st" [title]="r.reason || ''">{{ r.status || 'accepted' }}@if (r.reason) { <span class="muted">· {{ r.reason }}</span> }</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              @if (d.total > rows().length) {
                <p class="muted">Showing the newest {{ rows().length | number }} of {{ d.total | number }} shares. The downloads hold all of them.</p>
              }
            }
          </section>

          <aside>
            <h2>Blocks with shares</h2>
            <ul class="blocks">
              @for (h of d.heights; track h.height) {
                <li>
                  <a [routerLink]="['/block', h.height]" [class.on]="h.height === d.height">
                    {{ h.height | number: '1.0-0' }}<span>{{ h.count | number }} shares</span>
                  </a>
                </li>
              } @empty {
                <li class="muted">none yet</li>
              }
            </ul>
          </aside>
        </div>
      } @else if (error()) {
        <section class="note">
          <h1>No shares to show</h1>
          <p>{{ error() }}</p>
        </section>
      } @else {
        <p class="muted">Loading the shares…</p>
      }
    </main>
  `,
  styles: [
    `
      :host { display: block; }
      main { max-width: 1100px; margin: 0 auto; padding: 24px 20px 40px; display: grid; gap: 18px; }
      .back { color: var(--muted); text-decoration: none; font-size: 13.5px; width: fit-content; }
      .back:hover { color: var(--link); }
      header { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
      h1 { margin: 0; font: 600 26px/1.2 var(--display); display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
      h2 { margin: 0 0 10px; font: 600 14px/1.2 var(--display); text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
      .sub { margin: 6px 0 0; color: var(--muted); max-width: 70ch; font-size: 14px; }
      .sub a { color: var(--link); }
      .pill { font: 600 11px/1 var(--sans); text-transform: uppercase; letter-spacing: 0.07em; padding: 6px 10px; border-radius: 999px; border: 1px solid var(--line-strong); color: var(--muted); }
      .pill.live { color: var(--matrix); border-color: var(--matrix); display: inline-flex; align-items: center; gap: 7px; }
      .pill i { width: 7px; height: 7px; border-radius: 50%; background: var(--matrix); animation: pulse 1.4s ease-in-out infinite; }
      @keyframes pulse { 50% { opacity: 0.25; } }
      .dl { display: flex; gap: 8px; }
      .dl button { font: 600 13px/1 var(--sans); padding: 10px 16px; border-radius: 6px; border: 1px solid var(--line-strong); background: transparent; color: var(--text); cursor: pointer; }
      .dl button:hover:not(:disabled) { border-color: var(--link); color: var(--link); }
      .dl button:disabled { opacity: 0.45; cursor: default; }
      .err { margin: 0; color: var(--bad); font-size: 13.5px; }
      .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; }
      .stats div { border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; background: var(--surface); }
      .stats b { display: block; font: 600 20px/1.2 var(--mono); }
      .stats span { font-size: 11.5px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; }
      .cols { display: grid; grid-template-columns: minmax(0, 1fr) 190px; gap: 20px; align-items: start; }
      .tablewrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 8px; }
      table { width: 100%; border-collapse: collapse; font-size: 13px; }
      th { text-align: left; font: 600 11px/1 var(--sans); text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); padding: 10px 12px; border-bottom: 1px solid var(--line); white-space: nowrap; }
      td { padding: 7px 12px; border-bottom: 1px solid var(--line); }
      tr:last-child td { border-bottom: 0; }
      tr.fresh td { animation: fresh 2.2s ease-out; }
      @keyframes fresh { from { background: color-mix(in srgb, var(--matrix) 22%, transparent); } }
      .hash { font-family: var(--mono); font-size: 12px; word-break: break-all; min-width: 280px; }
      .hash .z { color: var(--matrix); }
      .num { text-align: right; font-family: var(--mono); }
      .nowrap { white-space: nowrap; font-family: var(--mono); }
      .mono { font-family: var(--mono); }
      .muted { color: var(--muted); }
      tr.notok td { color: var(--muted); }
      tr.notok td.st { color: #e5484d; }
      .stats .bad b { color: #e5484d; }
      .blocks { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
      .blocks a { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; padding: 8px 10px; border: 1px solid var(--line); border-radius: 6px; color: var(--text); text-decoration: none; font: 600 13px/1.2 var(--mono); }
      .blocks a span { font: 400 11px/1.2 var(--sans); color: var(--muted); }
      .blocks a:hover, .blocks a.on { border-color: var(--link); }
      .dbg { margin-top: 10px; color: var(--muted); font-size: 12.5px; }
      .dbg pre { overflow-x: auto; font-family: var(--mono); margin: 8px 0 0; }
      .note { padding: 28px; border: 1px dashed var(--line-strong); border-radius: 8px; }
      .note h1 { font-size: 20px; margin-bottom: 8px; }
      .note p { margin: 0; color: var(--muted); max-width: 62ch; }
      @media (max-width: 800px) { .cols { grid-template-columns: 1fr; } main { padding-inline: 16px; } }
    `,
  ],
})
export class BlockSharesPage implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly svc = inject(BlockSharesService);
  private readonly socket = inject(FleetSocketService);

  readonly data = signal<BlockShares | null>(null);
  readonly rows = signal<BlockShare[]>([]);
  readonly error = signal('');
  readonly dlError = signal('');
  readonly busy = signal(false);
  /** rows with an id above this arrived in the last refresh (they flash once) */
  readonly seenBefore = signal(Number.MAX_SAFE_INTEGER);

  readonly explorer = computed(() => this.socket.network()?.explorerBlockUrl ?? '');

  private sub?: Subscription;
  private timer?: ReturnType<typeof setTimeout>;
  private target: number | 'current' = 'current';
  private dead = false;
  private height = -1;
  private last = 0;

  ngOnInit(): void {
    this.sub = this.route.paramMap.subscribe((p) => {
      const h = p.get('height') ?? 'current';
      this.target = h === 'current' ? 'current' : Number(h) || 'current';
      this.data.set(null);
      this.rows.set([]);
      this.error.set('');
      this.height = -1;
      this.last = 0;
      clearTimeout(this.timer);
      void this.tick();
    });
  }

  ngOnDestroy(): void {
    this.dead = true;
    this.sub?.unsubscribe();
    clearTimeout(this.timer);
  }

  private async tick(): Promise<void> {
    try {
      const after = this.height === -1 ? 0 : this.last;
      let d = await this.svc.load(this.target, after);
      if (this.dead) return;
      if (d.height !== this.height) {
        // a different block (the candidate moved on, or another page was opened): start the list over with all of its shares
        if (after > 0) d = await this.svc.load(this.target, 0);
        if (this.dead) return;
        this.rows.set([]);
        this.last = 0;
        this.take(d, true);
      } else {
        this.take(d, false);
      }
      this.next(d.state);
    } catch (e) {
      if (this.dead) return;
      this.error.set((e as Error).message);
      this.timer = setTimeout(() => void this.tick(), 5000);
    }
  }

  private take(d: BlockShares, first: boolean): void {
    this.data.set(d);
    this.error.set('');
    this.height = d.height;
    if (d.shares.length) {
      this.seenBefore.set(first ? Number.MAX_SAFE_INTEGER : this.last);
      this.rows.update((old) => [...d.shares, ...old].slice(0, KEEP));
      this.last = Math.max(this.last, ...d.shares.map((s) => s.id));
    }
  }

  private next(state: BlockShares['state']): void {
    // a block being hashed: look again every 2 seconds; a mined block does not change, but a late share can still appear
    this.timer = setTimeout(() => void this.tick(), state === 'hashing' ? 2000 : 15000);
  }

  async download(format: ShareFormat): Promise<void> {
    const d = this.data();
    if (!d) return;
    this.busy.set(true);
    this.dlError.set('');
    try {
      await this.svc.download(d.height, format);
    } catch (e) {
      this.dlError.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  debugText(d: BlockShares): string {
    return (d.debug ?? []).join('\n');
  }
  zeros(h: string): string {
    return /^0*/.exec(h)![0];
  }
  rest(h: string): string {
    return h.slice(this.zeros(h).length);
  }
  short(h: string): string {
    return h.length > 17 ? `${h.slice(0, 8)}…${h.slice(-8)}` : h;
  }
}
