import { failKind } from './bio';
import { accountPage, homePage, planningPage } from './demo';
import {
  isLoggedIn,
  latin1Form,
  parseAccount,
  parseMembers,
  parsePlanning,
  parseBookForm,
  parseReservations,
  sameName,
  tidyName,
} from './site';

// Balisage copié des vraies pages du site (17/12/2026), noms fictifs.
const ROW = (time: string, label: string, red: number) =>
  `<tr class="tranche " id="-" onclick="document.location.href='index.php?aff=planning-ajout&amp;d=2026-12-20&amp;h=${time}:00&amp;p=1&amp;c=1';"><td><table class="table table-condensed"><tbody><tr><td class="horaire" align="l" style="vertical-align: middle">${time}</td><td align="left" style="vertical-align: middle"><span class="d-inline d-sm-none">du 1</span><span class="d-none d-sm-inline">${label}</span></td><td class="horaire " style="vertical-align: middle">${Array.from({ length: 4 }, (_, k) => `<i class="fa fa-user ${k < red ? 'bonhommesrouges' : 'bonhommes'}"></i>`).join('')}</td></tr></tbody></table></td></tr>`;

describe('site', () => {
  it('reconnaît une page connectée', () => {
    expect(isLoggedIn("<a href='logout-2.php'>")).toBe(true);
    expect(isLoggedIn("<form action='login-membres.php'>")).toBe(false);
  });

  it('lit la grille des départs', () => {
    const html = `<table>${[
      ROW('08:50', 'Départ du 1 - Indisponible', 4),
      ROW('08:58', 'Départ du 1', 0),
      ROW('09:06', 'Départ du 1  -  Joueurs : ROCHER Sarah (54.0), LEMOINE Jean-Paul (34.0)', 2),
      ROW('09:14', 'Départ du 1  -  Joueurs : COLIN Anne (PRO)', 1),
    ].join('')}</table>`;
    const s = parsePlanning(html);
    expect(s.map((x) => [x.time, x.taken])).toEqual([
      ['08:50', 4],
      ['08:58', 0],
      ['09:06', 2],
      ['09:14', 1],
    ]);
    expect(s[2].players).toEqual([
      { name: 'Rocher Sarah', idx: '54.0' },
      { name: 'Lemoine Jean-Paul', idx: '34.0' },
    ]);
    expect(s[3].players[0].idx).toBe('PRO');
  });

  it('lit « Mon compte »', () => {
    const a = parseAccount(accountPage());
    expect(a.full).toBe('Martin Yoann');
    expect(a.first).toBe('Yoann');
    expect(a.status).toBe('Membre Plein Temps Individuel');
    expect(a.validity).toEqual(new Date(2027, 2, 1));
    expect(a.wallet).toBe('12,00');
    expect(a.carnets).toBe('10 x Entrainement Hiver 10 séances');
    expect(a.friends[0]).toBe('Bernard Léa');
    expect(a.friends.length).toBe(5);
    expect(a.visibility).toBe('0');
  });

  it('retrouve mon nom dans une grille, quel que soit son rang', () => {
    const mine = Array.from({ length: 10 }, (_, jl) => parsePlanning(planningPage(1, jl)))
      .flat()
      .filter((s) => s.players.some((p) => sameName(p.name, 'Martin Yoann')));
    expect(mine.length).toBeGreaterThan(0);
  });

  it('compare et range les noms', () => {
    expect(tidyName('REBOH Jean-phillipe')).toBe('Reboh Jean-Phillipe');
    expect(sameName('Lefèvre Léa', 'LEFEVRE Lea')).toBe(true);
    expect(sameName('Martin Yoann', 'Yoann MARTIN')).toBe(true);
    expect(sameName('', '')).toBe(false);
  });

  it('encode le formulaire de connexion en ISO-8859-1', () => {
    expect(latin1Form({ nom: 'Lefèvre', passwd: 'a&b c' })).toBe('nom=Lef%E8vre&passwd=a%26b%20c');
  });

  it("classe les erreurs d'empreinte : fenêtre fermée = réessayer, empreintes changées = relier", () => {
    expect(failKind('16')).toBe('retry');
    expect(failKind(10)).toBe('retry');
    expect(failKind('4')).toBe('locked');
    expect(failKind('21')).toBe('reset');
    expect(failKind(undefined)).toBe('other');
  });

  it("lit l'autocomplétion du site : entités HTML décodées, null = aucun résultat", () => {
    expect(parseMembers('[{"value":"BLANC Micka&euml;l ","desc":" ","id":"0a1f","licence_ffg":null}]')).toEqual([
      { name: 'Blanc Mickaël', id: '0a1f' },
    ]);
    expect(parseMembers('null')).toEqual([]);
    expect(parseMembers('[{"value":"X Y","id":"../x"}]')).toEqual([]);
  });

  it('garde le lien de retrait de chaque partenaire', () => {
    const a = parseAccount(accountPage());
    expect(Object.keys(a.friendTd)).toEqual(a.friends);
    expect(Object.values(a.friendTd).every((td) => /^\w+$/.test(td))).toBe(true);
  });

  it('lit « Mes réservations » (balisage relevé le 16/12/2026, nom fictif)', () => {
    const html = `<div class="row"><div class="col-12 col-xs-12 " style="border-bottom: solid 1px #dee2e6;margin-top: 15px!important;"><b>Samedi 19/12/2026 à 12:18</b></div><div class="col-12 col-xs-12 " style=""><a href="depart-suppression.php?id=1400001&amp;p=1" onclick="return confirm('Supprimer ce départ ?');" class="btn btn-light btn-sm"><font color="red"><i class="far fa-trash-alt"></i></font></a> 1 Tour - DUPONT-MARTIN Jean &nbsp; &nbsp;</div></div>`;
    expect(parseReservations(html)).toEqual([
      { id: '1400001', p: 1, date: new Date(2026, 11, 19), time: '12:18', name: 'Dupont-Martin Jean' },
    ]);
    expect(parseReservations(homePage()).map((l) => l.id)).toEqual(['101', '102', '103']);
  });

  it('lit le formulaire « Réserver » (balisage relevé le 17/12/2026, noms fictifs)', () => {
    const opts = (k: number) =>
      `<select class='form-select' name='m${k}' style='border: none!important;' onChange='verif();decompte("s${k}");' id='s${k}'><option value='' id='initial${k}'>Ajouter un ami</option><option value='22364' class='m${k} k22364' id='u${k}-22364' >DUPONT-MARTIN Jean</option><option value='27677' class='m${k} k27677' id='u${k}-27677' >L&Eacute;GER Anne</option></select>`;
    const html = `<blockquote class='blockquote_haut'><form method=post action='depart-enregistrement.php'> <input type=hidden name='jour' value='2026-12-22'> <input type=hidden name='heure' value='09:06:00'> <input type=hidden name='p' value='1'> <input type=hidden name='frequence' value='8'> <a href='index.php?aff=planning-ajout&d=2026-12-22&h=09:06:00&p=1&c=1&i=1'><button type='button'>1 Tour</button></a> </blockquote><div class='row'><blockquote class='blockquote_joueurs'>${opts(1)}</blockquote><blockquote class='blockquote_joueurs'>${opts(2)}</blockquote><blockquote class='blockquote_pasok'>PETIT Paul<br>Index : 27.0</blockquote></div><button type="submit" class="btn btn-success" id='boutton_reserv'>Réserver</button><input type=hidden name='par' value='1'> </form>`;
    expect(parseBookForm(html)).toEqual({
      fields: { jour: '2026-12-22', heure: '09:06:00', p: '1', frequence: '8', par: '1' },
      seats: ['m1', 'm2'],
      friends: [
        { id: '22364', name: 'Dupont-Martin Jean' },
        { id: '27677', name: 'Léger Anne' },
      ],
    });
    expect(parseBookForm(html.replace("id='boutton_reserv'", ''))).toBeNull();
  });
});
