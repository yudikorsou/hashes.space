import { ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, ViewChild, effect, inject, input, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { FleetSocketService } from '../services/fleet-socket.service';

let nextId = 0;
const SPEED = 45; // px per second
const CHAR = 4.9; // width of one character of the 8px monospace text

interface Geometry {
  d: string;
  px: number;
  py: number;
  ex: number;
  ey: number;
}

/**
 * The ethernet cable between the Goldshell's ethernet port and the ethernet logo, drawn over the miner card.
 * Every share hashrelay saw carries the miner's real mining.submit JSON-RPC line: it travels through the
 * cable, from the miner towards the pool. Without hashrelay there is no line, so the cable stays empty
 * (nothing is made up). Drawn only for an ethernet-connected miner on a wide screen.
 */
@Component({
  selector: 'app-cable',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg aria-hidden="true" [hidden]="!geo()">
      @if (geo(); as g) {
        <defs><path [attr.id]="pid" [attr.d]="g.d" /></defs>
        <use [attr.href]="'#' + pid" fill="none" stroke="#5c8ea2" stroke-width="13" stroke-linecap="round" stroke-linejoin="round" />
        <use [attr.href]="'#' + pid" fill="none" stroke="#0d0f19" stroke-width="10.5" stroke-linecap="round" stroke-linejoin="round" />
        <g>
          <rect [attr.x]="g.px - 5" [attr.y]="g.py - 8" width="10" height="11" rx="1.5" fill="#c9d3e0" />
          <rect [attr.x]="g.px - 3.5" [attr.y]="g.py - 8" width="7" height="2.4" fill="#d8b25a" />
          <rect [attr.x]="g.px - 4" [attr.y]="g.py + 2" width="8" height="7" rx="2" fill="#5c8ea2" />
        </g>
        <g>
          <rect [attr.x]="g.ex - 11" [attr.y]="g.ey - 5" width="11" height="10" rx="1.5" fill="#c9d3e0" />
          <rect [attr.x]="g.ex - 11" [attr.y]="g.ey - 3.5" width="2.4" height="7" fill="#d8b25a" />
          <rect [attr.x]="g.ex - 19" [attr.y]="g.ey - 4" width="8" height="8" rx="2" fill="#5c8ea2" />
        </g>
      }
      <g #pk font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="8" font-weight="600" fill="#1bd8f4"></g>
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
  /** only an ethernet-connected miner has this cable */
  readonly show = input(true);
  /** the dashboard's clock tick: the cable is measured again (the layout may have moved) */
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

  /** the port of the miner's picture to the left side of the ethernet logo, in the panel's own coordinates */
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
    const ex = e.left - P.left;
    const ey = e.top - P.top + e.height * 0.8;
    const by = py + 13;
    if (ex - 24 <= px + 6) {
      if (this.geo()) this.geo.set(null);
      return;
    }
    const f = (n: number) => n.toFixed(1);
    const d = `M ${f(px)} ${f(py)} L ${f(px)} ${f(by - 6)} Q ${f(px)} ${f(by)} ${f(px + 6)} ${f(by)} L ${f(ex - 24)} ${f(by)} Q ${f(ex - 14)} ${f(by)} ${f(ex - 14)} ${f(by - 10)} L ${f(ex - 14)} ${f(ey + 6)} Q ${f(ex - 14)} ${f(ey)} ${f(ex - 8)} ${f(ey)} L ${f(ex)} ${f(ey)}`;
    const cur = this.geo();
    if (!cur || cur.d !== d) this.geo.set({ d, px, py, ex, ey });
  }

  /** send one real submit line through the cable (one at a time per stretch of cable: never over another) */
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
