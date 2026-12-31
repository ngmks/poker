import type { Standing, Table } from '../session';
import { dialog, formatChips, h } from './dom';
import { wait } from './motion';

export const ordinal = (n: number) => (n === 1 ? '1er' : `${n}e`);

const rows = (standing: Standing, me: string) => standing.ranks.map((r) => h('li', { class: `${r.id === me ? 'me' : ''}${r.stack ? '' : ' gone'}` },
  h('span', {}, ordinal(r.place)), h('span', {}, r.id === me ? 'Toi' : r.name), h('span', {}, r.stack ? formatChips(r.stack) : 'Éliminé')));

export function standingsDialog(standing: Standing, me: string): Promise<string> {
  const list = h('ol', { class: 'standings', role: 'list' }, ...rows(standing, me));
  const answer = dialog('Classement', [list], [{ label: 'Fermer', value: 'ok', primary: true }]);
  // Ta ligne apparaît d'emblée au milieu de la liste.
  const line = list.querySelector<HTMLElement>('.me')!;
  list.scrollTop = line.offsetTop - (list.clientHeight - line.offsetHeight) / 2;
  return answer;
}

/** Temps laissé à chaque main pour voir le classement bouger. */
const PACE = 70;

/** Fin de ton tournoi : s'il reste des joueurs, ils continuent sous tes yeux jusqu'au vainqueur. */
export async function finalDialog(session: Table, me: string): Promise<void> {
  const place = session.standing!.ranks.find((r) => r.id === me)!.place;
  const state = h('p', { class: 'standings-state' });
  const list = h('ol', { class: 'standings', role: 'list' });
  const show = () => {
    const now = session.standing!;
    state.textContent = now.left > 1 ? `Le tournoi continue : main ${session.handNo}, ${now.left} joueurs en jeu`
      : place === 1 ? 'Tu as tous les jetons.' : `${now.ranks[0].name} gagne le tournoi.`;
    const at = list.scrollTop;
    list.replaceChildren(...rows(now, me));
    list.scrollTop = at;
  };
  show();
  let open = true;
  const answer = dialog(place === 1 ? 'Tournoi gagné !' : `Tu finis ${ordinal(place)} sur ${session.standing!.ranks.length}`,
    [state, list], [{ label: 'Retour à l’accueil', value: 'ok', primary: true }]).then(() => { open = false; });
  if (place > 1) {
    for (let more = true; open && more;) {
      await wait(PACE);
      more = session.playOn!();
      show();
    }
  }
  await answer;
}
