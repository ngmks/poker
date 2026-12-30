import { parseCards } from '../engine/cards';
import { dialog, h } from './dom';
import { miniEl } from './pieces';

const ORDER: [string, string, string][] = [
  ['Quinte flush', 'cinq cartes qui se suivent, même couleur', '9s 8s 7s 6s 5s'],
  ['Carré', 'quatre cartes identiques', 'Kh Ks Kd Kc 4h'],
  ['Full', 'un brelan et une paire', 'Jh Js Jd 8c 8h'],
  ['Couleur', 'cinq cœurs, ou cinq piques, etc.', 'Ah Jh 9h 6h 2h'],
  ['Quinte', 'cinq cartes qui se suivent', 'Qh Jc Ts 9d 8d'],
  ['Brelan', 'trois cartes identiques', '7h 7s 7d Kc 2h'],
  ['Double paire', 'deux paires', 'Qs Qd 5c 5h 9s'],
  ['Paire', 'deux cartes identiques', 'Tc Ts Ac Qh Jc'],
  ['Carte haute', 'rien de tout cela', 'Ad Js 8c 5h 3s'],
];

/** Rappel des combinaisons, de la plus forte à la plus faible. */
export const helpDialog = () => dialog('Quelle main bat laquelle ?', [
  h('p', {}, 'De la plus forte à la plus faible. Chacun garde ses cinq meilleures cartes parmi les siennes et celles du tableau.'),
  h('ol', { class: 'order' }, ...ORDER.map(([name, what, cards]) => h('li', {},
    h('span', { class: 'who' }, h('strong', {}, name), h('span', { class: 'what' }, what)),
    h('span', { class: 'five' }, ...parseCards(cards).map(miniEl))))),
  h('p', {}, h('strong', {}, 'L’as'), ' est la carte la plus haute. Il ne compte comme la plus basse que dans la quinte A, 2, 3, 4, 5.'),
  h('p', {}, h('strong', {}, 'À tapis'), ', tu ne peux gagner chez chaque joueur que l’équivalent de ta mise. Le surplus forme un pot annexe, disputé par les autres.'),
], [{ label: 'Compris', value: 'ok', primary: true }]);
