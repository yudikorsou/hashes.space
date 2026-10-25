import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { BlockShares, BlockSharesService } from '../services/block-shares.service';
import { FleetSocketService } from '../services/fleet-socket.service';

/**
 * Route /hashrelay: what the hashrelay app (on your Umbrel, next to your node) has seen of your miner:
 * the block being hashed now (live) and every block mined while the miner was on hashrelay, each with its
 * accepted shares and total difficulty. A row opens that block's page (every share, with downloads).
 */
@Component({
  selector: 'app-hashrelay-page',
  standalone: true,
  imports: [RouterLink, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <header>
        <h1>hashrelay</h1>
        <p class="sub">
          The real hash of every share your miner submits, saved on your own Umbrel. Open a block to see its shares live or download them as Excel, PDF or CSV.
        </p>
      </header>

      @if (error()) {
        <section class="note">
          <h2>hashrelay is not reachable</h2>
          <p>
            Install the hashrelay app from the community store on the Umbrel your node runs on, and point your miner's pool at its port (23340). This page then fills itself as shares arrive. {{ error() }}
          </p>
        </section>
      } @else {
        @if (data(); as d) {
        <section class="stats">
          <div><b>{{ blocks().length | number }}</b><span>blocks with shares</span></div>
          <div><b>{{ totalShares() | number }}</b><span>accepted shares</span></div>
          <div><b>{{ totalWork() | number: '1.0-0' }}</b><span>total difficulty</span></div>
        </section>

        <div class="tablewrap">
          <table>
            <thead>
              <tr><th>Block</th><th class="num">Shares</th><th class="num">Total difficulty</th><th></th></tr>
            </thead>
            <tbody>
              @for (h of d.heights; track h.height) {
                <tr [class.live]="h.height === d.heights[0].height && live()">
                  <td class="mono">{{ h.height | number: '1.0-0' }}</td>
                  <td class="num">{{ h.count | number }}</td>
                  <td class="num">{{ (h.work ?? 0) | number: '1.0-0' }}</td>
                  <td class="go">
                    @if (h.height === d.heights[0].height && live()) {
                      <a [routerLink]="['/block', 'current']"><i></i> hashing now · live</a>
                    } @else if (h.count > 0) {
                      <a [routerLink]="['/block', h.height]">Open</a>
                    } @else {
                      <span class="muted">no shares</span>
                    }
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="4" class="muted">No shares yet. Point your miner at hashrelay and they appear here.</td></tr>
              }
            </tbody>
          </table>
        </div>
        } @else {
          <p class="muted">Loading…</p>
        }
      }
    </main>
  `,
  styles: [
    `
      :host { display: block; }
      main { max-width: 900px; margin: 0 auto; padding: 24px 24px 56px; display: grid; gap: 18px; }
      h1 { margin: 0; font: 600 26px/1.2 var(--display); }
      h2 { margin: 0 0 8px; font: 600 16px/1.2 var(--display); }
      .sub { margin: 6px 0 0; color: var(--muted); max-width: 70ch; font-size: 14px; }
      .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
      .stats div { border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; background: var(--surface); }
      .stats b { display: block; font: 600 20px/1.2 var(--mono); }
      .stats span { font-size: 11.5px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; }
      .tablewrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 8px; }
      table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
      th { text-align: left; font: 600 11px/1 var(--sans); text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); padding: 10px 12px; border-bottom: 1px solid var(--line); white-space: nowrap; }
      td { padding: 9px 12px; border-bottom: 1px solid var(--line); }
      tr:last-child td { border-bottom: 0; }
      .num { text-align: right; font-family: var(--mono); }
      th.num { text-align: right; }
      .mono { font-family: var(--mono); }
      .go { text-align: right; white-space: nowrap; }
      .go a { color: var(--link); text-decoration: none; font-weight: 600; }
      tr.live .go a { color: var(--matrix); display: inline-flex; align-items: center; gap: 7px; }
      tr.live .go i { width: 7px; height: 7px; border-radius: 50%; background: var(--matrix); animation: pulse 1.4s ease-in-out infinite; }
      @keyframes pulse { 50% { opacity: 0.25; } }
      .muted { color: var(--muted); }
      .note { padding: 24px; border: 1px dashed var(--line-strong); border-radius: 8px; }
      .note p { margin: 0; color: var(--muted); max-width: 62ch; }
      @media (max-width: 800px) { main { padding-inline: 16px; } }
    `,
  ],
})
export class HashrelayPage implements OnInit, OnDestroy {
  private readonly service = inject(BlockSharesService);
  protected readonly socket = inject(FleetSocketService);

  readonly data = signal<BlockShares | null>(null);
  readonly error = signal('');
  readonly live = computed(() => this.data()?.state === 'hashing');
  readonly blocks = computed(() => (this.data()?.heights ?? []).filter((h) => h.count > 0));
  readonly totalShares = computed(() => this.blocks().reduce((a, h) => a + h.count, 0));
  readonly totalWork = computed(() => this.blocks().reduce((a, h) => a + (h.work ?? 0), 0));
  private timer?: ReturnType<typeof setInterval>;

  ngOnInit(): void {
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), 5000);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  private async refresh(): Promise<void> {
    try {
      this.data.set(await this.service.load('current'));
      this.error.set('');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : '');
    }
  }
}
