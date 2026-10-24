import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FleetApiService } from '../services/fleet-api.service';
import { FleetSocketService } from '../services/fleet-socket.service';
import { FanComponent } from './fan.component';

/**
 * "Log in to 192.168.1.101": shown on the dashboard after Manage, before the
 * miner opens. Every miner has its own username and password, so nobody else
 * on the network can open it and change its pools or settings. There is no
 * default password: a miner without a login shows "Set a login" instead, and
 * only the account's owner (the dashboard's API key) can set the first one.
 */
@Component({
  selector: 'app-miner-login',
  standalone: true,
  imports: [RouterLink, FanComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card" aria-labelledby="login-title">
      <app-fan class="fan" [status]="'not-hashing'" />
      <form (submit)="$event.preventDefault(); submit()" novalidate>
        <div>
          <h2 id="login-title">{{ defaultLogin() ? 'Set a login for' : 'Log in to' }} <span class="ip">{{ host() }}</span></h2>
          <p class="sub">{{ defaultLogin() ? 'This miner has no login yet and there is no default password. Choose a username and password: nobody can open it before that.' : 'Every miner has its own login, so nobody else on your network can open it and change its pool or settings.' }}</p>
        </div>
        <label class="field" for="login-user">Username
          <input id="login-user" type="text" autocomplete="username" spellcheck="false" [value]="username()" (input)="username.set($any($event.target).value); error.set(null)" />
        </label>
        <label class="field" for="login-pass">Password
          <span class="pw">
            <input id="login-pass" [type]="show() ? 'text' : 'password'" autocomplete="current-password" spellcheck="false" [value]="password()"
              (input)="password.set($any($event.target).value); error.set(null)" [attr.aria-invalid]="!!error()" [attr.aria-describedby]="error() ? 'login-err' : 'login-hint'" />
            <button type="button" class="show" (click)="show.set(!show())" [attr.aria-pressed]="show()">{{ show() ? 'Hide' : 'Show' }}</button>
          </span>
        </label>
        @if (defaultLogin()) {
          <label class="field" for="login-pass2">Repeat password
            <input id="login-pass2" [type]="show() ? 'text' : 'password'" autocomplete="new-password" spellcheck="false" [value]="password2()" (input)="password2.set($any($event.target).value); error.set(null)" />
          </label>
        }
        @if (error(); as e) {
          <p class="err" id="login-err" role="alert">{{ e }}</p>
        } @else if (defaultLogin()) {
          <p class="hint" id="login-hint">At least 8 characters, and not a common one. You will use this login every time you open this miner.</p>
        } @else {
          <p class="hint" id="login-hint">Use the login you set for this miner under Miner settings → Login.</p>
        }
        <div class="actions">
          <button type="submit" class="btn primary" [disabled]="busy() || !username().trim() || !password() || (defaultLogin() && !password2())">{{ busy() ? (defaultLogin() ? 'Saving…' : 'Logging in…') : (defaultLogin() ? 'Set login' : 'Log in') }}</button>
          @if (socket.cpuHosts().has(host())) {
            <a class="btn" routerLink="/cpu">Back to Find CPUs</a>
          } @else if (socket.gpuHosts().has(host())) {
            <a class="btn" routerLink="/gpu">Back to Find GPUs</a>
          } @else {
            <a class="btn" routerLink="/asic">Back to Find ASIC</a>
          }
        </div>
      </form>
    </section>
  `,
  styles: [
    `
      :host { display: block; }
      .card { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 28px; align-items: start; padding: 24px; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; }
      .fan { --fan-size: 110px; opacity: 0.55; }
      form { display: grid; gap: 14px; max-width: 460px; }
      h2 { margin: 0 0 4px; font: 600 22px/1.2 var(--display); letter-spacing: 0.02em; }
      .ip { font-family: var(--mono); }
      .sub, .hint { margin: 0; color: var(--muted); font-size: 13.5px; line-height: 1.5; }
      .hint b { color: var(--text); font-family: var(--mono); font-weight: 500; }
      .err { margin: 0; color: var(--bad); font-size: 13.5px; }
      .field { display: grid; gap: 6px; font-size: 13px; color: var(--muted); }
      input { width: 100%; box-sizing: border-box; font: 500 15px/1.2 var(--mono); color: var(--text); background: var(--bg); border: 1px solid var(--line-strong); border-radius: 6px; padding: 10px 12px; }
      input:focus { outline: none; border-color: var(--link); box-shadow: 0 0 0 3px color-mix(in srgb, var(--link) 22%, transparent); }
      input[aria-invalid='true'] { border-color: var(--bad); }
      .pw { position: relative; display: block; }
      .pw input { padding-right: 64px; }
      .show { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); font: 600 12px/1 var(--sans); color: var(--link); background: none; border: 0; padding: 6px 8px; cursor: pointer; }
      .show:focus-visible { outline: 2px solid var(--link); border-radius: 4px; }
      .actions { display: flex; flex-wrap: wrap; gap: 8px; }
      .actions a.btn { text-decoration: none; }
      @media (max-width: 640px) {
        .card { grid-template-columns: 1fr; padding: 18px; }
        .fan { --fan-size: 72px; }
      }
    `,
  ],
})
export class MinerLoginComponent {
  readonly host = input.required<string>();
  readonly socket = inject(FleetSocketService);
  readonly minerId = input.required<string>();
  readonly defaultLogin = input(false);
  readonly suggestedUser = input('');

  private api = inject(FleetApiService);
  readonly username = signal('');
  readonly password = signal('');
  readonly password2 = signal('');
  readonly show = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  constructor() {
    // a new miner (or another one) starts with empty fields: nothing is ever prefilled with a password
    effect(() => {
      const user = this.suggestedUser();
      this.host();
      this.defaultLogin();
      untracked(() => {
        this.username.set(user);
        this.password.set('');
        this.password2.set('');
        this.show.set(false);
        this.error.set(null);
      });
    });
  }

  async submit(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      if (this.defaultLogin()) await this.api.setupLogin(this.minerId(), this.host(), this.username().trim(), this.password(), this.password2());
      else await this.api.login(this.minerId(), this.host(), this.username().trim(), this.password());
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
