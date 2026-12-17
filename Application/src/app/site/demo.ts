/**
 * Pages d'exemple pour développer dans un navigateur (le site refuse les appels hors de l'app native)
 * et pour les tests. Même balisage que les vraies pages relevées le 17/12/2026, noms fictifs.
 */
export const DEMO_ME = { first: 'Yoann', last: 'MARTIN' };
const FRIENDS = ['BERNARD Léa', 'PETIT Thomas', 'DURAND Hugo', 'LEROY Sophie', 'MOREL Sylvain'];
const OTHERS = ['ROCHER Sarah', 'LEMOINE Sarah', 'BARBIER Paul', 'COLIN Anne', 'FAURE Olivier'];

let logged = false;
// État modifiable par les écritures de démo (partenaires, visibilité).
let friends = [...FRIENDS];
let visibility = '0';
const MEMBERS = [
  { value: 'BERNARD L&eacute;a ', id: 'm0' },
  { value: 'BLANC Micka&euml;l ', id: 'm1' },
  { value: 'BOYER Nadia ', id: 'm2' },
  { value: 'MERCIER Pauline ', id: 'm3' },
  { value: 'MASSON Yann ', id: 'm4' },
  { value: 'MOREL Sylvain ', id: 'm5' },
];
const ME = `${DEMO_ME.last} ${DEMO_ME.first}`;
// Mes réservations de démo : à J+2 je me suis inscrit avec Léa (2 lignes), à J+4 quelqu'un m'a inscrit (ma ligne seule).
const RESAS = [
  { id: '101', p: 1, jl: 2, time: '12:18', name: ME },
  { id: '102', p: 1, jl: 2, time: '12:18', name: FRIENDS[0] },
  { id: '103', p: 1, jl: 4, time: '10:34', name: ME },
];
const cancelled = new Set<string>();
const DAYS_FR = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];

export function homePage(): string {
  const blocks = [...new Set(RESAS.filter((r) => !cancelled.has(r.id)).map((r) => `${r.jl} ${r.time}`))].map((k) => {
    const [jl, time] = k.split(' ');
    const d = new Date();
    d.setDate(d.getDate() + +jl);
    const day = `${DAYS_FR[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    const lines = RESAS.filter((r) => !cancelled.has(r.id) && `${r.jl} ${r.time}` === k)
      .map(
        (r) =>
          `<div class="col-12 col-xs-12 " style=""><a href="depart-suppression.php?id=${r.id}&amp;p=${r.p}" onclick="return confirm('Supprimer ce départ ?');" class="btn btn-light btn-sm"><font color="red"><i class="far fa-trash-alt"></i></font></a> 1 Tour - ${r.name} &nbsp; &nbsp;</div>`,
      )
      .join('');
    return `<div class="row"><div class="col-12 col-xs-12 " style="border-bottom: solid 1px #dee2e6;"><b>${day} à ${time}</b></div>${lines}</div>`;
  });
  return `<html><body><a href='logout-2.php'>Déconnexion</a>${blocks.join('')}</body></html>`;
}

const plain = (s: string) =>
  s
    .replace(/&eacute;/g, 'é')
    .replace(/&euml;/g, 'ë')
    .trim();

export function accountPage(): string {
  const rows = friends
    .map(
      (n) =>
        `<tr><td><a href='clients_amis-del.php?td=d${FRIENDS.concat(MEMBERS.map((m) => plain(m.value))).indexOf(n)}'><button class='btn btn-danger btn-sm' type='button'><font color='white'><i class='fa fa-trash'></i></font></button></a> ${n}</td></tr>`,
    )
    .join('');
  return `<html><body><a href='logout-2.php'>Déconnexion</a><table>
<tr><td colspan=2><blockquote class='blockquote_joueurs'>Statut : <br><b>Membre Plein Temps Individuel</b><span class='d-inline d-sm-none'><br></span> Date de validit&eacute; : 01/03/2027<br></blockquote></td></tr>
<tr><td>Nom </td><td>${DEMO_ME.first} ${DEMO_ME.last} </td></tr>
<tr><td>Code postal </td><td>67000</td></tr></table>
<form method='post' action='index.php'><input type='hidden' name='aff' value='mes-infos'>
${['1', '2', '0'].map((v) => `<input type='radio' name='liste_rouge' value='${v}'${v === visibility ? ' checked' : ''}>`).join('')}</form>
Votre porte-monnaie électronique : 12,00€<br>
Liste de vos gratuités et carnets :10 x Entrainement Hiver 10 séances<br>
<b>Liste d'amis :</b><br><div id='listeamis'><div class='content'><table id='amireco'><tr><td>Nom</td></tr>${rows}</table></div></div>
</body></html>`;
}

/** Grille d'un jour : créneaux toutes les 8 min, remplissage pseudo-aléatoire stable. */
export function planningPage(p: number, jl: number): string {
  if (jl >= 10) return `<html><body><a href='logout-2.php'>x</a></body></html>`;
  let seed = (jl + 1) * 7919 + p * 13;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const d = new Date();
  d.setDate(d.getDate() + jl);
  const iso = d.toISOString().slice(0, 10);
  const rows: string[] = [];
  for (let m = 8 * 60 + 50; m <= 15 * 60 + 6; m += 8) {
    const h = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const here = RESAS.filter((x) => x.p === p && x.jl === jl && x.time === h);
    const r = here.length ? 1 : rnd();
    let taken = Math.floor(rnd() * 5);
    const names: string[] = [];
    if (r < 0.15) taken = 4;
    else
      for (let k = 0; k < taken; k++)
        names.push(
          rnd() < 0.3 ? FRIENDS[Math.floor(rnd() * FRIENDS.length)] : OTHERS[Math.floor(rnd() * OTHERS.length)],
        );
    if (here.length) {
      // à J+4 Léa joue aussi, mais c'est elle qui m'a inscrit : elle n'est pas dans mes lignes
      const ins = [...here.filter((x) => !cancelled.has(x.id)).map((x) => x.name), ...(jl === 4 ? [FRIENDS[0]] : [])];
      names.splice(0, names.length, ...ins);
      taken = ins.length;
    }
    const label =
      r < 0.15
        ? 'Départ du 1 - Indisponible'
        : names.length
          ? `Départ du 1  -  Joueurs : ${[...new Set(names)].map((n, i) => `${n} (${(12 + i * 7.5).toFixed(1)})`).join(', ')}`
          : 'Départ du 1';
    const balls = Array.from(
      { length: 4 },
      (_, k) => `<i class="fa fa-user ${k < taken ? 'bonhommesrouges' : 'bonhommes'}"></i>`,
    ).join('');
    rows.push(
      `<tr class="tranche " id="-" onclick="document.location.href='index.php?aff=planning-ajout&amp;d=${iso}&amp;h=${h}:00&amp;p=${p}&amp;c=1';"><td><table class="table table-condensed"><tbody><tr><td class="horaire" align="l">${h}</td><td align="left"><span class="d-inline d-sm-none">du 1</span><span class="d-none d-sm-inline">${label}</span></td><td class="horaire ">${balls}</td></tr></tbody></table></td></tr>`,
    );
  }
  return `<html><body><a href='logout-2.php'>x</a><table>${rows.join('')}</table></body></html>`;
}

const PUBLIC = `<html><body><form method='post' action='login-membres.php'><input name='nom'><input name='passwd' type='password'></form></body></html>`;

const jlOf = (iso: string) =>
  Math.round((new Date(`${iso}T00:00`).getTime() - new Date().setHours(0, 0, 0, 0)) / 86400000);

/** Même balisage que la page « Réserver » du site : une liste d'amis par place libre en plus de la mienne. */
export function bookPage(iso: string, time: string, p: number): string {
  const row = planningPage(p, jlOf(iso)).match(new RegExp(`${time}</td>[\\s\\S]*?</tr>`))?.[0] ?? '';
  const free = (row.match(/bonhommes"/g) ?? []).length;
  const all = FRIENDS.concat(MEMBERS.map((m) => plain(m.value)));
  const list = (k: number) =>
    `<select class='form-select' name='m${k}' id='s${k}'><option value='' id='initial${k}'>Ajouter un ami</option>${friends
      .map(
        (n) =>
          `<option value='${1000 + all.indexOf(n)}' class='m${k}' id='u${k}-${1000 + all.indexOf(n)}' >${n}</option>`,
      )
      .join('')}</select>`;
  const seats = Array.from({ length: Math.max(0, free - 1) }, (_, k) => list(k + 1)).join('');
  const button = free ? `<button type="submit" class="btn btn-success" id='boutton_reserv'>Réserver</button>` : '';
  return `<html><body><a href='logout-2.php'>x</a><blockquote><form method=post action='depart-enregistrement.php'> <input type=hidden name='jour' value='${iso}'> <input type=hidden name='heure' value='${time}:00'> <input type=hidden name='p' value='${p}'> <input type=hidden name='frequence' value='8'> </blockquote>${seats}${button}<input type=hidden name='par' value='1'> </form></body></html>`;
}

export async function demoRequest(path: string, body?: string): Promise<string> {
  await new Promise((r) => setTimeout(r, 120));
  if (path.startsWith('login-membres.php')) {
    logged = /passwd=.+/.test(body ?? '');
    return PUBLIC;
  }
  if (path.startsWith('logout-2.php')) logged = false;
  if (!logged) return PUBLIC;
  if (path.includes('aff=mes-infos')) return accountPage();
  if (path === 'index.php') return homePage();
  const cancel = path.match(/depart-suppression\.php\?id=(\w+)/);
  if (cancel) {
    cancelled.add(cancel[1]);
    return homePage();
  }
  const all = FRIENDS.concat(MEMBERS.map((m) => plain(m.value)));
  const term = path.match(/caisse-ajax_client\.php.*term=([^&]*)/);
  if (term) {
    const t = decodeURIComponent(term[1]).toLowerCase();
    const hits = MEMBERS.filter((m) => plain(m.value).toLowerCase().startsWith(t));
    return hits.length ? JSON.stringify(hits.map((m) => ({ ...m, desc: ' ', licence_ffg: null }))) : 'null';
  }
  const add = (body ?? '').match(/autocompletenumcli=m(\d+)/);
  if (path.startsWith('clients_amis.php') && add) {
    const n = plain(MEMBERS[+add[1]].value);
    if (!friends.includes(n)) friends.push(n);
    return accountPage();
  }
  if (path.startsWith('clients_ajout.php')) {
    const f = new URLSearchParams(body ?? '');
    // démo : la licence 1234567 existe, au nom de GARNIER Julie (fictif)
    if (f.get('licence') === '1234567' && /^garnier$/i.test(f.get('nom') ?? '') && !friends.includes('GARNIER Julie'))
      friends.push('GARNIER Julie');
    return accountPage();
  }
  const del = path.match(/clients_amis-del\.php\?td=d(\d+)/);
  if (del) {
    friends = friends.filter((f) => f !== all[+del[1]]);
    return accountPage();
  }
  const vis = (body ?? '').match(/liste_rouge=([012])/);
  if (vis) {
    visibility = vis[1];
    return accountPage();
  }
  const form = path.match(/aff=planning-ajout&d=([\d-]+)&h=(\d\d:\d\d)/);
  if (form) return bookPage(form[1], form[2], +(path.match(/&p=(\d)/)?.[1] ?? 1));
  if (path.startsWith('depart-enregistrement.php')) {
    const f = new URLSearchParams(body ?? '');
    const jl = jlOf(f.get('jour') ?? '');
    const time = (f.get('heure') ?? '').slice(0, 5);
    const p = +(f.get('p') ?? 1);
    const ids = ['m1', 'm2', 'm3'].map((k) => f.get(k)).filter((v): v is string => !!v);
    for (const n of [ME, ...ids.map((id) => all[+id - 1000])])
      RESAS.push({ id: String(200 + RESAS.length), p, jl, time, name: n });
    return homePage();
  }
  const m = path.match(/aff=planning&p=(\d)&jl=(\d+)/);
  if (m) return planningPage(+m[1], +m[2]);
  return `<html><body><a href='logout-2.php'>x</a></body></html>`;
}
