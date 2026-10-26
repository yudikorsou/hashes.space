import { ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, ViewChild, computed, effect, inject, input, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { FleetSocketService } from '../services/fleet-socket.service';

let nextId = 0;
const SPEED = 45; // px per second
const CHAR = 4.9; // width of one character of the 8px monospace text
const DW = 52; // the hashrelay logo (no box around it)
const DH = 39;
const TW = 33; // the DATUM logo, next to it with a + between them
const TH = 38;
const LOGO_GAP = 30;
const LOGO_FOR_MS = 120_000; // hashrelay's logo shows while its lines keep coming

interface Lane {
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  len: number;
  ang: number;
}

interface Geometry {
  /** miner port to router: always straight and level */
  a: Lane;
  /** router to hashrelay's pool, when hashrelay is relaying */
  b: Lane | null;
  /** DATUM Gateway straight up into the candidate block: the lane the hashes fly in */
  c: Lane | null;
  /** the logos (hashrelay, +, DATUM Gateway) and their captions */
  datum: { x: number; y: number; cx: number; cy: number; labelY: number; tx: number; ty: number; plusX: number } | null;
}

interface Packet {
  els: SVGTextElement[];
  tps: SVGTextPathElement[];
  starts: number[];
  start: number;
  width: number;
  total: number;
  back: boolean;
}

/**
 * Over the miner card: a straight lane (a thin stripe above and below) from the Goldshell's ethernet port into
 * the ethernet router logo, and on to the hashrelay's pool logo. Each share hashrelay saw carries the miner's real
 * mining.submit JSON-RPC line: it travels from the miner through the router into hashrelay's pool, and the pool's
 * answer to it travels back the same way. Without hashrelay there are no lines, so the lanes stay empty (nothing
 * is made up). Drawn only for an ethernet-connected miner on a wide screen.
 */
@Component({
  selector: 'app-cable',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg aria-hidden="true" [hidden]="!geo()">
      @if (geo(); as g) {
        <defs>
          <path [attr.id]="pid + '-a'" [attr.d]="'M ' + g.a.sx + ' ' + g.a.sy + ' L ' + g.a.ex + ' ' + g.a.ey" />
          @if (g.b; as b) {
            <path [attr.id]="pid + '-b'" [attr.d]="'M ' + b.sx + ' ' + b.sy + ' L ' + b.ex + ' ' + b.ey" />
          }
          <linearGradient [attr.id]="pid + '-lg'" gradientUnits="objectBoundingBox" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="#1bd8f4" stop-opacity="0" />
            <stop offset=".12" stop-color="#1bd8f4" stop-opacity=".75" />
            <stop offset=".88" stop-color="#1bd8f4" stop-opacity=".75" />
            <stop offset="1" stop-color="#1bd8f4" stop-opacity="0" />
          </linearGradient>
          <filter [attr.id]="pid + '-tg'" x="-5%" y="-300%" width="110%" height="700%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="1.4" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <!-- the lanes: a dark band with a thin stripe above and below -->
        <g [attr.transform]="'translate(' + g.a.sx + ' ' + g.a.sy + ') rotate(' + g.a.ang + ')'">
          <rect x="0" y="-7" [attr.width]="g.a.len" height="14" fill="#0d0f19" fill-opacity="0.55" />
          <rect x="0" y="-8.2" [attr.width]="g.a.len" height="1.6" [attr.fill]="'url(#' + pid + '-lg)'" />
          <rect x="0" y="6.6" [attr.width]="g.a.len" height="1.6" [attr.fill]="'url(#' + pid + '-lg)'" />
        </g>
        @if (g.b; as b) {
          <g [attr.transform]="'translate(' + b.sx + ' ' + b.sy + ') rotate(' + b.ang + ')'">
            <rect x="0" y="-7" [attr.width]="b.len" height="14" fill="#0d0f19" fill-opacity="0.55" />
            <rect x="0" y="-8.2" [attr.width]="b.len" height="1.6" [attr.fill]="'url(#' + pid + '-lg)'" />
            <rect x="0" y="6.6" [attr.width]="b.len" height="1.6" [attr.fill]="'url(#' + pid + '-lg)'" />
          </g>
        }
        @if (g.c; as c) {
          <!-- the hashes fly straight from DATUM Gateway into the candidate block, between two stripes (the canvas draws them) -->
          <g [attr.transform]="'translate(' + c.sx + ' ' + c.sy + ') rotate(' + c.ang + ')'">
            <rect x="0" y="-7" [attr.width]="c.len" height="14" fill="#0d0f19" fill-opacity="0.45" />
            <rect x="0" y="-8.2" [attr.width]="c.len" height="1.6" [attr.fill]="'url(#' + pid + '-lg)'" />
            <rect x="0" y="6.6" [attr.width]="c.len" height="1.6" [attr.fill]="'url(#' + pid + '-lg)'" />
          </g>
        }
      }
      <g [attr.filter]="'url(#' + pid + '-tg)'" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="8" font-weight="600" #pk></g>
    </svg>
    @if (geo()?.datum; as d) {
      <img class="datum" src="/hashrelay.svg" alt="hashrelay" draggable="false" [style.left.px]="d.x" [style.top.px]="d.y" />
      <span class="plus" [style.left.px]="d.plusX" [style.top.px]="d.cy">+</span>
      <img class="datum-logo" data-hash-origin src="/datum-gateway.svg" alt="DATUM Gateway" draggable="false" [style.left.px]="d.tx" [style.top.px]="d.ty" />
      <span class="datum-tag" [style.left.px]="d.cx" [style.top.px]="d.labelY">hashrelay + DATUM Gateway</span>
      @if (port(); as p) {
        <span class="datum-port" [style.left.px]="d.cx" [style.top.px]="d.labelY + 16">Stratum port {{ p }}</span>
      }
    }
  `,
  styles: [`
    :host { position: absolute; inset: 0; pointer-events: none; z-index: 2; }
    svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
    svg[hidden] { display: none; }
    .datum { position: absolute; width: ${DW}px; height: ${DH}px; filter: drop-shadow(0 0 8px rgba(27, 216, 244, 0.28)); }
    .datum-logo { position: absolute; width: ${TW}px; height: ${TH}px; filter: drop-shadow(0 0 8px rgba(80, 120, 255, 0.35)); }
    .plus { position: absolute; transform: translate(-50%, -52%); font: 300 22px/1 var(--display); color: var(--muted); }
    .datum-port { position: absolute; transform: translateX(-50%); font: 500 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 0.04em; color: var(--muted); white-space: nowrap; }
    .datum-tag { position: absolute; transform: translateX(-50%); font: 600 9.5px/1 var(--display); letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); white-space: nowrap; }
  `],
})
export class CableComponent implements OnDestroy {
  readonly minerId = input.required<string>();
  /** the pool address the miner reports (its Stratum port is shown under the hashrelay logo) */
  readonly poolUrl = input<string | undefined>(undefined);
  readonly port = computed(() => /:(\d{2,5})(?:[/?#]|$)/.exec(this.poolUrl() ?? '')?.[1] ?? null);
  /** only an ethernet-connected miner has this lane */
  readonly show = input(true);
  /** the dashboard's clock tick: the lanes are measured again (the layout may have moved) */
  readonly now = input(0);

  @ViewChild('pk', { static: true }) pk!: ElementRef<SVGGElement>;
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private socket = inject(FleetSocketService);
  private zone = inject(NgZone);
  readonly pid = `cable-${nextId++}`;
  readonly geo = signal<Geometry | null>(null);
  private sub?: Subscription;
  private packets: Packet[] = [];
  private raf = 0;
  private lastRaw = 0;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private onResize = () => this.measure();

  constructor() {
    effect(() => {
      this.now();
      this.show();
      queueMicrotask(() => this.measure());
    });
    this.zone.runOutsideAngular(() => {
      this.sub = this.socket.shares$.subscribe((shares) => {
        for (const s of shares) {
          if (!s.raw || s.minerId !== this.minerId()) continue;
          if (!this.lastRaw) queueMicrotask(() => this.measure());
          this.lastRaw = Date.now();
          this.launch(s.raw, s.reply);
        }
      });
      window.addEventListener('resize', this.onResize);
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    window.removeEventListener('resize', this.onResize);
    cancelAnimationFrame(this.raf);
    this.timers.forEach(clearTimeout);
  }

  private lane(sx: number, sy: number, ex: number, ey: number): Lane {
    return { sx, sy, ex, ey, len: Math.hypot(ex - sx, ey - sy), ang: (Math.atan2(ey - sy, ex - sx) * 180) / Math.PI };
  }

  /** the miner's ethernet port, the router and the hashrelay logo, in the panel's own coordinates */
  private measure(): void {
    const panel = this.host.nativeElement.parentElement;
    const img = panel?.querySelector<HTMLElement>('app-goldshell svg');
    const logo = panel?.querySelector<HTMLElement>('.link:not([hidden]) img');
    if (!this.show() || !panel || !img || !logo || window.innerWidth < 640) return this.set(null);
    const P = panel.getBoundingClientRect();
    const g = img.getBoundingClientRect();
    const e = logo.getBoundingClientRect();
    if (!g.width || !e.width) return;
    const px = g.left - P.left + g.width * 0.97; // the lane starts at the miner's right edge, level with its ethernet port (it never covers the miner)
    const py = g.top - P.top + g.height * 0.877;
    // the lane ends just inside the router's left edge; the router sits level with the port, so the line is straight
    const ex = e.left - P.left + e.width * 0.06;
    if (ex - px < 60) return this.set(null);
    const a = this.lane(px, py, ex, py);

    // hashrelay's pool: up and to the right of the router, centred under the spinning fan; only while hashrelay relays
    let b: Lane | null = null;
    let datum: Geometry['datum'] = null;
    let c: Lane | null = null;
    const fan = document.querySelector<HTMLElement>('.fan3d');
    if (fan && Date.now() - this.lastRaw < LOGO_FOR_MS) {
      const f = fan.getBoundingClientRect();
      const sx = e.left - P.left + e.width * 0.955;
      const sy = e.top - P.top + e.height * 0.66;
      const fcx = f.left - P.left + f.width / 2;
      // the two logos with a + between them, the pair centred under the fan: they work together
      const cx = fcx;
      const left = cx - (DW + LOGO_GAP + TW) / 2;
      const cy = sy - 42;
      const dx = left - 6;
      const free = left - sx > 40 && !this.hitsHeader(panel, P, { l: left - 6, r: cx + 110, t: cy - DH / 2 - 6, b: cy + DH / 2 + 44 });
      if (free) {
        b = this.lane(sx, sy, dx, cy);
        // the lane up into the candidate block: the same straight line the hashes fly on (from the DATUM logo's middle to the block)
        const blk = document.getElementById('mining-block');
        if (blk) {
          const r = blk.getBoundingClientRect();
          const fx = left + DW + LOGO_GAP + TW / 2;
          const toX = r.left - P.left + r.width / 2;
          const toY = r.top - P.top + r.height * 0.6;
          const vx = toX - fx;
          const vy = toY - cy;
          const L = Math.hypot(vx, vy);
          const bottom = r.bottom - P.top;
          if (L > 80 && vy < -40 && bottom < cy - 30) {
            const ux = vx / L;
            const uy = vy / L;
            const end = (bottom - cy) / uy;
            c = this.lane(fx + ux * 26, cy + uy * 26, fx + ux * end, cy + uy * end);
          }
        }
        datum = { x: left, y: cy - DH / 2, cx, cy, labelY: cy + DH / 2 + 15, tx: left + DW + LOGO_GAP, ty: cy - TH / 2, plusX: left + DW + LOGO_GAP / 2 };
      }
    }
    this.set({ a, b, c, datum });
  }

  /** the miner's name, address and status badge (top right of the card) stay uncovered */
  private hitsHeader(panel: HTMLElement, P: DOMRect, r: { l: number; r: number; t: number; b: number }): boolean {
    for (const el of Array.from(panel.querySelectorAll<HTMLElement>('.body > header > *'))) {
      const h = el.getBoundingClientRect();
      if (h.left - P.left < r.r && h.right - P.left > r.l && h.top - P.top < r.b && h.bottom - P.top > r.t) return true;
    }
    return false;
  }

  private set(next: Geometry | null): void {
    const cur = this.geo();
    if (!next || !cur) {
      if (cur !== next) this.geo.set(next);
      return;
    }
    const same = (x: Lane | null, y: Lane | null) => (!x && !y) || (!!x && !!y && Math.abs(x.sx - y.sx) < 0.5 && Math.abs(x.sy - y.sy) < 0.5 && Math.abs(x.ex - y.ex) < 0.5 && Math.abs(x.ey - y.ey) < 0.5);
    if (!same(cur.a, next.a) || !same(cur.b, next.b) || !same(cur.c, next.c)) this.geo.set(next);
  }

  /** send one real submit line along the lanes, and its answer back (one line at a time per direction: never over another) */
  private launch(raw: string, reply?: string): void {
    const g = this.geo();
    if (!g || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const now = performance.now();
    const gap = g.b ? g.b.sx - g.a.ex : 0;
    const lens = g.b ? [g.a.len, g.b.len] : [g.a.len];
    const total = lens.reduce((x, y) => x + y, 0) + gap;
    const width = raw.length * CHAR;
    const last = this.packets.filter((p) => !p.back).pop();
    if (last && ((now - last.start) / 1000) * SPEED < last.width + 24) return; // the previous line is still leaving the miner
    this.add(raw, '#bff6ff', -0.8, lens, gap, now, false);
    if (reply && g.b) {
      // the answer starts when the line has reached hashrelay's pool
      const delay = ((total + 0) / SPEED) * 1000 + 250;
      const t = setTimeout(() => {
        this.timers.delete(t);
        const cur = this.geo();
        if (cur?.b && !document.hidden) this.add(reply, /"result"\s*:\s*true/.test(reply) ? '#7ee787' : '#ff8a80', 6.2, [cur.a.len, cur.b.len], cur.b.sx - cur.a.ex, performance.now(), true);
      }, delay);
      this.timers.add(t);
    }
  }

  private add(text: string, fill: string, dy: number, lens: number[], gap: number, start: number, back: boolean): void {
    const NS = 'http://www.w3.org/2000/svg';
    const ids = [`#${this.pid}-a`, `#${this.pid}-b`];
    const p: Packet = { els: [], tps: [], starts: [], start, width: text.length * CHAR, total: lens.reduce((x, y) => x + y, 0) + gap, back };
    let at = 0;
    lens.forEach((len, i) => {
      const el = document.createElementNS(NS, 'text') as SVGTextElement;
      el.setAttribute('dy', String(dy));
      el.setAttribute('fill', fill);
      const tp = document.createElementNS(NS, 'textPath') as SVGTextPathElement;
      tp.setAttribute('href', ids[i]);
      tp.setAttribute('startOffset', String(-1e5));
      tp.textContent = text;
      el.appendChild(tp);
      this.pk.nativeElement.appendChild(el);
      p.els.push(el);
      p.tps.push(tp);
      p.starts.push(at);
      at += len + gap;
    });
    this.packets.push(p);
    if (!this.raf) this.raf = requestAnimationFrame(() => this.frame());
  }

  private frame(): void {
    this.raf = 0;
    const now = performance.now();
    this.packets = this.packets.filter((p) => {
      const u = ((now - p.start) / 1000) * SPEED; // how far the line's head has come
      // the left end of the text on the miner-to-DATUM scale: moving right for a submit, left for the answer
      const left = p.back ? p.total - u : u - p.width;
      if (p.back ? left + p.width < 0 : left > p.total) {
        p.els.forEach((el) => el.remove());
        return false;
      }
      p.tps.forEach((tp, i) => tp.setAttribute('startOffset', (left - p.starts[i]).toFixed(1)));
      return true;
    });
    if (this.packets.length) this.raf = requestAnimationFrame(() => this.frame());
  }
}
