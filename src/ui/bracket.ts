import type { Ranked, Standing } from '../session';
import { portrait } from './avatars';
import { formatChips, h } from './dom';
import { chipsEl } from './pieces';
import { s } from './svg';

export const ordinal = (n: number) => (n === 1 ? '1er' : `${n}e`);
const title = (tables: number) => (tables === 1 ? 'Finale' : `${tables} tables`);

/**
 * Tableau à la façon d'une phase finale : une colonne par étape, une case par table.
 * Dans chaque case, d'abord les joueurs encore en course, puis les éliminés avec leur place.
 */
export function bracket(now: Standing, me: string, faces: Record<string, string>): HTMLElement {
  const ranks = new Map(now.ranks.map((r) => [r.id, r]));
  const seen = new Set(now.stages.flat().flatMap((t) => t.seats));
  const box = (name: string, ids: readonly string[], passed: (r: Ranked) => boolean, moved: Record<string, number> = {}) => h('section', { class: 'game' },
    h('h4', {}, name),
    h('ul', {}, ...ids.map((id) => ranks.get(id)!).sort((a, b) => a.place - b.place).map((r) => {
      const pass = passed(r);
      return h('li', { class: `${r.id === me ? 'me ' : ''}${pass ? 'pass' : r.stack ? '' : 'lost'}` },
        h('span', {}, r.id === me ? 'Toi' : r.name),
        pass ? h('span', { role: 'img', 'aria-label': 'qualifié' }, '✓') : h('span', {}, r.stack ? formatChips(r.stack) : ordinal(r.place)),
        r.id in moved && h('small', {}, `→ table ${moved[r.id]}`));
    })));

  const cells: { el: HTMLElement; seats: readonly string[] }[][] = now.stages.map((stage, i) => {
    const next = new Set(now.stages[i + 1]?.flatMap((t) => t.seats));
    return stage.map((t) => ({ seats: t.seats, el: box(stage.length === 1 ? 'Table finale' : `Table ${t.no}`, t.seats, (r) => next.has(r.id), t.moved) }));
  });
  const rounds = cells.map((c, i) => ({ name: title(c.length), games: c.map((x) => x.el), live: i === cells.length - 1 }));
  // Éliminés d'avant l'historique (tournoi commencé avec une ancienne version).
  const early = now.ranks.filter((r) => !seen.has(r.id));
  if (early.length) rounds[0].games.push(box('Déjà éliminés', early.map((r) => r.id), () => false));

  for (let n = now.stages.at(-1)!.length - 1; n > 0; n--) {
    rounds.push({ name: title(n), games: Array.from({ length: n }, () => h('div', { class: 'game next' }, 'À venir')), live: false });
  }
  const winner = now.left === 1 ? now.ranks[0] : null;
  const crown = winner
    ? h('div', { class: 'champion' },
      winner.id === me ? chipsEl(3500) : h('span', { class: 'avatar' }, portrait(faces[winner.id])),
      h('strong', {}, winner.id === me ? 'Toi' : winner.name), h('span', {}, `${formatChips(winner.stack)} jetons`))
    : h('div', { class: 'game next' }, 'À venir');
  rounds.push({ name: 'Vainqueur', games: [crown], live: !!winner });
  if (winner) {
    cells.push([{ el: crown, seats: [winner.id] }]);
    rounds.at(-2)!.live = false;
  }

  const el = h('div', { class: 'bracket' }, ...rounds.map((r) => h('section', { class: `round${r.live ? ' live' : ''}` },
    h('h3', {}, r.name), h('div', { class: 'games' }, ...r.games))));
  paths.set(el, () => {
    el.querySelector('.paths')?.remove();
    const at = (x: HTMLElement) => {
      const [o, b] = [el.getBoundingClientRect(), x.getBoundingClientRect()];
      return { left: b.left - o.left, right: b.right - o.left, y: b.top - o.top + b.height / 2 };
    };
    // Un trait relie deux tables si au moins un joueur est passé de l'une à l'autre ; ton parcours est doré.
    const lines = cells.flatMap((from, i) => from.flatMap((a) => (cells[i + 1] ?? []).flatMap((b) => {
      const moved = a.seats.filter((id) => b.seats.includes(id));
      if (!moved.length) return [];
      const [p, q] = [at(a.el), at(b.el)];
      const mid = (p.right + q.left) / 2;
      return [s('path', { d: `M${p.right} ${p.y}H${mid}V${q.y}H${q.left}`, class: moved.includes(me) ? 'mine' : '' })];
    })));
    lines.sort((a, b) => Number(a.classList.contains('mine')) - Number(b.classList.contains('mine')));
    el.append(s('svg', { class: 'paths', width: 1, height: 1, 'aria-hidden': 'true' }, ...lines));
  });
  return el;
}

const paths = new WeakMap<HTMLElement, () => void>();
/** Les traits dépendent de la taille des cases : à appeler une fois le tableau affiché. */
export const drawPaths = (el: HTMLElement) => paths.get(el)?.();
