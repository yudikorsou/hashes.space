import { ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, ViewChild, effect, inject, input, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { FleetSocketService } from '../services/fleet-socket.service';

let nextId = 0;
const SPEED = 45; // px per second
const CHAR = 4.9; // width of one character of the 8px monospace text

interface Geometry {
  px: number;
  py: number;
  ex: number;
}

/**
 * A straight lane (a thin stripe above and below) between the Goldshell's ethernet port and the ethernet router
 * logo, drawn over the miner card. Every share hashrelay saw carries the miner's real mining.submit JSON-RPC
 * line: it travels along the lane, from the miner into the router. Without hashrelay there is no line, so the lane stays empty
 * (nothing is made up). Drawn only for an ethernet-connected miner on a wide screen.
 */
@Component({
  selector: 'app-cable',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg aria-hidden="true" [hidden]="!geo()">
      @if (geo(); as g) {
        <defs>
          <path [attr.id]="pid" [attr.d]="'M ' + g.px + ' ' + g.py + ' L ' + g.ex + ' ' + g.py" />
          <linearGradient [attr.id]="pid + '-lg'" gradientUnits="userSpaceOnUse" [attr.x1]="g.px" y1="0" [attr.x2]="g.ex" y2="0">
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
        <!-- the lane: a dark band with a thin stripe above and below, straight from the port into the router -->
        <rect [attr.x]="g.px" [attr.y]="g.py - 7" [attr.width]="g.ex - g.px" height="14" fill="#0d0f19" fill-opacity="0.55" />
        <rect [attr.x]="g.px" [attr.y]="g.py - 8.2" [attr.width]="g.ex - g.px" height="1.6" [attr.fill]="'url(#' + pid + '-lg)'" />
        <rect [attr.x]="g.px" [attr.y]="g.py + 6.6" [attr.width]="g.ex - g.px" height="1.6" [attr.fill]="'url(#' + pid + '-lg)'" />
      }
      <g [attr.filter]="'url(#' + pid + '-tg)'" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="8" font-weight="600" fill="#bff6ff" #pk></g>
    </svg>
  `,
  styles: [`
    :host { position: absolute; inset: 0; pointer-events: none; z-index: 2; }
    svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
    svg[hidden] { display: none; }
  `],
})
export class CableComponent implements OnDestroy {
  readonly minerId = input.required<string>();
  /** only an ethernet-connected miner has this lane */
  readonly show = input(true);
  /** the dashboard's clock tick: the lane is measured again (the layout may have moved) */
  readonly now = input(0);

  @ViewChild('pk', { static: true }) pk!: ElementRef<SVGGElement>;
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private socket = inject(FleetSocketService);
  private zone = inject(NgZone);
  readonly pid = `cable-path-${nextId++}`;
  readonly geo = signal<Geometry | null>(null);
  private sub?: Subscription;
  private packets: { el: SVGTextElement; tp: SVGTextPathElement; start: number; width: number }[] = [];
  private raf = 0;
  private len = 0;
  private onResize = () => this.measure();

  constructor() {
    effect(() => {
      this.now();
      this.show();
      queueMicrotask(() => this.measure());
    });
    this.zone.runOutsideAngular(() => {
      this.sub = this.socket.shares$.subscribe((shares) => {
        for (const s of shares) if (s.raw && s.minerId === this.minerId()) this.launch(s.raw);
      });
      window.addEventListener('resize', this.onResize);
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    window.removeEventListener('resize', this.onResize);
    cancelAnimationFrame(this.raf);
  }

  /** the miner's ethernet port and the router's left edge, in the panel's own coordinates */
  private measure(): void {
    const panel = this.host.nativeElement.parentElement;
    const img = panel?.querySelector<HTMLElement>('app-goldshell img');
    const logo = panel?.querySelector<HTMLElement>('.link:not([hidden]) img');
    if (!this.show() || !panel || !img || !logo || window.innerWidth < 640) {
      if (this.geo()) this.geo.set(null);
      return;
    }
    const P = panel.getBoundingClientRect();
    const g = img.getBoundingClientRect();
    const e = logo.getBoundingClientRect();
    if (!g.width || !e.width) return;
    const px = g.left - P.left + g.width * 0.29;
    const py = g.top - P.top + g.height * 0.877;
    // the lane ends just inside the router's left edge; the router sits level with the port, so the line is straight
    const ex = e.left - P.left + e.width * 0.06;
    if (ex - px < 60) {
      if (this.geo()) this.geo.set(null);
      return;
    }
    const cur = this.geo();
    if (!cur || Math.abs(cur.px - px) > 0.5 || Math.abs(cur.py - py) > 0.5 || Math.abs(cur.ex - ex) > 0.5) this.geo.set({ px, py, ex });
  }

  /** send one real submit line along the lane (one at a time: never over another) */
  private launch(raw: string): void {
    if (!this.geo() || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const path = this.host.nativeElement.querySelector<SVGPathElement>('path[id]');
    if (!path) return;
    this.len = path.getTotalLength();
    const now = performance.now();
    const width = raw.length * CHAR;
    const last = this.packets[this.packets.length - 1];
    if (last && ((now - last.start) / 1000) * SPEED < last.width + 24) return; // the previous line is still leaving the miner
    const NS = 'http://www.w3.org/2000/svg';
    const el = document.createElementNS(NS, 'text') as SVGTextElement;
    el.setAttribute('dy', '2.8');
    const tp = document.createElementNS(NS, 'textPath') as SVGTextPathElement;
    tp.setAttribute('href', `#${this.pid}`);
    tp.setAttribute('startOffset', String(-width));
    tp.textContent = raw;
    el.appendChild(tp);
    this.pk.nativeElement.appendChild(el);
    this.packets.push({ el, tp, start: now, width });
    if (!this.raf) this.raf = requestAnimationFrame(() => this.frame());
  }

  private frame(): void {
    this.raf = 0;
    const now = performance.now();
    this.packets = this.packets.filter((p) => {
      const off = ((now - p.start) / 1000) * SPEED - p.width;
      if (off > this.len) {
        p.el.remove();
        return false;
      }
      p.tp.setAttribute('startOffset', off.toFixed(1));
      return true;
    });
    if (this.packets.length) this.raf = requestAnimationFrame(() => this.frame());
  }
}
