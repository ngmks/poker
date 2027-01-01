import type { LevelId, StyleId } from '../../relay/src/roster';
import type { Decision, Insight } from '../session';
import { formatChips, h } from './dom';
import { miniEl } from './pieces';

const LEVEL: Record<LevelId, string> = { debutant: 'débutant', intermediaire: 'intermédiaire', avance: 'avancé', expert: 'expert' };
const STYLE: Record<StyleId, string> = {
  serre: 'serré', large: 'large', prudent: 'prudent', payeur: 'payeur', bluffeur: 'bluffeur', equilibre: 'équilibré',
};
const STREET = { preflop: 'Avant le flop', flop: 'Flop', turn: 'Tournant', river: 'Rivière' };

function moveText({ event: e }: Decision): string {
  const text = {
    fold: 'se couche', check: 'parole', call: `suit, ${formatChips(e.amount)}`,
    raise: `${e.opening ? 'mise' : 'relance à'} ${formatChips(e.to)}`,
  }[e.action];
  return e.allIn ? `${text}, tapis` : text;
}

const moveEl = (d: Decision, seats: readonly string[]) => h('section', { class: 'move' },
  h('header', {}, h('h3', {}, `${STREET[d.event.street]} : ${moveText(d)}`),
    !!d.board.length && h('span', { class: 'five' }, ...d.board.map(miniEl))),
  h('p', {}, `Pot ${formatChips(d.pot)}, ${d.call ? `${formatChips(d.call)} à suivre` : 'rien à suivre'}.`),
  ...d.steps.map((s) => h('div', { class: 'step' }, h('h4', {}, s.title),
    ...(s.lines ?? []).map((l) => h('p', {}, l)), !!s.raw && h('pre', {}, s.raw),
    !!s.raw?.startsWith('[system]') && h('p', {}, `Les sièges : ${seats.map((name, i) => `P${i + 1} ${name}`).join(', ')}.`))));

/** Contenu de la fenêtre ; `refresh` y ajoute les coups joués pendant qu'elle est ouverte, sans bouger la lecture. */
export function insightDialog(read: () => Insight | null): { body: HTMLElement; refresh: () => void } {
  const moves = h('div', { class: 'insight' });
  const none = h('p', {}, 'Aucune décision pour l’instant dans cette main. Ses coups s’ajouteront ici.');
  const first = read();
  const body = h('div', { class: 'insight' },
    first && h('div', { class: 'self' },
      h('p', {}, 'Niveau ', h('strong', {}, LEVEL[first.spec.level]), ', style ', h('strong', {}, STYLE[first.spec.style])),
      h('span', { class: 'five' }, ...first.cards.map(miniEl))),
    none, moves);
  const refresh = () => {
    const { decisions = [], seats = [] } = read() ?? {};
    moves.append(...decisions.slice(moves.childElementCount).map((d) => moveEl(d, seats)));
    none.hidden = decisions.length > 0;
  };
  refresh();
  return { body, refresh };
}
