import { HANDS, LEVELS, STYLES, type Odds, type PlayerSpec, type Quota, type Spot } from '../../relay/src/roster';
import { cardCode } from '../engine/cards';
import { categoryOf, equity, evaluate } from '../engine/evaluate';
import type { Action, Hand } from '../engine/hand';
import { requestDecision, type Connection } from './relay';

export interface Choice {
  action: Action;
  reason: string;
  quota?: Quota;
}

/** Sous ce seuil, une option est écartée : personne ne couche une quinte flush par hasard. */
const NEGLIGIBLE = 0.1;
const pct = (x: number) => Math.round(x * 100);

/** Résume la situation du joueur qui doit parler, avec ses seules cartes et ce que la table a vu. */
export function readSpot(hand: Hand, spec: PlayerSpec, rand: () => number = Math.random): Spot {
  const seat = hand.seats[hand.toAct!];
  const legal = hand.legal();
  const level = LEVELS[spec.level];
  // Avant le flop, la plupart des mains se couchent : compter toute la table rendrait chacun trop timide.
  const rivals = hand.board.length ? hand.live.length - 1 : Math.min(2, hand.live.length - 1);
  let win = equity(seat.cards, hand.board, rivals, 800);
  const raises = hand.events.filter((e) => e.type === 'action' && e.action === 'raise' && e.id !== seat.id).length;
  win *= (1 - level.reads) ** Math.min(3, raises);
  win = Math.min(1, Math.max(0, win + (rand() * 2 - 1) * level.blur));
  return {
    hand: hand.board.length ? HANDS[categoryOf(evaluate([...seat.cards, ...hand.board]))] : seat.cards.map(cardCode).join(' '),
    win: pct(win),
    need: legal.canCheck ? null : pct(legal.callAmount / (hand.pot + legal.callAmount)),
    raise: legal.raise !== null,
  };
}

/** Applique le style et le niveau aux probabilités du modèle, puis tire l'action. */
export function pickAction(hand: Hand, spec: PlayerSpec, odds: Odds, rand: () => number = Math.random): Action {
  const legal = hand.legal();
  const style = STYLES[spec.style];
  const weights = [
    legal.canCheck ? 0 : odds.fold * style.fold,
    odds.passive * style.passive,
    legal.raise ? odds.raise * style.raise : 0,
  ];
  const total = weights.reduce((a, b) => a + b, 0);
  const sharp = weights.map((w) => (w < total * NEGLIGIBLE ? 0 : (w / total) ** LEVELS[spec.level].focus));
  let r = rand() * sharp.reduce((a, b) => a + b, 0);
  const picked = sharp.findIndex((w) => w > 0 && (r -= w) < 0);

  if (picked === 0) return { type: 'fold' };
  if (picked === 2 && legal.raise) {
    // De 40 % à 110 % du pot, selon l'assurance du modèle.
    const size = 0.4 + 0.5 * odds.raise + 0.2 * rand();
    const to = Math.round(hand.currentBet + size * (hand.pot + legal.callAmount));
    return { type: 'raise', to: Math.min(legal.raise.max, Math.max(legal.raise.min, to)) };
  }
  return { type: legal.canCheck ? 'check' : 'call' };
}

/** Explication montrée après la main, écrite ici : le modèle ne génère aucun texte. */
function explain(spot: Spot, odds: Odds): string {
  const free = spot.need === null;
  const parts = [
    !free && `se coucher ${pct(odds.fold)}\u00a0%`,
    `${free ? 'parole' : 'suivre'} ${pct(odds.passive)}\u00a0%`,
    spot.raise && `${free ? 'miser' : 'relancer'} ${pct(odds.raise)}\u00a0%`,
  ].filter(Boolean).join(', ');
  return `Pensait gagner à ${spot.win}\u00a0%${free ? '' : `, il fallait ${spot.need}\u00a0% pour suivre`}. Avis du modèle : ${parts}.`;
}

export async function decide(hand: Hand, spec: PlayerSpec, connection: Connection, signal: AbortSignal): Promise<Choice> {
  const spot = readSpot(hand, spec);
  if (spot.need === null && !spot.raise) return { action: { type: 'check' }, reason: '' };
  const { odds, quota } = await requestDecision(connection, spot, signal);
  return { action: pickAction(hand, spec, odds), reason: explain(spot, odds), quota };
}
