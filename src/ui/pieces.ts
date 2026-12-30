import { cardName, rankLabel, suitOf, type Card } from '../engine/cards';
import { h } from './dom';
import { s } from './svg';

/** Trèfle, carreau, cœur, pique, dessinés pour être identiques sur tous les téléphones. */
const SUITS = [
  'M12 2a4.800 4.800 0 0 0-4.300 6.900A4.900 4.900 0 1 0 10.700 16c-.2 2.200-1 4-2.700 6h8c-1.700-2-2.500-3.800-2.700-6a4.900 4.900 0 1 0 3-7.100A4.800 4.800 0 0 0 12 2Z',
  'M12 1.500C14.200 5.500 17 9 20 12c-3 3-5.800 6.500-8 10.500C9.800 18.500 7 15 4 12c3-3 5.800-6.500 8-10.500Z',
  'M12 21.500C7 17 2.200 13.200 2.200 8.300 2.200 5 4.600 2.800 7.300 2.800c2 0 3.700 1.100 4.700 3 1-1.900 2.700-3 4.700-3 2.700 0 5.100 2.200 5.100 5.500 0 4.900-4.800 8.700-9.800 13.200Z',
  'M12 1.500C9.500 6 2.800 9.300 2.800 14c0 2.800 2 4.600 4.400 4.600 1.400 0 2.600-.6 3.500-1.600-.3 2-1.100 3.700-2.700 5.500h8c-1.600-1.800-2.400-3.500-2.700-5.500.9 1 2.100 1.600 3.500 1.600 2.400 0 4.400-1.800 4.400-4.600C21.200 9.300 14.500 6 12 1.500Z',
];
export const suitEl = (suit: number) => s('svg', { viewBox: '0 0 24 24', class: 'suit', 'aria-hidden': 'true' }, s('path', { d: SUITS[suit], fill: 'currentColor' }));

/** Carte face cachée. Son contenu n'entre dans la page qu'au moment où elle est retournée. */
export function cardEl(): HTMLElement {
  return h('span', { class: 'card', role: 'img', 'aria-label': 'carte cachée' }, h('span', { class: 'flip' }, h('span', { class: 'back' })));
}

export function reveal(el: HTMLElement, c: Card): void {
  if (el.dataset.card) return;
  el.dataset.card = String(c);
  el.setAttribute('aria-label', cardName(c));
  const suit = suitOf(c);
  el.firstElementChild!.append(h('span', { class: suit === 1 || suit === 2 ? 'face red' : 'face' },
    h('span', { class: 'index' }, h('b', {}, rankLabel(c)), suitEl(suit)), suitEl(suit)));
  void el.offsetWidth; // la face doit exister avant que la carte ne pivote
  el.classList.add('up');
}

/** Carte miniature, pour montrer une combinaison dans une ligne de texte. */
export const miniEl = (c: Card) => h('span', { class: suitOf(c) === 1 || suitOf(c) === 2 ? 'mini red' : 'mini', role: 'img', 'aria-label': cardName(c) }, rankLabel(c), suitEl(suitOf(c)));

const VALUES = [1000, 500, 100, 25, 5, 1];

/** Pile de jetons : les plus grosses valeurs d'abord, cinq jetons au plus. */
export function chipsEl(amount: number, max = 5): HTMLElement {
  const chips: HTMLElement[] = [];
  let rest = amount;
  for (const v of VALUES) {
    while (rest >= v && chips.length < max) {
      chips.push(h('i', { class: `chip v${v}` }));
      rest -= v;
    }
  }
  return h('span', { class: 'chips', 'aria-hidden': 'true' }, ...chips);
}
