import { Capacitor, CapacitorCookies, CapacitorHttp } from '@capacitor/core';

/**
 * Accès au site de réservation du club (NetGolf, PHP, pages en ISO-8859-1, session par cookie).
 * Seules des lectures vérifiées le 17/12/2026 sont branchées : connexion, grille des départs, « Mon compte ».
 * Les requêtes passent par le HTTP natif de Capacitor : la WebView ne peut pas appeler le site (CORS),
 * et le cookie de session reste dans le magasin de cookies d'Android, entre deux lancements (voir keepSession).
 */
export const SITE = 'https://lefort.reservations-golf.fr/';

/** Le site a oublié la session : il renvoie sa page d'accueil publique au lieu de la page demandée. */
export class SessionLost extends Error {}

export interface Player {
  /** « Nom Prénom », comme sur le site mais sans les majuscules criardes. */
  name: string;
  /** Index affiché par le site (« 34.0 »), ou « PRO ». */
  idx: string;
}
export interface Slot {
  time: string;
  /** Places prises sur 4. */
  taken: number;
  players: Player[];
}
export interface Account {
  first: string;
  full: string;
  status: string;
  validity: Date | null;
  wallet: string;
  carnets: string;
  friends: string[];
  /** Lien de retrait de chaque partenaire (`clients_amis-del.php?td=…`), par nom. */
  friendTd: Record<string, string>;
  /** liste_rouge du site : 1 = personne, 2 = mes amis, 0 = tout le monde. */
  visibility: '0' | '1' | '2' | null;
}

/** Parcours du site : p=1 « 9 trous », p=2 « FootGolf ». */
/** Membre trouvé par l'autocomplétion du site, à ajouter en partenaire. */
export interface Member {
  name: string;
  id: string;
}

/**
 * Une ligne de « Mes réservations » (accueil du site) : une par personne que J'AI inscrite,
 * ou seulement la mienne si quelqu'un d'autre m'a inscrit. `id` sert à l'annuler.
 */
export interface ResaLine {
  id: string;
  p: number;
  date: Date;
  time: string;
  name: string;
}

/** Formulaire « Réserver » d'un créneau (page `planning-ajout`, relevée le 17/12/2026). */
export interface BookForm {
  /** Champs cachés renvoyés tels quels : jour, heure, p, frequence, par. */
  fields: Record<string, string>;
  /** Une liste « Ajouter un ami » par place libre en plus de la mienne (m1, m2, m3). */
  seats: string[];
  /** Mes amis proposés dans ces listes, avec l'identifiant du site. */
  friends: Member[];
}

export const COURSES = [
  { p: 1, name: '9 trous' },
  { p: 2, name: 'FootGolf' },
] as const;
/** Le site ouvre la grille sur 9 jours (jl = 0 à 8 : vérifié le 17/12/2026, jusqu'au 25). */
export const DAYS = 9;

// ---------- Lecture du HTML (fonctions pures, testées sur des pages réelles anonymisées) ----------

const doc = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

export const isLoggedIn = (html: string): boolean => html.includes('logout-2.php');

/** « REBOH Jean-Phillipe » → « Reboh Jean-Phillipe » : on garde l'ordre Nom Prénom du site. */
export function tidyName(raw: string): string {
  return clean(raw)
    .split(' ')
    .map((w) => (w.length > 1 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w))
    .join(' ')
    .replace(/([-'])(\p{Ll})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());
}

/** Prénom d'un « Nom Prénom » (pour les phrases et les balles). */
export const firstName = (full: string): string => full.split(' ').slice(1).join(' ') || full;

export function parsePlanning(html: string): Slot[] {
  return [...doc(html).querySelectorAll('tr.tranche')].map((tr) => {
    const time = clean(tr.querySelector('td.horaire')?.textContent).slice(0, 5);
    const label = clean(tr.querySelector('.d-sm-inline')?.textContent);
    const list = label.split('Joueurs :')[1] ?? '';
    const players = list
      .split(/,(?![^(]*\))/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => {
        const m = p.match(/^(.*?)\s*\(([^)]*)\)$/);
        return { name: tidyName(m ? m[1] : p), idx: m ? m[2] : '' };
      });
    const taken = label.includes('Indisponible') ? 4 : tr.querySelectorAll('i.bonhommesrouges').length;
    return { time, taken: Math.min(4, Math.max(taken, players.length)), players };
  });
}

export function parseAccount(html: string): Account {
  const d = doc(html);
  const text = clean(d.body.textContent);
  const after = (label: RegExp) => clean(text.match(label)?.[1]);
  const nameCell = [...d.querySelectorAll('td')].find((td) => clean(td.textContent) === 'Nom');
  // Le site écrit « Prénom NOM » dans cette case.
  const parts = clean(nameCell?.nextElementSibling?.textContent).split(' ').filter(Boolean);
  const last = parts.filter((w) => w.length > 1 && w === w.toUpperCase());
  const firsts = parts.filter((w) => !last.includes(w));
  const full = tidyName([...last, ...firsts].join(' '));
  const v = after(/Date de validit\S* : (\d{2}\/\d{2}\/\d{4})/);
  const [dd, mm, yy] = v.split('/').map(Number);
  const checked = d.querySelector<HTMLInputElement>('input[name=liste_rouge][checked]')?.value;
  const mates = [...d.querySelectorAll('#listeamis td')]
    .map((td) => ({
      name: tidyName(td.textContent ?? ''),
      td:
        td
          .querySelector('a[href*="clients_amis-del.php"]')
          ?.getAttribute('href')
          ?.match(/td=(\w+)/)?.[1] ?? '',
    }))
    .filter((m) => m.name && m.td);
  return {
    first: firstName(full),
    full,
    status: clean(d.querySelector('.blockquote_joueurs b')?.textContent),
    validity: v ? new Date(yy, mm - 1, dd) : null,
    wallet: after(/porte-monnaie \S+ : ([\d\s,.]+)\s?€/i).replace(/\s/g, ''),
    carnets: after(/gratuit\S* et carnets :(.*?)Liste d'amis/i),
    friends: mates.map((m) => m.name),
    friendTd: Object.fromEntries(mates.map((m) => [m.name, m.td])),
    visibility: checked === '0' || checked === '1' || checked === '2' ? checked : null,
  };
}

/**
 * Réponse de l'autocomplétion du site : JSON `[{value: "NOM Pr&eacute;nom ", id}]`, ou `null` si rien.
 * Les accents arrivent en entités HTML : on les décode.
 */
export function parseMembers(text: string): Member[] {
  const list = JSON.parse(text) as { value?: string; id?: string }[] | null;
  return (list ?? [])
    .map((m) => ({ name: tidyName(clean(doc(m.value ?? '').body.textContent)), id: String(m.id ?? '') }))
    .filter((m) => m.name && /^\w+$/.test(m.id));
}

/**
 * Bloc « Mes réservations » (relevé le 16/12/2026) :
 * `<b>Samedi 19/12/2026 à 12:18</b>` puis, par ligne, `<a href="depart-suppression.php?id=…&p=1">🗑</a> 1 Tour - NOM Prénom`.
 */
export function parseReservations(html: string): ResaLine[] {
  const d = doc(html);
  const out: ResaLine[] = [];
  let date: Date | null = null;
  let time = '';
  const walk = d.createTreeWalker(d.body, 1 /* éléments */);
  for (let n = walk.nextNode() as Element | null; n; n = walk.nextNode() as Element | null) {
    const when = n.tagName === 'B' && clean(n.textContent).match(/(\d{2})\/(\d{2})\/(\d{4}) \S+ (\d{1,2}):(\d{2})/);
    if (when) {
      date = new Date(+when[3], +when[2] - 1, +when[1]);
      time = `${when[4].padStart(2, '0')}:${when[5]}`;
    }
    const del =
      n.tagName === 'A' && (n.getAttribute('href') ?? '').match(/depart-suppression\.php\?id=(\w+)&(?:amp;)?p=(\d+)/);
    if (del && date) {
      const name = clean(n.parentElement?.textContent).match(/-\s*(.+)$/)?.[1] ?? '';
      out.push({ id: del[1], p: +del[2], date, time, name: tidyName(name) });
    }
  }
  return out;
}

/** Compare deux noms sans tenir compte des accents, des majuscules ni de l'ordre des mots. */
/**
 * Le formulaire est mal imbriqué dans la page (DOMParser le coupe) : on le lit dans le texte brut.
 * null si le site ne propose pas « Réserver » (créneau complet, déjà inscrit…).
 */
export function parseBookForm(html: string): BookForm | null {
  const i = html.indexOf("action='depart-enregistrement.php'");
  if (i < 0) return null;
  const form = html.slice(i, html.indexOf('</form>', i));
  if (!form.includes('boutton_reserv')) return null;
  const attr = (tag: string, a: string) => tag.match(new RegExp(`${a}=['"]([^'"]*)`))?.[1];
  const fields: Record<string, string> = {};
  for (const [tag] of form.matchAll(/<input[^>]*>/g)) {
    const name = attr(tag, 'name');
    if (name && /type=['"]?hidden/.test(tag)) fields[name] = attr(tag, 'value') ?? '';
  }
  const seats = [...form.matchAll(/<select[^>]*name=['"](m\d)['"]/g)].map((m) => m[1]);
  const list = form.match(/<select[\s\S]*?<\/select>/)?.[0] ?? '';
  const friends = [...list.matchAll(/<option value=['"](\w+)['"][^>]*>([^<]*)/g)].map((m) => ({
    id: m[1],
    name: tidyName(clean(doc(m[2]).body.textContent)),
  }));
  return { fields, seats, friends };
}

/** Date locale au format du site (2026-12-22). */
export const isoDay = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function sameName(a: string, b: string): boolean {
  const key = (s: string) =>
    s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/\s+/).filter(Boolean).sort().join(' ');
  return !!a && key(a) === key(b);
}

/** Corps de formulaire encodé en ISO-8859-1, comme l'attend le site (accents dans un nom de famille). */
export function latin1Form(fields: Record<string, string>): string {
  const enc = (s: string) =>
    [...s]
      .map((c) => {
        const code = c.charCodeAt(0);
        if (code < 128) return encodeURIComponent(c);
        if (code < 256) return '%' + code.toString(16).toUpperCase().padStart(2, '0');
        return '%3F'; // hors Latin-1 : le site ne pourrait pas le lire de toute façon
      })
      .join('');
  return Object.entries(fields)
    .map(([k, v]) => `${enc(k)}=${enc(v)}`)
    .join('&');
}

// ---------- Transport ----------

const latin1 = (bytes: Uint8Array) => new TextDecoder('iso-8859-1').decode(bytes);
const fromBase64 = (b64: string) => Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0));

async function nativeRequest(path: string, body?: string): Promise<string> {
  const res = await CapacitorHttp.request({
    url: SITE + path,
    method: body === undefined ? 'GET' : 'POST',
    responseType: 'arraybuffer',
    headers: body === undefined ? {} : { 'Content-Type': 'application/x-www-form-urlencoded' },
    data: body,
    connectTimeout: 15000,
    readTimeout: 20000,
  });
  if (res.status >= 400) throw new Error(`Le site répond ${res.status}`);
  return latin1(fromBase64(res.data as string));
}

/** Dans un navigateur (développement), on lit des pages d'exemple : le site refuse les appels de la WebView. */
let demo: ((path: string, body?: string) => Promise<string>) | undefined;
async function request(path: string, body?: string): Promise<string> {
  if (Capacitor.isNativePlatform()) return nativeRequest(path, body);
  demo ??= (await import('./demo')).demoRequest;
  return demo(path, body);
}

/** GET d'une page qui demande d'être connecté. */
async function page(path: string): Promise<string> {
  const html = await request(path);
  if (!isLoggedIn(html)) throw new SessionLost();
  return html;
}

/**
 * Le site ne pose qu'un cookie de session (PHPSESSID, sans date) : Android l'efface quand l'app est tuée,
 * d'où la reconnexion à chaque lancement. On le réécrit avec une date pour qu'il survive ;
 * le site reste seul juge de sa validité (sinon : empreinte ou écran de connexion, comme avant).
 */
async function keepSession(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const id = (await CapacitorCookies.getCookies({ url: SITE }))['PHPSESSID'];
    if (!id) return;
    const expires = new Date(Date.now() + 30 * 86400000).toUTCString();
    await CapacitorCookies.setCookie({ url: SITE, key: 'PHPSESSID', value: id, path: '/', expires });
  } catch {
    // sans conséquence : on se reconnectera au prochain lancement, comme avant
  }
}

export const Site = {
  async isLoggedIn(): Promise<boolean> {
    return isLoggedIn(await request('index.php'));
  },
  /** Connexion membre. « souvenir » demande au site de garder la session longtemps. */
  async login(nom: string, passwd: string): Promise<boolean> {
    const form = { visonly: '', nom, passwd, souvenir: 'on', espace: '1', l: '', aff: '', id_produit: '' };
    await request('login-membres.php', latin1Form(form));
    const ok = await Site.isLoggedIn(); // seule preuve fiable : la page suivante propose « déconnexion »
    if (ok) await keepSession();
    return ok;
  },
  async logout(): Promise<void> {
    try {
      await request('logout-2.php');
    } finally {
      if (Capacitor.isNativePlatform()) await CapacitorCookies.clearAllCookies();
    }
  },
  async account(): Promise<Account> {
    const a = parseAccount(await page('index.php?aff=mes-infos'));
    void keepSession(); // à chaque lancement réussi, la date repart pour 30 jours
    return a;
  },
  async slots(p: number, jl: number): Promise<Slot[]> {
    return parsePlanning(await page(`index.php?aff=planning&p=${p}&jl=${jl}`));
  },

  async reservations(): Promise<ResaLine[]> {
    return parseReservations(await page('index.php'));
  },

  // ---------- Écritures : chacune est relue sur « Mon compte » pour vérifier que le site l'a prise ----------
  /** Membres dont « NOM Prénom » commence par `term` (le site ne cherche que depuis le début). */
  async searchMembers(term: string): Promise<Member[]> {
    const text = await request(`caisse-ajax_client.php?sans_ajout=1&ajoutlicence=0&term=${encodeURIComponent(term)}`);
    try {
      return parseMembers(text);
    } catch {
      if (!isLoggedIn(text)) throw new SessionLost();
      throw new Error('Réponse inattendue du site');
    }
  },
  async addFriend(m: Member): Promise<Account> {
    if (!/^\w+$/.test(m.id)) throw new Error('Membre inconnu');
    await request('clients_amis.php', latin1Form({ autocompletenom: m.name, autocompletenumcli: m.id }));
    const a = await Site.account();
    if (!a.friends.some((f) => sameName(f, m.name))) throw new Error("Le site n'a pas ajouté ce partenaire");
    return a;
  },
  /**
   * Licencié FFGolf d'un autre club (non abonné) : formulaire « Rechercher » de « Mon compte ».
   * Le site cherche la licence et l'ajoute aux amis s'il la trouve ; on juge sur la liste d'amis.
   */
  async addLicensee(nom: string, licence: string): Promise<Account> {
    const before = (await Site.account()).friends;
    await request('clients_ajout.php', latin1Form({ nom: nom.trim(), licence: licence.replace(/\s/g, '') }));
    const a = await Site.account();
    if (!a.friends.some((f) => !before.some((b) => sameName(b, f))))
      throw new Error('Licence introuvable : vérifie le nom de famille et le numéro');
    return a;
  },
  async removeFriend(name: string, td: string): Promise<Account> {
    if (!/^\w+$/.test(td)) throw new Error('Partenaire inconnu');
    await page(`clients_amis-del.php?td=${td}`).catch((e: unknown) => {
      if (e instanceof SessionLost) throw e; // autre réponse (redirection…) : on juge sur « Mon compte »
    });
    const a = await Site.account();
    if (a.friends.some((f) => sameName(f, name))) throw new Error("Le site n'a pas retiré ce partenaire");
    return a;
  },
  /** Formulaire « Réserver » d'un créneau ; null si le site ne le propose plus. */
  async bookForm(p: number, day: Date, time: string): Promise<BookForm | null> {
    return parseBookForm(await page(`index.php?aff=planning-ajout&d=${isoDay(day)}&h=${time}:00&p=${p}&c=1`));
  },
  /** Réserve comme le bouton « Réserver » du site, avec les amis choisis ; vérifié sur « Mes réservations ». */
  async book(form: BookForm, mates: Member[]): Promise<ResaLine[]> {
    if (mates.length > form.seats.length) throw new Error('Plus assez de places');
    const fields = { ...form.fields };
    form.seats.forEach((s, k) => (fields[s] = mates[k]?.id ?? ''));
    if (!isLoggedIn(await request('depart-enregistrement.php', latin1Form(fields)))) throw new SessionLost();
    const all = await Site.reservations();
    const time = (fields['heure'] ?? '').slice(0, 5);
    if (!all.some((l) => l.p === +fields['p'] && isoDay(l.date) === fields['jour'] && l.time === time))
      throw new Error("Le site n'a pas pris la réservation");
    return all;
  },
  /** Annule une ligne de réservation (comme la corbeille du site, après sa confirmation). */
  async cancel(line: ResaLine): Promise<ResaLine[]> {
    if (!/^\w+$/.test(line.id)) throw new Error('Réservation inconnue');
    await page(`depart-suppression.php?id=${line.id}&p=${line.p}`).catch((e: unknown) => {
      if (e instanceof SessionLost) throw e;
    });
    const left = await Site.reservations();
    if (left.some((l) => l.id === line.id)) throw new Error("Le site n'a pas annulé ce départ");
    return left;
  },
  /**
   * Visibilité : même formulaire que « Enregistrer » sur le site, mots de passe laissés vides
   * comme quand on ne clique pas « Modifier » (le site ne les change alors pas).
   */
  async setVisibility(v: '0' | '1' | '2'): Promise<Account> {
    await request('index.php', latin1Form({ aff: 'mes-infos', nmdp: '', nmdp2: '', valide: '1', liste_rouge: v }));
    const a = await Site.account();
    if (a.visibility !== v) throw new Error("Le site n'a pas enregistré ce choix");
    return a;
  },
};
