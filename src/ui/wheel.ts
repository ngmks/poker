import { betTo } from '../engine/hand';
import { formatChips, h } from './dom';

export interface Size { to: number; label: string }

/** Montants proposés par la roulette : pas fins au début, plus larges ensuite, avec demi-pot et pot au jeton de 5 le plus proche, et tapis exact. */
export function raiseSizes(min: number, max: number, unit: number, half: number, pot: number): Size[] {
  const first = betTo(min, { min, max });
  const marks = new Map<number, string>([[max, 'Tapis']]);
  for (const [v, label] of [[pot, 'Pot'], [half, '½ pot']] as const) {
    const to = betTo(v, { min, max });
    if (v >= min && to < max && !marks.has(to)) marks.set(to, label);
  }
  if (!marks.has(first)) marks.set(first, 'Min');
  const all = new Set(marks.keys());
  for (let v = first; v < max;) {
    const step = unit * ([1, 2, 5, 10, 20, 50].find((k) => k * unit >= v * 0.08) ?? 100);
    v = (Math.floor(v / step) + 1) * step;
    // Trop proche d'un montant repère, un pas ordinaire n'apporte rien.
    if (v < max && ![...marks.keys()].some((m) => Math.abs(m - v) < step / 2)) all.add(v);
  }
  return [...all].sort((a, b) => a - b).map((to) => ({ to, label: marks.get(to) ?? '' }));
}

const ROW = 46; // hauteur d'une ligne, comme .wheel span dans style.css

/** Roulette verticale. Le défilement est celui du téléphone : inertie et arrêt sur chaque montant. */
export function wheel(sizes: Size[], onchange: (s: Size) => void): HTMLElement {
  const rows = sizes.map((s, i) => h('span', { onclick: () => go(i) }, h('b', {}, formatChips(s.to)), !!s.label && h('small', {}, s.label)));
  const list = h('div', {
    class: 'wheel', role: 'slider', tabindex: 0, 'aria-label': 'Montant', 'aria-orientation': 'vertical',
    'aria-valuemin': sizes[0].to, 'aria-valuemax': sizes[sizes.length - 1].to,
  }, ...rows);
  let at = -1;
  const go = (i: number) => list.scrollTo({ top: Math.min(rows.length - 1, Math.max(0, i)) * ROW, behavior: 'smooth' });
  const read = () => {
    const i = Math.min(rows.length - 1, Math.max(0, Math.round(list.scrollTop / ROW)));
    if (i === at) return;
    rows[at]?.classList.remove('on');
    rows[i].classList.add('on');
    at = i;
    list.setAttribute('aria-valuenow', String(sizes[i].to));
    list.setAttribute('aria-valuetext', `${formatChips(sizes[i].to)} ${sizes[i].label}`.trim());
    onchange(sizes[i]);
  };
  list.addEventListener('scroll', read, { passive: true });
  list.addEventListener('keydown', (e) => {
    const to = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, PageDown: at + 5, PageUp: at - 5, Home: 0, End: rows.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    go(to);
  });
  read();
  return h('div', { class: 'drum' }, list);
}
