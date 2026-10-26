import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { CpuInfo, GpuCard, Miner, NetworkInfo, cpuLine } from '../models';
import { FanComponent } from './fan.component';
import { GoldshellComponent } from './goldshell.component';
import { CableComponent } from './cable.component';
import { CpuComponent } from './cpu.component';
import { GpuComponent } from './gpu.component';
import { formatAgo, formatDiff, formatHashrate } from '../lib/format';
import { STATUS_LABEL } from '../lib/status';

/**
 * The connected miner, shown in one of its three modes:
 *   hashing (green) · not-submitting (orange) · not-hashing (red, fan stopped,
 *   label links to Miner settings).
 */
@Component({
  selector: 'app-miner-panel',
  standalone: true,
  imports: [FanComponent, GoldshellComponent, CableComponent, CpuComponent, GpuComponent, DecimalPipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article [class]="'panel ' + miner().status">
      <!-- the ethernet link: kept in line with the candidate block above (its x position is measured), so it hangs straight under it -->
      <div class="link" [class.pipe]="linkY() !== null" [attr.aria-label]="wifi() ? 'Wi-Fi' : 'Ethernet router'" [hidden]="linkX() === null" [style.left.px]="linkX()" [style.top.px]="linkY()">
        <img [src]="wifi() ? '/connection-wifi.svg' : '/connection-ethernet.svg'" [style.width.px]="wifi() ? 60 : 92" alt="" draggable="false" /><span>{{ wifi() ? 'Wi-Fi' : 'Ethernet router' }}</span>
      </div>
      @if (isGoldshell() && !wifi()) {
        <app-cable [minerId]="miner().id" [poolUrl]="miner().poolUrl" [now]="now()" />
      }
      <div class="visual">
      <!-- data-fan is the launch point for this miner's share streams -->
      @if (miner().gpu) {
        <!-- GPU rig: one graphics card per GPU, lit while it mines -->
        <app-gpu class="big-fan" [attr.data-fan]="miner().id" [status]="miner().status" [gpu]="miner().gpu" />
      } @else if (miner().cpu) {
        <!-- CPU miner (XMRig): a chip with one square per thread, lit while it mines -->
        <app-cpu class="big-fan" [attr.data-fan]="miner().id" [status]="miner().status" [cpu]="miner().cpu" />
      } @else if (isGoldshell()) {
        <!-- Goldshell: its own picture, the share streams leave from its two fans -->
        <app-goldshell class="big-fan gs" [attr.data-fan]="miner().id" [status]="miner().status" />
      } @else {
        <app-fan
          class="big-fan"
          [attr.data-fan]="miner().id"
          [status]="miner().status"
          [hashrateThs]="effectiveThs()"
          [nominalThs]="miner().nominalThs"
        />
      }

      </div>

      <div class="body">
        <header>
          <div class="id">
            <h2>{{ miner().name }}</h2>
            @if (miner().gpu; as g) {
              <p><span class="ip">{{ miner().host }}</span> · <b class="cores">{{ g.cards.length }} {{ g.cards.length === 1 ? 'GPU' : 'GPUs' }}</b> · {{ miner().model }} · {{ g.software }}</p>
            } @else {
              @if (miner().cpu; as c) {
                <p><span class="ip">{{ miner().host }}</span> · <b class="cores">{{ coresLine(c) }}</b> · {{ c.brand }}</p>
              } @else {
                <p><span class="ip">{{ miner().host }}</span> · {{ miner().model }}</p>
              }
            }
          </div>
          @if (miner().status === 'not-hashing') {
            <a class="chip" [routerLink]="['/settings']">{{ label() }}</a>
          } @else {
            <span class="chip" [class.live]="miner().status === 'hashing'">{{ label() }}</span>
          }
        </header>
        <!-- the sentence about the hashing state is left out for now; the other states still explain themselves -->
        @if (miner().status !== 'hashing') {
          <p class="reason">{{ miner().statusReason }}
            @if ((miner().locateUntil ?? 0) > now()) { <span class="locate">· LED blinking</span> }
          </p>
        } @else if ((miner().locateUntil ?? 0) > now()) {
          <p class="reason"><span class="locate">LED blinking</span></p>
        }

        <dl>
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

        @if (miner().gpu; as g) {
          <table class="cards" aria-label="Graphics cards">
            <thead><tr><th>GPU</th><th>MH/s</th><th>Temp</th><th>Memory</th><th>Fan</th><th>Power</th></tr></thead>
            <tbody>
              @for (c of g.cards; track $index) {
                <tr [class.idle]="!c.mhs">
                  <td>{{ $index }} · {{ c.name }}</td>
                  <td>{{ c.mhs.toFixed(2) }}</td>
                  <td>{{ c.temperatureC !== undefined ? c.temperatureC + ' °C' : '–' }}</td>
                  <td>{{ c.memoryTemperatureC !== undefined ? c.memoryTemperatureC + ' °C' : '–' }}</td>
                  <td>{{ c.fanPct !== undefined ? c.fanPct + ' %' : '–' }}</td>
                  <td>{{ c.powerW !== undefined ? c.powerW + ' W' : '–' }}</td>
                </tr>
              }
            </tbody>
          </table>
        }

        <footer>
          <span [title]="miner().poolUrl ?? ''">{{ poolHost() }}</span>
          <span class="actions">
            <button type="button" class="health-btn" [attr.aria-expanded]="healthOpen()" (click)="toggleHealth.emit()">{{ healthOpen() ? 'Hide hashrate health' : 'View hashrate health' }}</button>
            <a [routerLink]="['/settings']">Miner settings</a>
          </span>
        </footer>
      </div>
    </article>
  `,
  styles: [
    `
      :host { display: block; }
      /* the miner (smaller) on the left of the card, the text on the right */
      .visual { grid-column: 1; grid-row: 1; align-self: start; margin-bottom: 14px; display: flex; align-items: center; justify-content: center; }
      /* the body's parts are laid out by the card itself: the name block beside the miner, everything else across the full width below it */
      .body { display: contents; }
      .body > header { grid-column: 2; grid-row: 1; }
      .body > :not(header) { grid-column: 1 / -1; }
      .panel { position: relative; }
      .link { position: absolute; top: 83px; width: 0; height: 78px; pointer-events: none; }
      .link img { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); height: auto; opacity: 0.9; filter: drop-shadow(0 0 8px rgba(255, 255, 255, 0.28)); }
      .link.pipe { height: 0; z-index: 3; }
      .link.pipe img { bottom: auto; top: 0; transform: translate(-50%, -50%); }
      .link.pipe span { top: -56px; }
      .link span { position: absolute; left: 50%; top: 68px; transform: translateX(-50%); font: 600 10.5px/1 var(--display); letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted); white-space: nowrap; }
      .cards { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 12px; font-variant-numeric: tabular-nums; }
      .cards th { text-align: right; font-weight: 500; color: var(--muted, #9aa0a6); padding: 4px 6px; border-bottom: 1px solid var(--line); }
      .cards td { text-align: right; padding: 4px 6px; border-bottom: 1px solid var(--line); }
      .cards th:first-child, .cards td:first-child { text-align: left; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cards tr.idle td { opacity: 0.5; }
      .panel {
        --state: var(--good);
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        gap: 16px 28px;
        align-items: center;
        padding: 0;
      }
      .panel.not-submitting { --state: var(--orange); }
      .panel.not-hashing { --state: var(--bad); }
      .panel.not-hashing dd { color: var(--muted); }
      /* the lowest part of the miner is level with the bottom of the ethernet icon (150px from the top of the card) */
      .big-fan { --fan-size: 130px; }
      .big-fan.gs { --gs-height: 150px; }
      /* name, address and status badge sit on the right of the card, the ethernet icon hangs on the left of them */
      header { display: flex; flex-direction: column; align-items: flex-end; text-align: right; gap: 12px; min-height: 150px; }
      h2 { margin: 0 0 4px; font: 600 24px/1.1 var(--display); letter-spacing: 0.02em; }
      .id p { margin: 0; color: var(--muted); font-size: 13.5px; }
      .ip { font-family: var(--mono); color: var(--text); }
      .cores { color: var(--text); font-weight: 600; }
      .chip {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        font: 600 12px/1 var(--sans);
        text-transform: uppercase;
        letter-spacing: 0.07em;
        color: var(--state);
        padding: 8px 12px;
        border-radius: 999px;
        background: color-mix(in srgb, var(--state) 12%, transparent);
      }
      .chip::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--state); flex: none; }
      .chip.live { background: transparent; box-shadow: inset 0 0 0 1px var(--state); }
      .chip.live::before { animation: live-dot 1.4s ease-in-out infinite; }
      @keyframes live-dot { 50% { opacity: 0.25; } }
      @media (prefers-reduced-motion: reduce) { .chip.live::before { animation: none; } }
      a.chip { text-decoration: underline; text-underline-offset: 3px; }
      a.chip:focus-visible, footer a:focus-visible { outline: 2px solid var(--state); outline-offset: 3px; }
      .reason { margin: 0; color: var(--muted); font-size: 13.5px; }
      .locate { color: var(--warn); font-weight: 600; }
      dl { margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(104px, 1fr)); gap: 18px 0; }
      /* plain figures separated by thin dividers, no boxes */
      dl > div { padding: 0 18px; border-left: 1px solid var(--line); min-width: 0; }
      dl > div:first-child { border-left: 0; padding-left: 0; }
      dt { font: 500 10.5px/1 var(--sans); color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 5px; }
      dd { margin: 0; font: 500 15px/1.2 var(--mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
      dd small { color: var(--muted); font-size: 11.5px; }
      footer { display: flex; justify-content: space-between; gap: 10px; padding-top: 12px; border-top: 1px solid var(--line); font: 400 12px/1.2 var(--mono); color: var(--muted); }
      footer span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      footer a { color: var(--text); text-decoration: none; white-space: nowrap; font-family: var(--sans); font-size: 13px; }
      footer a:hover { text-decoration: underline; }
      footer .actions { display: inline-flex; align-items: center; gap: 18px; overflow: visible; white-space: nowrap; flex: none; }
      .health-btn { font: 400 13px/1 var(--sans); color: var(--text); background: none; border: 0; padding: 0; cursor: pointer; }
      .health-btn:hover { text-decoration: underline; }
      .health-btn:focus-visible { outline: 2px solid var(--link); outline-offset: 3px; border-radius: 3px; }
      @media (max-width: 640px) {
        .panel { grid-template-columns: 1fr; justify-items: center; padding: 0; }
        .visual, .body > * { grid-column: 1 !important; grid-row: auto !important; }
        .link { display: none; }
        .body { width: 100%; }
        .big-fan { --fan-size: 110px; }
        .big-fan.gs { --gs-height: 170px; }
      }
    `,
  ],
})
export class MinerPanelComponent {
  readonly miner = input.required<Miner>();
  /** bumps every second from the parent so "x s ago" stays fresh */
  readonly now = input(Date.now());
  /** the blockchain stream the page shows */
  readonly network = input<NetworkInfo | null>(null);
  /** is the Hashrate health section below the card open? */
  readonly healthOpen = input(false);
  /** x of the candidate block's centre, relative to the card (null when there is no candidate block on this page) */
  readonly linkX = signal<number | null>(null);
  /** a Goldshell on ethernet: the router sits on the pipe, level with the miner's port (y relative to the card); otherwise null */
  readonly linkY = signal<number | null>(null);
  /** connected through Wi-Fi (Miner settings → Network, or what the miner reports) instead of an ethernet cable */
  readonly wifi = computed(() => this.miner().connection === 'wifi');
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly toggleHealth = output<void>();

  constructor() {
    // the card is redrawn every second (now), and the strip can scroll or resize: re-measure then
    effect(() => {
      this.now();
      queueMicrotask(() => this.placeLink());
    });
  }

  private placeLink(): void {
    const block = document.getElementById('mining-block');
    const panel = this.host.nativeElement.querySelector('.panel') as HTMLElement | null;
    if (!block || !panel) return this.linkX.set(null);
    const b = block.getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    const bx = Math.round(b.left + b.width / 2 - p.left);
    const mimg = panel.querySelector<HTMLElement>('app-goldshell svg');
    if (this.isGoldshell() && !this.wifi() && mimg) {
      // on the pipe: halfway between the miner's ethernet port and the elbow under the candidate block
      const g = mimg.getBoundingClientRect();
      const px = g.left - p.left + g.width * 0.97;
      const py = Math.round(g.top - p.top + g.height * 0.877);
      const mid = Math.round((px + bx) / 2);
      if (this.linkY() !== py) this.linkY.set(py);
      if (mid !== this.linkX()) this.linkX.set(mid);
      return;
    }
    if (this.linkY() !== null) this.linkY.set(null);
    const x = bx;
    // never on top of the name, the address or the status badge: hide it when they come this far to the left
    const header = panel.querySelector('header');
    let hit = false;
    header?.querySelectorAll<HTMLElement>('.id > *, .chip, .live').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width && x + 44 > r.left - p.left - 4 && x - 44 < r.right - p.left + 4) hit = true;
    });
    const next = hit ? null : x;
    if (next !== this.linkX()) this.linkX.set(next);
  }

  /** a miner that is hashing and submitting shares: "Connected and hashing now · live" with a blinking dot; the other modes keep their words */
  /** a Goldshell gets its own picture (a transparent animation of its fans) instead of the fan icon */
  readonly isGoldshell = computed(() => /goldshell/i.test(`${this.miner().name} ${this.miner().model}`));
  readonly label = computed(() => (this.miner().status === 'hashing' ? 'Connected and hashing now · live' : STATUS_LABEL[this.miner().status]));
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
  readonly poolHost = computed(() => {
    const url = this.miner().poolUrl;
    return url ? url.replace(/^stratum\+(tcp|ssl|tls):\/\//, '') : 'no pool set up';
  });

  /** the rig's power draw: the sum of its cards */
  totalPower(cards: GpuCard[]): string {
    const w = cards.reduce((a, c) => a + (c.powerW ?? 0), 0);
    return w ? `${Math.round(w)} W` : '–';
  }

  /** "16 cores · 32 threads" */
  coresLine(c: CpuInfo): string {
    return cpuLine(c);
  }

  /** average hashrate of one mining thread */
  perThread(c: CpuInfo): string {
    const t = c.threadHashrates?.length ? c.threadHashrates : null;
    const hs = t ? t.reduce((a, b) => a + b, 0) / t.length : c.miningThreads ? (this.effectiveThs() * 1e12) / c.miningThreads : 0;
    return hs ? formatHashrate(hs / 1e12) : '–';
  }
}
