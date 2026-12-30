import { rankOf, suitOf, type Card } from './cards';

export const CATEGORIES = [
  'carte haute', 'paire', 'double paire', 'brelan', 'quinte',
  'couleur', 'full', 'carré', 'quinte flush',
] as const;

/** Rang le plus haut d'une quinte présente dans le masque, ou -1. L'as compte aussi comme un 1. */
function straightHigh(mask: number): number {
  for (let high = 12; high >= 4; high--) {
    const need = 0b11111 << (high - 4);
    if ((mask & need) === need) return high;
  }
  const wheel = (1 << 12) | 0b1111;
  return (mask & wheel) === wheel ? 3 : -1;
}

/** Score de la meilleure main de 5 cartes parmi 5 à 7. Plus grand = meilleur ; égal = partage. */
export function evaluate(cards: readonly Card[]): number {
  const counts = new Array<number>(13).fill(0);
  const suitMasks = [0, 0, 0, 0];
  const suitCounts = [0, 0, 0, 0];
  let mask = 0;
  for (const c of cards) {
    const r = rankOf(c);
    const s = suitOf(c);
    counts[r]++;
    suitMasks[s] |= 1 << r;
    suitCounts[s]++;
    mask |= 1 << r;
  }

  const score = (category: number, ranks: number[]) => {
    let v = category;
    for (let i = 0; i < 5; i++) v = v * 13 + (ranks[i] ?? 0);
    return v;
  };
  const top = (m: number, n: number, except: number[] = []) => {
    const out: number[] = [];
    for (let r = 12; r >= 0 && out.length < n; r--) if (m & (1 << r) && !except.includes(r)) out.push(r);
    return out;
  };

  const flushSuit = suitCounts.findIndex((n) => n >= 5);
  if (flushSuit >= 0) {
    const sf = straightHigh(suitMasks[flushSuit]);
    if (sf >= 0) return score(8, [sf]);
  }

  const quads: number[] = [];
  const trips: number[] = [];
  const pairs: number[] = [];
  for (let r = 12; r >= 0; r--) {
    if (counts[r] === 4) quads.push(r);
    else if (counts[r] === 3) trips.push(r);
    else if (counts[r] === 2) pairs.push(r);
  }

  if (quads.length) return score(7, [quads[0], ...top(mask, 1, [quads[0]])]);
  if (trips.length && (trips.length > 1 || pairs.length)) {
    return score(6, [trips[0], Math.max(trips[1] ?? -1, pairs[0] ?? -1)]);
  }
  if (flushSuit >= 0) return score(5, top(suitMasks[flushSuit], 5));
  const st = straightHigh(mask);
  if (st >= 0) return score(4, [st]);
  if (trips.length) return score(3, [trips[0], ...top(mask, 2, [trips[0]])]);
  if (pairs.length > 1) return score(2, [pairs[0], pairs[1], ...top(mask, 1, [pairs[0], pairs[1]])]);
  if (pairs.length) return score(1, [pairs[0], ...top(mask, 3, [pairs[0]])]);
  return score(0, top(mask, 5));
}

export const categoryOf = (score: number) => Math.floor(score / 13 ** 5);
export const handName = (cards: readonly Card[]) => CATEGORIES[categoryOf(evaluate(cards))];

/** Les cinq cartes qui font la meilleure main, parmi 5 à 7. */
export function bestFive(cards: readonly Card[]): Card[] {
  const target = evaluate(cards);
  const search = (kept: readonly Card[], from: number): Card[] | null => {
    if (kept.length === 5) return evaluate(kept) === target ? [...kept] : null;
    for (let i = from; i < kept.length; i++) {
      const found = search(kept.filter((_, j) => j !== i), i);
      if (found) return found;
    }
    return null;
  };
  return search(cards, 0)!;
}

/** Rangs groupés par importance : d'abord les cartes répétées, puis les plus hautes. */
const byWeight = (cards: readonly Card[]) => {
  const n = (c: Card) => cards.filter((o) => rankOf(o) === rankOf(c)).length;
  const wheel = [4, 8].includes(categoryOf(evaluate(cards))) && cards.some((c) => rankOf(c) === 0) && cards.some((c) => rankOf(c) === 12);
  const rank = (c: Card) => (wheel && rankOf(c) === 12 ? -1 : rankOf(c)); // dans A-2-3-4-5, l'as est la plus basse
  return [...cards].sort((a, b) => n(b) - n(a) || rank(b) - rank(a) || b - a);
};

export interface Described {
  /** Les cinq cartes, de la plus importante à la moins importante. */
  cards: Card[];
  /** Par exemple « paire de 10 » ou « quinte à la dame ». */
  text: string;
}

const NAMES = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'valet', 'dame', 'roi', 'as'];
const one = (r: number) => NAMES[r];
const many = (r: number) => (r === 12 || r < 9 ? NAMES[r] : `${NAMES[r]}s`);
const of = (r: number) => (r === 12 ? 'd’as' : `de ${many(r)}`);
const upTo = (r: number) => (r === 12 ? 'à l’as' : r === 10 ? 'à la dame' : `au ${one(r)}`);
const to = (r: number) => `aux ${many(r)}`;

/** Nomme la meilleure main. Avec `rival`, ajoute la carte qui les départage quand les deux portent le même nom. */
export function describe(all: readonly Card[], rival?: readonly Card[]): Described {
  const cards = byWeight(bestFive(all));
  const r = cards.map(rankOf);
  const text = [
    () => `${one(r[0])} en carte haute`,
    () => `paire ${of(r[0])}`,
    () => `double paire, ${many(r[0])} et ${many(r[2])}`,
    () => `brelan ${of(r[0])}`,
    () => `quinte ${upTo(r[0])}`,
    () => `couleur ${upTo(r[0])}`,
    () => `full ${to(r[0])} par les ${many(r[3])}`,
    () => `carré ${of(r[0])}`,
    () => `quinte flush ${upTo(r[0])}`,
  ][categoryOf(evaluate(all))]();
  if (rival) {
    const other = describe(rival);
    const i = r.findIndex((x, k) => x !== rankOf(other.cards[k]));
    if (other.text === text && i >= 0) return { cards, text: `${text}, kicker ${one(r[i])}` };
  }
  return { cards, text };
}

/** Part du pot espérée contre `opponents` mains au hasard, estimée par tirages. */
export function equity(hole: readonly Card[], board: readonly Card[], opponents: number, trials = 400): number {
  const known = new Set([...hole, ...board]);
  const rest: Card[] = [];
  for (let c = 0; c < 52; c++) if (!known.has(c)) rest.push(c);
  const need = opponents * 2 + 5 - board.length;
  let total = 0;
  for (let t = 0; t < trials; t++) {
    for (let i = 0; i < need; i++) {
      const j = i + Math.floor(Math.random() * (rest.length - i));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    const full = [...board, ...rest.slice(opponents * 2, need)];
    const mine = evaluate([...hole, ...full]);
    let ties = 1;
    let lost = false;
    for (let o = 0; o < opponents && !lost; o++) {
      const theirs = evaluate([rest[o * 2], rest[o * 2 + 1], ...full]);
      if (theirs > mine) lost = true;
      else if (theirs === mine) ties++;
    }
    if (!lost) total += 1 / ties;
  }
  return total / trials;
}
