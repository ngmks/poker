import {
  HANDS, LEVELS, STYLES, type Dilemma, type Note as Remark, type Odds, type PlayerSpec, type Quota, type Spot, type Step, type Verdict,
} from '../../relay/src/roster';
import { question } from '../../relay/src/index';
import { prompt } from '../../relay/src/think';
import { cardCode, rankOf, suitOf, type Card } from '../engine/cards';
import { categoryOf, equity, evaluate } from '../engine/evaluate';
import { betTo, type Action, type Hand } from '../engine/hand';
import { improvesBoard, type HabitBook } from './habits';
import { requestDecision, requestVerdict, type Connection } from './relay';
import { mute, num, percent, points, trait, type Note } from './trace';

export interface Choice {
  action: Action;
  quota?: Quota;
}

/** Sous ce seuil, une option est écartée : personne ne couche une quinte flush par hasard. */
const NEGLIGIBLE = 0.1;
const pct = (x: number) => Math.round(x * 100);

/** Résume la situation du joueur qui doit parler, avec ses seules cartes et ce que la table a vu. */
export function readSpot(hand: Hand, spec: PlayerSpec, rand: () => number = Math.random, note: Note = mute): Spot {
  const seat = hand.seats[hand.toAct!];
  const legal = hand.legal();
  const level = LEVELS[spec.level];
  // Avant le flop, la plupart des mains se couchent : compter toute la table rendrait chacun trop timide.
  const rivals = hand.board.length ? hand.live.length - 1 : Math.min(2, hand.live.length - 1);
  const chance = equity(seat.cards, hand.board, rivals, 800);
  const raises = hand.events.filter((e) => e.type === 'action' && e.action === 'raise' && e.id !== seat.id).length;
  const wary = chance * (1 - level.reads) ** Math.min(3, raises);
  const slip = (rand() * 2 - 1) * level.blur;
  const win = Math.min(1, Math.max(0, wary + slip));
  const need = legal.canCheck ? null : pct(legal.callAmount / (hand.pot + legal.callAmount));
  note({
    part: 'odds', title: 'Chances de gagner',
    lines: [
      `800 tirages contre ${rivals} ${rivals > 1 ? 'mains' : 'main'} au hasard : ${percent(chance)}.`,
      trait(raises && level.reads
        ? `Relances adverses : ${raises}. Son niveau retire ${percent(level.reads)} de ses chances pour chacune, trois au plus : ${percent(wary)}.`
        : raises ? `Relances adverses : ${raises}. À son niveau, il n'en tient pas compte ici.` : 'Aucune relance adverse à prendre en compte.'),
      trait(`Erreur d'estimation liée à son niveau : ${points(slip)}. Il croit avoir ${percent(win)}.`),
      need === null ? 'Parler est gratuit.' : `Suivre coûte ${legal.callAmount} pour un pot de ${hand.pot} : rentable à partir de ${need}\u00a0%.`,
    ],
  });
  return {
    hand: hand.board.length ? HANDS[categoryOf(evaluate([...seat.cards, ...hand.board]))] : seat.cards.map(cardCode).join(' '),
    win: pct(win),
    need,
    raise: legal.raise !== null,
  };
}

/** Applique le style et le niveau aux probabilités du modèle, puis tire l'action. */
export function pickAction(hand: Hand, spec: PlayerSpec, odds: Odds, rand: () => number = Math.random, note: Note = mute): Action {
  const legal = hand.legal();
  const style = STYLES[spec.style];
  const weights = [
    legal.canCheck ? 0 : odds.fold * style.fold,
    odds.passive * style.passive,
    legal.raise ? odds.raise * style.raise : 0,
  ];
  const total = weights.reduce((a, b) => a + b, 0);
  const sharp = weights.map((w) => (w < total * NEGLIGIBLE ? 0 : (w / total) ** LEVELS[spec.level].focus));
  const sum = sharp.reduce((a, b) => a + b, 0);
  const draw = rand();
  let r = draw * sum;
  const picked = sharp.findIndex((w) => w > 0 && (r -= w) < 0);
  const names = ['Se coucher', legal.canCheck ? 'Parole' : 'Suivre', hand.currentBet ? 'Relancer' : 'Miser'];
  const given = [odds.fold, odds.passive, odds.raise];
  const bent = [style.fold, style.passive, style.raise];
  note({
    part: 'rules', title: 'Son caractère modifie ces probabilités',
    lines: [
      ...names.flatMap((name, i) => (weights[i] ? [`${name} : ${percent(given[i])} × ${num(bent[i])} (style), puis ${percent(sharp[i] / sum)} après son niveau.`] : [])),
      `Le niveau élève chaque part à la puissance ${num(LEVELS[spec.level].focus)} : plus elle est forte, plus il s'en tient au meilleur coup. Une part sous 10 % est écartée.`,
      `Tirage au sort : ${num(draw)}, donc « ${names[picked]} ».`,
    ].map(trait),
  });

  if (picked === 0) return { type: 'fold' };
  if (picked === 2 && legal.raise) {
    // De 40 % à 110 % du pot, selon l'assurance du modèle.
    const size = 0.4 + 0.5 * odds.raise + 0.2 * rand();
    const to = betTo(hand.currentBet + size * (hand.pot + legal.callAmount), legal.raise);
    note({ part: 'rules', title: 'Montant', lines: [`${percent(size)} du pot, selon l'assurance du modèle et une part de hasard : ${to} au total.`] });
    return { type: 'raise', to };
  }
  return { type: legal.canCheck ? 'check' : 'call' };
}

/** Au-delà, le modèle rapide joue à la place : personne n'attend plus longtemps à une vraie table. */
const PATIENCE = 12_000;
/** Une main qui bat autant de mains au hasard ne se couche pas, quoi qu'ait lu le modèle. */
const UNFOLDABLE = 0.95;

/** Un coup mérite réflexion s'il est serré, s'il coûte cher ou si le pot est déjà gros. */
export function matters(hand: Hand, spot: Spot): boolean {
  const { callAmount } = hand.legal();
  const seat = hand.seats[hand.toAct!];
  if (spot.need === null) return hand.board.length > 0 && hand.pot >= 4 * hand.bigBlind;
  const dear = callAmount >= seat.stack / 4;
  if (spot.win <= spot.need - (dear ? 15 : 5)) return false;
  return hand.board.length > 0 || callAmount > hand.bigBlind;
}

/** Qualité de la paire et tirages, d'après les seules cartes du joueur et le tableau. */
export function notesOn(cards: readonly Card[], board: readonly Card[]): Remark[] {
  const notes: Remark[] = [];
  if (board.length < 3) return notes;
  const all = [...cards, ...board];
  const own = categoryOf(evaluate(all));
  if (own === 1 && improvesBoard(cards, board)) {
    const ranks = [...new Set(board.map(rankOf))].sort((a, b) => b - a);
    const pair = cards.map(rankOf).find((r, i, a) => ranks.includes(r) || a.indexOf(r) !== i)!;
    if (pair > ranks[0]) notes.push('overpair');
    else if (pair === ranks[0]) notes.push('top pair');
    else notes.push(pair <= ranks.at(-1)! ? 'bottom pair' : 'middle pair');
  }
  if (board.length < 5) {
    const suited = (cs: readonly Card[], s: number) => cs.filter((c) => suitOf(c) === s).length;
    if (own < 5 && cards.some((c) => suited(all, suitOf(c)) === 4)) notes.push('flush draw');
    // Quatre rangs sur cinq d'une quinte, dont un au moins vient du joueur.
    const has = (cs: readonly Card[]) => new Set(cs.flatMap((c) => (rankOf(c) === 12 ? [12, -1] : [rankOf(c)])));
    const [every, shared] = [has(all), has(board)];
    const gaps = (set: Set<number>, low: number) => [0, 1, 2, 3, 4].map((k) => low + k).filter((r) => !set.has(r));
    const lows = Array.from({ length: 10 }, (_, k) => k - 1).filter((low) => gaps(every, low).length === 1 && gaps(shared, low).length > 1);
    const wanted = new Set(lows.map((low) => gaps(every, low)[0]));
    if (own < 4 && wanted.size) notes.push(wanted.size > 1 ? 'straight draw' : 'gutshot');
  }
  return notes;
}

/** Tout ce que le joueur sait : ses cartes, ce que la table a vu, et les habitudes des autres (sauf s'il débute). */
export function readDilemma(hand: Hand, spec: PlayerSpec, spot: Spot, book: HabitBook): Dilemma {
  const me = hand.toAct!;
  const seat = hand.seats[me];
  const { callAmount, raise } = hand.legal();
  const seatOf = (id: string) => hand.seats.findIndex((s) => s.id === id);
  const steps = hand.events.flatMap((e): Step[] => {
    if (e.type === 'street') return e.street === 'preflop' ? [] : [e.street];
    if (e.type !== 'action') return [];
    return [[seatOf(e.id), e.action === 'raise' && e.opening ? 'bet' : e.action, e.to, e.allIn]];
  });
  return {
    level: spec.level, style: spec.style, blinds: [hand.smallBlind, hand.bigBlind],
    cards: seat.cards.map(cardCode).join(' '), board: hand.board.map(cardCode).join(' '),
    made: hand.board.length ? spot.hand : null,
    own: hand.board.length > 0 && improvesBoard(seat.cards, hand.board),
    notes: notesOn(seat.cards, hand.board),
    stack: seat.stack, pot: hand.pot, call: callAmount, raise: raise && [raise.min, raise.max], win: spot.win, me,
    steps: steps.slice(-80),
    rivals: hand.live.filter((s) => s !== seat).map((s) => ({
      seat: seatOf(s.id), stack: s.stack, habits: spec.level === 'debutant' ? null : book[s.id] ?? null,
    })),
  };
}

/** Ramène la décision du modèle à un coup permis et sensé. */
export function settle(hand: Hand, verdict: Verdict, note: Note = mute): Action {
  const legal = hand.legal();
  const passive: Action = { type: legal.canCheck ? 'check' : 'call' };
  if (verdict.move === 'fold') {
    const keep = legal.canCheck || (hand.board.length > 0 && equity(hand.seats[hand.toAct!].cards, hand.board, hand.live.length - 1) >= UNFOLDABLE);
    if (keep) note({ part: 'rules', title: 'Coup corrigé', lines: [legal.canCheck ? 'Se coucher est inutile quand parler est gratuit : il dit parole.' : 'Cette main bat au moins 95 % des mains au hasard : il suit au lieu de se coucher.'] });
    return keep ? passive : { type: 'fold' };
  }
  if (verdict.move === 'passive') return passive;
  if (!legal.raise) {
    note({ part: 'rules', title: 'Coup corrigé', lines: ['Il n’a pas le droit de relancer ici.'] });
    return passive;
  }
  const to = betTo(verdict.to ?? hand.currentBet + 0.6 * (hand.pot + legal.callAmount), legal.raise);
  if (verdict.to === null) note({ part: 'rules', title: 'Montant', lines: [`Le modèle n'a pas donné de montant : 60 % du pot, soit ${to} au total.`] });
  else if (to !== verdict.to) note({ part: 'rules', title: 'Montant', lines: [`Le modèle voulait ${verdict.to} ; ramené à ${to}, mise permise la plus proche.`] });
  return { type: 'raise', to };
}

const seconds = (since: number) => `${((performance.now() - since) / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} s`;

/** Renvoie null si le modèle qui raisonne n'est pas disponible à temps : le modèle rapide prend le relais. */
async function reflect(hand: Hand, dilemma: Dilemma, connection: Connection, signal: AbortSignal, note: Note): Promise<Choice | null> {
  const timer = new AbortController();
  const stop = () => timer.abort();
  const alarm = setTimeout(stop, PATIENCE);
  signal.addEventListener('abort', stop);
  note({ part: 'sent', title: 'Envoyé à Gemma 4 26B', raw: prompt(dilemma).map((m) => `[${m.role}]\n${m.content}`).join('\n\n') });
  const since = performance.now();
  try {
    const { verdict, text, quota } = await requestVerdict(connection, dilemma, timer.signal);
    note({
      part: 'received', title: `Réponse de Gemma en ${seconds(since)}`, raw: text ?? JSON.stringify(verdict),
      lines: text === undefined ? ['Ton relais doit être mis à jour pour renvoyer aussi le raisonnement. Voici le coup qu’il en a lu :'] : [],
    });
    return { action: settle(hand, verdict, note), quota };
  } catch (e) {
    if (signal.aborted) throw e;
    note({ part: 'rules', title: 'Gemma n’a pas répondu', lines: [
      timer.signal.aborted ? `Pas de réponse en ${PATIENCE / 1000} secondes.` : (e as Error).message, 'Clef-flash décide à sa place.',
    ] });
    return null;
  } finally {
    clearTimeout(alarm);
    signal.removeEventListener('abort', stop);
  }
}

/** `watched` : le joueur humain est encore dans la main, donc les coups importants méritent un raisonnement. */
export async function decide(
  hand: Hand, spec: PlayerSpec, connection: Connection, signal: AbortSignal, book: HabitBook = {}, watched = true, note: Note = mute,
): Promise<Choice> {
  const spot = readSpot(hand, spec, Math.random, note);
  if (spot.need === null && !spot.raise) {
    note({ part: 'rules', title: 'Aucun choix', lines: ['Parole est le seul coup possible : aucun modèle n’est appelé.'] });
    return { action: { type: 'check' } };
  }
  const weighty = matters(hand, spot);
  note({
    part: 'rules', title: 'Choix du modèle',
    lines: [weighty && watched ? 'Coup important (serré, cher ou gros pot) : Gemma raisonne.'
      : weighty ? 'Coup important, mais plus aucun humain n’est dans la main : Clef-flash suffit.' : 'Coup simple : Clef-flash suffit.'],
  });
  if (watched && weighty) {
    const choice = await reflect(hand, readDilemma(hand, spec, spot, book), connection, signal, note);
    if (choice) return choice;
  }
  note({ part: 'sent', title: 'Envoyé à Clef-flash', raw: JSON.stringify(question(spot), null, 2) });
  const since = performance.now();
  const { odds, quota } = await requestDecision(connection, spot, signal);
  note({ part: 'received', title: `Réponse de Clef-flash en ${seconds(since)}`, raw: JSON.stringify(odds, null, 2) });
  return { action: pickAction(hand, spec, odds, Math.random, note), quota };
}
