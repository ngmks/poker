import { loadConnection } from '../ai/relay';
import { clearGame, loadGame, newGame, newTournament, type SavedGame } from '../session';
import { CHAIRS, FIELD, TABLES } from '../tournament';
import { versionLabel } from '../update';
import { looksFor, portrait } from './avatars';
import { formatChips, h } from './dom';
import { isShared, lastInvite } from './friends';
import { cardEl, chipsEl, reveal } from './pieces';
import { FALLBACK_NAMES as NAMES, TOURNAMENT_NAMES, loadPrefs, savePrefs } from './prefs';

const MAX_OPPONENTS = 5;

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

export function setupScreen(root: HTMLElement, go: {
  play(game: SavedGame): void; connect(): void; host(saved?: SavedGame): void; join(code?: string): void; rejoin(code: string): void;
}): void {
  const prefs = loadPrefs();
  const save = () => savePrefs(prefs);

  const draw = () => {
    const connected = loadConnection() !== null;
    const saved = loadGame();
    const human = prefs.human.trim() || 'Moi';
    const opponents = () => {
      const used = new Set<string>();
      return prefs.opponents.map((o, i) => {
        let name = o.trim() || NAMES[i];
        while (used.has(name)) name += ' bis';
        used.add(name);
        return name;
      });
    };
    const start = (demo: boolean) => {
      clearGame();
      go.play(newGame(human, opponents(), demo));
    };
    /** Tes adversaires habituels sont inscrits, d'autres joueurs complètent le tournoi. */
    const enter = (demo: boolean) => {
      const known = opponents();
      const others = TOURNAMENT_NAMES.filter((n) => !known.includes(n) && n !== human);
      clearGame();
      go.play(newTournament(human, [...known, ...others].slice(0, FIELD - 1), demo));
    };
    const canResume = saved && (saved.demo || connected || isShared(saved));
    const invite = lastInvite();

    const looks = looksFor(prefs.opponents.map((o) => o.trim()));

    root.replaceChildren(h('main', { class: 'lobby' },
      h('div', { class: 'poster' }, scene(looks), h('h1', {}, 'Poker')),
      h('div', { class: 'desk' },
        h('div', { class: 'guests' },
          h('h2', {}, 'Entre amis'),
          h('p', { class: 'hint' }, 'Invite quelqu’un avec un code. Les adversaires choisis plus bas complètent la table.'),
          h('div', { class: 'duo' },
            h('button', { class: 'btn', onclick: () => go.host() }, 'Inviter des amis'),
            h('button', { class: 'btn', onclick: () => go.join() }, 'Rejoindre une table')),
          !!invite && h('button', { class: 'link', onclick: () => go.rejoin(invite) }, `Revenir à la table ${invite}`)),
        h('div', { class: 'guests' },
          h('h2', {}, 'Tournoi'),
          h('p', { class: 'hint' }, `${FIELD} joueurs, ${TABLES} tables de ${CHAIRS}. Les tables se regroupent jusqu’à la finale.`),
          connected
            ? h('div', { class: 'duo' },
              h('button', { class: 'btn', onclick: () => enter(false) }, 'Tournoi avec IA'),
              h('button', { class: 'btn', onclick: () => enter(true) }, 'Tournoi sans IA'))
            : h('button', { class: 'btn', onclick: () => enter(true) }, 'Tournoi sans IA')),
        h('div', { class: 'guests' },
          h('h2', {}, 'À ta table ce soir'),
          h('p', { class: 'hint' }, 'Chacun garde son caractère d’une partie à l’autre : à toi de le deviner. Change un nom, et un inconnu au caractère tiré au sort prend la place.'),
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
          }, 'Ajouter un adversaire')),
        h('label', { class: 'field' }, 'Ton nom', h('input', {
          id: 'nom', value: prefs.human, maxlength: 14, autocomplete: 'off',
          oninput: (e: Event) => { prefs.human = (e.target as HTMLInputElement).value; save(); },
        })),
        h('div', { class: 'links' },
          h('button', { class: 'link', onclick: () => start(true) }, 'Jouer sans IA'),
          connected && h('button', { class: 'link', onclick: go.connect }, 'Gérer la connexion')),
        h('p', { class: 'hint version' }, versionLabel)),
      h('div', { class: 'start' },
        canResume && h('button', { class: 'btn resume', onclick: () => (isShared(saved) ? go.host(saved) : go.play(saved)) },
          h('span', {}, 'Reprendre'),
          h('strong', {}, isShared(saved) ? `Table ${saved.room}` : `${saved.tour ? 'Tournoi, ' : ''}${formatChips(saved.players[0].stack)} jetons`)),
        connected
          ? h('button', { class: 'btn raise', onclick: () => start(false) }, canResume ? 'Nouvelle partie' : 'S’asseoir à la table')
          : h('button', { class: 'btn raise', onclick: go.connect }, 'Connecter l’IA'))));
  };
  draw();
}
