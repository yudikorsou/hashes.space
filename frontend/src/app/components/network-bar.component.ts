import { ChangeDetectionStrategy, Component, ElementRef, HostListener, ViewChild, computed, inject, input, signal } from '@angular/core';
import { FleetSocketService } from '../services/fleet-socket.service';
import { FleetApiService, HomeServer } from '../services/fleet-api.service';
import { HashAlgo, NetworkId, NetworkInfo, OwnNodeConfig } from '../models';

type NodeOs = 'umbrel' | 'startos' | 'other';

/** the usual RPC port of the node app per hash function (Bitcoin Core / Knots, Litecoin, Ravencoin Core, an Ethereum Classic node) */
const RPC_PORTS: Record<string, number> = { sha256: 8332, blake2b: 8332, scrypt: 9332, kawpow: 8766, etchash: 8545 };

/** where a home node runs: the operating system's usual address and what to look for in its app */
const NODE_OS: Record<NodeOs, { label: string; server: string; rpcUser: string; hint: string }> = {
  umbrel: { label: 'UmbrelOS', server: 'umbrel.local', rpcUser: 'umbrel', hint: 'On UmbrelOS open the node app (Bitcoin Node uses port 8332, Bitcoin Knots port 9332) and its Connect tab: the RPC username and password are there. Electrs is on port 50001.' },
  startos: { label: 'StartOS', server: 'start.local', rpcUser: '', hint: 'On StartOS open the node service (Bitcoin Core, …) and look under Properties for the RPC username and password. Use the server\'s .local address, or its LAN IP address.' },
  other: { label: 'Other', server: '', rpcUser: '', hint: '' },
};

interface OwnForm {
  os: NodeOs;
  /** the address of the computer the node runs on, e.g. umbrel.local or 192.168.1.20 */
  server: string;
  algo: HashAlgo;
  rpcUrl: string;
  rpcUser: string;
  rpcPassword: string;
  electrumHost: string;
  electrumPort: string;
  electrumTls: boolean;
}

/**
 * The PoW network: which proof-of-work blockchain the page shows.
 *   the networks in the backend's networks.json (e.g. Scrypt → Litecoin from litecoinspace.org,
 *   Blake2b → Bitcoin Blake2b from btcb2.hashes.space)
 *   Your node → the account's own node and/or Electrum server, for any hash function
 */
@Component({
  selector: 'app-network-bar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="bar" aria-labelledby="net-label">
      <span id="net-label" class="sr-only">Proof-of-work</span>

      <!-- the network sits on a RAM module; the search bar is next to it -->
      <div class="dd" (keydown)="onKey($event)">
       <div class="netgroup">
        <button
          #trigger
          type="button"
          class="dd-trigger ram"
          aria-haspopup="listbox"
          aria-labelledby="net-label net-current"
          [attr.aria-expanded]="menuOpen()"
          (click)="toggle()"
        >
          <span id="net-current" class="ns-chip">
          @if (socket.network(); as n) {
            @if (n.logo) {
              <img class="coin" [src]="n.logo" alt="" width="24" height="24" />
            }
            <span class="algo" [class]="'algo ' + n.algo">{{ n.label }}</span>
            <span class="ns-name">{{ n.id === 'own' ? 'Your node' : n.chain }}</span>
          } @else {
            <span class="ns-name">{{ socket.connection() === 'live' ? 'No node connected' : 'Loading networks…' }}</span>
          }
          </span>
          <svg class="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </button>

        <div class="netsearch">
          <input
            #search
            type="text"
            class="ns-input"
            role="combobox"
            [attr.aria-expanded]="menuOpen() && mode() === 'block'"
            aria-controls="net-menu"
            aria-autocomplete="list"
            aria-label="Search the mempool by block height"
            placeholder="Search Mempool for block height"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            enterkeyhint="go"
            inputmode="numeric"
            [value]="query()"
            (focus)="openSearch()"
            (click)="openSearch()"
            (input)="typed($any($event.target).value)"
          />
          <svg class="ns-icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.6" /><path d="M10.4 10.4 14 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg>
        </div>
       </div>

        @if (menuOpen() && mode() === 'block') {
          <ul class="dd-menu" id="net-menu" role="listbox" aria-labelledby="net-label" [attr.aria-activedescendant]="blockHeight() !== null ? 'net-opt-0' : null">
            @if (blockHeight(); as h) {
              <li role="option" id="net-opt-0" class="active" (click)="goToBlock(h)">
                <span class="net-id"><span class="algo" [class]="'algo ' + (socket.network()?.algo ?? '')">Block</span></span>
                <span class="dd-text">
                  <b>{{ h.toLocaleString('en-US') }} <em>{{ socket.network()?.ticker }}</em></b>
                  <small>{{ blockOnPage(h) ? 'On this page: scroll to it' : 'Not among the blocks on this page' }}</small>
                </span>
                <span></span>
              </li>
            } @else {
              <li class="none">Type a block height to find it on {{ socket.network()?.chain ?? 'the chain' }}.</li>
            }
          </ul>
        }

        @if (menuOpen() && mode() === 'nets') {
          <ul class="dd-menu" id="net-menu" role="listbox" aria-labelledby="net-label" [attr.aria-activedescendant]="'net-opt-' + active()">
            @for (n of socket.networks(); track n.id; let i = $index) {
              <li
                role="option"
                [id]="'net-opt-' + i"
                [attr.aria-selected]="socket.networkId() === n.id"
                [class.active]="active() === i"
                (mouseenter)="active.set(i)"
                (click)="choose(n)"
              >
                <span class="net-id">
              @if (n.logo) {
                <img class="coin" [src]="n.logo" alt="" width="26" height="26" />
              }
              <span class="algo" [class]="'algo ' + n.algo">{{ n.label }}</span>
            </span>
                <span class="dd-text">
                  <b>{{ n.id === 'own' ? 'Your node' : n.chain }} <em>{{ n.ticker }}</em></b>
                  <small>{{ describe(n) }}</small>
                </span>
                @if (socket.networkId() === n.id) {
                  <svg class="tick" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
                }
              </li>
            }
          </ul>
        }
      </div>

      @if (connectable()) {
        <button type="button" class="connect" (click)="open()">
          {{ hasOwn() ? 'Your node and Electrum server' : 'Connect node' }}
        </button>
      }
    </section>

    @if (connectable()) {
    <dialog #dlg aria-labelledby="own-title" (close)="result.set(null)" (click)="backdropClose($event)">
      <form method="dialog" (submit)="$event.preventDefault(); connect()" novalidate>
        <button type="button" class="x" aria-label="Close" (click)="dlg.nativeElement.close()">×</button>
        <h2 id="own-title">Connect your own node and Electrum server</h2>
        <p class="muted">Stream a blockchain from your own node. Pick the hash function its chain is mined with, then enter the node, an Electrum server (Electrs, Fulcrum), or both: the node gives full block details and the block your miners work on, Electrum adds the mempool.</p>

        <fieldset>
          <legend>Home server in your network</legend>
          <div class="found" role="status">
            @if (searching()) {
              <p class="hint">Looking for UmbrelOS and StartOS servers in your local network…</p>
              <span class="scanbar" role="progressbar" aria-label="Scanning your local network" aria-busy="true"><i></i></span>
            } @else if (servers().length) {
              @for (h of servers(); track h.ip) {
                <div class="srv">
                  <span><b>{{ h.name }}</b> · {{ h.hostname ?? h.ip }}@if (h.hostname) { ({{ h.ip }}) }
                    <small>{{ h.nodes.length > 1 ? 'Pick the node to connect:' : serverApps(h) }}</small></span>
                  @if (h.nodes.length > 1) {
                    <span class="picks">
                      @for (n of h.nodes; track n.label) {
                        <button type="button" class="btn" (click)="useServer(h, n)">{{ n.label }}</button>
                      }
                    </span>
                  } @else {
                    <button type="button" class="btn" (click)="useServer(h)">Use this server</button>
                  }
                </div>
              }
            } @else if (searched()) {
              <p class="hint">No UmbrelOS or StartOS server answered in your local network. Type its address below, or <button type="button" class="link" (click)="search(true)">search again</button>.</p>
            }
          </div>
        </fieldset>

        <label class="algo-pick">Hash function of your node's chain
          <select [value]="form().algo" (change)="patch({ algo: $any($event.target).value }); fillFromOs()">
            @for (a of algoOptions(); track a.algo) {
              <option [value]="a.algo" [selected]="a.algo === form().algo">{{ a.label }}</option>
            }
          </select>
        </label>

        <fieldset>
          <legend>Node (Bitcoin Core or Bitcoin Knots)</legend>
          <div class="grid">
            <label class="wide">RPC address
              <input type="text" inputmode="url" autocomplete="off" spellcheck="false" placeholder="http://192.168.1.20:8332" [value]="form().rpcUrl" (input)="patch({ rpcUrl: $any($event.target).value })" />
            </label>
            <label>RPC user
              <input type="text" autocomplete="off" spellcheck="false" [value]="form().rpcUser" (input)="patch({ rpcUser: $any($event.target).value })" />
            </label>
            <label>RPC password
              <input type="password" autocomplete="new-password" [value]="form().rpcPassword" (input)="patch({ rpcPassword: $any($event.target).value })" />
            </label>
          </div>
        </fieldset>

        <fieldset>
          <legend>Electrum server</legend>
          <div class="grid">
            <label class="wide">Address
              <input type="text" autocomplete="off" spellcheck="false" placeholder="192.168.1.20" [value]="form().electrumHost" (input)="patch({ electrumHost: $any($event.target).value })" />
            </label>
            <label>Port
              <input type="number" min="1" max="65535" [placeholder]="form().electrumTls ? '50002' : '50001'" [value]="form().electrumPort" (input)="patch({ electrumPort: $any($event.target).value })" />
            </label>
            <label class="check"><input type="checkbox" [checked]="form().electrumTls" (change)="patch({ electrumTls: $any($event.target).checked })" /> Use SSL</label>
          </div>
        </fieldset>

        <p class="hint">This server connects to the addresses you enter, so your node must be reachable from it (for example through Tailscale, WireGuard or Tor). The RPC password is kept on the server and never shown again.</p>

        @if (result(); as r) {
          <p class="result" [class.ok]="r.ok" role="status">{{ r.text }}</p>
        }

        <div class="actions">
          @if (hasOwn()) {
            <button type="button" class="btn danger" [disabled]="busy()" (click)="disconnectOwn()">Disconnect my node</button>
          }
          <span class="spacer"></span>
          <button type="button" class="btn" (click)="dlg.nativeElement.close()">Cancel</button>
          <button type="submit" class="btn primary" [disabled]="busy()">{{ busy() ? 'Testing…' : 'Test and connect' }}</button>
        </div>
      </form>
    </dialog>
    }
  `,
  styles: [
    `
      .scanbar { display: block; width: min(420px, 100%); height: 6px; margin-top: 10px; border-radius: 999px; background: color-mix(in srgb, var(--muted) 22%, transparent); overflow: hidden; }
      .scanbar i { display: block; height: 100%; width: 0; border-radius: inherit; background: linear-gradient(90deg, var(--accent, #1bd8f4), #8ff0ff, var(--accent, #1bd8f4)); background-size: 200% 100%; animation: scanfill 14s cubic-bezier(.1,.6,.2,1) forwards, scanshine 1.2s linear infinite; }
      @keyframes scanfill { to { width: 92%; } }
      @keyframes scanshine { to { background-position: -200% 0; } }
      @media (prefers-reduced-motion: reduce) { .scanbar i { animation: scanfill 14s linear forwards; } }
      .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px 14px;
        justify-content: center;
        padding: 12px 20px;
        border-bottom: 1px solid var(--line);
        background: var(--bg);
      }
      .sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
      /* the picker and the search are two parts: the network sits on a RAM module, the search bar is next to it, as tall as the module */
      .dd { position: relative; flex: 1 1 760px; min-width: 300px; max-width: 760px; margin-inline: auto; }
      .netgroup { display: flex; align-items: stretch; gap: 10px; min-width: 0; }
      .dd-menu li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 12px; text-align: left; color: var(--text); }
      .dd-menu li.none { display: block; color: var(--muted); font: 400 13px/1.35 var(--sans); cursor: default; }
      .netsearch { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; padding: 5px 16px 5px 18px; border-radius: 999px; border: 1px solid #bfc8dc; background: var(--surface); transition: border-color 0.2s, box-shadow 0.2s; }
      .netsearch:focus-within { box-shadow: 0 0 0 3px color-mix(in srgb, #bfc8dc 24%, transparent); }
      .ns-input { flex: 1; min-width: 72px; padding: 5px 0; color: var(--text); background: none; border: 0; font: 500 13.5px/1.2 var(--sans); }
      .ns-input::placeholder { color: var(--muted); font-size: 12.5px; }
      .ns-input:focus { outline: none; }
      .ns-icon { flex: none; width: 15px; height: 15px; color: var(--muted); }
      .netsearch:focus-within .ns-icon { color: #bfc8dc; }
      /* RAM module (a DIMM): silver contacts with the key notch off-centre, the two latch notches at the ends, and the hash function as an IC chip with gold legs */
      .dd-trigger {
        position: relative;
        display: flex;
        align-items: center;
        gap: 8px;
        flex: none;
        min-width: 0;
        padding: 5px 14px 5px 12px;
        color: var(--text);
        cursor: pointer;
        border: 1px solid #bfc8dc;
        border-radius: 4px;
        transition: border-color 0.2s, box-shadow 0.2s;
        background:
          linear-gradient(var(--bg), var(--bg)) left 34% bottom 0 / 9px 5px no-repeat,
          repeating-linear-gradient(90deg, rgba(191, 200, 220, 0.5) 0 2px, transparent 2px 7px) left 14px bottom 0 / calc(100% - 28px) 4px no-repeat,
          linear-gradient(90deg, rgba(191, 200, 220, 0.14), rgba(191, 200, 220, 0.14)) left 8px bottom 7px / calc(100% - 16px) 1px no-repeat,
          var(--surface);
        &::before, &::after { content: ''; position: absolute; bottom: 12px; width: 7px; height: 12px; background: var(--bg); border: 1px solid #bfc8dc; }
        &::before { left: -1px; border-left: 0; border-radius: 0 7px 7px 0; }
        &::after { right: -1px; border-right: 0; border-radius: 7px 0 0 7px; }
        &:hover, &[aria-expanded='true'] { box-shadow: 0 0 0 3px color-mix(in srgb, #bfc8dc 24%, transparent); }
        &:focus-visible { outline: 2px solid var(--link); outline-offset: 1px; }
        &[aria-expanded='true'] .chev { transform: rotate(180deg); }
      }
      .ns-chip { display: flex; align-items: center; gap: 8px; min-width: 0; }
      .ns-chip .coin { width: 24px; height: 24px; }
      .ns-chip .algo { position: relative; z-index: 0; border-radius: 3px; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.35); }
      .ns-chip .algo::before, .ns-chip .algo::after { content: ''; position: absolute; top: 2px; bottom: 2px; width: 4px; z-index: -1; background: repeating-linear-gradient(0deg, #e2b33c 0 2px, transparent 2px 4px); }
      .ns-chip .algo::before { left: -3px; }
      .ns-chip .algo::after { right: -3px; }
      .ns-name { font: 600 13px/1 var(--display); letter-spacing: 0.02em; color: var(--text); white-space: nowrap; }
      .dd-text { display: grid; gap: 2px; min-width: 0; }
      .dd-text b { font: 600 14px/1.15 var(--display); letter-spacing: 0.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .dd-text b em { font: 500 11px/1 var(--mono); font-style: normal; color: var(--muted); margin-left: 4px; }
      .dd-text small { font: 400 12px/1.25 var(--sans); color: var(--muted); }
      .chev, .tick { width: 12px; height: 12px; color: var(--muted); transition: transform 0.15s; }
      .tick { color: var(--orange); }
      /* the hash function badge: the one thing that tells the networks apart at a glance */
      .algo {
        font: 600 11px/1 var(--mono);
        letter-spacing: 0.04em;
        padding: 6px 8px;
        border-radius: 4px;
        white-space: nowrap;
        color: #e8ebf5;
        background: #3b4463;
      }
      /* a colour per hash function; any other one gets the neutral badge above */
      .algo.sha256 { color: #1a1206; background: #f7931a; } /* Bitcoin orange */
      .algo.blake2b { color: #1a1406; background: #e2b33c; } /* Bitcoin Blake2b gold */
      .net-id { display: inline-flex; align-items: center; gap: 10px; }
      .coin { width: 26px; height: 26px; flex: 0 0 auto; border-radius: 50%; }
      .algo.scrypt { color: #0b1530; background: #bfc8dc; } /* Litecoin silver */
      .algo.kheavyhash { color: #04211c; background: #49eacb; }
      .algo.equihash { color: #1a1406; background: #f4b728; }
      .algo.randomx { color: #fff; background: #ff6600; }
      .algo-pick { display: grid; gap: 6px; font: 500 12px/1.2 var(--sans); color: var(--muted); }
      .algo-pick select { font: 400 13px/1.2 var(--sans); color: var(--text); background: var(--bg); border: 1px solid var(--line-strong); border-radius: 6px; padding: 9px 10px; }
      .dd-menu {
        position: absolute;
        z-index: 60;
        top: calc(100% + 6px);
        left: 0;
        min-width: 100%;
        width: max-content;
        max-width: calc(100vw - 32px);
        margin: 0;
        padding: 6px;
        list-style: none;
        background: var(--surface);
        border: 1px solid var(--line-strong);
        border-radius: 8px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
      }
      .dd-menu li { padding: 10px 10px; border-radius: 6px; cursor: pointer; }
      .dd-menu li.active { background: color-mix(in srgb, var(--orange) 10%, transparent); }
      .dd-menu li[aria-selected='true'] b { color: var(--orange); }
      .connect {
        margin-left: auto;
        font: 600 13px/1 var(--sans);
        color: var(--text);
        background: none;
        border: 1px dashed var(--line-strong);
        border-radius: 6px;
        padding: 10px 14px;
        cursor: pointer;
        &:hover { border-color: var(--link); }
        &:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; }
      }

      dialog {
        width: min(640px, calc(100vw - 32px));
        max-height: calc(100vh - 32px);
        padding: 0;
        color: var(--text);
        background: var(--surface);
        border: 1px solid var(--line-strong);
        border-radius: 10px;
      }
      dialog form { position: relative; }
      .x { position: absolute; top: -6px; right: -6px; width: 36px; height: 36px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font-size: 26px; line-height: 1; cursor: pointer; }
      .x:hover { color: var(--text, #fff); background: var(--line-strong); }
      dialog::backdrop { background: rgba(5, 6, 12, 0.7); }
      form { display: grid; gap: 16px; padding: 22px; }
      h2 { margin: 0; font: 600 20px/1.2 var(--display); }
      .muted, .hint { margin: 0; color: var(--muted); font-size: 13px; line-height: 1.5; }
      fieldset { border: 0; margin: 0; padding: 0; display: grid; gap: 10px; min-width: 0; }
      legend { font: 600 12px/1 var(--sans); text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); margin-bottom: 10px; padding: 0; }
      .radios { display: flex; flex-wrap: wrap; gap: 16px; }
      .radios label { display: flex; align-items: center; gap: 8px; font-size: 14px; cursor: pointer; }
      .radios small { color: var(--muted); }
      .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
      .grid label { display: grid; gap: 6px; font: 500 12px/1.2 var(--sans); color: var(--muted); }
      .grid .wide { grid-column: 1 / -1; }
      .grid .check { display: flex; align-items: center; gap: 8px; align-self: end; padding-bottom: 10px; color: var(--text); font-size: 13px; }
      input[type='text'], input[type='password'], input[type='number'] {
        width: 100%;
        font: 400 13px/1.2 var(--mono);
        color: var(--text);
        background: var(--bg);
        border: 1px solid var(--line-strong);
        border-radius: 6px;
        padding: 9px 10px;
      }
      input::placeholder { color: var(--muted-2); }
      input:focus { outline: none; border-color: var(--link); box-shadow: 0 0 0 3px color-mix(in srgb, var(--link) 22%, transparent); }
      .result { margin: 0; font-size: 13px; color: var(--bad); }
      .result.ok { color: var(--good); }
      .found { display: grid; gap: 8px; margin-bottom: 10px; }
      .srv { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; justify-content: space-between; padding: 10px 12px; border: 1px solid var(--line-strong); border-radius: 6px; }
      .picks { display: flex; flex-wrap: wrap; gap: 8px; }
      .srv small { display: block; color: var(--muted); }
      .link { background: none; border: 0; padding: 0; color: var(--link); cursor: pointer; font: inherit; text-decoration: underline; }
      .actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .spacer { flex: 1; }
      .btn { font: 600 13px/1 var(--sans); padding: 10px 14px; border-radius: 6px; cursor: pointer; border: 1px solid var(--line-strong); color: var(--text); background: transparent; }
      .btn:hover:not(:disabled) { border-color: var(--link); }
      .btn:disabled { opacity: 0.6; cursor: progress; }
      .btn:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; }
      .btn.primary { background: #105fb0; border-color: #105fb0; }
      .btn.danger { color: var(--bad); }
      @media (max-width: 720px) {
        .bar { padding-inline: 16px; }
        .connect { margin-left: 0; width: 100%; }
        .dd, .dd-trigger { width: 100%; min-width: 0; }
        .grid { grid-template-columns: 1fr; }
      }
    `,
  ],
})
export class NetworkBarComponent {
  readonly socket = inject(FleetSocketService);
  private api = inject(FleetApiService);
  /** false on pages that send you to the Connect page for this (the button and its dialog are left out) */
  readonly connectable = input(true);
  @ViewChild('dlg') dlg!: ElementRef<HTMLDialogElement>;

  @ViewChild('trigger') trigger!: ElementRef<HTMLButtonElement>;
  private host = inject(ElementRef<HTMLElement>);

  readonly hasOwn = computed(() => this.socket.networks().some((n) => n.id === 'own'));
  readonly menuOpen = signal(false);
  readonly active = signal(0);
  /** what the menu shows: the networks (the RAM module), or what was typed in the search */
  readonly mode = signal<'nets' | 'block'>('nets');
  readonly query = signal('');
  @ViewChild('search') searchBox!: ElementRef<HTMLInputElement>;
  /** the block height typed in the search (digits only, like on mempool.hashes.space) */
  readonly blockHeight = computed(() => {
    const n = this.query().replace(/[^0-9]/g, '');
    return n && n.length < 10 ? Number(n) : null;
  });

  describe(n: NetworkInfo): string {
    if (n.id === 'own') return `${n.label} · ${n.source}`;
    return `Validated with ${n.label} · live from ${n.source}`;
  }

  toggle(): void {
    if (this.menuOpen() && this.mode() === 'nets') return this.close();
    const i = this.socket.networks().findIndex((n) => n.id === this.socket.networkId());
    this.active.set(Math.max(0, i));
    this.mode.set('nets');
    this.menuOpen.set(true);
  }

  close(focusTrigger = false): void {
    const wasSearch = this.mode() === 'block';
    this.menuOpen.set(false);
    if (wasSearch) this.query.set('');
    if (focusTrigger) (wasSearch ? this.searchBox : this.trigger)?.nativeElement.focus();
  }

  choose(n: NetworkInfo): void {
    this.socket.setNetwork(n.id);
    this.close(true);
  }

  openSearch(): void {
    this.mode.set('block');
    this.menuOpen.set(true);
  }

  /** digits only, grouped like the block heights on the page: 978800 → 978,800 */
  typed(value: string): void {
    const n = value.replace(/[^0-9]/g, '');
    this.query.set(n && n.length < 10 ? Number(n).toLocaleString('en-US') : '');
    if (this.searchBox) this.searchBox.nativeElement.value = this.query();
    this.openSearch();
  }

  /** the block's cube among the mined blocks on the page, if it is there */
  blockOnPage(h: number): HTMLElement | undefined {
    const label = h.toLocaleString('en-US');
    const wraps = Array.from(document.querySelectorAll<HTMLElement>('app-chain-strip .half.mined .block-wrap'));
    return wraps.find((w) => w.querySelector('.height')?.textContent?.trim() === label);
  }

  /** scroll the row of blocks to the one that was searched for and light it up */
  goToBlock(h: number): void {
    const wrap = this.blockOnPage(h);
    if (!wrap) return this.close(true);
    this.close(false);
    const row = wrap.parentElement as HTMLElement;
    row.scrollTo({ left: Math.max(0, wrap.offsetLeft - (row.clientWidth - wrap.offsetWidth) / 2), behavior: 'smooth' });
    wrap.classList.remove('found');
    void wrap.offsetWidth; // restart the animation
    wrap.classList.add('found');
    setTimeout(() => wrap.classList.remove('found'), 2600);
  }

  /** listbox keyboard: ↑ ↓ Home End to move, Enter / Space to pick, Esc / Tab to close */
  onKey(e: KeyboardEvent): void {
    const onInput = e.target === this.searchBox?.nativeElement;
    const list = this.socket.networks();
    if (!this.menuOpen()) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        onInput ? this.openSearch() : this.toggle();
      }
      return;
    }
    if (this.mode() === 'block') {
      if (e.key === 'Enter') {
        const h = this.blockHeight();
        if (h !== null) this.goToBlock(h);
      } else if (e.key === 'Escape') this.close(true);
      else if (e.key === 'Tab') return this.close();
      else return;
      e.preventDefault();
      return;
    }
    const last = list.length - 1;
    if (e.key === 'ArrowDown') this.active.update((i) => Math.min(last, i + 1));
    else if (e.key === 'ArrowUp') this.active.update((i) => Math.max(0, i - 1));
    else if (e.key === 'Home') this.active.set(0);
    else if (e.key === 'End') this.active.set(last);
    else if (e.key === 'Enter' || (e.key === ' ' && !onInput)) list[this.active()] && this.choose(list[this.active()]);
    else if (e.key === 'Escape') this.close(true);
    else if (e.key === 'Tab') return this.close();
    else return;
    e.preventDefault();
  }

  /** click anywhere else closes the menu */
  @HostListener('document:click', ['$event'])
  onDocumentClick(e: MouseEvent): void {
    const dd = this.host.nativeElement.querySelector('.dd');
    if (this.menuOpen() && dd && !e.composedPath().includes(dd)) this.close();
  }
  readonly form = signal<OwnForm>({ os: 'other', server: '', algo: '', rpcUrl: '', rpcUser: '', rpcPassword: '', electrumHost: '', electrumPort: '', electrumTls: false });
  /** hash functions for "your node": the networks' first, then every other one the backend knows */
  readonly algoOptions = computed(() => {
    const seen = new Map<string, string>();
    for (const n of this.socket.networks()) if (n.id !== 'own') seen.set(n.algo, n.label);
    for (const a of this.socket.algorithms()) if (!seen.has(a.algo)) seen.set(a.algo, a.label);
    const cur = this.form().algo;
    if (cur && !seen.has(cur)) seen.set(cur, cur === 'sha256' ? 'SHA-256' : cur);
    return [...seen].map(([algo, label]) => ({ algo, label }));
  });
  readonly busy = signal(false);
  readonly result = signal<{ ok: boolean; text: string } | null>(null);

  readonly servers = signal<HomeServer[]>([]);
  readonly searching = signal(false);
  readonly searched = signal(false);

  /** look for UmbrelOS / StartOS servers in the local network; a single one found is picked straight away */
  async search(refresh: boolean): Promise<void> {
    this.searching.set(true);
    try {
      const found = await this.api.findHomeServers(refresh);
      this.servers.set(found);
      if (found.length === 1 && found[0].nodes.length <= 1 && !this.hasOwn()) this.useServer(found[0]);
    } catch {
      this.servers.set([]);
    } finally {
      this.searching.set(false);
      this.searched.set(true);
    }
  }

  serverApps(h: HomeServer): string {
    const apps = [...h.nodes.map((n) => n.label), ...(h.electrum ? ['Electrum server (Electrs)'] : [])];
    return apps.length ? apps.join(' · ') : 'no node app answered yet';
  }

  /** use a found server (and the node app you pick on it; with one node app it is taken straight away) */
  useServer(h: HomeServer, node?: { algo: string; port: number; label: string }): void {
    const n = node ?? h.nodes.find((x) => x.algo === this.form().algo) ?? h.nodes[0];
    const algo = n?.algo ?? this.form().algo;
    this.patch({ os: h.os, server: h.hostname ?? h.ip, algo });
    this.fillFromOs();
    if (n) {
      const host = h.hostname ?? h.ip;
      this.patch({
        rpcUrl: `http://${host}:${n.port}`,
      });
    }
  }


  /** UmbrelOS / StartOS: fill in the node's RPC address, user and Electrum server from the computer's address and the chain (you can still edit them) */
  fillFromOs(): void {
    const f = this.form();
    if (f.os === 'other') return;
    const server = f.server.trim().replace(/^https?:\/\//i, '').replace(/[:/].*$/, '');
    if (!server) return;
    const port = RPC_PORTS[f.algo];
    this.form.update((x) => ({
      ...x,
      rpcUrl: port ? `http://${server}:${port}` : '',
      rpcUser: x.rpcUser || NODE_OS[f.os].rpcUser,
    }));
  }

  patch(p: Partial<OwnForm>): void {
    this.form.update((f) => ({ ...f, ...p }));
    this.result.set(null);
  }

  /** a click outside the box (on the dark backdrop) closes the dialog */
  backdropClose(e: MouseEvent): void {
    if (e.target === this.dlg.nativeElement) this.dlg.nativeElement.close();
  }

  async open(): Promise<void> {
    this.dlg.nativeElement.showModal();
    void this.search(false);
    try {
      const cfg = await this.api.getOwnNode();
      if (cfg) {
        this.form.set({
          os: 'other',
          server: '',
          algo: cfg.algo,
          rpcUrl: cfg.rpcUrl ?? '',
          rpcUser: cfg.rpcUser ?? '',
          rpcPassword: '', // never sent back; leave empty to type it again
          electrumHost: cfg.electrumHost ?? '',
          electrumPort: cfg.electrumPort ? String(cfg.electrumPort) : '',
          electrumTls: !!cfg.electrumTls,
        });
      } else {
        this.patch({ algo: this.socket.network()?.algo ?? this.algoOptions()[0]?.algo ?? '' });
        this.fillFromOs();
      }
    } catch {
      /* keep what is in the form */
    }
  }

  async connect(): Promise<void> {
    const f = this.form();
    if (!f.rpcUrl.trim() && !f.electrumHost.trim()) {
      this.result.set({ ok: false, text: 'Enter your node’s RPC address, an Electrum server, or both.' });
      return;
    }
    this.busy.set(true);
    this.result.set(null);
    try {
      const cfg: OwnNodeConfig = {
        algo: f.algo,
        rpcUrl: f.rpcUrl.trim() || undefined,
        rpcUser: f.rpcUser.trim() || undefined,
        rpcPassword: f.rpcPassword || undefined,
        electrumHost: f.electrumHost.trim() || undefined,
        electrumPort: Number(f.electrumPort) || undefined,
        electrumTls: f.electrumTls,
      };
      const r = await this.api.connectOwnNode(cfg);
      this.result.set({ ok: true, text: `Connected. ${r.message}` });
      this.socket.setNetwork('own' as NetworkId);
      setTimeout(() => this.dlg.nativeElement.close(), 900);
    } catch (e) {
      this.result.set({ ok: false, text: (e as Error).message });
    } finally {
      this.busy.set(false);
    }
  }

  async disconnectOwn(): Promise<void> {
    this.busy.set(true);
    try {
      await this.api.disconnectOwnNode();
      const first = this.socket.networks().find((n) => n.id !== 'own');
      if (first) this.socket.setNetwork(first.id);
      this.result.set({ ok: true, text: `Your node is disconnected.${first ? ` The page shows ${first.chain} (${first.label}) from ${first.source} again.` : ''}` });
    } catch (e) {
      this.result.set({ ok: false, text: (e as Error).message });
    } finally {
      this.busy.set(false);
    }
  }
}
