import type { Decision, LevelId } from '../../relay/src/roster';
import { cardCode } from '../engine/cards';
import { equity, handName } from '../engine/evaluate';
import type { Action, Hand, HandEvent, Legal } from '../engine/hand';

/** Tendances publiques d'un joueur, relevées depuis le début de la partie. */
export interface Stats {
  hands: number;
  /** Mains où il a mis des jetons volontairement avant le flop. */
  entered: number;
  /** Mains où il a relancé avant le flop. */
  raised: number;
  /** Mises et relances, puis suivis, tous tours confondus. */
  aggressive: number;
  calls: number;
}
export const emptyStats = (): Stats => ({ hands: 0, entered: 0, raised: 0, aggressive: 0, calls: 0 });

export interface TableInfo {
  handNo: number;
  names: Record<string, string>;
  stats: Record<string, Stats>;
  /** Résumés publics des dernières mains. */
  recent: string[];
}

const cards = (cs: number[]) => cs.map(cardCode).join(' ');
const STREET = { preflop: 'Préflop', flop: 'Flop', turn: 'Turn', river: 'River' } as const;

export function describeEvent(e: HandEvent, names: Record<string, string>): string {
  switch (e.type) {
    case 'blind':
      return `${names[e.id]} paie la ${e.kind === 'small' ? 'petite' : 'grosse'} blind (${e.amount}).`;
    case 'street':
      return `${STREET[e.street]} : ${cards(e.board)}.`;
    case 'action': {
      const allIn = e.allIn ? ', à tapis' : '';
      if (e.action === 'fold') return `${names[e.id]} se couche.`;
      if (e.action === 'check') return `${names[e.id]} dit parole.`;
      if (e.action === 'call') return `${names[e.id]} suit ${e.amount}${allIn}.`;
      return `${names[e.id]} ${e.opening ? 'mise' : 'relance à'} ${e.to}${allIn}.`;
    }
    case 'refund':
      return `${names[e.id]} récupère ${e.amount} non suivis.`;
    case 'show':
      return `${names[e.id]} montre ${cards(e.cards)} (${e.hand}).`;
    case 'win':
      return `${names[e.id]} gagne ${e.amount}${e.hand ? ` avec ${e.hand}` : ''}.`;
  }
}

/** Résumé public d'une main finie : abattage et gagnants. */
export const summarize = (hand: Hand, handNo: number, names: Record<string, string>) =>
  `Main ${handNo} : ` + [
    hand.board.length ? `tableau ${cards(hand.board)}.` : 'terminée avant le flop.',
    ...hand.events.filter((e) => e.type === 'show' || e.type === 'win').map((e) => describeEvent(e, names)),
  ].join(' ');

const pct = (x: number) => `${Math.round(x * 100)} %`;

function statsLine(s: Stats): string {
  if (s.hands < 3) return 'pas encore de tendance';
  const total = s.aggressive + s.calls;
  return `entre dans ${pct(s.entered / s.hands)} des mains, relance préflop ${pct(s.raised / s.hands)}`
    + (total ? `, ${pct(s.aggressive / total)} de mises et relances contre suivis` : '');
}

export function openingBrief(hand: Hand, me: string, info: TableInfo, level: LevelId): string {
  const { names } = info;
  const n = hand.seats.length;
  const withStats = level === 'avance' || level === 'expert';
  const seats = hand.seats.map((_, k) => hand.seats[(hand.button + k) % n]);
  const lines = seats.map((s, k) => {
    const tags = [k === 0 ? 'bouton' : '', s.id === me ? 'toi' : ''].filter(Boolean);
    return `- ${names[s.id]}${tags.length ? ` (${tags.join(', ')})` : ''} : ${s.stack + s.total} jetons en début de main`
      + (withStats && s.id !== me ? ` ; ${statsLine(info.stats[s.id])}` : '');
  });
  const mine = hand.seats.find((s) => s.id === me)!;
  return [
    info.recent.length ? `Mains précédentes :\n${info.recent.join('\n')}\n` : '',
    `Main ${info.handNo}, blinds ${hand.smallBlind}/${hand.bigBlind}. Joueurs dans l'ordre de la table à partir du bouton :`,
    ...lines,
    `\nTes cartes : ${cards(mine.cards)}`,
  ].filter(Boolean).join('\n');
}

export function situation(hand: Hand, me: string, level: LevelId): string {
  const s = hand.seats.find((x) => x.id === me)!;
  const legal = hand.legal();
  const options = [
    legal.canCheck ? 'parole' : `se_coucher, suivre (${legal.callAmount}${legal.callAmount === s.stack ? ', soit ton tapis' : ''})`,
    legal.raise && legal.raise.min < legal.raise.max ? `relancer (total entre ${legal.raise.min} et ${legal.raise.max})` : '',
    legal.raise ? `tapis (total ${legal.raise.max})` : '',
  ].filter(Boolean).join(', ');

  const facts = [`Pot : ${hand.pot}. Ton tapis : ${s.stack}. Déjà misé par toi sur ce tour : ${s.bet}.`];
  if (level !== 'debutant') {
    if (hand.board.length) facts.push(`Ta main actuelle : ${handName([...s.cards, ...hand.board])}.`);
    if (legal.callAmount) facts.push(`Cote du pot : il te faut ${pct(legal.callAmount / (hand.pot + legal.callAmount))} de chances de gagner pour suivre.`);
  }
  if (level === 'avance' || level === 'expert') {
    const rivals = hand.live.length - 1;
    facts.push(`Équité contre ${rivals} main${rivals > 1 ? 's' : ''} au hasard : ${pct(equity(s.cards, hand.board, rivals, 800))}. L'éventail réel de tes adversaires est souvent plus fort.`);
  }
  return `${facts.join('\n')}\nActions permises : ${options}.`;
}

/** Ramène la décision du modèle à une action légale. */
export function toAction(d: Decision, legal: Legal): Action {
  const passive: Action = legal.canCheck ? { type: 'check' } : { type: 'call' };
  switch (d.action) {
    case 'se_coucher':
      return legal.canCheck ? { type: 'check' } : { type: 'fold' };
    case 'parole':
      return legal.canCheck ? { type: 'check' } : { type: 'fold' };
    case 'suivre':
      return passive;
    case 'relancer':
      if (!legal.raise) return passive;
      return { type: 'raise', to: Math.min(legal.raise.max, Math.max(legal.raise.min, Math.round(d.relance_a))) };
    case 'tapis':
      return legal.raise ? { type: 'raise', to: legal.raise.max } : passive;
  }
}
