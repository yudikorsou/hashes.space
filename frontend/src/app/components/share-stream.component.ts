import { AfterViewInit, Component, ElementRef, NgZone, OnDestroy, ViewChild, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { FleetSocketService } from '../services/fleet-socket.service';
import { ShareStreamRenderer } from '../lib/share-stream-renderer';

/**
 * Full-viewport overlay. For every share pushed over the WebSocket it launches
 * a stream of the share hash's bits from the miner's fan ([data-fan="<id>"])
 * to the block being mined (#mining-block). Runs entirely outside Angular's
 * change detection.
 */
@Component({
  selector: 'app-share-stream',
  standalone: true,
  template: `<canvas #canvas aria-hidden="true"></canvas>`,
  styles: [`canvas { position: fixed; inset: 0; pointer-events: none; z-index: 50; }`],
})
export class ShareStreamComponent implements AfterViewInit, OnDestroy {
  @ViewChild('canvas') canvas!: ElementRef<HTMLCanvasElement>;
  private socket = inject(FleetSocketService);
  private zone = inject(NgZone);
  private renderer?: ShareStreamRenderer;
  private sub?: Subscription;
  private typicalDiff = new Map<string, number>();
  private onResize = () => this.renderer?.resize();

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      this.renderer = new ShareStreamRenderer(this.canvas.nativeElement);
      window.addEventListener('resize', this.onResize);

      this.sub = this.socket.shares$.subscribe((shares) => {
        if (document.hidden) return; // don't queue animations for a background tab
        // only shares of the hash function the chain uses land in its block
        const minerAlgo = this.socket.miner()?.algo ?? this.socket.network()?.algo;
        if (this.socket.network() && this.socket.network()!.algo !== minerAlgo) return;
        shares.forEach((s, i) => setTimeout(() => this.launch(s.minerId, s.hash, s.difficulty, s.accepted), i * 60));
      });
    });
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe();
    this.renderer?.destroy();
    window.removeEventListener('resize', this.onResize);
  }

  private originTurn = 0;

  /** the middle of a logo */
  private centerOf(el: HTMLElement): DOMRect {
    const r = el.getBoundingClientRect();
    return new DOMRect(r.left + r.width / 2, r.top + r.height / 2, 0, 0);
  }

  /** the middle of the router logo (a small box there, so the stream starts on the router itself) */
  private routerOrigin(img: HTMLElement): DOMRect {
    const r = img.getBoundingClientRect();
    return new DOMRect(r.left + r.width / 2, r.top + r.height * 0.55, 0, 0);
  }

  private launch(minerId: string, hash: string, difficulty: number, accepted: boolean): void {
    const fan = document.querySelector<HTMLElement>(`[data-fan="${CSS.escape(minerId)}"]`);
    const block = document.getElementById('mining-block');
    if (!fan || !block || !this.renderer) return;

    // "lucky" = far above this miner's usual share difficulty
    const typical = this.typicalDiff.get(minerId) ?? difficulty;
    this.typicalDiff.set(minerId, Math.min(typical, difficulty) * 0.98 + difficulty * 0.02);
    const lucky = difficulty >= typical * 16;

    // a miner picture with several fans (the Goldshell) marks them with [data-fan-origin]: the streams leave from one after the other
    const origins = fan.querySelectorAll<HTMLElement>('[data-fan-origin]');
    // a Goldshell on ethernet: the hash leaves from the DATUM Gateway logo when it shows,
    // else from the ethernet router; any other miner from its fan
    const panel = origins.length ? fan.closest('.panel') : null;
    const logos = panel ? Array.from(panel.querySelectorAll<HTMLElement>('[data-hash-origin]')) : [];
    const router = origins.length && !logos.length ? panel?.querySelector<HTMLImageElement>('.link:not([hidden]) img[src*="ethernet"]') : null;
    const f = logos.length ? this.centerOf(logos[0]) : router ? this.routerOrigin(router) : (origins.length ? origins[this.originTurn++ % origins.length] : fan).getBoundingClientRect();
    const target = () => {
      const r = block.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height * 0.6 };
    };
    this.renderer.launch({ x: f.left + f.width / 2, y: f.top + f.height / 2 }, target, hash.toLowerCase(), {   // the whole hash, every character of it, as the miner's share made it
      whole: true,
      straight: logos.length > 0, // out of the DATUM Gateway logo the hash goes straight, inside its lane, into the block
      spacing: 9,
      accepted,
      lucky,
      onArrive: () => block.dispatchEvent(new CustomEvent('share-arrived', { bubbles: true })),
    });
  }
}
