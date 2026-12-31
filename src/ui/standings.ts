import type { Standing } from '../session';
import { dialog, formatChips, h } from './dom';

export const ordinal = (n: number) => (n === 1 ? '1er' : `${n}e`);

export function standingsDialog(standing: Standing, me: string, final = false): Promise<string> {
  const list = h('ol', { class: 'standings', role: 'list' }, ...standing.ranks.map((r) => h('li', { class: `${r.id === me ? 'me' : ''}${r.stack ? '' : ' gone'}` },
    h('span', {}, ordinal(r.place)), h('span', {}, r.id === me ? 'Toi' : r.name), h('span', {}, r.stack ? formatChips(r.stack) : 'Éliminé'))));
  const mine = standing.ranks.find((r) => r.id === me)!;
  const title = !final ? 'Classement' : mine.place === 1 ? 'Tournoi gagné !' : `Tu finis ${ordinal(mine.place)} sur ${standing.ranks.length}`;
  const answer = dialog(title, [list], [{ label: final ? 'Retour à l’accueil' : 'Fermer', value: 'ok', primary: true }]);
  // Ta ligne apparaît d'emblée au milieu de la liste.
  const line = list.querySelector<HTMLElement>('.me')!;
  list.scrollTop = line.offsetTop - (list.clientHeight - line.offsetHeight) / 2;
  return answer;
}
