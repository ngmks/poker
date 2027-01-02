import type { LevelId, StyleId } from '../../relay/src/roster';
import { equity } from '../engine/evaluate';
import { betTo, type Action, type Hand } from '../engine/hand';
import { mute, num, percent, points, trait, type Note } from './trace';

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

export function autopilot(hand: Hand, spec: { level: LevelId; style: StyleId }, rand: () => number = Math.random, note: Note = mute): Action {
  const seat = hand.seats[hand.toAct!];
  const legal = hand.legal();
  const t = TEMPER[spec.style];
  const rivals = hand.live.length - 1;
  const chance = equity(seat.cards, hand.board, rivals, 200);
  const slip = (rand() - 0.5) * BLUR[spec.level];
  const eq = chance + slip;
  const fair = 1 / (rivals + 1);
  const price = legal.callAmount / (hand.pot + legal.callAmount);

  // Chaque tirage n'a lieu que s'il peut changer la décision.
  let pushDraw: number | null = null;
  let bluffDraw: number | null = null;
  const good = eq > fair * 1.35;
  const strong = good && (pushDraw = rand()) < t.push;
  const bluff = legal.canCheck && (bluffDraw = rand()) < t.bluff;
  note({
    part: 'odds', title: 'Chances de gagner',
    lines: [
      `200 tirages contre ${rivals} ${rivals > 1 ? 'mains' : 'main'} au hasard : ${percent(chance)}.`,
      trait(`Erreur d'estimation liée à son niveau : ${points(slip)}. Il croit avoir ${percent(eq)}.`),
    ],
  });
  note({
    part: 'rules', title: 'Envie de miser',
    lines: [
      `Main forte au-dessus de ${percent(fair * 1.35)} (1,35 fois une part égale de ${percent(fair)}) : ${good ? 'oui' : 'non'}.`,
      ...(pushDraw === null ? [] : [trait(`Son style mise alors ${percent(t.push)} du temps. Tirage ${num(pushDraw)} : ${strong ? 'il veut miser' : 'il joue sans miser'}.`)]),
      ...(bluffDraw === null ? [] : [trait(`Son style bluffe ${percent(t.bluff)} du temps quand parler est gratuit. Tirage ${num(bluffDraw)} : ${bluff ? 'il bluffe' : 'pas de bluff'}.`)]),
      ...(legal.raise ? [] : ['Il n’a pas le droit de relancer ici.']),
    ],
  });
  if (legal.raise && (strong || bluff)) {
    const target = betTo(hand.currentBet + hand.pot * (0.5 + rand() * 0.4), legal.raise);
    const big = target - seat.bet > seat.stack * 0.4;
    note({
      part: 'rules', title: 'Montant',
      lines: [
        `Entre 50 % et 90 % du pot, tiré au sort : ${target}.`,
        ...(big ? [`C'est plus de 40 % de son tapis : il lui faut plus de 68 % de chances, il en voit ${percent(eq)}. ${eq > 0.68 ? 'Il mise.' : 'Il renonce.'}`] : []),
      ],
    });
    if (!big || eq > 0.68) return { type: 'raise', to: target };
  }
  if (legal.canCheck) return { type: 'check' };
  const pressure = legal.callAmount > seat.stack * 0.4 ? 0.08 : 0;
  const bar = price + 0.05 + pressure;
  const calls = eq + t.loose > bar;
  note({
    part: 'rules', title: 'Suivre ou se coucher',
    lines: [
      `Payer ${legal.callAmount} pour un pot de ${hand.pot} demande ${percent(price)} de chances.`,
      `Avec la marge de 5 points${pressure ? ' et 8 de plus, car cela coûte cher' : ''} : ${percent(bar)}.`,
      trait(`Il compte ${percent(eq)}, ${points(t.loose)} pour son style, soit ${percent(eq + t.loose)} : ${calls ? 'il suit' : 'il se couche'}.`),
    ],
  });
  return calls ? { type: 'call' } : { type: 'fold' };
}
