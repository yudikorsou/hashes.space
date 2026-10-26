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
const R = 28; // radius of the tube's elbow
const BOX_PAD = 9; // the node box around the logos

interface Lane {
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  len: number;
  ang: number;
}

/** the pipe: one continuous tube from the miner's port, under the router, round an elbow and up into the candidate block */
interface Pipe {
  /** the whole tube */
  d: string;
  /** the part for the miner's lines up to the router box, and the part from the router box on to the node box */
  aD: string;
  bD: string;
  lenA: number;
  lenB: number;
  /** the distance hidden behind the router box (the packets jump over it) */
  gap: number;
  router: { x: number; y: number; w: number; h: number };
  node: { x: number; y: number; w: number; h: number };
  /** the logos (hashrelay, +, DATUM Gateway) and their captions, inside the node box */
  hx: number;
  hy: number;
  tx: number;
  ty: number;
  plusX: number;
  cy: number;
  capX: number;
  /** where the share hashes leave: the top of the node box, on the tube that runs up into the block */
  originX: number;
  originY: number;
}

interface Geometry {
  /** miner port to router: always straight and level (the tube while hashrelay is not relaying) */
  a: Lane;
  pipe: Pipe | null;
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
 * Over the miner card: a glass pipe (a thin stripe above and below) from the Goldshell's ethernet port through the
 * ethernet router, round an elbow and up through the hashrelay + DATUM Gateway box into the candidate block. Each share
 * hashrelay saw carries the miner's real mining.submit JSON-RPC line: it travels along the pipe from the miner through
 * the router up to the hashrelay + DATUM box, and the pool's answer travels back the same way. The share hashes
 * continue up the same pipe into the block (the canvas draws them from the box's top). Without hashrelay there are no
 * lines, so the pipe stays a plain stripe lane (nothing is made up). Drawn only for an ethernet-connected miner on a
 * wide screen.
 */
@Component({
  selector: 'app-cable',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg aria-hidden="true" [hidden]="!geo()">
      @if (geo(); as g) {
        <defs>
          @if (g.pipe; as p) {
            <path [attr.id]="pid + '-a'" [attr.d]="p.aD" />
            <path [attr.id]="pid + '-b'" [attr.d]="p.bD" />
          } @else {
            <path [attr.id]="pid + '-a'" [attr.d]="'M ' + g.a.sx + ' ' + g.a.sy + ' L ' + g.a.ex + ' ' + g.a.ey" />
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
        @if (g.pipe; as p) {
          <!-- the pipe: a thin cyan edge on both sides of a dark glass tube -->
          <path [attr.d]="p.d" fill="none" stroke="#1bd8f4" stroke-opacity="0.6" stroke-width="27" />
          <path [attr.d]="p.d" fill="none" stroke="#0d0f19" stroke-opacity="0.6" stroke-width="24" />
        } @else {
          <g [attr.transform]="'translate(' + g.a.sx + ' ' + g.a.sy + ') rotate(' + g.a.ang + ')'">
            <rect x="0" y="-7" [attr.width]="g.a.len" height="14" fill="#0d0f19" fill-opacity="0.55" />
            <rect x="0" y="-8.2" [attr.width]="g.a.len" height="1.6" [attr.fill]="'url(#' + pid + '-lg)'" />
            <rect x="0" y="6.6" [attr.width]="g.a.len" height="1.6" [attr.fill]="'url(#' + pid + '-lg)'" />
          </g>
        }
      }
      <g [attr.filter]="'url(#' + pid + '-tg)'" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="8" font-weight="600" #pk></g>
    </svg>
    @if (geo()?.pipe; as p) {
      <!-- boxes round the router and the logos: the pipe's text passes behind them -->
      <div class="box" [style.left.px]="p.router.x" [style.top.px]="p.router.y" [style.width.px]="p.router.w" [style.height.px]="p.router.h"></div>
      <div class="box" [style.left.px]="p.node.x" [style.top.px]="p.node.y" [style.width.px]="p.node.w" [style.height.px]="p.node.h"></div>
      <!-- the share hashes leave from here: the DATUM Gateway box's top edge, on the pipe that runs up into the candidate block -->
      <i data-hash-origin [style.left.px]="p.originX" [style.top.px]="p.originY"></i>
      <img class="datum" src="/hashrelay.svg" alt="hashrelay" draggable="false" [style.left.px]="p.hx" [style.top.px]="p.hy" />
      <span class="plus" [style.left.px]="p.plusX" [style.top.px]="p.cy">+</span>
      <img class="datum-logo" src="/datum-gateway.svg" alt="DATUM Gateway" draggable="false" [style.left.px]="p.tx" [style.top.px]="p.ty" />
      <span class="datum-tag" [style.left.px]="p.capX" [style.top.px]="p.cy - 14">hashrelay + DATUM Gateway</span>
      @if (port(); as pt) {
        <span class="datum-port" [style.left.px]="p.capX" [style.top.px]="p.cy + 4">Stratum port {{ pt }}</span>
      }
    }
  `,
  styles: [`
    :host { position: absolute; inset: 0; pointer-events: none; z-index: 2; }
    svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
    svg[hidden] { display: none; }
    .datum { position: absolute; width: ${DW}px; height: ${DH}px; filter: drop-shadow(0 0 8px rgba(27, 216, 244, 0.28)); }
    .datum-logo { position: absolute; width: ${TW}px; height: ${TH}px; filter: drop-shadow(0 0 8px rgba(80, 120, 255, 0.35)); }
    i[data-hash-origin] { position: absolute; width: 0; height: 0; }
    .box { position: absolute; box-sizing: border-box; background: #10121c; border: 1.5px solid rgba(27, 216, 244, 0.6); border-radius: 12px; }
    .plus { position: absolute; transform: translate(-50%, -52%); font: 300 22px/1 var(--display); color: var(--muted); }
    .datum-port { position: absolute; font: 500 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 0.04em; color: var(--muted); white-space: nowrap; }
    .datum-tag { position: absolute; font: 600 9.5px/1 var(--display); letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); white-space: nowrap; }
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
    this.inlet(document.querySelector<HTMLElement>('#mining-block')?.closest('.block-wrap')?.querySelector<HTMLElement>('.below') ?? null, false);
    window.removeEventListener('resize', this.onResize);
    cancelAnimationFrame(this.raf);
    this.timers.forEach(clearTimeout);
  }

  private lane(sx: number, sy: number, ex: number, ey: number): Lane {
    return { sx, sy, ex, ey, len: Math.hypot(ex - sx, ey - sy), ang: (Math.atan2(ey - sy, ex - sx) * 180) / Math.PI };
  }

  /** the miner's ethernet port, the router, the hashrelay box and the candidate block, in the panel's own coordinates */
  private measure(): void {
    const panel = this.host.nativeElement.parentElement;
    const img = panel?.querySelector<HTMLElement>('app-goldshell svg');
    const logo = panel?.querySelector<HTMLElement>('.link:not([hidden]) img');
    if (!this.show() || !panel || !img || !logo || window.innerWidth < 640) {
      this.inlet(document.querySelector<HTMLElement>('#mining-block')?.closest('.block-wrap')?.querySelector<HTMLElement>('.below') ?? null, false);
      return this.set(null);
    }
    const P = panel.getBoundingClientRect();
    const g = img.getBoundingClientRect();
    const e = logo.getBoundingClientRect();
    if (!g.width || !e.width) return;
    const px = g.left - P.left + g.width * 0.97; // the pipe starts at the miner's right edge, level with its ethernet port (it never covers the miner)
    const py = g.top - P.top + g.height * 0.877;
    // the lane ends just inside the router's left edge; the router sits level with the port, so the line is straight
    const ex = e.left - P.left + e.width * 0.06;
    if (ex - px < 60) return this.set(null);
    const a = this.lane(px, py, ex, py);

    // while hashrelay relays: the pipe turns up under the candidate block and runs through the hashrelay + DATUM box
    let pipe: Pipe | null = null;
    const blk = document.getElementById('mining-block');
    const below = blk?.closest('.block-wrap')?.querySelector<HTMLElement>('.below') ?? null;
    this.inlet(below, !!blk && Date.now() - this.lastRaw < LOGO_FOR_MS);
    if (blk && Date.now() - this.lastRaw < LOGO_FOR_MS) {
      const r = blk.getBoundingClientRect();
      const bx = r.left - P.left + r.width / 2;
      const bb = (below ? below.getBoundingClientRect().bottom : r.bottom) - P.top; // the pipe ends at the "Candidate block / your shares" box under the cube
      const rl = e.left - P.left - 6;
      const rr = e.right - P.left + 6;
      const cy = (bb + py - R) / 2; // the hashrelay + DATUM box sits midway on the vertical part: pipe above it for the hashes, pipe below it for the JSON
      const boxH = DH + 2 * BOX_PAD;
      const top = cy - boxH / 2;
      const bot = cy + boxH / 2;
      const boxW = DW + LOGO_GAP + TW + 24;
      const dcx = bx + (DW + LOGO_GAP) / 2; // the DATUM logo: the pair is centred on the pipe
      const hx = dcx - TW / 2 - LOGO_GAP - DW;
      const capX = dcx + TW / 2 + 22;
      const room = rl - px > 24 && bx - R - rr > 24 && top > bb + 36 && bot < py - R - 24;
      if (room && !this.hitsHeader(panel, P, { l: hx - 12, r: capX + 190, t: top - 4, b: bot + 4 })) {
        const aEnd = rl + 4;
        const bStart = rr - 4;
        pipe = {
          d: `M ${px} ${py} H ${bx - R} A ${R} ${R} 0 0 0 ${bx} ${py - R} V ${bb}`,
          aD: `M ${px} ${py} H ${aEnd}`,
          bD: `M ${bStart} ${py} H ${bx - R} A ${R} ${R} 0 0 0 ${bx} ${py - R} V ${bot}`,
          lenA: aEnd - px,
          lenB: bx - R - bStart + (Math.PI * R) / 2 + (py - R - bot),
          gap: bStart - aEnd,
          router: { x: rl, y: e.top - P.top - 8, w: rr - rl, h: e.height + 16 },
          node: { x: hx - 12, y: top, w: boxW, h: boxH },
          hx,
          hy: cy - DH / 2,
          tx: dcx - TW / 2,
          ty: cy - TH / 2,
          plusX: hx + DW + LOGO_GAP / 2,
          cy,
          capX,
          originX: bx,
          originY: top - 2,
        };
      }
    }
    if (!pipe) this.inlet(below, false);
    this.set({ a, pipe });
  }

  /** the "Candidate block" label and "your shares" counter become the pipe's inlet: one box the pipe runs up to (the hashes arrive at its bottom edge) */
  private inlet(below: HTMLElement | null, on: boolean): void {
    if (!below) return;
    const st = below.style;
    if (on) {
      st.background = '#10121c';
      st.border = '1.5px solid rgba(27, 216, 244, 0.6)';
      st.borderRadius = '12px';
      st.padding = '6px 14px';
      st.boxSizing = 'border-box';
      st.width = 'fit-content';
      st.marginInline = 'auto';
      below.dataset['pipeInlet'] = '1';
    } else if (below.dataset['pipeInlet']) {
      st.background = st.border = st.borderRadius = st.padding = st.boxSizing = st.width = st.marginInline = '';
      delete below.dataset['pipeInlet'];
    }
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
    const close = (x: number, y: number) => Math.abs(x - y) < 0.5;
    const sameLane = close(cur.a.sx, next.a.sx) && close(cur.a.sy, next.a.sy) && close(cur.a.ex, next.a.ex) && close(cur.a.ey, next.a.ey);
    const samePipe = (!cur.pipe && !next.pipe) || (!!cur.pipe && !!next.pipe && cur.pipe.d === next.pipe.d && cur.pipe.aD === next.pipe.aD && cur.pipe.bD === next.pipe.bD && close(cur.pipe.node.y, next.pipe.node.y) && close(cur.pipe.router.x, next.pipe.router.x) && cur.pipe.capX === next.pipe.capX);
    if (!sameLane || !samePipe) this.geo.set(next);
  }

  /** send one real submit line along the lanes, and its answer back (one line at a time per direction: never over another) */
  private launch(raw: string, reply?: string): void {
    const g = this.geo();
    if (!g || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const now = performance.now();
    const pipe = g.pipe;
    const gap = pipe ? pipe.gap : 0;
    const lens = pipe ? [pipe.lenA, pipe.lenB] : [g.a.len];
    const total = lens.reduce((x, y) => x + y, 0) + gap;
    const last = this.packets.filter((p) => !p.back).pop();
    if (last && ((now - last.start) / 1000) * SPEED < last.width + 24) return; // the previous line is still leaving the miner
    this.add(raw, '#bff6ff', -0.8, lens, gap, now, false);
    if (reply && pipe) {
      // the answer starts when the line has reached the hashrelay + DATUM box
      const delay = (total / SPEED) * 1000 + 250;
      const t = setTimeout(() => {
        this.timers.delete(t);
        const cur = this.geo()?.pipe;
        if (cur && !document.hidden) this.add(reply, /"result"\s*:\s*true/.test(reply) ? '#7ee787' : '#ff8a80', 6.2, [cur.lenA, cur.lenB], cur.gap, performance.now(), true);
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
