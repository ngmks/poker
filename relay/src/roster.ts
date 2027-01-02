/** Niveaux, styles (jamais montrés au joueur) et format des échanges : partagés par l'application et le relais. */

/**
 * Un seul modèle pour tous : les niveaux et les styles s'appliquent dans l'application, sur les
 * probabilités qu'il renvoie. Ils ne coûtent donc aucun jeton.
 * - blur : erreur d'estimation de ses chances (0,15 = jusqu'à 15 points d'écart) ;
 * - focus : à quel point il s'en tient au coup jugé le meilleur ;
 * - reads : part de ses chances retranchée à chaque relance adverse (trois au plus).
 */
export const LEVELS = {
  debutant: { blur: 0.15, focus: 1, reads: 0 },
  intermediaire: { blur: 0.06, focus: 1.5, reads: 0 },
  avance: { blur: 0.02, focus: 2.2, reads: 0.06 },
  expert: { blur: 0, focus: 6, reads: 0.16 },
} as const;

/** Multiplicateurs appliqués aux probabilités du modèle : se coucher, parole ou suivi, mise ou relance. */
export const STYLES = {
  serre: { fold: 1.6, passive: 0.7, raise: 1.5 },
  large: { fold: 0.5, passive: 0.9, raise: 2.2 },
  prudent: { fold: 1.3, passive: 1.1, raise: 0.4 },
  payeur: { fold: 0.4, passive: 2, raise: 0.3 },
  bluffeur: { fold: 0.7, passive: 0.6, raise: 3 },
  equilibre: { fold: 1, passive: 1, raise: 1 },
} as const;

export type LevelId = keyof typeof LEVELS;
export type StyleId = keyof typeof STYLES;

export interface PlayerSpec {
  name: string;
  level: LevelId;
  style: StyleId;
}

/** Noms anglais des mains, dans l'ordre des catégories de l'évaluateur. */
export const HANDS = [
  'High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush',
] as const;

/** Tout ce qui est envoyé pour une décision. */
export interface Spot {
  /** Les deux cartes avant le flop (« Ah Kd »), ensuite une entrée de HANDS. */
  hand: string;
  /** Chances de gagner, en pour cent. */
  win: number;
  /** Chances nécessaires pour que suivre soit rentable, en pour cent ; null si parole est possible. */
  need: number | null;
  /** Une mise ou une relance est permise. */
  raise: boolean;
}

/** Qualité d'une paire et tirages : ce que le modèle lit mal s'il doit le déduire des cartes. */
export const NOTES = ['overpair', 'top pair', 'middle pair', 'bottom pair', 'flush draw', 'straight draw', 'gutshot'] as const;
export type Note = (typeof NOTES)[number];

/** Ce que toute la table a pu voir d'un joueur depuis le début de la partie. */
export interface Habits {
  hands: number;
  /** Mains où il a mis des jetons de lui-même avant le flop, puis celles où il a relancé. */
  played: number;
  raised: number;
  /** Mises subies après le flop, et combien l'ont fait se coucher. */
  faced: number;
  folded: number;
  /** Mises à la river montrées à l'abattage, et combien étaient des bluffs. */
  shown: number;
  bluffs: number;
}
export const HABITS = ['hands', 'played', 'raised', 'faced', 'folded', 'shown', 'bluffs'] as const satisfies readonly (keyof Habits)[];

export const STREETS = ['flop', 'turn', 'river'] as const;
export const MOVES = ['fold', 'check', 'call', 'bet', 'raise'] as const;
/** Un tour d'enchères qui commence, ou [siège, action, total misé, tapis]. */
export type Step = (typeof STREETS)[number] | [seat: number, move: (typeof MOVES)[number], to: number, allIn: boolean];

/** Un coup important : tout ce que le joueur sait, pour qu'un modèle raisonne avant de jouer. */
export interface Dilemma {
  level: LevelId;
  style: StyleId;
  blinds: [number, number];
  cards: string;
  board: string;
  /** Entrée de HANDS ; `own` est faux quand cette main est entièrement sur le tableau. */
  made: string | null;
  own: boolean;
  notes: Note[];
  stack: number;
  pot: number;
  call: number;
  raise: [min: number, max: number] | null;
  win: number;
  me: number;
  steps: Step[];
  rivals: { seat: number; stack: number; habits: Habits | null }[];
}

/** Coup décidé, lu dans la réponse du modèle. */
export interface Verdict {
  move: 'fold' | 'passive' | 'raise';
  /** Total visé par la relance, si le modèle l'a donné. */
  to: number | null;
}
export interface VerdictReply {
  verdict: Verdict;
  /** Réponse complète du modèle, raisonnement compris ; absente des relais installés avant le 01/01/2027. */
  text?: string;
  quota: Quota;
}

/** Probabilités du modèle. `passive` : parole ou suivi ; `raise` : mise ou relance. */
export interface Odds {
  fold: number;
  passive: number;
  raise: number;
}

export interface Quota {
  used: number;
  limit: number;
}

export interface DecisionReply {
  odds: Odds;
  /** Unités de calcul Workers AI consommées aujourd'hui par ce relais. */
  quota: Quota;
}

export type ErrorCode =
  | 'code_acces' | 'origine' | 'configuration' | 'quota' | 'surcharge' | 'reponse_invalide' | 'requete' | 'reseau';
