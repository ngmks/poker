/** Ce que montre une étape ; chaque part s'affiche ou se masque dans les paramètres. */
export type Part = 'odds' | 'rules' | 'sent' | 'received';
/** Phrase qui laisse deviner le niveau ou le style. */
export interface Trait { trait: string }
export const trait = (text: string): Trait => ({ trait: text });

/** Journal d'une décision : chaque étape est notée là où le calcul se fait, avec les vraies valeurs. */
export interface Step {
  part: Part;
  title: string;
  /** Phrases courtes, une par ligne. */
  lines?: (string | Trait)[];
  /** Texte brut échangé avec un modèle. */
  raw?: string;
}
export type Note = (step: Step) => void;
export const mute: Note = () => {};

export const percent = (x: number) => `${Math.round(x * 100)}\u00a0%`;
/** Écart en points de pourcentage : « + 3 points ». */
export const points = (x: number) => {
  const n = Math.round(x * 100);
  return `${n < 0 ? '−' : '+'}\u00a0${Math.abs(n)}\u00a0point${Math.abs(n) > 1 ? 's' : ''}`;
};
/** Nombre à deux décimales au plus, avec une virgule. */
export const num = (x: number) => x.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
