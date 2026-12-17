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
    const r = rnd();
    let taken = Math.floor(rnd() * 5);
    const names: string[] = [];
    if (r < 0.15) taken = 4;
    else
      for (let k = 0; k < taken; k++)
        names.push(
          rnd() < 0.3 ? FRIENDS[Math.floor(rnd() * FRIENDS.length)] : OTHERS[Math.floor(rnd() * OTHERS.length)],
        );
    if (p === 1 && ((jl === 2 && h === '12:18') || (jl === 4 && h === '10:34'))) {
      taken = Math.max(taken, 2);
      names.splice(0, 2, `${DEMO_ME.last} ${DEMO_ME.first}`, FRIENDS[0]);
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

export async function demoRequest(path: string, body?: string): Promise<string> {
  await new Promise((r) => setTimeout(r, 120));
  if (path.startsWith('login-membres.php')) {
    logged = /passwd=.+/.test(body ?? '');
    return PUBLIC;
  }
  if (path.startsWith('logout-2.php')) logged = false;
  if (!logged) return PUBLIC;
  if (path.includes('aff=mes-infos')) return accountPage();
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
  const m = path.match(/aff=planning&p=(\d)&jl=(\d+)/);
  if (m) return planningPage(+m[1], +m[2]);
  return `<html><body><a href='logout-2.php'>x</a></body></html>`;
}
