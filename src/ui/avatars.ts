import { s } from './svg';

interface Look {
  skin: string;
  hair: string;
  top: string;
  /** Cheveux derrière la tête. */
  back?: string;
  /** Cheveux ou chapeau devant. */
  front?: string;
  extra?: () => SVGElement[];
}

const path = (d: string, fill: string, more = {}) => s('path', { d, fill, ...more });
const line = (d: string, stroke: string, width = 2) => s('path', { d, fill: 'none', stroke, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
const dot = (cx: number, cy: number, r: number, fill: string) => s('circle', { cx, cy, r, fill });
const collar = (shirt: string) => path('M38 72 50 86 62 72 57 66 43 66Z', shirt);

const LOOKS: Record<string, Look> = {
  Margot: {
    skin: '#f0c3a0', hair: '#8f3a1f', top: '#1f6d6b',
    back: 'M26 62C20 30 32 12 50 12S80 30 74 62C70 68 62 66 60 60H40C38 66 30 68 26 62Z',
    front: 'M31 42C30 24 38 17 51 17 63 17 70 25 69 42 64 38 60 32 57 26 50 34 40 38 31 42Z',
    extra: () => [...[40, 45, 50, 55, 60].map((x, i) => dot(x, [73, 76, 77, 76, 73][i], 2.2, '#f7ecd6'))],
  },
  'Théo': {
    skin: '#c98d62', hair: '#2a1a14', top: '#e9dfcb',
    front: 'M31 36C28 20 38 11 50 11S72 20 69 36L65 31H35Z',
    extra: () => [path('M10 100C11 84 22 77 34 74L48 100ZM90 100C89 84 78 77 66 74L52 100Z', '#4b2231'), path('M29 32C36 27 64 27 71 32L76 39C62 33 38 33 24 39Z', '#3fa06f', { opacity: 0.92 })],
  },
  'Inès': {
    skin: '#dca67c', hair: '#1c1418', top: '#b3262f',
    back: 'M25 84C20 40 28 12 50 12S80 40 75 84C66 88 60 80 60 66H40C40 80 34 88 25 84Z',
    front: 'M31 44C30 26 38 17 50 17S70 26 69 44C66 34 58 28 50 20 42 28 34 34 31 44Z',
    extra: () => [dot(32, 53, 2.6, '#e2b45f'), dot(68, 53, 2.6, '#e2b45f')],
  },
  Basile: {
    skin: '#eab893', hair: '#b9b2ab', top: '#2c3a5c',
    front: 'M32 45C31 60 38 70 50 70S69 60 68 45C65 52 60 54 50 53 40 54 35 52 32 45Z',
    extra: () => [collar('#efe6d6'), line('M45 59H55', '#8d5a48'), line('M35 42H47V48H35ZM53 42H65V48H53ZM47 44H53', '#2a1d1a', 1.8)],
  },
  Nour: {
    skin: '#9c6240', hair: '#231512', top: '#d99a2b',
    back: 'M50 5C68 4 84 18 82 38 86 54 74 66 66 62H34C26 66 14 54 18 38 16 18 32 4 50 5Z',
    front: 'M32 38C31 24 40 17 50 17S69 24 68 38C62 30 56 28 50 28S38 30 32 38Z',
    extra: () => [path('M34 41H48C48 50 36 51 34 41ZM52 41H66C64 51 52 50 52 41Z', '#1a1113'), line('M33 41H67', '#1a1113', 2)],
  },
  Lucien: {
    skin: '#f0c8a8', hair: '#4a3026', top: '#5a5560',
    front: 'M32 29C32 14 40 9 50 11 60 9 68 14 68 29L82 32C74 38 26 38 18 32Z',
    extra: () => [path('M32 24.5H68L68.300 30C58 32 42 32 31.700 30Z', '#8e2230'), collar('#efe6d6'), path('M47 77H53L55 100H45Z', '#8e2230'), path('M50 54C46 52 40 54 38 58 44 59 48 58 50 56.500 52 58 56 59 62 58 60 54 54 52 50 54Z', '#4a3026')],
  },
  'Salomé': {
    skin: '#f5d0b2', hair: '#d9a441', top: '#5b3a78',
    back: 'M50 1A11 11 0 1 1 49.900 1ZM30 46C27 24 36 13 50 13S73 24 70 46Z',
    front: 'M31 41C31 24 39 16 50 16S69 24 69 41C64 30 58 26 50 26S36 30 31 41Z',
    extra: () => [path('M39 64H61V74C55 78 45 78 39 74Z', '#5b3a78'), s('circle', { cx: 41, cy: 45, r: 6.5, fill: 'none', stroke: '#7a2030', 'stroke-width': 1.8 }), s('circle', { cx: 59, cy: 45, r: 6.5, fill: 'none', stroke: '#7a2030', 'stroke-width': 1.8 }), line('M47.500 45H52.500', '#7a2030', 1.8)],
  },
  Marius: {
    skin: '#b87b52', hair: '#7d2433', top: '#3b4a3f',
    front: 'M31 34C29 16 38 9 50 9S71 16 69 34C58 30 42 30 31 34Z',
    extra: () => [path('M29 30C42 25 58 25 71 30V37C58 32 42 32 29 37Z', '#9b3344'), path('M34 53C36 64 43 68 50 68S64 64 66 53C60 58 40 58 34 53Z', '#3a221a', { opacity: 0.35 }), line('M43 76V90M57 76V90', '#e9dfcb')],
  },
};
/** Autres joueurs de tournoi : mêmes traits, autres couleurs. */
const recolor = (from: string, skin: string, hair: string, top: string): Look => ({ ...LOOKS[from], skin, hair, top });
Object.assign(LOOKS, {
  Camille: recolor('Margot', '#a9704a', '#1d1413', '#c9742f'),
  Hugo: recolor('Lucien', '#c68a60', '#1f1512', '#2f5d8a'),
  'Leïla': recolor('Inès', '#f1c9a8', '#a5532a', '#3d7a4e'),
  Gaspard: recolor('Basile', '#8a5638', '#2a1b16', '#8e2a35'),
  Awa: recolor('Nour', '#6f4430', '#120c0c', '#2f8f8a'),
  Octave: recolor('Marius', '#f2cdb0', '#c9b79a', '#27405e'),
  'Zoé': recolor('Salomé', '#d9a077', '#b23a5a', '#2e6f7a'),
  Karim: recolor('Théo', '#e3b48e', '#5b3420', '#7a8f4a'),
  Jeanne: recolor('Margot', '#f6d6bd', '#d8b25a', '#6a3b93'),
  Sacha: recolor('Inès', '#7d4c33', '#3b2a5c', '#e0c15a'),
});
const KEYS = Object.keys(LOOKS);

/** Un visage différent par joueur. Il dépend du nom seul : il ne dit rien du niveau ni du style. */
export function looksFor(names: string[]): string[] {
  const taken = new Set(names.filter((n) => n in LOOKS));
  return names.map((n) => {
    if (n in LOOKS) return n;
    const free = KEYS.find((k) => !taken.has(k)) ?? KEYS[0];
    taken.add(free);
    return free;
  });
}

let clips = 0;

export function portrait(key: string): SVGElement {
  const { skin, hair, top, back, front, extra } = LOOKS[key];
  const id = `tete-${clips++}`;
  const head = { cx: 50, cy: 43, rx: 18.5, ry: 23 };
  return s('svg', { viewBox: '0 0 100 100', class: 'portrait', 'aria-hidden': 'true' },
    s('clipPath', { id }, s('ellipse', head)),
    back ? path(back, hair) : false,
    path('M8 102C8 82 26 74 42 71H58C74 74 92 82 92 102Z', top),
    path('M62 71C76 75 92 82 92 102H70Z', '#000', { opacity: 0.16 }),
    path('M42 56H58V72C54 78 46 78 42 72Z', skin),
    path('M42 61C47 67 53 67 58 61V69C53 72 47 72 42 69Z', '#3a1510', { opacity: 0.28 }),
    dot(31.5, 46, 4, skin), dot(68.5, 46, 4, skin),
    s('ellipse', { ...head, fill: skin }),
    s('g', { 'clip-path': `url(#${id})` }, path('M58 18C66 36 64 56 52 68H72V18Z', '#3a1510', { opacity: 0.14 })),
    s('g', { class: 'eyes' }, dot(42, 45, 2.1, '#22130f'), dot(58, 45, 2.1, '#22130f')),
    line('M38 39.500C40 38 43 38 45.500 39M54.500 39C57 38 60 38 62 39.500', key === 'Basile' ? '#9a938c' : '#2f1c16', 1.8),
    line('M50 46 48.500 52H51', '#3a1510', 1.4),
    line('M45 58.500C48 60.500 52 60.500 55 58.500', '#7d2f28', 1.9),
    front ? path(front, hair) : false,
    ...(extra?.() ?? []));
}
