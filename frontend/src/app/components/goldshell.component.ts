import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MinerStatus } from '../models';

/**
 * The Goldshell SC Box II as the miner's picture: a white line drawing (front view, like the fan, the
 * router and the other icons on the page) whose two fans spin while the miner is correctly hashing and
 * submitting shares and stand still otherwise (same rule as the fan icon). The ethernet plug sits at the
 * right edge: the raw Stratum lines leave from there. The two [data-fan-origin] dots sit on the two fans.
 */
@Component({
  selector: 'app-goldshell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 360 698" role="img" aria-label="Goldshell SC Box II" [class.hashing]="status() === 'hashing'">
    <rect class="chassis" x="30" y="14" width="300" height="668" rx="28" />
    <g class="fanframe"><circle cx="180" cy="172" r="100" /><circle cx="88" cy="80" r="7" /><circle cx="88" cy="264" r="7" /><circle cx="272" cy="80" r="7" /><circle cx="272" cy="264" r="7" /></g>
    <g transform="translate(180 172) scale(2.4)"><g class="rotor"><circle class="bb" r="36" /><path transform="rotate(0)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9" /><path transform="rotate(72)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9" /><path transform="rotate(144)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9" /><path transform="rotate(216)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9" /><path transform="rotate(288)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9" /><circle r="10.5" class="hub" /><polygon class="cut" points="0,-5.6 5.3,-1.7 3.3,4.5 -3.3,4.5 -5.3,-1.7" /></g></g>
    <g class="fanframe"><circle cx="180" cy="428" r="100" /><circle cx="88" cy="336" r="7" /><circle cx="88" cy="520" r="7" /><circle cx="272" cy="336" r="7" /><circle cx="272" cy="520" r="7" /></g>
    <g transform="translate(180 428) scale(2.4)"><g class="rotor"><circle class="bb" r="36" /><path transform="rotate(0)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9" /><path transform="rotate(72)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9" /><path transform="rotate(144)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9" /><path transform="rotate(216)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9" /><path transform="rotate(288)" d="M -4.5,-8.5 C -10,-17 -9,-27 -1.5,-35.5 Q 12,-34 17.5,-24.5 C 10,-22 6,-16 5,-9" /><circle r="10.5" class="hub" /><polygon class="cut" points="0,-5.6 5.3,-1.7 3.3,4.5 -3.3,4.5 -5.3,-1.7" /></g></g>
    <path class="chassis" d="M 52 566 H 308" />
    <rect x="52" y="594" width="74" height="40" rx="5" /><rect x="58.0" y="604" width="7" height="9" rx="1.5" /><rect x="58.0" y="617" width="7" height="9" rx="1.5" /><rect x="68.5" y="604" width="7" height="9" rx="1.5" /><rect x="68.5" y="617" width="7" height="9" rx="1.5" /><rect x="79.0" y="604" width="7" height="9" rx="1.5" /><rect x="79.0" y="617" width="7" height="9" rx="1.5" /><rect x="89.5" y="604" width="7" height="9" rx="1.5" /><rect x="89.5" y="617" width="7" height="9" rx="1.5" /><rect x="100.0" y="604" width="7" height="9" rx="1.5" /><rect x="100.0" y="617" width="7" height="9" rx="1.5" /><rect x="110.5" y="604" width="7" height="9" rx="1.5" /><rect x="110.5" y="617" width="7" height="9" rx="1.5" />
    <path d="M 154 604 H 244 M 154 618 H 244 M 154 632 H 244" />
    <path class="port" d="M 290 594 H 344 V 630 H 290" />
    <path class="port" d="M 300 603 V 621 M 310 603 V 621 M 320 603 V 621 M 330 603 V 621" stroke-width="2.4" />
  </svg>
    <i data-fan-origin style="left: 50%; top: 24.6%"></i>
    <i data-fan-origin style="left: 50%; top: 61.3%"></i>
  `,
  styles: [
    `
      :host { position: relative; display: block; height: var(--gs-height, 200px); aspect-ratio: 360 / 698; }
      svg { display: block; width: 100%; height: 100%; overflow: visible; user-select: none; transition: filter 0.4s; }
      svg { fill: none; stroke: #ffffff; stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; }
      svg.hashing { filter: drop-shadow(0 0 6px rgba(255, 255, 255, 0.4)); }
      .fanframe circle { stroke-width: 4; }
      .fanframe circle:not(:first-child) { stroke-width: 3; }
      .rotor path { stroke-width: 1.7; }
      .rotor .bb { stroke: none; }
      .hub { fill: #ffffff; stroke: none; }
      .cut { fill: var(--surface, #1d1f31); stroke: none; }
      .rotor { transform-box: fill-box; transform-origin: center; }
      svg.hashing .rotor { animation: gs-spin 0.6s linear infinite; }
      rect:not(.chassis) { stroke-width: 3; }
      .port { stroke-width: 3.4; }
      @keyframes gs-spin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) { svg.hashing .rotor { animation: none; } }
      i { position: absolute; width: 0; height: 0; }
    `,
  ],
})
export class GoldshellComponent {
  readonly status = input.required<MinerStatus>();
}
