import { LEVELS, STYLES, type LevelId, type PlayerSpec, type StyleId } from '../../relay/src/roster';
import { loadConnection } from '../ai/relay';
import { clearGame, loadGame, newGame, type SavedGame } from '../session';
import { versionLabel } from '../update';
import { formatChips, h } from './dom';

const PREFS_KEY = 'poker-ia.table';
const MAX_OPPONENTS = 5;
const NAMES = ['Margot', 'Théo', 'Inès', 'Basile', 'Nour', 'Lucien', 'Salomé', 'Marius'];
const DEFAULTS: PlayerSpec[] = [
  { name: 'Margot', level: 'expert', style: 'equilibre' },
  { name: 'Théo', level: 'debutant', style: 'payeur' },
  { name: 'Inès', level: 'avance', style: 'bluffeur' },
];

interface Prefs {
  human: string;
  opponents: PlayerSpec[];
}

function loadPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Prefs | null;
    if (p && p.opponents.length && p.opponents.every((o) => o.level in LEVELS && o.style in STYLES)) return p;
  } catch { /* préférences illisibles : on repart des valeurs par défaut */ }
  return { human: 'Moi', opponents: structuredClone(DEFAULTS) };
}

const select = <T extends string>(label: string, table: Record<T, { label: string }>, value: T, onpick: (v: T) => void) => {
  const el = h('select', { 'aria-label': label, onchange: () => onpick(el.value as T) },
    ...(Object.keys(table) as T[]).map((k) => h('option', { value: k, selected: k === value }, table[k].label)));
  return el;
};

export function setupScreen(root: HTMLElement, go: { play(game: SavedGame): void; connect(): void }): void {
  const prefs = loadPrefs();
  const save = () => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));

  const draw = () => {
    const connected = loadConnection() !== null;
    const saved = loadGame();
    const start = (demo: boolean) => {
      const used = new Set<string>();
      const opponents = prefs.opponents.map((o, i) => {
        let name = o.name.trim() || NAMES[i];
        while (used.has(name)) name += ' bis';
        used.add(name);
        return { ...o, name };
      });
      clearGame();
      go.play(newGame(prefs.human.trim() || 'Moi', opponents, demo));
    };
    const canResume = saved && (saved.demo || connected);

    root.replaceChildren(h('main', { class: 'setup' },
      h('h1', {}, 'Poker'),
      h('p', { class: 'lede' }, 'Texas Hold’em sans limite. Chaque adversaire est une instance de Claude distincte, qui ne voit que ses propres cartes.'),
      canResume && h('button', { class: 'btn resume', onclick: () => go.play(saved) },
        h('strong', {}, 'Reprendre la partie'),
        h('span', {}, `Main ${saved.handNo + 1}, ${formatChips(saved.players[0].stack)} jetons`)),
      h('label', { class: 'field' }, 'Ton nom', h('input', {
        value: prefs.human, maxlength: 14, autocomplete: 'off',
        oninput: (e: Event) => { prefs.human = (e.target as HTMLInputElement).value; save(); },
      })),
      h('h2', {}, 'Tes adversaires'),
      h('ul', { class: 'roster' }, ...prefs.opponents.map((o, i) => {
        const hint = h('p', { class: 'hint' });
        const describe = () => { hint.textContent = `${STYLES[o.style].hint}. Joué par ${LEVELS[o.level].modelLabel.replace(' ', '\u00a0')}.`; };
        describe();
        return h('li', { class: `seat-${i + 1}` },
          h('div', { class: 'roster-head' },
            h('span', { class: 'avatar', 'aria-hidden': 'true' }, o.name.trim().charAt(0).toUpperCase() || '?'),
            h('input', {
              value: o.name, maxlength: 14, 'aria-label': `Nom de l'adversaire ${i + 1}`, autocomplete: 'off',
              oninput: (e: Event) => { o.name = (e.target as HTMLInputElement).value; save(); }, onblur: draw,
            }),
            prefs.opponents.length > 1 && h('button', {
              class: 'icon', 'aria-label': `Retirer ${o.name}`,
              onclick: () => { prefs.opponents.splice(i, 1); save(); draw(); },
            }, '×')),
          h('div', { class: 'pair' },
            select<LevelId>('Niveau', LEVELS, o.level, (v) => { o.level = v; save(); describe(); }),
            select<StyleId>('Style', STYLES, o.style, (v) => { o.style = v; save(); describe(); })),
          hint);
      })),
      prefs.opponents.length < MAX_OPPONENTS && h('button', {
        class: 'btn ghost', onclick: () => {
          const name = NAMES.find((n) => !prefs.opponents.some((o) => o.name === n))!;
          prefs.opponents.push({ name, level: 'intermediaire', style: 'equilibre' });
          save();
          draw();
        },
      }, 'Ajouter un adversaire'),
      h('div', { class: 'start' },
        connected
          ? h('button', { class: 'btn primary', onclick: () => start(false) }, 'Jouer contre Claude')
          : h('button', { class: 'btn primary', onclick: go.connect }, 'Connecter Claude'),
        h('div', { class: 'links' },
          h('button', { class: 'link', onclick: () => start(true) }, 'Essayer sans Claude'),
          connected && h('button', { class: 'link', onclick: go.connect }, 'Gérer la connexion'))),
      h('p', { class: 'hint' }, versionLabel)));
  };
  draw();
}
