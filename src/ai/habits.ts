import type { Habits } from '../../relay/src/roster';
import type { Card } from '../engine/cards';
import { categoryOf, evaluate } from '../engine/evaluate';
import type { Hand } from '../engine/hand';

export type HabitBook = Record<string, Habits>;
const blank = (): Habits => ({ hands: 0, played: 0, raised: 0, faced: 0, folded: 0, shown: 0, bluffs: 0 });

/** Une main « à soi » fait mieux que ce que le tableau donne à tout le monde ; un kicker ne suffit pas. */
export function improvesBoard(cards: readonly Card[], board: readonly Card[]): boolean {
  const [mine, shared] = [evaluate([...cards, ...board]), evaluate(board)];
  const kind = categoryOf(mine);
  return kind > categoryOf(shared) || (kind >= 4 && mine > shared);
}

/** Ajoute une main terminée au carnet, à partir des seuls événements publics. */
export function observe(book: HabitBook, hand: Hand): HabitBook {
  const next: HabitBook = { ...book };
  for (const { id } of hand.seats) {
    const mine = hand.events.filter((e) => e.type === 'action').filter((e) => e.id === id);
    const pre = mine.filter((e) => e.street === 'preflop');
    const post = mine.filter((e) => e.street !== 'preflop');
    const show = hand.events.find((e) => e.type === 'show' && e.id === id);
    const riverBet = post.some((e) => e.street === 'river' && e.action === 'raise');
    const h = { ...(book[id] ?? blank()) };
    h.hands++;
    if (pre.some((e) => e.action === 'call' || e.action === 'raise')) h.played++;
    if (pre.some((e) => e.action === 'raise')) h.raised++;
    h.faced += post.filter((e) => e.action === 'fold' || e.action === 'call' || (e.action === 'raise' && !e.opening)).length;
    h.folded += post.filter((e) => e.action === 'fold').length;
    if (riverBet && show?.type === 'show') {
      h.shown++;
      if (!improvesBoard(show.cards, hand.board)) h.bluffs++;
    }
    next[id] = h;
  }
  return next;
}
