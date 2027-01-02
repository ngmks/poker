import { MARKS, marksOf, toggleMark, type MarkId } from '../marks';
import { dialog, h } from './dom';

/** Marqueurs visibles à la table ; les suivants sont comptés. */
const VISIBLE = 2;

/** Fenêtre où l'on pose et retire les marqueurs d'un joueur. Rien n'y dit s'ils sont justes. */
function marksDialog(name: string, changed: () => void): Promise<string> {
  const on = new Set(marksOf(name));
  const buttons = (Object.keys(MARKS) as MarkId[]).map((id) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(on.has(id)), onclick: () => {
      toggleMark(name, id);
      b.setAttribute('aria-pressed', String(marksOf(name).includes(id)));
      changed();
    } }, h('strong', {}, MARKS[id][0]), h('span', {}, MARKS[id][1]));
    return b;
  });
  return dialog(`Tes marqueurs pour ${name}`, [
    h('p', {}, 'Touche ceux qui lui ressemblent. Tu les retrouveras à chaque partie avec ce joueur.'),
    h('div', { class: 'marks', role: 'group', 'aria-label': 'Marqueurs' }, ...buttons),
  ], [{ label: 'Fermer', value: 'ok', primary: true }]);
}

/** Étiquettes près d'un joueur ; toute sa place se touche pour les modifier. */
export function marksButton(name: string): HTMLElement {
  const tags = h('span', { class: 'tags' });
  const el = h('button', { type: 'button', class: 'mark', onclick: () => void marksDialog(name, draw) }, tags);
  const draw = () => {
    const labels = marksOf(name).map((id) => MARKS[id][0]);
    const more = labels.length - VISIBLE;
    tags.replaceChildren(...(labels.length
      ? labels.slice(0, VISIBLE).map((l, i) => h('span', { class: 'tag' }, l, more > 0 && i === VISIBLE - 1 && h('b', {}, ` +${more}`)))
      : [h('span', { class: 'tag none' }, '+')]));
    el.setAttribute('aria-label', `Marqueurs de ${name} : ${labels.join(', ') || 'aucun'}. Modifier`);
  };
  draw();
  return el;
}
