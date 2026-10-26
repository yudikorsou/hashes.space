import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { CpuInfo, GpuCard, Miner } from '../models';
import { formatAgo, formatDiff, formatHashrate } from '../lib/format';

/** The miner's figures (hashrate, submitting for, temperature, fan, shares, last share, best diff): part of the Hashrate health section. */
@Component({
  selector: 'app-miner-stats',
  standalone: true,
  imports: [DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
        <dl [class.off]="miner().status === 'not-hashing'">
          <div><dt>Hashrate</dt><dd>{{ hashrate() }}</dd></div>
          @if (miner().session) {
            <div><dt>Submitting for</dt><dd>{{ sessionClock() }}</dd></div>
          }
          @if (miner().gpu; as g) {
            <div><dt>Hottest card</dt><dd>{{ miner().temperatureC ? miner().temperatureC + ' °C' : '–' }}</dd></div>
            <div><dt>Power</dt><dd>{{ totalPower(g.cards) }}</dd></div>
          } @else {
            @if (miner().cpu; as c) {
              <div><dt>Mining threads</dt><dd>{{ c.miningThreads }} <small>of {{ c.threads }}</small></dd></div>
              <div><dt>Per thread</dt><dd>{{ perThread(c) }}</dd></div>
            } @else {
              <div><dt>Chip temp</dt><dd>{{ miner().temperatureC ? miner().temperatureC + ' °C' : '–' }}</dd></div>
              <div><dt>Fan</dt><dd>{{ miner().fanRpm ? (miner().fanRpm | number) + ' rpm' : '–' }}</dd></div>
            }
          }
          <div><dt>Shares to your node</dt><dd>{{ miner().sharesAccepted | number }} <small>/ {{ miner().sharesRejected }} rej</small></dd></div>
          <div><dt>Last share</dt><dd>{{ lastShare() }}</dd></div>
          <div><dt>Best diff</dt><dd>{{ bestDiff() }}</dd></div>
        </dl>
  `,
  styles: [
    `
      :host { display: block; }
      dl { margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(104px, 1fr)); gap: 18px 0; }
      /* plain figures separated by thin dividers, no boxes */
      dl > div { padding: 0 18px; border-left: 1px solid var(--line); min-width: 0; }
      dl > div:first-child { border-left: 0; padding-left: 0; }
      dt { font: 500 10.5px/1 var(--sans); color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 5px; }
      dd { margin: 0; font: 500 15px/1.2 var(--mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
      dd small { color: var(--muted); font-size: 11.5px; }
      dl.off dd { color: var(--muted); }
    `,
  ],
})
export class MinerStatsComponent {
  readonly miner = input.required<Miner>();
  readonly now = input(Date.now());
  /** a miner that can't hash here (wrong blockchain network, offline, …) does no useful work: show 0 */
  readonly effectiveThs = computed(() => (this.miner().status === 'not-hashing' ? 0 : this.miner().hashrateThs));
  readonly hashrate = computed(() => formatHashrate(this.effectiveThs()));
  // CPU miners (RandomX) count difficulty in hashes; ASICs in Bitcoin units of 2^32 hashes
  readonly bestDiff = computed(() => (this.miner().bestShareDiff ? formatDiff(this.miner().bestShareDiff * (this.miner().cpu ? 2 ** 32 : 1)) : '–'));
  /** how long the miner has been submitting shares: 12m 03s, 1h 02m 03s */
  readonly sessionClock = computed(() => {
    const since = this.miner().session?.since;
    if (!since) return '';
    const t = Math.max(0, Math.floor((this.now() - since) / 1000));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const sec = String(t % 60).padStart(2, '0');
    return h ? `${h}h ${String(m).padStart(2, '0')}m ${sec}s` : `${m}m ${sec}s`;
  });
  readonly lastShare = computed(() => formatAgo(this.miner().lastShareAt, this.now()));

  /** the rig's power draw: the sum of its cards */
  totalPower(cards: GpuCard[]): string {
    const w = cards.reduce((a, c) => a + (c.powerW ?? 0), 0);
    return w ? `${Math.round(w)} W` : '–';
  }

  /** average hashrate of one mining thread */
  perThread(c: CpuInfo): string {
    const t = c.threadHashrates?.length ? c.threadHashrates : null;
    const hs = t ? t.reduce((a, b) => a + b, 0) / t.length : c.miningThreads ? (this.effectiveThs() * 1e12) / c.miningThreads : 0;
    return hs ? formatHashrate(hs / 1e12) : '–';
  }
}

/** The pool the miner mines on and its Miner settings link: the foot of the Hashrate health section. */
@Component({
  selector: 'app-miner-foot',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <footer>
      <span [title]="miner().poolUrl ?? ''">{{ poolHost() }}</span>
      <span class="actions"><a [routerLink]="['/settings']">Miner settings</a></span>
    </footer>
  `,
  styles: [
    `
      :host { display: block; }
      footer { display: flex; justify-content: space-between; gap: 10px; padding-top: 12px; border-top: 1px solid var(--line); font: 400 12px/1.2 var(--mono); color: var(--muted); }
      footer span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      footer a { color: var(--text); text-decoration: none; white-space: nowrap; font-family: var(--sans); font-size: 13px; }
      footer a:hover { text-decoration: underline; }
      footer a:focus-visible { outline: 2px solid var(--link); outline-offset: 3px; }
      footer .actions { display: inline-flex; align-items: center; gap: 18px; overflow: visible; white-space: nowrap; flex: none; }
    `,
  ],
})
export class MinerFootComponent {
  readonly miner = input.required<Miner>();
  readonly poolHost = computed(() => {
    const url = this.miner().poolUrl;
    return url ? url.replace(/^stratum\+(tcp|ssl|tls):\/\//, '') : 'no pool set up';
  });
}
