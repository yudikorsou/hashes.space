import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { CpuInfo, Miner, MinerRoute, NetworkInfo, cpuLine } from '../models';
import { FanComponent } from './fan.component';
import { GoldshellComponent } from './goldshell.component';
import { CableComponent } from './cable.component';
import { CpuComponent } from './cpu.component';
import { GpuComponent } from './gpu.component';
import { STATUS_LABEL } from '../lib/status';
import { formatHashrate } from '../lib/format';
import { FleetApiService } from '../services/fleet-api.service';
import { FleetSocketService } from '../services/fleet-socket.service';
import { BlockSharesService } from '../services/block-shares.service';

/**
 * The connected miner, shown in one of its three modes:
 *   hashing (green) · not-submitting (orange) · not-hashing (red, fan stopped,
 *   label links to Miner settings).
 */
@Component({
  selector: 'app-miner-panel',
  standalone: true,
  imports: [FanComponent, GoldshellComponent, CableComponent, CpuComponent, GpuComponent, RouterLink, DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article [class]="'panel ' + miner().status" [class.explained]="!!sideStatus()">
      <!-- the ethernet link: kept in line with the candidate block above (its x position is measured), so it hangs straight under it -->
      <div class="link" [class.pipe]="linkY() !== null" [attr.aria-label]="wifi() ? 'Wi-Fi' : 'Ethernet router'" [hidden]="linkX() === null" [style.left.px]="linkX()" [style.top.px]="linkY()">
        <img [src]="wifi() ? '/connection-wifi.svg' : '/connection-ethernet.svg'" [style.width.px]="wifi() ? 60 : 92" alt="" draggable="false" /><span>{{ wifi() ? 'Wi-Fi' : 'Ethernet router' }}</span>
      </div>
      @if (sideStatus(); as z) {
        <!-- left of the pipe, next to the miner: how a share travels (the name stays on the right) -->
        <div class="how" [style.left.px]="z.x" [style.top.px]="z.y" [style.width.px]="z.w">
          @if (miner().route?.via === 'direct') {
            <b>Not using hashrelay</b>
            <p>Your miner is on {{ miner().route!.pool }}, straight to the pool address, so there is no pipeline to show.</p>
            <p>Put hashrelay (port 3333) first in the miner's pool list to see every share travel.</p>
          } @else {
            <b>How a share travels</b>
            <p>The miner submits each share as a JSON-RPC line; the pool answers true or false.</p>
            <p>The DATUM Gateway sends the hash of every accepted share up the pipe into the candidate block.</p>
          }
        </div>
      }
      @if (isGoldshell() && !wifi()) {
        <app-cable [minerId]="miner().id" [poolUrl]="miner().poolUrl" [viaRelay]="miner().route ? miner().route!.via === 'hashrelay' : undefined" [now]="now()" />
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
        <header [style.margin-left.px]="sideShift()">
          @if (!miner().gpu && !miner().cpu) {
            <a class="relay-btn" routerLink="/hashrelay">Hashrelay <span aria-hidden="true">→</span></a>
          }
          <div class="info">
          <div class="id">
            <h2>{{ miner().name }}</h2>
            @if (miner().gpu; as g) {
              <p><span class="ip">{{ miner().host }}</span> · <b class="cores">{{ g.cards.length }} {{ g.cards.length === 1 ? 'GPU' : 'GPUs' }}</b> · {{ miner().model }} · {{ g.software }}</p>
            } @else {
              @if (miner().cpu; as c) {
                <p><span class="ip">{{ miner().host }}</span> · <b class="cores">{{ coresLine(c) }}</b> · {{ c.brand }}</p>
              } @else {
                <!-- the status badge, small, under the name, with the link to the explanation of the three states -->
                <div class="state">
                  @if (miner().status === 'not-hashing') {
                    <a class="chip small" [routerLink]="['/settings']">{{ label() }}</a>
                  } @else {
                    <span class="chip small" [class.live]="miner().status === 'hashing'">{{ label() }}</span>
                  }
                  <a class="how-link" routerLink="/how-to-read">How to read?</a>
                </div>
                @if (miner().route; as r) {
                  <p class="route">{{ routeText(r) }}</p>
                }
              }
            }
          </div>
            @if (!miner().gpu && !miner().cpu) {
            <dl class="side-stats">
              <div><dt>Average hashrate</dt><dd>{{ averageText() }}</dd></div>
              <div><dt>Shares in this block</dt><dd>{{ candidateShares() | number }}</dd></div>
            </dl>
            }
          @if (miner().gpu || miner().cpu) {
            @if (miner().status === 'not-hashing') {
              <a class="chip" [routerLink]="['/settings']">{{ label() }}</a>
            } @else {
              <span class="chip" [class.live]="miner().status === 'hashing'">{{ label() }}</span>
            }
          }
          </div>
        </header>
        <!-- the sentence about the hashing state is left out for now; the other states still explain themselves -->
        @if (miner().status !== 'hashing') {
          <p class="reason">{{ miner().statusReason }}
            @if ((miner().locateUntil ?? 0) > now()) { <span class="locate">· LED blinking</span> }
          </p>
        } @else if ((miner().locateUntil ?? 0) > now()) {
          <p class="reason"><span class="locate">LED blinking</span></p>
        }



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
      header { display: flex; flex-direction: row; align-items: center; text-align: center; gap: 36px; }
      .info { display: flex; flex-direction: column; align-items: center; gap: 12px; }
      .body > header { justify-self: end; align-self: start; margin-right: 28px; }
      .how { position: absolute; z-index: 3; display: grid; gap: 5px; animation: how-in 0.4s ease-out; }
      @keyframes how-in { from { opacity: 0; } }
      .how b { font: 600 9.5px/1 var(--sans); text-transform: uppercase; letter-spacing: 0.08em; color: var(--text); }
      .how p { margin: 0; color: var(--muted); font-size: 10.5px; line-height: 1.3; }
      /* room above the pipe for the explanation */
      .panel.explained { padding-top: 48px; }
      .side-stats { margin: 4px 0 0; display: grid; grid-auto-flow: column; grid-auto-columns: max-content; justify-content: center; align-items: stretch; }
      .side-stats > div { display: grid; gap: 6px; justify-items: center; }
      .side-stats > div + div { margin-left: 28px; border-left: 1px solid var(--border, rgba(255, 255, 255, 0.12)); padding-left: 28px; }
      .side-stats dt { font: 500 10.5px/1 var(--sans); color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; white-space: nowrap; }
      .side-stats dd { margin: 0; font: 500 22px/1.1 var(--mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
      .relay-btn { flex: none; display: inline-flex; align-items: center; gap: 12px; padding: 14px 26px; border-radius: 999px; border: 1.5px solid rgba(160, 166, 205, 0.35); color: var(--text); font: 600 16px/1 var(--sans); text-decoration: none; white-space: nowrap; background: transparent; transition: border-color 0.15s, background 0.15s; }
      .relay-btn span { color: var(--muted); font-size: 18px; }
      .relay-btn:hover { border-color: rgba(190, 196, 235, 0.65); background: rgba(160, 166, 205, 0.08); }
      /* the status badge sits on top, the miner's name under it */
      header .chip { order: -1; }
      h2 { margin: 0 0 4px; font: 600 24px/1.1 var(--display); letter-spacing: 0.02em; color: var(--muted); }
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
      .state { display: flex; align-items: center; justify-content: center; gap: 14px; flex-wrap: wrap; }
      .how-link { color: var(--muted); font: 500 12px/1 var(--sans); text-decoration: underline; text-underline-offset: 3px; white-space: nowrap; }
      .how-link:hover { color: var(--text); }
      .route { margin: 0; color: var(--muted); font-size: 11.5px; }
      .chip.small { font-size: 10px; padding: 6px 10px; gap: 6px; letter-spacing: 0.06em; }
      .chip.small::before { width: 6px; height: 6px; }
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
export class MinerPanelComponent implements AfterViewInit, OnDestroy {
  readonly miner = input.required<Miner>();
  /** bumps every second from the parent so "x s ago" stays fresh */
  readonly now = input(Date.now());
  /** the blockchain stream the page shows */
  readonly network = input<NetworkInfo | null>(null);
  /** x of the candidate block's centre, relative to the card (null when there is no candidate block on this page) */
  readonly linkX = signal<number | null>(null);
  /** a Goldshell on ethernet: the router sits on the pipe, level with the miner's port (y relative to the card); otherwise null */
  readonly linkY = signal<number | null>(null);
  /** room left of the pipe's vertical part, next to the miner (x and width relative to the card), or null when there is none */
  /** pushes the name block right of the hashrelay + DATUM caption, so it is centred in what is left of the card */
  private warm = 0;
  readonly sideShift = signal(0);
  readonly zone = signal<{ x: number; y: number; w: number } | null>(null);
  /** the status and its sentence go on the left of the card (a Goldshell on ethernet with room for it) */
  readonly sideStatus = computed(() => (this.linkY() !== null ? this.zone() : null));
  /** connected through Wi-Fi (Miner settings → Network, or what the miner reports) instead of an ethernet cable */
  readonly wifi = computed(() => this.miner().connection === 'wifi');
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  private api = inject(FleetApiService);
  private socket = inject(FleetSocketService);
  private blockShares = inject(BlockSharesService);

  /** average hashrate of the last hour (from the miner's history), else what it reports now */
  private readonly avgThs = signal<number | null>(null);
  readonly averageText = computed(() => formatHashrate(this.avgThs() ?? this.effectiveThs()));
  /** shares in the block being hashed: with hashrelay all accepted shares on its round, else the shares since the miner started submitting */
  readonly candidateShares = computed(() => {
    const c = this.socket.chain();
    const next = (c?.blocks[0]?.height ?? c?.tipHeight ?? 0) + 1;
    return this.blockShares.available() ? (this.blockShares.stats().get(next)?.count ?? 0) : (this.miner().session?.shares ?? 0);
  });
  private avgTimer?: ReturnType<typeof setInterval>;

  constructor() {
    // the average comes from the last hour of history, refreshed every half minute
    effect(() => {
      const id = this.miner().id;
      untracked(() => {
        clearInterval(this.avgTimer);
        const load = async () => {
          try {
            const res = await this.api.hashrate(id, '1h');
            const v = res.points.map((pt) => pt[1]).filter((x): x is number => x !== null && x > 0);
            this.avgThs.set(v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
          } catch {
            /* keep the last average */
          }
        };
        void load();
        this.avgTimer = setInterval(load, 30_000);
      });
    });
    // the card is redrawn every second (now), and the strip can scroll or resize: re-measure then
    effect(() => {
      this.now();
      queueMicrotask(() => this.placeLink());
    });
  }

  /** place the pipe's label and the explanation from the first frames on (the strip above may still be laying out), not after the next tick */
  /** where the work comes from, and whether hashrelay is in between */
  routeText(r: MinerRoute): string {
    if (r.source === 'other-pool') return `Not your node: the miner is on ${r.pool}`;
    return r.via === 'hashrelay' ? 'Templates from your own node · via hashrelay' : 'Templates from your own node · direct, not via hashrelay';
  }

  ngAfterViewInit(): void {
    const t0 = performance.now();
    const loop = () => {
      this.placeLink();
      if (performance.now() - t0 < 3000) this.warm = requestAnimationFrame(loop);
    };
    this.warm = requestAnimationFrame(loop);
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.warm);
    clearInterval(this.avgTimer);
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
      // the room next to the miner, left of the node box on the pipe's vertical part (hashrelay + DATUM box starts about 94px left of the pipe)
      const x0 = Math.round(px + 14);
      const w = Math.round(bx - 82 - x0);
      // beside the miner: its right edge + a gap, up to the node box; starting a little above the top of the miner
      const top = Math.max(4, Math.round(g.top - p.top - 56));
      const zone = w >= 170 ? { x: x0, y: top, w } : null;
      const z0 = this.zone();
      if (zone?.x !== z0?.x || zone?.y !== z0?.y || zone?.w !== z0?.w) this.zone.set(zone);
      const tag = panel.querySelector<HTMLElement>('.datum-tag');
      const vis = panel.querySelector<HTMLElement>('.visual');
      let shift = 0;
      if (tag && vis) {
        const col = vis.getBoundingClientRect().right - p.left + 28;
        const tagRight = tag.getBoundingClientRect().right - p.left + 28;
        if (p.width - tagRight >= 340 && tagRight > col) shift = Math.round(tagRight - col);
      }
      if (shift !== this.sideShift()) this.sideShift.set(shift);
      if (this.linkY() !== py) this.linkY.set(py);
      if (mid !== this.linkX()) this.linkX.set(mid);
      return;
    }
    if (this.linkY() !== null) this.linkY.set(null);
    if (this.zone() !== null) this.zone.set(null);
    if (this.sideShift() !== 0) this.sideShift.set(0);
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

  /** "16 cores · 32 threads" */
  coresLine(c: CpuInfo): string {
    return cpuLine(c);
  }
}
