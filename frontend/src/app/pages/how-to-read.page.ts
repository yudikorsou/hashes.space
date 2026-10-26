import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Route /how-to-read: the three states a miner can be in, as the badge on its card shows them. */
@Component({
  selector: 'app-how-to-read-page',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <a class="back" routerLink="/">← Back to Audit</a>
      <header>
        <h1>How to read your miner</h1>
        <p class="sub">The badge under the miner's name tells you in which of three states it is. This is what each one means and what to do about it.</p>
      </header>

      <ul class="states">
        <li class="hashing">
          <span class="chip live">Connected and hashing now · live</span>
          <h2>Connected and hashing</h2>
          <p>The miner is hashing for the right blockchain and your node accepts its shares. Every accepted share flies into the block being mined, and the pipeline shows the miner's JSON-RPC lines travelling to your node.</p>
          <p class="todo">Nothing to do.</p>
        </li>
        <li class="not-submitting">
          <span class="chip">Hashing, not submitting shares</span>
          <h2>Hashing, not submitting shares</h2>
          <p>The miner is working, but its shares don't reach your node. It may be pointed at the wrong pool, or at a chain your node does not follow.</p>
          <p class="todo">Check the pool address under <a routerLink="/settings">Miner settings</a>.</p>
        </li>
        <li class="not-hashing">
          <span class="chip">Not hashing</span>
          <h2>Not hashing</h2>
          <p>The miner doesn't answer, or it has no pool set up, so there is no hashrate to show.</p>
          <p class="todo">Open <a routerLink="/settings">Miner settings</a> and set a pool, or check that the miner is on and in your network.</p>
        </li>
      </ul>
    </main>
  `,
  styles: [
    `
      :host { display: block; }
      main { max-width: 820px; margin: 0 auto; padding: 24px 24px 64px; display: grid; gap: 22px; }
      .back { color: var(--muted); text-decoration: none; font-size: 13px; width: fit-content; }
      .back:hover { color: var(--text); }
      h1 { margin: 0 0 8px; font: 600 28px/1.2 var(--display); }
      .sub { margin: 0; color: var(--muted); max-width: 62ch; }
      .states { list-style: none; margin: 0; padding: 0; display: grid; gap: 14px; }
      .states li { --state: var(--good); display: grid; gap: 10px; justify-items: start; padding: 20px 22px; border: 1px solid var(--line); border-left: 3px solid var(--state); border-radius: 10px; }
      .states .not-submitting { --state: var(--orange); }
      .states .not-hashing { --state: var(--bad); }
      h2 { margin: 4px 0 0; font: 600 17px/1.2 var(--display); }
      p { margin: 0; color: var(--muted); max-width: 64ch; }
      .todo { color: var(--text); }
      .todo a { color: var(--text); text-underline-offset: 3px; }
      .chip { display: inline-flex; align-items: center; gap: 8px; font: 600 11px/1 var(--sans); text-transform: uppercase; letter-spacing: 0.07em; color: var(--state); padding: 7px 12px; border-radius: 999px; background: color-mix(in srgb, var(--state) 12%, transparent); }
      .chip::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--state); flex: none; }
      .chip.live { background: transparent; box-shadow: inset 0 0 0 1px var(--state); }
      .chip.live::before { animation: live-dot 1.4s ease-in-out infinite; }
      @keyframes live-dot { 50% { opacity: 0.25; } }
      @media (prefers-reduced-motion: reduce) { .chip.live::before { animation: none; } }
      @media (max-width: 800px) { main { padding-inline: 16px; } }
    `,
  ],
})
export class HowToReadPage {}
