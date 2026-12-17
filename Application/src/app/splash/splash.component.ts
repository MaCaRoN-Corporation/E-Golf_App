import { Component, output, signal, viewChild } from '@angular/core';
import type { AfterViewInit, ElementRef, OnDestroy } from '@angular/core';
import type { AnimationItem } from 'lottie-web';

const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
/** Fondu d'apparition du golfeur (ms), avant que le swing ne démarre. */
const FADE_IN_MS = 900;
/** Le golfeur frappe à l'image 26 : le zoom démarre juste après, quand la balle a quitté le sol. */
const ZOOM_START = 29;
const ZOOM_END = 44;
/** Ralenti pendant le zoom, pour un mouvement étiré. */
const SLOWMO = 0.7;
/** Épaisseur du jet « ballfly » du Lottie (= diamètre de la balle) selon l'image. */
const STROKE_KEYS: [number, number][] = [
  [26, 39],
  [35.23, 8],
  [48, 0],
];
/** Le rebond commence un peu avant la fin du zoom (fraction du zoom). */
const BOUNCE_AT = 0.85;
const BOUNCE_MS = 700;
/** Temps pendant lequel le logo reste affiché avant de laisser place à l'app. */
const HOLD_MS = 900;

/**
 * Alvéoles de la balle : réparties uniformément sur la sphère (spirale de Fibonacci, ~336 comme une vraie balle),
 * puis projetées vue de face. Vers le bord elles se resserrent et s'écrasent, comme en vrai (viewBox 0 0 100 100).
 */
const DIMPLES = (() => {
  const out: { cx: number; cy: number; rx: number; transform: string; opacity: number }[] = [];
  const n = 336;
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const z = 1 - (2 * i + 1) / n; // vers l'observateur
    if (z < 0.04) continue; // face cachée
    const r = Math.sqrt(1 - z * z);
    const x = 50 * r * Math.cos(i * golden);
    const y = 50 * r * Math.sin(i * golden);
    const a = (Math.atan2(y, x) * 180) / Math.PI;
    out.push({
      cx: 50 + x,
      cy: 50 + y,
      rx: 3.6 * z + 0.2, // écrasée dans le sens du rayon
      transform: `rotate(${a} ${50 + x} ${50 + y})`,
      opacity: 0.3 + 0.45 * z,
    });
  }
  return out;
})();

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
function lerpKeys(f: number): number {
  for (let i = 1; i < STROKE_KEYS.length; i++) {
    if (f <= STROKE_KEYS[i][0]) {
      const [f0, v0] = STROKE_KEYS[i - 1];
      const [f1, v1] = STROKE_KEYS[i];
      return v0 + ((v1 - v0) * (f - f0)) / (f1 - f0);
    }
  }
  return STROKE_KEYS[STROKE_KEYS.length - 1][1];
}

interface LottieLayer {
  data: { nm: string };
  layerElement: SVGGElement;
}

/**
 * Écran de démarrage : le golfeur (« Free Golfer Animation » de Ryan Baggott, LottieFiles,
 * Lottie Simple License) frappe la balle, la caméra plonge dessus, la balle devient le G de
 * « E-Golf » avec un double rebond, puis « APP » apparaît. Un tap passe l'animation.
 */
@Component({
  selector: 'app-splash',
  templateUrl: 'splash.component.html',
  styleUrls: ['splash.component.scss'],
  host: { '[class.leaving]': 'leaving()', '[class.static]': 'isStatic()', '(click)': 'finish()' },
})
export class SplashComponent implements AfterViewInit, OnDestroy {
  readonly done = output<void>();
  protected readonly dimples = DIMPLES;
  protected readonly leaving = signal(false);
  protected readonly isStatic = signal(false);

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly animHost = viewChild.required<ElementRef<HTMLElement>>('anim');
  private readonly gRef = viewChild.required<ElementRef<SVGSVGElement>>('g');
  private readonly barRef = viewChild.required<ElementRef<SVGPathElement>>('bar');

  private anim?: AnimationItem;
  private raf = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private finished = false;
  private readonly running: Animation[] = [];

  async ngAfterViewInit(): Promise<void> {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;
    if (reduce || typeof Element.prototype.animate !== 'function') {
      this.isStatic.set(true); // logo affiché directement, sans mouvement
      this.timer = setTimeout(() => this.finish(), HOLD_MS + 600);
      return;
    }
    const { default: lottie } = await import('lottie-web/build/player/lottie_light');
    if (this.finished) return;
    const anim = lottie.loadAnimation({
      container: this.animHost().nativeElement,
      renderer: 'svg',
      loop: false,
      autoplay: false,
      path: 'assets/splash/golfer.json',
    });
    this.anim = anim;
    let flyLayer: SVGGElement | undefined;
    let zooming = false;
    anim.addEventListener('DOMLoaded', () => {
      const elements = (anim as unknown as { renderer: { elements: (LottieLayer | undefined)[] } }).renderer.elements;
      flyLayer = elements.find((el) => el?.data.nm === 'ballfly')?.layerElement;
      // Le golfeur apparaît en fondu depuis le noir ; le swing démarre une fois qu'il est presque visible.
      this.running.push(
        this.animHost().nativeElement.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: FADE_IN_MS,
          easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
          fill: 'backwards',
        }),
      );
      this.timer = setTimeout(() => anim.play(), FADE_IN_MS * 0.6);
    });
    anim.addEventListener('enterFrame', (e) => {
      if (!zooming && flyLayer && e.currentTime >= ZOOM_START) {
        zooming = true;
        this.zoom(anim, flyLayer);
      }
    });
    anim.addEventListener('data_failed', () => this.finish());
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    this.running.forEach((a) => a.cancel());
    this.anim?.destroy();
  }

  /** Fin (ou tap) : le splash s'efface puis prévient l'app. */
  protected finish(): void {
    if (this.finished) return;
    this.finished = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    this.anim?.pause();
    this.leaving.set(true);
    this.timer = setTimeout(() => this.done.emit(), 300);
  }

  /** La caméra plonge sur la balle en suivant sa trajectoire ; la vraie balle grandit jusqu'à sa place dans le logo. */
  private zoom(anim: AnimationItem, flyLayer: SVGGElement): void {
    anim.setSpeed(SLOWMO);
    const stage = this.host().nativeElement;
    const g = this.gRef().nativeElement;
    const root = stage.parentElement!.getBoundingClientRect();
    const slot = g.getBoundingClientRect();
    const slotC = { x: slot.left - root.left + slot.width / 2, y: slot.top - root.top + slot.height / 2 };
    const targetR = slot.width / 2;
    const camR = Math.min(root.width, root.height) * 0.4;
    const paths = Array.from(flyLayer.querySelectorAll('path'));
    let cam = { tx: 0, ty: 0, s: 1 };
    let camMax: number | null = null;
    let last: { x: number; y: number; unit: number } | null = null;
    let bounceT0: number | null = null;
    const rStart = 1;

    // Double rebond amorti : dépasse, revient, re-dépasse un peu, se stabilise
    const bounce = () => {
      if (bounceT0 === null) return 1;
      const s = (performance.now() - bounceT0) / 1000;
      return 1 + 0.14 * Math.exp(-5.4 * s) * Math.sin((2 * Math.PI * s) / 0.28);
    };

    // Tête du jet = la balle, en coordonnées de l'écran hors caméra (le calque a 2 tracés, un seul est rempli)
    const ballPoint = () => {
      const path = paths.find((el) => (el.getAttribute('d') ?? '').length > 8);
      const m = path?.getScreenCTM();
      if (!path || !m) return null;
      const q = path.getPointAtLength(path.getTotalLength());
      const sx = m.a * q.x + m.c * q.y + m.e - root.left;
      const sy = m.b * q.x + m.d * q.y + m.f - root.top;
      return { x: (sx - cam.tx) / cam.s, y: (sy - cam.ty) / cam.s, unit: Math.hypot(m.a, m.b) / cam.s };
    };

    const frame = () => {
      const f = anim.currentFrame;
      const t = clamp01((f - ZOOM_START) / (ZOOM_END - ZOOM_START));
      const e = easeInOutCubic(t); // doux → rapide → doux, même courbe pour caméra et balle
      const b = ballPoint() ?? last;
      if (b) {
        last = b;
        camMax ??= camR / ((lerpKeys(ZOOM_END) / 2) * b.unit);
        const s = Math.pow(camMax, e);
        const fx = b.x + (slotC.x - b.x) * e;
        const fy = b.y + (slotC.y - b.y) * e;
        cam = { tx: fx - s * b.x, ty: fy - s * b.y, s };
        stage.style.transform = `translate(${cam.tx}px, ${cam.ty}px) scale(${s})`;

        if (t >= BOUNCE_AT && bounceT0 === null) bounceT0 = performance.now();
        const r = rStart * Math.pow(targetR / rStart, e);
        g.style.transform = `translate(${fx - slotC.x}px, ${fy - slotC.y}px) scale(${((2 * r) / slot.width) * bounce()})`;
        g.style.opacity = `${clamp01(t / 0.12)}`;
        // le jet s'affine à mesure qu'on zoome, puis s'efface
        for (const p of paths)
          p.style.strokeWidth = `${(parseFloat(p.getAttribute('stroke-width') ?? '0') || 0) / (s * s)}`;
        flyLayer.style.opacity = `${1 - clamp01(t / 0.35)}`;
      }
      if (f < ZOOM_END) {
        this.raf = requestAnimationFrame(frame);
        return;
      }
      anim.pause();
      bounceT0 ??= performance.now();
      this.reveal(stage, g);
      const settle = () => {
        g.style.transform = `scale(${bounce()})`;
        if (performance.now() - bounceT0! < BOUNCE_MS) this.raf = requestAnimationFrame(settle);
        else g.style.transform = 'none';
      };
      settle();
    };
    this.raf = requestAnimationFrame(frame);
  }

  /** La balle est à sa place : le trait en fait un G, puis « E- », « olf » et « APP » apparaissent. */
  private reveal(stage: HTMLElement, g: SVGSVGElement): void {
    const track = (a: Animation) => (this.running.push(a), a);
    track(stage.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }));
    g.style.opacity = '1';
    const drawBar = track(
      this.barRef().nativeElement.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
        duration: 300,
        easing: EASE_OUT,
        fill: 'forwards',
      }),
    );
    drawBar.onfinish = () => {
      const [left, right] = Array.from(g.parentElement!.querySelectorAll<HTMLElement>('.t'));
      for (const el of [left, right]) {
        track(
          el.animate(
            [
              { opacity: 0, transform: 'scale(.96)' },
              { opacity: 1, transform: 'none' },
            ],
            {
              duration: 400,
              easing: EASE_OUT,
              fill: 'forwards',
            },
          ),
        );
      }
      const sub = g.closest('.logo')!.querySelector<HTMLElement>('.sub')!;
      const last = track(
        sub.animate(
          [
            { opacity: 0, transform: 'translateY(6px)' },
            { opacity: 1, transform: 'none' },
          ],
          {
            duration: 450,
            delay: 150,
            easing: EASE_OUT,
            fill: 'forwards',
          },
        ),
      );
      last.onfinish = () => (this.timer = setTimeout(() => this.finish(), HOLD_MS));
    };
  }
}
