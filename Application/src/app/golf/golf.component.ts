import type { ElementRef } from '@angular/core';
import { Component, CUSTOM_ELEMENTS_SCHEMA, computed, signal, viewChild } from '@angular/core';
import { App } from '@capacitor/app';
import '@ui-sdk/web/drawer';
import '@ui-sdk/web/segmented-control';
import '@ui-sdk/web/tabs';

import type { Account, Player, Slot } from '../site/site';
import { COURSES, DAYS, SITE, SessionLost, Site, firstName, sameName } from '../site/site';

import type { Weather } from './weather';
import { loadWeather } from './weather';

/** Un de mes départs, retrouvé en lisant la grille (mon nom figure parmi les inscrits). */
interface Mine {
  jl: number;
  course: string;
  time: string;
  /** Les autres joueurs du créneau. */
  players: Player[];
}
type Sheet = { api: { open(): void; close(): void } } & HTMLElement;

const DOW = ['Dim.', 'Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.'];
const DOWL = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const TABS = ['home', 'tee', 'me'];
const ADDRESS = 'Golf Du Fort, Rte du Fort Uhrich, 67400 Illkirch-Graffenstaden, France';
const VIS = { '1': 'Personne (liste rouge)', '2': 'Mes amis', '0': 'Tout le monde' } as const;

const dayOf = (jl: number) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + jl);
  return d;
};
const andJoin = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} et ${a.at(-1)}`);
const buzz = (p: number | number[] = 10) => navigator.vibrate?.(p);
const errText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Le site ne répond pas');

@Component({
  selector: 'app-golf',
  templateUrl: 'golf.component.html',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class GolfComponent {
  // ---------- État ----------
  protected readonly state = signal<'boot' | 'offline' | 'login' | 'app'>('boot');
  protected readonly loginErr = signal('');
  protected readonly busy = signal(false);
  protected readonly account = signal<Account | null>(null);
  /** Grilles lues : clé « p-jl ». */
  protected readonly grids = signal(new Map<string, Slot[]>());
  protected readonly loadErr = signal('');
  protected readonly weather = signal<Weather | null>(null);
  protected readonly tab = signal('home');
  protected readonly course = signal(1);
  protected readonly teeDay = signal(0);
  protected readonly need = signal(1);
  protected readonly peek = signal<{ title: string; sub: string; players: Player[] } | null>(null);
  protected readonly resa = signal<Mine | null>(null);
  protected readonly holding = signal(false);

  protected readonly days = Array.from({ length: DAYS }, (_, i) => i);
  protected readonly courses = COURSES;
  protected readonly vis = VIS;
  protected readonly site = SITE;
  protected readonly firstName = firstName;
  protected readonly today = new Date()
    .toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
    .replace(/^./, (c) => c.toUpperCase());

  private readonly app = viewChild<ElementRef<HTMLElement & { api: { select(v: string): void } }>>('app');
  private readonly peekSheet = viewChild<ElementRef<Sheet>>('peekSheet');
  private readonly resaSheet = viewChild<ElementRef<Sheet>>('resaSheet');
  private readonly matesSheet = viewChild<ElementRef<Sheet>>('matesSheet');
  private lastLoad = 0;
  private holdTimer?: ReturnType<typeof setTimeout>;

  /** Mes départs : les créneaux où mon nom figure, triés par date. */
  protected readonly mine = computed<Mine[]>(() => {
    const me = this.account()?.full ?? '';
    const out: Mine[] = [];
    for (const jl of this.days)
      for (const c of COURSES)
        for (const s of this.grids().get(`${c.p}-${jl}`) ?? [])
          if (s.players.some((p) => sameName(p.name, me)))
            out.push({ jl, course: c.name, time: s.time, players: s.players.filter((p) => !sameName(p.name, me)) });
    const soon = new Date(Date.now() - 30 * 60000);
    return out.filter((m) => this.when(m) > soon).sort((a, b) => a.jl - b.jl || a.time.localeCompare(b.time));
  });
  protected readonly next = computed(() => this.mine()[0] ?? null);

  protected readonly slots = computed(() => this.grids().get(`${this.course()}-${this.teeDay()}`));
  protected readonly shown = computed(() => (this.slots() ?? []).filter((s) => 4 - s.taken >= this.need()));

  /** Jours avant la fin de l'abonnement, si elle approche (moins de 3 mois). Relu à chaque lancement. */
  protected readonly subDays = computed(() => {
    const v = this.account()?.validity;
    if (!v) return null;
    const d = Math.ceil((v.getTime() - dayOf(0).getTime()) / 86400000);
    return d <= 90 ? d : null;
  });

  constructor() {
    void this.boot();
    void App.addListener('resume', () => {
      if (this.state() === 'app' && Date.now() - this.lastLoad > 5 * 60000) void this.load();
    }).catch(() => undefined);
    void App.addListener('backButton', () => this.back()).catch(() => undefined);
  }

  // ---------- Accès ----------
  protected async boot(): Promise<void> {
    this.state.set('boot');
    try {
      if (await Site.isLoggedIn()) await this.enter();
      else this.state.set('login');
    } catch {
      this.state.set('offline');
    }
  }

  protected async login(e: Event): Promise<void> {
    e.preventDefault();
    const f = e.target as HTMLFormElement;
    const id = (f.elements.namedItem('id') as HTMLInputElement).value.trim();
    const pw = (f.elements.namedItem('pw') as HTMLInputElement).value;
    if (!id || !pw) return this.loginErr.set('Renseigne ton identifiant et ton mot de passe.');
    this.busy.set(true);
    this.loginErr.set('');
    try {
      if (await Site.login(id, pw)) {
        f.reset();
        await this.enter();
      } else this.loginErr.set('Le site a refusé ces identifiants.');
    } catch (err) {
      this.loginErr.set(`Connexion impossible : ${errText(err)}.`);
    } finally {
      this.busy.set(false);
    }
  }

  private async enter(): Promise<void> {
    this.state.set('app');
    await this.load();
  }

  /** La session a expiré : retour à l'écran de connexion. */
  private lost(e: unknown): boolean {
    if (!(e instanceof SessionLost)) return false;
    this.loginErr.set('Le site a fermé ta session : reconnecte-toi.');
    this.state.set('login');
    return true;
  }

  protected async logout(): Promise<void> {
    this.stopHold();
    buzz([12, 40, 12]);
    try {
      await Site.logout();
    } catch {
      // hors ligne : les cookies sont quand même effacés
    }
    this.account.set(null);
    this.grids.set(new Map());
    this.loginErr.set('');
    this.tab.set('home');
    this.state.set('login');
  }

  // ---------- Lecture du site ----------
  /** Compte + les 10 jours de grille des deux parcours (4 requêtes à la fois, pour ménager le site). */
  protected async load(): Promise<void> {
    this.lastLoad = Date.now();
    this.loadErr.set('');
    try {
      this.account.set(await Site.account());
    } catch (e) {
      if (this.lost(e)) return;
      this.loadErr.set(errText(e));
    }
    const first = (j: { p: number; jl: number }) => +(j.p === this.course() && j.jl === this.teeDay());
    const jobs = this.days.flatMap((jl) => COURSES.map((c) => ({ p: c.p, jl }))).sort((a, b) => first(b) - first(a));
    const fresh = new Map(this.grids());
    let failed = 0;
    const worker = async () => {
      for (let j = jobs.shift(); j; j = jobs.shift()) {
        try {
          fresh.set(`${j.p}-${j.jl}`, await Site.slots(j.p, j.jl));
          this.grids.set(new Map(fresh));
        } catch (e) {
          if (e instanceof SessionLost) throw e;
          failed++;
        }
      }
    };
    try {
      await Promise.all([worker(), worker(), worker(), worker()]);
    } catch (e) {
      if (this.lost(e)) return;
    }
    if (failed) this.loadErr.set(`${failed} grille${failed > 1 ? 's' : ''} n'ont pas pu être lues.`);
    const n = this.next();
    this.weather.set(await loadWeather(n ? this.when(n) : null));
  }

  // ---------- Affichage ----------
  protected when(m: Mine): Date {
    const d = dayOf(m.jl);
    const [h, min] = m.time.split(':').map(Number);
    d.setHours(h, min);
    return d;
  }
  protected dayLabel(jl: number): string {
    const d = dayOf(jl);
    return `${DOWL[d.getDay()]} ${d.getDate()}`;
  }
  protected dowShort(jl: number): string {
    return jl === 0 ? 'Auj.' : DOW[dayOf(jl).getDay()];
  }
  protected dateNum(jl: number): number {
    return dayOf(jl).getDate();
  }
  protected withText(m: Mine): string {
    return m.players.length ? `avec ${andJoin(m.players.map((p) => firstName(p.name)))}` : 'seul';
  }
  protected isMate(name: string): boolean {
    return (this.account()?.friends ?? []).some((f) => sameName(f, name));
  }
  /** Balles d'un créneau, dans l'ordre des inscrits : la 2ᵉ balle est le 2ᵉ joueur de la liste (bleu si partenaire), puis les places libres. */
  protected balls(s: Slot): ('mate' | 'on' | '')[] {
    return [0, 1, 2, 3].map((k) =>
      s.players[k] ? (this.isMate(s.players[k].name) ? 'mate' : 'on') : k < s.taken ? 'on' : '',
    );
  }
  protected slotLabel(s: Slot): string {
    const free = 4 - s.taken;
    const m = s.players.filter((p) => this.isMate(p.name)).map((p) => firstName(p.name));
    return `${s.time}, ${free} place${free > 1 ? 's libres' : ' libre'}${m.length ? `, avec ${andJoin(m)}` : ''}. Voir les inscrits.`;
  }
  protected plural(n: number, w: string): string {
    return `${n} ${w}${n > 1 ? 's' : ''}`;
  }
  protected validity(): string {
    return (
      this.account()?.validity?.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) ?? ''
    );
  }

  /** Lien Google Agenda : « Parcours de golf / de FootGolf », de l'heure pile à +1 h 30, à l'adresse du club. */
  protected calendarUrl(m: Mine): string {
    const z = (n: number) => String(n).padStart(2, '0');
    const at = (min: number) => {
      const d = new Date(this.when(m).getTime() + min * 60000);
      return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}T${z(d.getHours())}${z(d.getMinutes())}00`;
    };
    const q = new URLSearchParams({
      action: 'TEMPLATE',
      text: m.course === 'FootGolf' ? 'Parcours de FootGolf' : 'Parcours de golf',
      dates: `${at(0)}/${at(90)}`,
      ctz: 'Europe/Paris',
      location: ADDRESS,
      details:
        `Départ ${m.course} à ${m.time}` +
        (m.players.length ? `\nAvec ${andJoin(m.players.map((p) => p.name))}` : '\nSeul'),
    });
    return `https://calendar.google.com/calendar/render?${q}`;
  }

  // ---------- Interactions ----------
  private value(e: Event): string {
    return String((e as CustomEvent<{ value: string }>).detail?.value ?? '');
  }
  protected pickTab(e: Event): void {
    if (e.target === this.app()?.nativeElement) this.tab.set(this.value(e));
  }
  protected goTab(v: string | undefined): void {
    if (v && v !== this.tab()) {
      this.app()?.nativeElement.api.select(v);
      buzz(5);
    }
  }
  protected pickCourse(e: Event): void {
    this.course.set(+this.value(e));
  }
  protected pickDay(e: Event): void {
    this.teeDay.set(+this.value(e));
    buzz(5);
  }
  protected pickNeed(e: Event): void {
    this.need.set(+this.value(e));
  }

  protected openSlot(s: Slot): void {
    const c = COURSES.find((x) => x.p === this.course())?.name ?? '';
    const what = s.players.length ? 'déjà inscrits' : s.taken === 4 ? 'indisponible' : "personne pour l'instant";
    this.peek.set({ title: s.time, sub: `${this.dayLabel(this.teeDay())} · ${c} · ${what}`, players: s.players });
    this.peekSheet()?.nativeElement.api.open();
  }
  protected openResa(m: Mine): void {
    this.resa.set(m);
    this.resaSheet()?.nativeElement.api.open();
  }
  protected openMates(): void {
    this.matesSheet()?.nativeElement.api.open();
  }

  /** Se déconnecter : appui long d'une seconde, pour éviter le clic par erreur. */
  protected startHold(): void {
    if (this.holdTimer) return;
    this.holding.set(true);
    buzz();
    this.holdTimer = setTimeout(() => void this.logout(), 1000);
  }
  protected stopHold(): void {
    clearTimeout(this.holdTimer);
    this.holdTimer = undefined;
    this.holding.set(false);
  }
  /** Lecteur d'écran / clavier : pas d'appui long possible, l'activation vaut confirmation. */
  protected holdClick(e: MouseEvent): void {
    if (e.detail === 0 && !this.holdTimer) void this.logout();
  }

  // ---------- Gestes : changer d'onglet en glissant ----------
  private sw: { x: number; y: number; t: number } | null = null;
  protected navDown(e: PointerEvent): void {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  protected navMove(e: PointerEvent): void {
    if (!e.buttons) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.goTab(
      TABS[Math.max(0, Math.min(TABS.length - 1, Math.floor((e.clientX - r.left) / (r.width / TABS.length))))],
    );
  }
  protected swipeStart(e: PointerEvent): void {
    const skip = (e.target as Element).closest(
      '.resa, .days, ui-segmented-control, .slots, ui-drawer-content, input, form',
    );
    this.sw =
      e.clientX < 24 || e.clientX > innerWidth - 24 || skip ? null : { x: e.clientX, y: e.clientY, t: e.timeStamp };
  }
  protected swipeEnd(e: PointerEvent): void {
    if (!this.sw) return;
    const dx = e.clientX - this.sw.x;
    const dy = e.clientY - this.sw.y;
    const v = Math.abs(dx) / Math.max(1, e.timeStamp - this.sw.t);
    this.sw = null;
    if (Math.abs(dx) < 2 * Math.abs(dy) || (Math.abs(dx) < 90 && v < 0.5)) return;
    this.goTab(TABS[TABS.indexOf(this.tab()) + (dx < 0 ? 1 : -1)]);
  }

  /** Bouton retour d'Android : ferme une feuille, sinon revient à l'accueil, sinon quitte. */
  private back(): void {
    const open = document.querySelector('ui-drawer-content:not([hidden])')?.closest('ui-drawer') as Sheet | null;
    if (open) open.api.close();
    else if (this.state() === 'app' && this.tab() !== 'home') this.goTab('home');
    else void App.exitApp();
  }
}
