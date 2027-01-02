/** Réglages de l'app, gardés sur cet appareil. Les valeurs par défaut sont la première source : un réglage inconnu ou illisible y revient. */
export const CHOICES = {
  felt: { vert: 'Vert', bleu: 'Bleu', rouge: 'Rouge', violet: 'Violet', gris: 'Gris' },
  room: { bordeaux: 'Bordeaux', nuit: 'Bleu nuit', anthracite: 'Anthracite' },
  back: { rouge: 'Rouge', bleu: 'Bleu', vert: 'Vert', noir: 'Noir' },
  deck: { deux: 'Deux', quatre: 'Quatre' },
  pace: { lent: 'Lent', normal: 'Normal', rapide: 'Rapide' },
  next: { '0': 'Non', '5': '5 s', '10': '10 s', '20': '20 s' },
  insightWhen: { toujours: 'À tout moment', fin: 'Après la main' },
  stack: { '500': '500', '1000': '1 000', '2000': '2 000', '5000': '5 000' },
  every: { '4': '4 mains', '8': '8 mains', '16': '16 mains', '0': 'Jamais' },
} as const;
type Choices = { -readonly [K in keyof typeof CHOICES]: Extract<keyof (typeof CHOICES)[K], string> };

const SWITCHES = {
  motion: true, awake: false,
  made: true, feed: true, marks: true, quota: true, confirmAllIn: false,
  insight: false,
  showCards: true, showProfile: true, showScene: true, showOdds: true, showRules: true, showTraits: true, showSent: true, showReceived: true,
};
export type SwitchId = keyof typeof SWITCHES;
export type ChoiceId = keyof Choices;
export type Settings = Choices & Record<SwitchId, boolean>;

export const DEFAULTS: Readonly<Settings> = {
  felt: 'vert', room: 'bordeaux', back: 'rouge', deck: 'deux', pace: 'normal', next: '0', insightWhen: 'toujours', stack: '1000', every: '8',
  ...SWITCHES,
};
const KEY = 'poker-ia.reglages';

export function parseSettings(text: string | null): Settings {
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(text ?? '{}') ?? {};
  } catch { /* réglages illisibles : valeurs par défaut */ }
  const valid = (k: string, v: unknown) => (k in CHOICES ? typeof v === 'string' && Object.hasOwn(CHOICES[k as ChoiceId], v) : typeof v === 'boolean');
  return Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, valid(k, raw[k]) ? raw[k] : v])) as Settings;
}

function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Toujours à jour : à relire au moment de s'en servir. */
export const settings: Settings = parseSettings(stored());

const listeners = new Set<() => void>();
/** Prévient à chaque changement ; renvoie de quoi se désabonner. */
export function onSettings(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function changeSettings(change: Partial<Settings>): void {
  Object.assign(settings, change);
  localStorage.setItem(KEY, JSON.stringify(settings));
  for (const fn of listeners) fn();
}

/** Multiplie les durées du jeu. */
export const pace = () => ({ lent: 1.6, normal: 1, rapide: 0.5 })[settings.pace];

/** Règles d'une partie, fixées à son début. `every` : nombre de mains entre deux hausses des blinds, 0 pour jamais. */
export interface Rules { stack: number; every: number }
export const OLD_RULES: Rules = { stack: Number(DEFAULTS.stack), every: Number(DEFAULTS.every) };
export const chosenRules = (): Rules => ({ stack: Number(settings.stack), every: Number(settings.every) });
