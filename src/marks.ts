/**
 * Marqueurs que le joueur pose sur les autres, gardés par nom sur cet appareil d'une partie à l'autre.
 * Ce sont ses notes : rien ne les compare au vrai caractère (ce module ne doit pas connaître src/cast.ts),
 * et elles ne partent ni vers l'IA ni vers les invités. La liste est volontairement différente de celle des caractères.
 */
export const MARKS = {
  debutant: ['Débutant', 'fait des erreurs'],
  moyen: ['Moyen', 'joue correctement'],
  solide: ['Solide', 'se trompe peu'],
  expert: ['Expert', 'punit tes erreurs'],
  serre: ['Serré', 'joue peu de mains'],
  large: ['Large', 'joue trop de mains'],
  prudent: ['Prudent', 'relance rarement'],
  agressif: ['Agressif', 'relance souvent'],
  payeur: ['Payeur', 'suit presque tout'],
  craintif: ['Craintif', 'se couche vite'],
  bluffeur: ['Bluffeur', 'mise sans jeu'],
  piegeur: ['Piégeur', 'cache ses bons jeux'],
  equilibre: ['Équilibré', 'varie son jeu'],
  imprevisible: ['Imprévisible', 'difficile à lire'],
} as const satisfies Record<string, readonly [label: string, hint: string]>;

export type MarkId = keyof typeof MARKS;
const IDS = Object.keys(MARKS) as MarkId[];
const KEY = 'poker-ia.marqueurs';

function load(): Map<string, MarkId[]> {
  try {
    const all = Object.entries(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>);
    return new Map(all.map(([name, ids]) => [name, Array.isArray(ids) ? IDS.filter((id) => ids.includes(id)) : []]));
  } catch {
    return new Map();
  }
}

/** Toujours dans l'ordre de la liste. */
export const marksOf = (name: string): MarkId[] => load().get(name) ?? [];

/** Pose ou retire un marqueur, et l'enregistre aussitôt. */
export function toggleMark(name: string, id: MarkId): void {
  const all = load();
  const had = all.get(name) ?? [];
  const now = IDS.filter((other) => had.includes(other) !== (other === id));
  if (now.length) all.set(name, now);
  else all.delete(name);
  localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(all)));
}
