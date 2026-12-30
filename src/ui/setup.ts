import { loadConnection } from '../ai/relay';
import { clearGame, loadGame, newGame, type SavedGame } from '../session';
import { versionLabel } from '../update';
import { formatChips, h } from './dom';

const PREFS_KEY = 'poker-ia.table';
const MAX_OPPONENTS = 5;
const NAMES = ['Margot', 'Théo', 'Inès', 'Basile', 'Nour', 'Lucien', 'Salomé', 'Marius'];
const DEFAULTS = NAMES.slice(0, 3);

interface Prefs {
  human: string;
  /** Seulement les noms : niveau et style sont tirés au sort au début de la partie. */
  opponents: string[];
}

function loadPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null');
    // Les anciennes versions enregistraient aussi le niveau et le style.
    const opponents = p?.opponents?.map((o: any) => (typeof o === 'string' ? o : o.name));
    if (opponents?.length && opponents.every((n: unknown) => typeof n === 'string')) return { human: String(p.human), opponents };
  } catch { /* préférences illisibles : on repart des valeurs par défaut */ }
  return { human: 'Moi', opponents: [...DEFAULTS] };
}

export function setupScreen(root: HTMLElement, go: { play(game: SavedGame): void; connect(): void }): void {
  const prefs = loadPrefs();
  const save = () => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));

  const draw = () => {
    const connected = loadConnection() !== null;
    const saved = loadGame();
    const start = (demo: boolean) => {
      const used = new Set<string>();
      const opponents = prefs.opponents.map((o, i) => {
        let name = o.trim() || NAMES[i];
        while (used.has(name)) name += ' bis';
        used.add(name);
        return name;
      });
      clearGame();
      go.play(newGame(prefs.human.trim() || 'Moi', opponents, demo));
    };
    const canResume = saved && (saved.demo || connected);

    root.replaceChildren(h('main', { class: 'setup' },
      h('h1', {}, 'Poker'),
      h('p', { class: 'lede' }, 'Texas Hold’em sans limite. Chaque adversaire ne voit que ses propres cartes.'),
      canResume && h('button', { class: 'btn resume', onclick: () => go.play(saved) },
        h('strong', {}, 'Reprendre la partie'),
        h('span', {}, `Main ${saved.handNo + 1}, ${formatChips(saved.players[0].stack)} jetons`)),
      h('label', { class: 'field' }, 'Ton nom', h('input', {
        value: prefs.human, maxlength: 14, autocomplete: 'off',
        oninput: (e: Event) => { prefs.human = (e.target as HTMLInputElement).value; save(); },
      })),
      h('h2', {}, 'Tes adversaires'),
      h('p', { class: 'hint' }, 'Leur niveau et leur style sont tirés au sort à chaque partie. À toi de les deviner.'),
      h('ul', { class: 'roster' }, ...prefs.opponents.map((name, i) => h('li', { class: `seat-${i + 1}` },
        h('span', { class: 'avatar', 'aria-hidden': 'true' }, name.trim().charAt(0).toUpperCase() || '?'),
        h('input', {
          value: name, maxlength: 14, 'aria-label': `Nom de l'adversaire ${i + 1}`, autocomplete: 'off',
          oninput: (e: Event) => { prefs.opponents[i] = (e.target as HTMLInputElement).value; save(); }, onblur: draw,
        }),
        prefs.opponents.length > 1 && h('button', {
          class: 'icon', 'aria-label': `Retirer ${name}`,
          onclick: () => { prefs.opponents.splice(i, 1); save(); draw(); },
        }, '×')))),
      prefs.opponents.length < MAX_OPPONENTS && h('button', {
        class: 'btn ghost', onclick: () => {
          const name = NAMES.find((n) => !prefs.opponents.includes(n))!;
          prefs.opponents.push(name);
          save();
          draw();
        },
      }, 'Ajouter un adversaire'),
      h('div', { class: 'start' },
        connected
          ? h('button', { class: 'btn primary', onclick: () => start(false) }, 'Jouer contre l’IA')
          : h('button', { class: 'btn primary', onclick: go.connect }, 'Connecter l’IA'),
        h('div', { class: 'links' },
          h('button', { class: 'link', onclick: () => start(true) }, 'Jouer sans IA'),
          connected && h('button', { class: 'link', onclick: go.connect }, 'Gérer la connexion'))),
      h('p', { class: 'hint' }, versionLabel)));
  };
  draw();
}
