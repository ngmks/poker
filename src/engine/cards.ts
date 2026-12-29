/** Une carte est un entier de 0 à 51 : rang = carte >> 2 (0 = deux, 12 = as), couleur = carte & 3. */
export type Card = number;

export const RANKS = '23456789TJQKA';
export const SUITS = 'cdhs'; // trèfle, carreau, cœur, pique

export const rankOf = (c: Card) => c >> 2;
export const suitOf = (c: Card) => c & 3;

export function parseCard(text: string): Card {
  const r = RANKS.indexOf(text[0]);
  const s = SUITS.indexOf(text[1]);
  if (r < 0 || s < 0 || text.length !== 2) throw new Error(`Carte invalide : ${text}`);
  return r * 4 + s;
}

export const parseCards = (text: string) => text.split(' ').map(parseCard);
export const cardCode = (c: Card) => RANKS[rankOf(c)] + SUITS[suitOf(c)];

const RANK_LABELS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'V', 'D', 'R', 'A'];
// U+FE0E force l'affichage en texte : sans lui, iOS dessine des emojis.
const SUIT_SYMBOLS = ['♣\uFE0E', '♦\uFE0E', '♥\uFE0E', '♠\uFE0E'];
const SUIT_NAMES = ['trèfle', 'carreau', 'cœur', 'pique'];
const RANK_NAMES = ['deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'valet', 'dame', 'roi', 'as'];

export const rankLabel = (c: Card) => RANK_LABELS[rankOf(c)];
export const suitSymbol = (c: Card) => SUIT_SYMBOLS[suitOf(c)];
export const cardLabel = (c: Card) => rankLabel(c) + suitSymbol(c);
export const cardName = (c: Card) => `${RANK_NAMES[rankOf(c)]} de ${SUIT_NAMES[suitOf(c)]}`;

/** Entier uniforme dans [0, n[, tiré du générateur cryptographique, sans biais de modulo. */
export function randomInt(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return buf[0] % n;
}

export function shuffledDeck(rand: (n: number) => number = randomInt): Card[] {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) {
    const j = rand(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}
