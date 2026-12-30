import type { LevelId, StyleId } from '../../relay/src/roster';
import { equity } from '../engine/evaluate';
import type { Action, Hand } from '../engine/hand';

/** Joueur de remplacement sans IA : mode démo, ou secours quand le modèle ne répond pas. */
const TEMPER: Record<StyleId, { loose: number; push: number; bluff: number }> = {
  serre: { loose: -0.06, push: 0.6, bluff: 0.04 },
  large: { loose: 0.06, push: 0.6, bluff: 0.12 },
  prudent: { loose: -0.05, push: 0.25, bluff: 0.01 },
  payeur: { loose: 0.12, push: 0.12, bluff: 0.02 },
  bluffeur: { loose: 0.04, push: 0.5, bluff: 0.25 },
  equilibre: { loose: 0, push: 0.45, bluff: 0.08 },
};
const BLUR: Record<LevelId, number> = { debutant: 0.25, intermediaire: 0.14, avance: 0.07, expert: 0.04 };

export function autopilot(hand: Hand, spec: { level: LevelId; style: StyleId }, rand: () => number = Math.random): Action {
  const seat = hand.seats[hand.toAct!];
  const legal = hand.legal();
  const t = TEMPER[spec.style];
  const rivals = hand.live.length - 1;
  const eq = equity(seat.cards, hand.board, rivals, 200) + (rand() - 0.5) * BLUR[spec.level];
  const fair = 1 / (rivals + 1);
  const price = legal.callAmount / (hand.pot + legal.callAmount);

  const strong = eq > fair * 1.35 && rand() < t.push;
  const bluff = legal.canCheck && rand() < t.bluff;
  if (legal.raise && (strong || bluff)) {
    const target = hand.currentBet + Math.round(hand.pot * (0.5 + rand() * 0.4));
    const big = target - seat.bet > seat.stack * 0.4;
    if (!big || eq > 0.68) return { type: 'raise', to: Math.min(legal.raise.max, Math.max(legal.raise.min, target)) };
  }
  if (legal.canCheck) return { type: 'check' };
  const pressure = legal.callAmount > seat.stack * 0.4 ? 0.08 : 0;
  return eq + t.loose > price + 0.05 + pressure ? { type: 'call' } : { type: 'fold' };
}
