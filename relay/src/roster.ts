/** Niveaux, styles et format des échanges : partagés par l'application et le relais. */

/**
 * Un seul modèle pour tous : les niveaux et les styles s'appliquent dans l'application, sur les
 * probabilités qu'il renvoie. Ils ne coûtent donc aucun jeton.
 * - blur : erreur d'estimation de ses chances (0,15 = jusqu'à 15 points d'écart) ;
 * - focus : à quel point il s'en tient au coup jugé le meilleur ;
 * - reads : part de ses chances retranchée à chaque relance adverse (trois au plus).
 */
export const LEVELS = {
  debutant: { label: 'Débutant', hint: 'se trompe souvent sur ses chances', blur: 0.15, focus: 1, reads: 0 },
  intermediaire: { label: 'Intermédiaire', hint: 'estime ses chances à peu près', blur: 0.06, focus: 1.5, reads: 0 },
  avance: { label: 'Avancé', hint: 'estime bien ses chances et se méfie des relances', blur: 0.02, focus: 2.2, reads: 0.06 },
  expert: { label: 'Expert', hint: 'fait très peu d’erreurs et se méfie des relances', blur: 0, focus: 6, reads: 0.16 },
} as const;

/** Multiplicateurs appliqués aux probabilités du modèle : se coucher, parole ou suivi, mise ou relance. */
export const STYLES = {
  serre: { label: 'Serré', hint: 'Joue peu de mains, mais les joue fort', fold: 1.6, passive: 0.7, raise: 1.5 },
  large: { label: 'Large', hint: 'Joue beaucoup de mains, met la pression', fold: 0.5, passive: 0.9, raise: 2.2 },
  prudent: { label: 'Prudent', hint: 'Évite les gros pots sans main solide', fold: 1.3, passive: 1.1, raise: 0.4 },
  payeur: { label: 'Payeur', hint: 'Suit volontiers, relance rarement', fold: 0.4, passive: 2, raise: 0.3 },
  bluffeur: { label: 'Bluffeur', hint: 'Raconte des histoires avec ses mises', fold: 0.7, passive: 0.6, raise: 3 },
  equilibre: { label: 'Équilibré', hint: 'Difficile à lire, sans excès', fold: 1, passive: 1, raise: 1 },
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
