const PREFS_KEY = 'poker-ia.table';
export const FALLBACK_NAMES = ['Margot', 'Théo', 'Inès', 'Basile', 'Nour', 'Lucien', 'Salomé', 'Marius'];
/** Assez de noms pour un tournoi, même si l'un d'eux est déjà le tien. */
export const TOURNAMENT_NAMES = [...FALLBACK_NAMES, 'Camille', 'Hugo', 'Leïla', 'Gaspard', 'Awa', 'Octave', 'Zoé', 'Karim', 'Jeanne', 'Sacha'];

export const MAX_OPPONENTS = 5;

export interface Prefs {
  /** « Moi » tant que le joueur n'a pas donné son nom. */
  human: string;
  /** Seulement les noms : le caractère de chacun vient de src/cast.ts. */
  opponents: string[];
}

export function loadPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null');
    // Les anciennes versions enregistraient aussi le niveau et le style.
    const names: unknown[] | undefined = p?.opponents?.map((o: any) => (typeof o === 'string' ? o : o.name));
    if (names?.every((n) => typeof n === 'string')) {
      // Chacun n'a qu'une chaise, et un nom laissé vide n'en occupe pas.
      const opponents = [...new Set(names.map((n) => n.trim()))].filter(Boolean).slice(0, MAX_OPPONENTS);
      if (opponents.length) return { human: String(p.human), opponents };
    }
  } catch { /* préférences illisibles : on repart des valeurs par défaut */ }
  return { human: 'Moi', opponents: FALLBACK_NAMES.slice(0, 3) };
}
export const savePrefs = (prefs: Prefs) => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
