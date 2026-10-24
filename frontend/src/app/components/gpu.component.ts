import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { GpuInfo, MinerStatus } from '../models';

/**
 * A GPU rig instead of an ASIC fan: one graphics card for every GPU the mining software reports,
 * each with its own little fan. A card lights up while it hashes and its fan only spins while the
 * rig is connected and hashing, like the fan of an ASIC only spins then.
 */
@Component({
  selector: 'app-gpu',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg [attr.viewBox]="'0 0 100 ' + height()" [attr.class]="'gpu ' + status()" role="img" [attr.aria-label]="label()">
      @for (c of cells(); track c.i) {
        <g [attr.transform]="'translate(' + c.x + ' ' + c.y + ')'" [attr.class]="'card' + (c.on ? ' on' : '')">
          <rect class="body" x="0" y="0" [attr.width]="c.w" [attr.height]="c.h" rx="2.5" />
          <rect class="io" x="2" [attr.y]="c.h - 2.6" [attr.width]="c.w * 0.4" height="1.6" rx="0.6" />
          <g [attr.transform]="'translate(' + c.w / 2 + ' ' + c.h * 0.46 + ')'">
            <g class="fan" [style.animation-delay]="c.delay">
              <circle class="ring" cx="0" cy="0" [attr.r]="c.r" />
              <path class="blades" [attr.d]="blades(c.r)" />
            </g>
          </g>
        </g>
      }
    </svg>
  `,
  styles: [
    `
      :host { display: block; width: var(--fan-size, 64px); aspect-ratio: 1; }
      svg { width: 100%; height: 100%; overflow: visible; }
      .body { fill: none; stroke: #ffffff; stroke-width: 2.4; opacity: 0.8; }
      .io { fill: #ffffff; opacity: 0.5; }
      .ring { fill: none; stroke: #ffffff; stroke-width: 1.6; opacity: 0.5; }
      .blades { fill: #ffffff; opacity: 0.28; }
      .card.on .body { opacity: 1; }
      .card.on .ring { opacity: 0.9; }
      .card.on .blades { opacity: 0.75; }
      .gpu.hashing .card.on .body, .gpu.hashing .card.on .ring { stroke: var(--matrix, #3ce26b); }
      .gpu.hashing .card.on .blades, .gpu.hashing .card.on .io { fill: var(--matrix, #3ce26b); opacity: 1; }
      .gpu.hashing { filter: drop-shadow(0 0 6px rgba(60, 226, 107, 0.35)); }
      .gpu.hashing .card.on .fan { animation: spin 1.1s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }
      .fan { transform-box: fill-box; transform-origin: center; }
      @media (prefers-reduced-motion: reduce) { .gpu.hashing .card.on .fan { animation: none; } }
    `,
  ],
})
export class GpuComponent {
  readonly status = input<MinerStatus>('not-hashing');
  readonly gpu = input<GpuInfo | undefined>(undefined);

  readonly label = computed(() => {
    const g = this.gpu();
    const on = g?.cards.filter((c) => c.mhs > 0).length ?? 0;
    return g ? `${g.cards.length} ${g.cards.length === 1 ? 'GPU' : 'GPUs'}, ${on} mining` : 'GPU miner';
  });

  private readonly layout = computed(() => {
    const n = Math.max(1, Math.min(16, this.gpu()?.cards.length || 1));
    const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
    const rows = Math.ceil(n / cols);
    const gap = 5;
    const w = (100 - gap * (cols - 1)) / cols;
    const h = Math.min(w * 0.72, (100 - gap * (rows - 1)) / rows);
    return { n, cols, rows, gap, w, h, total: rows * h + (rows - 1) * gap };
  });
  readonly height = computed(() => 100);

  readonly cells = computed(() => {
    const l = this.layout();
    const cards = this.gpu()?.cards ?? [];
    const y0 = (100 - l.total) / 2;
    return Array.from({ length: l.n }, (_, i) => ({
      i,
      x: (i % l.cols) * (l.w + l.gap),
      y: y0 + Math.floor(i / l.cols) * (l.h + l.gap),
      w: l.w,
      h: l.h,
      r: Math.min(l.w, l.h) * 0.3,
      on: (cards[i]?.mhs ?? 0) > 0,
      delay: `-${((i * 137) % 1100) / 1000}s`,
    }));
  });

  /** three fan blades as one path */
  blades(r: number): string {
    return [0, 120, 240]
      .map((a) => {
        const t = (a * Math.PI) / 180;
        const x = Math.cos(t) * r * 0.9, y = Math.sin(t) * r * 0.9;
        const x2 = Math.cos(t + 0.9) * r * 0.9, y2 = Math.sin(t + 0.9) * r * 0.9;
        return `M0 0 L${x.toFixed(2)} ${y.toFixed(2)} L${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
      })
      .join(' ');
  }
}
