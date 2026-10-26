import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AuditVerdict, BlockShares, BlockSharesService, PoolAudit } from '../services/block-shares.service';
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
            Install the hashrelay app from the community store on the Umbrel your node runs on, and point your miner's pool at its port (3333). This page then fills itself as shares arrive. {{ error() }}
          </p>
        </section>
      } @else {
        @if (data(); as d) {
        @if (audit(); as a) {
          @if (a.configured) {
            <section class="card">
              <div class="top">
                <div>
                  <h2>Pool credit check</h2>
                  <p>{{ poolHost(a.url) }} · address {{ a.address }} · {{ checkedText(a) }}</p>
                </div>
                <span class="pill" [class]="tone(overall(a))">{{ overallText(a) }}</span>
              </div>
              @if (a.error) {
                <p class="warnline">Last problem: {{ a.error }}</p>
              }
              <div class="tablewrap inner">
                <table>
                  <thead>
                    <tr><th>Period</th><th class="num">Hashrelay saw accepted</th><th class="num">Pool credited</th><th class="num">Pool rejected or stale</th><th class="num">Gap</th><th class="num">Result</th></tr>
                  </thead>
                  <tbody>
                    @for (p of a.periods; track p.label) {
                      <tr>
                        <td>{{ p.label }}</td>
                        @if (p.relay && p.pool) {
                          <td class="num">{{ p.relay.work | number: '1.0-0' }}<small>{{ p.relay.shares | number }} shares</small></td>
                          <td class="num">{{ p.pool.work | number: '1.0-0' }}</td>
                          <td class="num">{{ p.pool.rejectedWork | number: '1.0-0' }}</td>
                          <td class="num" [class]="tone(p.verdict)">{{ signed(p.gapPercent ?? 0) }}</td>
                          <td class="res"><span class="chip" [class]="tone(p.verdict)"><i></i>{{ periodText(p.verdict) }}</span></td>
                        } @else {
                          <td colspan="4" class="muted">Collecting: this needs {{ p.hours ?? 1 }} hour(s) of checks.</td>
                          <td class="res"><span class="chip muted"><i></i>Collecting</span></td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              @if (a.verdict === 'missing') {
                <div class="alert">
                  <b>What this means:</b> hashrelay saw your gateway accept more work than the pool credited, and the pool's own rejected and stale work does not explain the difference. That work was done by your miner, but the pool never counted it. Check the gateway log for pool errors, then ask the pool operator with the table above.
                </div>
              } @else if (a.verdict === 'extra') {
                <div class="alert soft">
                  <b>What this means:</b> the pool credited more work to this address than hashrelay saw. Another miner or gateway may be mining to the same payout address without going through hashrelay.
                </div>
              }
              <div class="two">
                @if (a.window; as w) {
                  <div class="mini">
                    <h3>Your TIDES window share</h3>
                    <div class="big" [class]="tone(w.verdict)">{{ w.percent | number: '1.4-4' }}% <small>pool shows</small></div>
                    <p>Expected from hashrelay: {{ w.expectedPercent | number: '1.4-4' }}% · the window lasts {{ duration(w.seconds) }}</p>
                    <p>Pool window work {{ w.poolWork | number: '1.0-0' }} · hashrelay saw {{ w.relayWork | number: '1.0-0' }}</p>
                    <span class="chip" [class]="tone(w.verdict)"><i></i>{{ windowText(w.verdict) }}</span>
                  </div>
                }
                @if (a.hashrate; as h) {
                  <div class="mini">
                    <h3>Hashrate (last 30 minutes)</h3>
                    <div class="big" [class]="h.verdict === 'differs' ? 'warn' : tone(h.verdict)">{{ h.poolGhs | number: '1.0-0' }} <small>GH/s pool shows</small></div>
                    <p>Hashrelay measured {{ h.relayGhs | number: '1.0-0' }} GH/s from your shares</p>
                    <p>Statistical: only a large, lasting difference counts.</p>
                    <span class="chip" [class]="h.verdict === 'differs' ? 'warn' : tone(h.verdict)"><i></i>{{ h.verdict === 'differs' ? 'Differs' : h.verdict === 'ok' ? 'Matches' : 'Idle' }}</span>
                  </div>
                }
              </div>
              <div class="paysec">
                <div class="top">
                  <h3>Payout check</h3>
                  <span class="chip" [class]="tone(a.payoutVerdict)"><i></i>{{ payoutText(a.payoutVerdict) }}</span>
                </div>
                @if (a.payouts.length) {
                  <div class="tablewrap inner">
                    <table>
                      <thead>
                        <tr><th>Block</th><th class="num">Your window share</th><th class="num">Expected</th><th class="num">Paid in the coinbase</th><th class="num">Result</th></tr>
                      </thead>
                      <tbody>
                        @for (b of a.payouts; track b.hash) {
                          <tr>
                            <td class="mono">{{ b.height | number: '1.0-0' }}</td>
                            <td class="num">{{ b.windowPercent | number: '1.4-4' }}%</td>
                            <td class="num">{{ btc(b.expected) }}</td>
                            <td class="num">{{ btc(b.paid) }}</td>
                            <td class="res"><span class="chip" [class]="tone(b.verdict)"><i></i>{{ payoutRowText(b.verdict) }}</span></td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                } @else {
                  <p class="muted small">No block found by the pool yet since the first check. When it finds one, hashrelay reads the coinbase and compares what was paid to your address with your window share just before the block.</p>
                }
              </div>
              <p class="legend">
                Gap = work hashrelay saw accepted − work the pool credited − work the pool rejected or called stale. A gap up to 1% plus the shares in flight at the edges of a period is normal. A payout may differ by 15% from the window share because the window keeps moving.
              </p>
            </section>
          } @else {
            <section class="note">
              <h2>Check what the pool credits you</h2>
              <p>Open the hashrelay app on your Umbrel and enter the payout address of your DATUM Gateway under "Pool credit check". This page then compares what the pool credited with every share hashrelay logged.</p>
            </section>
          }
        }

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
      section.card { border: 1px solid var(--line); border-radius: 8px; background: var(--surface); padding: 16px 18px; display: grid; gap: 14px; }
      .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; flex-wrap: wrap; }
      .top p { margin: 4px 0 0; color: var(--muted); font-size: 12.5px; }
      .pill { display: inline-flex; align-items: center; border-radius: 999px; padding: 7px 14px; font: 600 13.5px/1 var(--sans); border: 1px solid; }
      .pill.good { color: var(--good); border-color: var(--good); background: rgba(60, 207, 110, 0.1); }
      .pill.bad { color: var(--bad); border-color: var(--bad); background: rgba(255, 77, 77, 0.1); }
      .pill.warn { color: var(--warn); border-color: var(--warn); background: rgba(242, 181, 60, 0.1); }
      .pill.muted { color: var(--muted); border-color: var(--line-strong); }
      .tablewrap.inner { background: var(--bg); }
      td.num small { display: block; color: var(--muted); font: 11px var(--sans); }
      .res { text-align: right; white-space: nowrap; }
      .chip { display: inline-flex; align-items: center; gap: 6px; font: 600 12px/1 var(--sans); }
      .chip i { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
      .good { color: var(--good); } .bad { color: var(--bad); } .warn { color: var(--warn); }
      .two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
      .mini { border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; background: var(--bg); display: grid; gap: 6px; align-content: start; }
      .mini h3, .paysec h3 { margin: 0; font: 600 11px/1 var(--sans); text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
      .mini .big { font: 600 18px/1.2 var(--mono); }
      .mini .big small { font: 12px var(--sans); color: var(--muted); }
      .mini p { margin: 0; color: var(--muted); font-size: 12px; }
      .paysec { display: grid; gap: 10px; }
      .small { font-size: 12.5px; margin: 0; }
      .legend { margin: 0; color: var(--muted); font-size: 12px; }
      .alert { border: 1px solid var(--bad); border-radius: 8px; padding: 12px 14px; background: rgba(255, 77, 77, 0.08); font-size: 13px; }
      .alert.soft { border-color: var(--warn); background: rgba(242, 181, 60, 0.08); }
      .warnline { margin: 0; color: var(--warn); font-size: 12.5px; }
      @media (max-width: 640px) { .two { grid-template-columns: 1fr; } }
      @media (max-width: 800px) { main { padding-inline: 16px; } }
    `,
  ],
})
export class HashrelayPage implements OnInit, OnDestroy {
  private readonly service = inject(BlockSharesService);
  protected readonly socket = inject(FleetSocketService);

  readonly data = signal<BlockShares | null>(null);
  readonly error = signal('');
  readonly audit = signal<PoolAudit | null>(null);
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

  protected tone(v: AuditVerdict): string {
    return v === 'ok' ? 'good' : v === 'missing' || v === 'short' ? 'bad' : v === 'extra' || v === 'differs' ? 'warn' : 'muted';
  }
  protected overall(a: PoolAudit): AuditVerdict {
    return a.verdict === 'ok' && (a.payoutVerdict === 'missing' || a.payoutVerdict === 'extra') ? a.payoutVerdict : a.verdict;
  }
  protected overallText(a: PoolAudit): string {
    const v = this.overall(a);
    return v === 'ok' ? '✓ The pool credits what hashrelay saw' : v === 'missing' ? '! The pool credited less than hashrelay saw' : v === 'extra' ? 'The pool credited more than hashrelay saw' : 'Collecting: the first comparison needs about an hour';
  }
  protected periodText(v: AuditVerdict): string {
    return v === 'ok' ? 'Matches' : v === 'missing' ? 'Not credited' : v === 'extra' ? 'More than seen' : v === 'idle' ? 'Idle' : 'Collecting';
  }
  protected windowText(v: AuditVerdict): string {
    return v === 'ok' ? 'Matches' : v === 'missing' ? 'Below what hashrelay saw' : v === 'extra' ? 'Above what hashrelay saw' : 'Warming up: needs a full window';
  }
  protected payoutText(v: AuditVerdict): string {
    return v === 'ok' ? 'Paid as expected' : v === 'missing' ? 'Not paid as expected' : v === 'extra' ? 'Paid more than expected' : 'Waiting for a block';
  }
  protected payoutRowText(v: AuditVerdict): string {
    return v === 'ok' ? 'Paid' : v === 'short' ? 'Paid less' : v === 'missing' ? 'Not in the coinbase' : v === 'extra' ? 'Paid more' : 'Too small to pay';
  }
  protected signed(n: number): string {
    return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}%`;
  }
  protected btc(n: number): string {
    return n > 0 ? `${n.toFixed(8)} BTC` : '0';
  }
  protected duration(sec: number): string {
    const m = Math.round(sec / 60);
    return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
  }
  protected checkedText(a: PoolAudit): string {
    if (!a.lastSnapshot) return 'no check yet';
    const m = Math.max(0, Math.round((Date.now() - a.lastSnapshot) / 60_000));
    return `last check ${m <= 0 ? 'just now' : `${m} min ago`} · ${a.snapshots} checks · every ${Math.round(a.every / 60)} minutes`;
  }
  protected poolHost(url: string): string {
    try { return new URL(url).host; } catch { return url; }
  }

  private async refresh(): Promise<void> {
    try {
      this.data.set(await this.service.load('current'));
      this.error.set('');
      this.audit.set(await this.service.loadPoolAudit().catch(() => null));
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : '');
    }
  }
}
