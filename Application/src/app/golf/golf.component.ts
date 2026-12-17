import type { ElementRef } from '@angular/core';
import { Component, CUSTOM_ELEMENTS_SCHEMA, computed, effect, input, signal, viewChild } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { CapacitorCalendar } from '@ebarooni/capacitor-calendar';
import '@ui-sdk/web/drawer';
import '@ui-sdk/web/listbox';
import '@ui-sdk/web/segmented-control';
import '@ui-sdk/web/tabs';

import { Bio, BioError } from '../site/bio';
import type { Account, BookForm, Member, Player, ResaLine, Slot } from '../site/site';
import { COURSES, DAYS, SITE, SessionLost, Site, firstName, sameName } from '../site/site';

import type { Weather } from './weather';
import { loadWeather } from './weather';

/** Un de mes départs : « Mes réservations » du site, complété par la grille (les autres joueurs). */
interface Mine {
  jl: number;
  p: number;
  course: string;
  time: string;
  /** Les autres joueurs du créneau. */
  players: Player[];
  /** Mes lignes annulables (moi + ceux que j'ai inscrits) ; vide si lu seulement dans la grille. */
  lines: ResaLine[];
}
type Sheet = { api: { open(): void; close(): void } } & HTMLElement;

const DOW = ['Dim.', 'Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.'];
const DOWL = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const TABS = ['home', 'tee', 'me'];
const ADDRESS = 'Golf Du Fort, Rte du Fort Uhrich, 67400 Illkirch-Graffenstaden, France';

const dayOf = (jl: number) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + jl);
  return d;
};
const andJoin = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} et ${a.at(-1)}`);
const buzz = (p: number | number[] = 10) => navigator.vibrate?.(p);
const norm = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Partenaires avec qui j'ai réservé depuis l'app (sur ce téléphone seulement). */
const FREQ_KEY = 'eg-freq';
const readFreq = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(FREQ_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
};
const saveFreq = (names: string[]) => {
  const f = readFreq();
  for (const n of names) f[n] = (f[n] ?? 0) + 3;
  localStorage.setItem(FREQ_KEY, JSON.stringify(f));
};
/** Départs déjà mis dans l'agenda depuis ce téléphone (évite les doublons). */
const CAL_KEY = 'eg-cal';
const errText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Le site ne répond pas');

@Component({
  selector: 'app-golf',
  templateUrl: 'golf.component.html',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class GolfComponent {
  // ---------- État ----------
  protected readonly state = signal<'boot' | 'offline' | 'login' | 'bio' | 'unlock' | 'app'>('boot');
  /** Empreinte : utilisable sur ce téléphone, liée (identifiants chiffrés présents), lecture en cours. */
  protected readonly bioCan = signal(false);
  protected readonly bioOn = signal(false);
  protected readonly scanning = signal(false);
  protected readonly unlockMsg = signal('');
  /** Connexion demandée depuis le Profil pour lier l'empreinte (on peut revenir à l'app). */
  protected readonly relink = signal(false);
  protected readonly loginErr = signal('');
  protected readonly busy = signal(false);
  protected readonly account = signal<Account | null>(null);
  /** Grilles lues : clé « p-jl ». */
  protected readonly grids = signal(new Map<string, Slot[]>());
  /** « Mes réservations » lues sur le site ; null si la page n'a pas pu être lue (on retombe sur la grille). */
  protected readonly resas = signal<ResaLine[] | null>(null);
  protected readonly confirmCancel = signal('');
  protected readonly resaErr = signal('');
  protected readonly loadErr = signal('');
  protected readonly weather = signal<Weather | null>(null);
  protected readonly tab = signal('home');
  protected readonly course = signal(1);
  protected readonly teeDay = signal(0);
  protected readonly need = signal(1);
  protected readonly peek = signal<{ title: string; sub: string; players: Player[] } | null>(null);
  /** Fiche « Réserver » : form = undefined pendant la lecture du site, null si le site ne propose plus le créneau. */
  protected readonly book = signal<{
    p: number;
    jl: number;
    time: string;
    sub: string;
    players: Player[];
    form: BookForm | null | undefined;
    group: Member[];
  } | null>(null);
  protected readonly bookErr = signal('');
  protected readonly calMsg = signal('');
  protected readonly friendQ = signal('');
  /** Change à chaque ouverture du choix : recrée la liste pour qu'elle reparte sans sélection. */
  protected readonly friendKey = signal(0);
  protected readonly resa = signal<Mine | null>(null);
  protected readonly holding = signal(false);
  /** Profil : écriture en cours sur le site, message d'erreur, recherche de membres, retrait à confirmer. */
  protected readonly saving = signal(false);
  protected readonly profErr = signal('');
  protected readonly members = signal<Member[] | null>(null);
  protected readonly confirmRm = signal('');

  protected readonly days = Array.from({ length: DAYS }, (_, i) => i);
  protected readonly courses = COURSES;
  protected readonly site = SITE;
  protected readonly firstName = firstName;
  protected readonly today = new Date()
    .toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
    .replace(/^./, (c) => c.toUpperCase());

  private readonly app = viewChild<ElementRef<HTMLElement & { api: { select(v: string): void } }>>('app');
  private readonly peekSheet = viewChild<ElementRef<Sheet>>('peekSheet');
  private readonly bookSheet = viewChild<ElementRef<Sheet>>('bookSheet');
  private readonly friendSheet = viewChild<ElementRef<Sheet>>('friendSheet');
  private readonly resaSheet = viewChild<ElementRef<Sheet>>('resaSheet');
  private readonly matesSheet = viewChild<ElementRef<Sheet>>('matesSheet');
  private readonly addSheet = viewChild<ElementRef<Sheet>>('addSheet');
  private readonly visSeg = viewChild<ElementRef<HTMLElement & { api?: { setValue(v: string): void } }>>('visSeg');
  private searchTimer?: ReturnType<typeof setTimeout>;
  private rmTimer?: ReturnType<typeof setTimeout>;
  private lastLoad = 0;
  private holdTimer?: ReturnType<typeof setTimeout>;
  /** Identifiants gardés le temps de répondre à « Déverrouiller avec ton empreinte ? », puis oubliés. */
  private pending: { username: string; password: string } | null = null;

  /** Mes départs, triés par date : « Mes réservations » du site, sinon les créneaux de la grille où mon nom figure. */
  protected readonly mine = computed<Mine[]>(() => {
    const me = this.account()?.full ?? '';
    const others = (p: number, jl: number, time: string) =>
      (
        this.grids()
          .get(`${p}-${jl}`)
          ?.find((s) => s.time === time)?.players ?? []
      ).filter((x) => !sameName(x.name, me));
    const name = (p: number) => COURSES.find((c) => c.p === p)?.name ?? '';
    const out: Mine[] = [];
    const lines = this.resas();
    if (lines)
      for (const l of lines) {
        const jl = Math.round((l.date.getTime() - dayOf(0).getTime()) / 86400000);
        const m = out.find((x) => x.p === l.p && x.jl === jl && x.time === l.time);
        if (m) m.lines.push(l);
        else out.push({ jl, p: l.p, course: name(l.p), time: l.time, players: others(l.p, jl, l.time), lines: [l] });
      }
    else
      for (const jl of this.days)
        for (const c of COURSES)
          for (const s of this.grids().get(`${c.p}-${jl}`) ?? [])
            if (s.players.some((p) => sameName(p.name, me)))
              out.push({ jl, p: c.p, course: c.name, time: s.time, players: others(c.p, jl, s.time), lines: [] });
    const soon = new Date(Date.now() - 30 * 60000);
    return out.filter((m) => this.when(m) > soon).sort((a, b) => a.jl - b.jl || a.time.localeCompare(b.time));
  });
  protected readonly next = computed(() => this.mine()[0] ?? null);
  /** Heure courante, rafraîchie toutes les 30 s, pour le compte à rebours. */
  private readonly now = signal(Date.now());
  /** Compte à rebours du prochain départ, seulement dans les 3 dernières heures. */
  protected readonly countdown = computed(() => {
    const n = this.next();
    const min = n ? Math.ceil((this.when(n).getTime() - this.now()) / 60000) : 0;
    return min > 0 && min <= 180 ? { h: Math.floor(min / 60), m: min % 60 } : null;
  });

  protected readonly slots = computed(() => this.grids().get(`${this.course()}-${this.teeDay()}`));
  protected readonly shown = computed(() => (this.slots() ?? []).filter((s) => 4 - s.taken >= this.need()));

  /** Jours avant la fin de l'abonnement, si elle approche (moins de 3 mois). Relu à chaque lancement. */
  protected readonly subDays = computed(() => {
    const v = this.account()?.validity;
    if (!v) return null;
    const d = Math.ceil((v.getTime() - dayOf(0).getTime()) / 86400000);
    return d <= 90 ? d : null;
  });

  /** Faux tant que le splash est à l'écran : l'empreinte n'est demandée qu'après. */
  readonly ready = input(true);
  private readonly splashGone = new Promise<void>((done) => {
    const watch = effect(() => {
      if (!this.ready()) return;
      done();
      watch.destroy();
    });
  });

  /** « Qui voit mon profil » : default-value arrive après la création du contrôle, qui l'ignore ; on sélectionne nous-mêmes. */
  private readonly syncVis = effect(() => {
    const v = this.account()?.visibility;
    const el = this.visSeg()?.nativeElement;
    if (v && el) setTimeout(() => el.api?.setValue(v));
  });

  constructor() {
    void this.boot();
    void App.addListener('resume', () => {
      this.now.set(Date.now());
      if (this.state() === 'app' && Date.now() - this.lastLoad > 5 * 60000) void this.load();
    }).catch(() => undefined);
    void App.addListener('backButton', () => this.back()).catch(() => undefined);
    setInterval(() => this.now.set(Date.now()), 30000);
  }

  // ---------- Accès ----------
  protected async boot(): Promise<void> {
    this.state.set('boot');
    this.bioCan.set(await Bio.available());
    this.bioOn.set(this.bioCan() && (await Bio.saved()));
    if (this.bioOn()) {
      // Écran « Bon retour » d'abord, puis la fenêtre d'empreinte d'Android, une fois le splash fini ou passé
      this.state.set('unlock');
      await this.splashGone;
      await new Promise((r) => setTimeout(r, 400));
      return this.unlock();
    }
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
        const c = { username: id, password: pw };
        if (this.bioCan() && (this.relink() || this.bioOn())) await this.saveBio(c);
        else if (this.bioCan()) {
          this.pending = c;
          return this.state.set('bio');
        }
        await this.enter();
      } else this.loginErr.set('Le site a refusé ces identifiants.');
    } catch (err) {
      this.loginErr.set(`Connexion impossible : ${errText(err)}.`);
    } finally {
      this.busy.set(false);
    }
  }

  private async enter(): Promise<void> {
    this.relink.set(false);
    this.tab.set('home');
    this.state.set('app');
    await this.load();
  }

  // ---------- Empreinte ----------
  /** Chiffre les identifiants avec une clé que seule l'empreinte ouvre (fenêtre Android). */
  private async saveBio(c: { username: string; password: string }): Promise<void> {
    try {
      await Bio.save(c);
      this.bioOn.set(true);
      buzz();
    } catch {
      // refusé ou fermé : on continue sans empreinte, réactivable dans le Profil
    }
  }
  protected async bioYes(): Promise<void> {
    if (this.pending) await this.saveBio(this.pending);
    this.pending = null;
    await this.enter();
  }
  protected async bioNo(): Promise<void> {
    this.pending = null;
    await this.enter();
  }

  /**
   * Déverrouillage : l'empreinte ouvre les identifiants chiffrés ; si le site a oublié la session, l'app se reconnecte seule.
   * Fenêtre fermée ou doigt non reconnu : on reste ici (rien ne s'ouvre tout seul), avec « Réessayer » et le mot de passe.
   */
  protected async unlock(): Promise<void> {
    if (this.scanning()) return;
    this.state.set('unlock');
    this.scanning.set(true);
    this.unlockMsg.set('Pose ton doigt sur le capteur');
    let c;
    try {
      c = await Bio.get();
    } catch (e) {
      this.scanning.set(false);
      const kind = e instanceof BioError ? e.kind : 'other';
      if (kind === 'reset') {
        await Bio.forget();
        this.bioOn.set(false);
        this.loginErr.set('Ton empreinte a changé sur le téléphone : entre ton mot de passe pour la lier à nouveau.');
        return this.state.set('login');
      }
      this.unlockMsg.set(
        kind === 'locked'
          ? "Trop d'essais : utilise le mot de passe, ou réessaie dans 30 secondes."
          : kind === 'retry'
            ? "Empreinte non lue. Touche l'icône pour réessayer."
            : "L'empreinte ne répond pas. Utilise le mot de passe.",
      );
      return;
    }
    this.unlockMsg.set('Connexion…');
    try {
      if ((await Site.isLoggedIn()) || (await Site.login(c.username, c.password))) await this.enter();
      else {
        await Bio.forget();
        this.bioOn.set(false);
        this.loginErr.set('Le site a refusé ton mot de passe enregistré (il a peut-être changé) : reconnecte-toi.');
        this.state.set('login');
      }
    } catch {
      this.state.set('offline');
    } finally {
      this.scanning.set(false);
    }
  }
  protected usePassword(): void {
    this.loginErr.set('');
    this.state.set('login');
  }

  /** Profil : délier efface les identifiants chiffrés ; lier redemande le mot de passe (l'app ne le garde jamais en clair). */
  protected async toggleBio(): Promise<void> {
    if (this.bioOn()) {
      await Bio.forget();
      this.bioOn.set(false);
      buzz();
      return;
    }
    this.relink.set(true);
    this.loginErr.set('');
    this.state.set('login');
  }
  protected cancelRelink(): void {
    this.relink.set(false);
    this.tab.set('home');
    this.state.set('app');
  }

  /** La session a expiré : retour à l'écran de connexion. */
  private lost(e: unknown): boolean {
    if (!(e instanceof SessionLost)) return false;
    if (this.bioOn()) void this.unlock();
    else {
      this.loginErr.set('Le site a fermé ta session : reconnecte-toi.');
      this.state.set('login');
    }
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
    await Bio.forget();
    this.bioOn.set(false);
    this.account.set(null);
    this.grids.set(new Map());
    this.loginErr.set('');
    this.tab.set('home');
    this.state.set('login');
  }

  // ---------- Lecture du site ----------
  /** Compte + les 9 jours de grille des deux parcours (4 requêtes à la fois, pour ménager le site). */
  protected async load(): Promise<void> {
    this.lastLoad = Date.now();
    this.loadErr.set('');
    try {
      this.account.set(await Site.account());
      this.resas.set(
        await Site.reservations().catch((e: unknown) => (e instanceof SessionLost ? Promise.reject(e) : null)),
      );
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
  protected pad(n: number): string {
    return String(n).padStart(2, '0');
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
  /**
   * Dans l'app : l'événement va directement dans l'agenda du téléphone, avec les 5 rappels voulus
   * (30 min, 1 h, 2 h, 3 h, 1 jour avant). Agenda refusé ou navigateur : lien Google Agenda (sans rappels).
   */
  protected async toCalendar(m: Mine): Promise<void> {
    const key = `${dayOf(m.jl).toDateString()} ${m.time} ${m.p}`;
    const done = JSON.parse(localStorage.getItem(CAL_KEY) ?? '[]') as string[];
    if (done.includes(key)) {
      this.calMsg.set('Déjà dans ton agenda.');
      return;
    }
    if (Capacitor.isNativePlatform())
      try {
        if ((await CapacitorCalendar.requestFullCalendarAccess()).result === 'granted') {
          const start = this.when(m).getTime();
          await CapacitorCalendar.createEvent({
            title: m.course === 'FootGolf' ? 'Parcours de FootGolf' : 'Parcours de golf',
            startDate: start,
            endDate: start + 90 * 60000,
            location: ADDRESS,
            description: this.calDetails(m),
            alerts: [-30, -60, -120, -180, -1440],
          });
          localStorage.setItem(CAL_KEY, JSON.stringify([...done, key].slice(-40)));
          buzz([10, 40, 10]);
          this.calMsg.set('Ajouté à ton agenda, avec 5 rappels.');
          return;
        }
      } catch {
        // agenda indisponible : on passe par le lien
      }
    window.open(this.calendarUrl(m), '_blank', 'noopener');
  }
  private calDetails(m: Mine): string {
    return (
      `Départ ${m.course} à ${m.time}` +
      (m.players.length ? `\nAvec ${andJoin(m.players.map((p) => p.name))}` : '\nSeul')
    );
  }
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
      details: this.calDetails(m),
    });
    return `https://calendar.google.com/calendar/render?${q}`;
  }

  // ---------- Interactions ----------
  protected value(e: Event): string {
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
    const [p, jl] = [this.course(), this.teeDay()];
    const mineHere = this.mine().some((m) => m.p === p && m.jl === jl && m.time === s.time);
    if (s.taken < 4 && !mineHere) {
      void this.openBook(p, jl, s, c);
      return;
    }
    this.peek.set({ title: s.time, sub: `${this.dayLabel(jl)} · ${c} · ${what}`, players: s.players });
    this.peekSheet()?.nativeElement.api.open();
  }
  protected openResa(m: Mine): void {
    this.resa.set(m);
    this.calMsg.set('');
    this.confirmCancel.set('');
    this.resaErr.set('');
    this.resaSheet()?.nativeElement.api.open();
  }
  protected openMates(): void {
    this.profErr.set('');
    this.confirmRm.set('');
    this.matesSheet()?.nativeElement.api.open();
  }
  protected openAdd(): void {
    this.members.set(null);
    this.profErr.set('');
    this.addSheet()?.nativeElement.api.open();
  }

  // ---------- Réserver un départ (comme la maquette : Ton groupe → Partenaire) ----------
  /** Ouvre la fiche tout de suite, puis lit le formulaire du site (places, amis proposés). */
  private async openBook(p: number, jl: number, s: Slot, course: string): Promise<void> {
    const free = 4 - s.taken;
    const sub = `${this.dayLabel(jl)} · ${course} · ${this.plural(free, 'place')} ${free > 1 ? 'libres' : 'libre'}`;
    this.book.set({ p, jl, time: s.time, sub, players: s.players, form: undefined, group: [] });
    this.bookErr.set('');
    this.bookSheet()?.nativeElement.api.open();
    try {
      const form = await Site.bookForm(p, dayOf(jl), s.time);
      this.book.update((b) => (b && b.time === s.time && b.jl === jl ? { ...b, form } : b));
      if (!form) this.bookErr.set('Le site ne propose plus ce créneau.');
    } catch (e) {
      if (!this.lost(e)) this.bookErr.set(`${errText(e)}.`);
    }
  }
  /** Déjà dans le groupe ou déjà inscrit sur le créneau. */
  protected taken(m: Member): boolean {
    const b = this.book();
    return !!b && (b.group.some((g) => g.id === m.id) || b.players.some((p) => sameName(p.name, m.name)));
  }
  /**
   * Fréquents : le site ne garde pas d'historique, alors l'app retient sur le téléphone
   * avec qui je réserve, plus les amis présents sur mes départs à venir.
   */
  protected readonly frequent = computed(() => {
    const score: Record<string, number> = { ...readFreq() };
    for (const m of this.mine()) for (const p of m.players) score[p.name] = (score[p.name] ?? 0) + 1;
    return (this.book()?.form?.friends ?? [])
      .filter((f) => (score[f.name] ?? 0) > 0)
      .sort((a, b) => (score[b.name] ?? 0) - (score[a.name] ?? 0))
      .slice(0, 4);
  });
  /** Mes amis, filtrés par la recherche et rangés par lettre. */
  protected readonly friendGroups = computed(() => {
    const q = norm(this.friendQ());
    const out: { letter: string; friends: Member[] }[] = [];
    for (const f of [...(this.book()?.form?.friends ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'fr'))) {
      if (q && !norm(f.name).includes(q)) continue;
      const letter = norm(f.name[0]).toUpperCase();
      if (out.at(-1)?.letter !== letter) out.push({ letter, friends: [] });
      out.at(-1)!.friends.push(f);
    }
    return out;
  });
  protected openFriends(): void {
    this.friendQ.set('');
    this.friendKey.update((k) => k + 1);
    this.friendSheet()?.nativeElement.api.open();
  }
  protected pick(m: Member): void {
    if (this.taken(m)) return;
    this.book.update((b) => (b?.form && b.group.length < b.form.seats.length ? { ...b, group: [...b.group, m] } : b));
    buzz(8);
    this.friendSheet()?.nativeElement.api.close();
  }
  protected pickFromList(e: Event): void {
    const v = (e as CustomEvent<{ value: string | string[] | null }>).detail.value;
    const id = Array.isArray(v) ? v[0] : v;
    const m = this.book()?.form?.friends.find((f) => f.id === id);
    if (m) this.pick(m);
  }
  protected unpick(k: number): void {
    this.book.update((b) => (b ? { ...b, group: b.group.filter((_, i) => i !== k) } : b));
    buzz(5);
  }
  protected firstOf(name: string): string {
    return firstName(name);
  }
  /** Envoie la réservation, puis relit « Mes réservations » et la grille du jour. */
  protected async confirmBook(): Promise<void> {
    const b = this.book();
    if (!b?.form || this.saving()) return;
    this.saving.set(true);
    this.bookErr.set('');
    try {
      this.resas.set(await Site.book(b.form, b.group));
      buzz([10, 40, 10]);
      saveFreq(b.group.map((g) => g.name));
      const fresh = await Site.slots(b.p, b.jl).catch(() => null);
      if (fresh) this.grids.update((g) => new Map(g).set(`${b.p}-${b.jl}`, fresh));
      this.bookSheet()?.nativeElement.api.close();
    } catch (e) {
      if (!this.lost(e)) this.bookErr.set(`${errText(e)}.`);
    } finally {
      this.saving.set(false);
    }
  }

  // ---------- Annuler un départ ----------
  protected isMe(name: string): boolean {
    return sameName(name, this.account()?.full ?? '');
  }
  /** Deux appuis, comme la confirmation du site ; puis on relit « Mes réservations » et la grille du jour. */
  protected async cancelLine(m: Mine, l: ResaLine): Promise<void> {
    clearTimeout(this.rmTimer);
    if (this.confirmCancel() !== l.id) {
      this.confirmCancel.set(l.id);
      buzz(5);
      this.rmTimer = setTimeout(() => this.confirmCancel.set(''), 3000);
      return;
    }
    this.confirmCancel.set('');
    if (this.saving()) return;
    this.saving.set(true);
    this.resaErr.set('');
    try {
      this.resas.set(await Site.cancel(l));
      buzz([10, 40, 10]);
      const fresh = await Site.slots(m.p, m.jl).catch(() => null);
      if (fresh) this.grids.update((g) => new Map(g).set(`${m.p}-${m.jl}`, fresh));
      const still = this.mine().find((x) => x.p === m.p && x.jl === m.jl && x.time === m.time);
      if (still && !this.isMe(l.name)) this.resa.set(still);
      else this.resaSheet()?.nativeElement.api.close();
    } catch (e) {
      if (!this.lost(e)) this.resaErr.set(`${errText(e)}.`);
    } finally {
      this.saving.set(false);
    }
  }

  // ---------- Profil : écritures sur le site (chacune relue pour vérifier) ----------
  /** Lance une écriture, garde « Mon compte » à jour ; en cas d'échec, l'état affiché reste celui du site. */
  private async write(run: () => Promise<Account>): Promise<boolean> {
    if (this.saving()) return false;
    this.saving.set(true);
    this.profErr.set('');
    try {
      this.account.set(await run());
      buzz(8);
      return true;
    } catch (e) {
      if (!this.lost(e)) this.profErr.set(`${errText(e)}.`);
      return false;
    } finally {
      this.saving.set(false);
    }
  }
  protected async pickVis(e: Event): Promise<void> {
    const v = this.value(e) as '0' | '1' | '2';
    const was = this.account()?.visibility ?? '0';
    if (v === was) return;
    if (!(await this.write(() => Site.setVisibility(v)))) this.visSeg()?.nativeElement.api?.setValue(was);
  }
  /** Retirer : un premier appui arme le bouton (« Confirmer »), le second retire. */
  protected async removeMate(name: string): Promise<void> {
    clearTimeout(this.rmTimer);
    if (this.confirmRm() !== name) {
      this.confirmRm.set(name);
      buzz(5);
      this.rmTimer = setTimeout(() => this.confirmRm.set(''), 3000);
      return;
    }
    this.confirmRm.set('');
    const td = this.account()?.friendTd[name] ?? '';
    await this.write(() => Site.removeFriend(name, td));
  }
  protected searchMembers(e: Event): void {
    const q = (e.target as HTMLInputElement).value.trim();
    clearTimeout(this.searchTimer);
    if (q.length < 2) return this.members.set(null);
    this.searchTimer = setTimeout(async () => {
      try {
        const known = this.account()?.friends ?? [];
        const found = await Site.searchMembers(q);
        this.members.set(found.filter((m) => !known.some((f) => sameName(f, m.name))));
        this.profErr.set('');
      } catch (err) {
        if (!this.lost(err)) this.profErr.set(`${errText(err)}.`);
      }
    }, 300);
  }
  protected async addLicensee(e: Event): Promise<void> {
    e.preventDefault();
    const f = e.target as HTMLFormElement;
    const nom = (f.elements.namedItem('nom') as HTMLInputElement).value;
    const licence = (f.elements.namedItem('licence') as HTMLInputElement).value;
    if (!nom.trim() || !licence.trim()) return this.profErr.set('Renseigne le nom et le numéro de licence.');
    if (await this.write(() => Site.addLicensee(nom, licence))) {
      f.reset();
      this.addSheet()?.nativeElement.api.close();
    }
  }
  protected async addMate(m: Member): Promise<void> {
    if (await this.write(() => Site.addFriend(m))) this.members.update((l) => l?.filter((x) => x.id !== m.id) ?? null);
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
    else if (this.state() === 'login' && this.relink()) this.cancelRelink();
    else if (this.state() === 'app' && this.tab() !== 'home') this.goTab('home');
    else void App.exitApp();
  }
}
