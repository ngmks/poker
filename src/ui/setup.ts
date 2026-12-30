import { loadConnection } from '../ai/relay';
import { clearGame, loadGame, newGame, type SavedGame } from '../session';
import { versionLabel } from '../update';
import { looksFor, portrait } from './avatars';
import { formatChips, h } from './dom';
import { cardEl, chipsEl, reveal } from './pieces';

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

/** La table qui t'attend : lampe, adversaires choisis, tapis. */
function scene(looks: string[]): HTMLElement {
  const hand = [cardEl(), cardEl()];
  reveal(hand[0], 51);
  reveal(hand[1], 46);
  return h('div', { class: 'scene', 'aria-hidden': 'true' },
    h('div', { class: 'glow' }),
    h('div', { class: 'lamp' }),
    h('div', { class: `company n${looks.length}` }, ...looks.map(portrait)),
    h('div', { class: 'edge' }, h('div', { class: 'cloth' })),
    h('div', { class: 'props' }, chipsEl(3500), h('span', { class: 'hand' }, ...hand), chipsEl(630)));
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

    const looks = looksFor(prefs.opponents.map((o) => o.trim()));

    root.replaceChildren(h('main', { class: 'lobby' },
      h('div', { class: 'poster' }, scene(looks), h('h1', {}, 'Poker')),
      h('div', { class: 'desk' },
        h('div', { class: 'guests' },
          h('h2', {}, 'À ta table ce soir'),
          h('p', { class: 'hint' }, 'Niveau et style tirés au sort à chaque partie. À toi de les deviner.'),
          h('ul', { class: 'roster' }, ...prefs.opponents.map((name, i) => h('li', {},
            h('span', { class: 'avatar' }, portrait(looks[i])),
            h('input', {
              id: `adversaire-${i + 1}`, value: name, maxlength: 14, 'aria-label': `Nom de l'adversaire ${i + 1}`, autocomplete: 'off',
              oninput: (e: Event) => { prefs.opponents[i] = (e.target as HTMLInputElement).value; save(); },
            }),
            prefs.opponents.length > 1 && h('button', {
              class: 'icon', 'aria-label': `Retirer ${name}`,
              onclick: () => { prefs.opponents.splice(i, 1); save(); draw(); },
            }, '×')))),
          prefs.opponents.length < MAX_OPPONENTS && h('button', {
            class: 'btn add', onclick: () => {
              prefs.opponents.push(NAMES.find((n) => !prefs.opponents.includes(n))!);
              save();
              draw();
            },
          }, 'Inviter un adversaire')),
        h('label', { class: 'field' }, 'Ton nom', h('input', {
          id: 'nom', value: prefs.human, maxlength: 14, autocomplete: 'off',
          oninput: (e: Event) => { prefs.human = (e.target as HTMLInputElement).value; save(); },
        })),
        h('div', { class: 'links' },
          h('button', { class: 'link', onclick: () => start(true) }, 'Jouer sans IA'),
          connected && h('button', { class: 'link', onclick: go.connect }, 'Gérer la connexion')),
        h('p', { class: 'hint version' }, versionLabel)),
      h('div', { class: 'start' },
        canResume && h('button', { class: 'btn resume', onclick: () => go.play(saved) },
          h('span', {}, 'Reprendre'),
          h('strong', {}, `${formatChips(saved.players[0].stack)} jetons`)),
        connected
          ? h('button', { class: 'btn raise', onclick: () => start(false) }, canResume ? 'Nouvelle partie' : 'S’asseoir à la table')
          : h('button', { class: 'btn raise', onclick: go.connect }, 'Connecter l’IA'))));
  };
  draw();
}
