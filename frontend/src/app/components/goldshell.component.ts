import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MinerStatus } from '../models';

/**
 * The Goldshell SC Box II as the miner's picture: a transparent animation of its two fans spinning.
 * It spins while the miner is correctly hashing and submitting shares and stands still otherwise
 * (same rule as the fan icon). The two [data-fan-origin] dots sit on the two fans: the share streams
 * leave from there, one fan after the other, on their way into the block.
 */
@Component({
  selector: 'app-goldshell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <img [class.hashing]="status() === 'hashing'" [src]="status() === 'hashing' ? '/goldshell-sc2.webp' : '/goldshell-sc2-still.webp'" alt="Goldshell SC Box II" draggable="false" />
    <i data-fan-origin style="left: 55.6%; top: 24.6%"></i>
    <i data-fan-origin style="left: 55.6%; top: 61.3%"></i>
  `,
  styles: [
    `
      :host { position: relative; display: block; height: var(--gs-height, 200px); aspect-ratio: 360 / 698; }
      img { display: block; width: 100%; height: 100%; object-fit: contain; user-select: none; transition: filter 0.4s; }
      img.hashing { filter: drop-shadow(0 0 8px rgba(255, 255, 255, 0.18)); }
      i { position: absolute; width: 0; height: 0; }
    `,
  ],
})
export class GoldshellComponent {
  readonly status = input.required<MinerStatus>();
}
