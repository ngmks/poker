import { HABITS, HANDS, LEVELS, MOVES, NOTES, STREETS, STYLES, type Dilemma, type Habits, type LevelId, type StyleId, type Verdict } from './roster';

const TEMPER: Record<StyleId, string> = {
  serre: 'tight and patient: you wait for strong hands, then bet them hard, and distrust big bets',
  large: 'loose and aggressive: you play many hands and keep the pressure on',
  prudent: 'cautious: you avoid big pots without a very strong hand and rarely raise',
  payeur: 'a curious calling station: you hate folding and rarely raise',
  bluffeur: 'a daring bluffer: you attack weakness and love stealing pots',
  equilibre: 'balanced and observant',
};
const SKILL: Record<LevelId, string> = {
  debutant: 'A beginner, you mostly look at your own cards and trust your feelings.',
  intermediaire: 'With some experience, you compare the price to your chances.',
  avance: 'Experienced, you ask what their bets and habits say they hold.',
  expert: 'An expert, you read their likely hands from every bet and habit, and exploit them.',
};

const CARD = '[2-9TJQKA][cdhs]';
const HOLE = new RegExp(`^${CARD} ${CARD}$`);
const BOARD = new RegExp(`^(${CARD}( ${CARD}){2,4})?$`);
const isInt = (n: unknown, max = 1e6): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;
const isIn = (list: readonly string[], v: unknown) => typeof v === 'string' && list.includes(v);
const list = (v: unknown, max: number, ok: (x: any) => boolean) => Array.isArray(v) && v.length <= max && v.every(ok);
const isPair = (v: any) => Array.isArray(v) && v.length === 2 && isInt(v[0]) && isInt(v[1]);

/** N'accepte que des nombres, des cartes et des mots connus : aucun texte libre n'atteint le modèle. */
export function parseDilemma(raw: string): Dilemma | null {
  let b: any;
  try {
    b = JSON.parse(raw);
  } catch {
    return null;
  }
  const ok = b && Object.hasOwn(LEVELS, b.level) && Object.hasOwn(STYLES, b.style) && isPair(b.blinds)
    && HOLE.test(b.cards) && typeof b.board === 'string' && BOARD.test(b.board)
    && (b.made === null || isIn(HANDS, b.made)) && typeof b.own === 'boolean' && list(b.notes, NOTES.length, (n) => isIn(NOTES, n))
    && isInt(b.stack) && isInt(b.pot) && isInt(b.call) && (b.raise === null || isPair(b.raise)) && isInt(b.win, 100) && isInt(b.me, 9)
    && list(b.steps, 80, (e) => isIn(STREETS, e) || (Array.isArray(e) && isInt(e[0], 9) && isIn(MOVES, e[1]) && isInt(e[2])))
    && list(b.rivals, 9, (r) => r && isInt(r.seat, 9) && isInt(r.stack) && (r.habits === null || (r.habits && HABITS.every((k) => isInt(r.habits[k])))))
    && b.rivals.length > 0 && (b.call > 0 || b.raise !== null);
  return ok ? b : null;
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;

function habitsText(h: Habits | null): string {
  if (!h || !h.hands) return '';
  const facts = [`played ${h.played} of ${plural(h.hands, 'hand')}`, `raised preflop ${h.raised}`];
  if (h.faced) facts.push(`folded to ${h.folded} of ${plural(h.faced, 'bet')}`);
  if (h.shown) facts.push(`${h.bluffs} of ${plural(h.shown, 'river bet')} shown ${h.bluffs === 1 ? 'was a bluff' : 'were bluffs'}`);
  return `: ${facts.join(', ')}`;
}

function handText(d: Dilemma): string {
  if (!d.made) return '';
  const notes = d.notes.length ? `, ${d.notes.join(', ')}` : '';
  if (d.own) return ` (${d.made.toLowerCase()}${notes})`;
  const shared = d.made === 'High card' ? 'no pair' : `nothing of your own: the ${d.made.toLowerCase()} is on the board, shared by everyone`;
  return ` (${shared}${notes})`;
}

export function prompt(d: Dilemma) {
  const who = (seat: number) => (seat === d.me ? 'you' : `P${seat + 1}`);
  const steps = d.steps.map((e) => {
    if (typeof e === 'string') return `| ${e}:`;
    const [seat, move, to, allIn] = e;
    return `${who(seat)} ${move}${move === 'bet' ? ` ${to}` : move === 'raise' ? ` to ${to}` : ''}${allIn ? ' (all-in)' : ''},`;
  });
  const need = Math.round((100 * d.call) / (d.pot + d.call));
  const options = d.call > 0 ? ['fold', 'call'] : ['check'];
  const user = [
    `Blinds ${d.blinds.join('/')}. You: ${d.cards}${handText(d)}, stack ${d.stack}.${d.board ? ` Board: ${d.board}.` : ''} Pot ${d.pot}.`,
    `Hand: ${steps.join(' ') || 'you speak first'}`,
    ...d.rivals.map((r) => `${who(r.seat)}, stack ${r.stack}${habitsText(r.habits)}.`),
    `${d.call > 0 ? `To call: ${d.call}${d.call >= d.stack ? ', all your chips' : ''} (need ${need}%).` : 'No bet to call.'}`
      + `${d.raise ? ` Raise total ${d.raise[0]} to ${d.raise[1]}.` : ''} Your estimated chances to win: ${d.win}%, before reading them.`,
  ].join('\n');
  const system = `You are a poker player in a No-Limit Hold'em game, ${TEMPER[d.style]}. ${SKILL[d.level]} `
    + `Think like a human, in at most 50 words, then end with one line: ACTION: ${[...options, ...(d.raise ? ['raise <total>'] : [])].join(' or ')}.`;
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

/** Lit la dernière ligne « ACTION » ; null si le modèle ne l'a pas écrite. */
export function parseVerdict(text: unknown, d: Dilemma): Verdict | null {
  if (typeof text !== 'string') return null;
  const found = [...text.matchAll(/ACTION\W*(fold|check|call|raise|bet|all.?in)([^\n]*)/gi)].pop();
  if (!found) return null;
  const word = found[1].toLowerCase();
  if (word === 'fold') return { move: 'fold', to: null };
  if (word === 'check' || word === 'call') return { move: 'passive', to: null };
  if (/^all/.test(word) || /all.?in/i.test(found[2])) return { move: 'raise', to: d.raise?.[1] ?? null };
  const amount = found[2].replace(/(\d)[, ](?=\d{3})/g, '$1').match(/\d+/);
  return { move: 'raise', to: amount ? Math.min(1e6, Number(amount[0])) : null };
}
