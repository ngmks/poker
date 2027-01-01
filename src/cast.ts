import { LEVELS, STYLES, type LevelId, type PlayerSpec, type StyleId } from '../relay/src/roster';
import { randomInt } from './engine/cards';

type Character = Pick<PlayerSpec, 'level' | 'style'>;

/** Les joueurs prédéfinis : chacun a son caractère à lui, le même à chaque partie. Jamais montré au joueur. */
export const CAST: Readonly<Record<string, Character>> = {
  Margot: { level: 'avance', style: 'large' },
  'Théo': { level: 'intermediaire', style: 'payeur' },
  'Inès': { level: 'expert', style: 'serre' },
  Basile: { level: 'debutant', style: 'prudent' },
  Nour: { level: 'avance', style: 'bluffeur' },
  Lucien: { level: 'intermediaire', style: 'equilibre' },
  'Salomé': { level: 'expert', style: 'equilibre' },
  Marius: { level: 'debutant', style: 'bluffeur' },
  Camille: { level: 'intermediaire', style: 'serre' },
  Hugo: { level: 'debutant', style: 'payeur' },
  'Leïla': { level: 'avance', style: 'prudent' },
  Gaspard: { level: 'expert', style: 'large' },
  Awa: { level: 'intermediaire', style: 'prudent' },
  Octave: { level: 'avance', style: 'payeur' },
  'Zoé': { level: 'expert', style: 'bluffeur' },
  Karim: { level: 'avance', style: 'serre' },
  Jeanne: { level: 'debutant', style: 'large' },
  Sacha: { level: 'intermediaire', style: 'large' },
};

const KEY = 'poker-ia.caracteres';

function loadDrawn(): Record<string, Character> {
  try {
    const all = Object.entries(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Character>);
    return Object.fromEntries(all.filter(([, c]) => c && Object.hasOwn(LEVELS, c.level) && Object.hasOwn(STYLES, c.style)));
  } catch {
    return {};
  }
}

const pick = <T extends string>(table: Record<T, unknown>): T => {
  const keys = Object.keys(table) as T[];
  return keys[randomInt(keys.length)];
};

/** Un nom choisi par le joueur reçoit un caractère au hasard à sa première partie, puis le garde sur cet appareil. */
export function specFor(name: string): PlayerSpec {
  if (Object.hasOwn(CAST, name)) return { name, ...CAST[name] };
  const drawn = loadDrawn();
  if (!Object.hasOwn(drawn, name)) {
    drawn[name] = { level: pick<LevelId>(LEVELS), style: pick<StyleId>(STYLES) };
    localStorage.setItem(KEY, JSON.stringify(drawn));
  }
  return { name, level: drawn[name].level, style: drawn[name].style };
}
