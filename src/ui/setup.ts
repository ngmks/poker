import { loadConnection } from '../ai/relay';
import { clearGame, loadGame, newGame, newTournament, type SavedGame } from '../session';
import { CHAIRS, FIELD, TABLES } from '../tournament';
import { versionLabel } from '../update';
import { looksFor, portrait } from './avatars';
import { formatChips, h } from './dom';
import { isShared, lastInvite } from './friends';
import { cardEl, chipsEl, reveal } from './pieces';
import { settingsButton } from './settings';
import { MAX_OPPONENTS, TOURNAMENT_NAMES, loadPrefs, savePrefs } from './prefs';

/** Les 18 joueurs prédéfinis à toucher pour les asseoir ou les retirer, et les inconnus que tu nommes toi-même. */
function picker(opponents: string[], changed: () => void): HTMLElement {
  const isCast = (name: string) => TOURNAMENT_NAMES.includes(name);
  const count = h('p', { class: 'count', role: 'status' });
  const strangers = h('ul', { class: 'roster' });
  const faces = TOURNAMENT_NAMES.map((name) => h('button', { type: 'button', onclick: () => toggle(name) },
    h('span', { class: 'avatar' }, portrait(name)), h('span', {}, name)));
  const add = h('button', { class: 'btn add', onclick: () => {
    opponents.push('');
    sync();
    strangers.querySelector<HTMLInputElement>('li:last-child input')!.focus();
  } }, 'Ajouter un inconnu');

  const remove = (i: number) => {
    if (opponents.length === 1) {
      count.textContent = 'Il faut au moins un adversaire. Choisis d’abord son remplaçant.';
      return;
    }
    opponents.splice(i, 1);
    sync();
  };
  const toggle = (name: string) => {
    const i = opponents.indexOf(name);
    if (i >= 0) return remove(i);
    if (opponents.length === MAX_OPPONENTS) {
      count.textContent = 'La table est complète. Retire d’abord un joueur.';
      return;
    }
    opponents.push(name);
    sync();
  };
  /** Nom saisi : vide ou déjà à table, l'inconnu s'en va ; celui d'un joueur prédéfini, c'est lui qui vient. */
  const named = (i: number) => {
    if (syncing) return; // retirer un champ de la page lui fait perdre le focus
    const name = opponents[i].trim();
    opponents[i] = name;
    if ((!name || opponents.indexOf(name) !== i || opponents.lastIndexOf(name) !== i) && opponents.length > 1) opponents.splice(i, 1);
    else if (!isCast(name)) return changed();
    sync();
  };

  let syncing = false;
  const sync = () => {
    syncing = true;
    const full = opponents.length === MAX_OPPONENTS;
    const looks = looksFor(opponents);
    count.textContent = `${opponents.length} sur ${MAX_OPPONENTS}${full ? ', table complète' : ''}`;
    faces.forEach((b, i) => {
      const on = opponents.includes(TOURNAMENT_NAMES[i]);
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-disabled', String(full && !on));
    });
    strangers.replaceChildren(...opponents.flatMap((name, i) => (isCast(name) ? [] : [h('li', {},
      h('span', { class: 'avatar' }, portrait(looks[i])),
      h('input', {
        value: name, maxlength: 14, 'aria-label': 'Nom de l’inconnu', placeholder: 'Son nom', autocomplete: 'off',
        oninput: (e: Event) => { opponents[i] = (e.target as HTMLInputElement).value; changed(); },
        onchange: () => named(i),
        onblur: () => { if (!opponents[i]?.trim()) named(i); },
      }),
      h('button', { class: 'icon', 'aria-label': `Retirer ${name || 'cet inconnu'}`, onclick: () => remove(i) }, '×'))])));
    strangers.hidden = !strangers.childElementCount;
    add.hidden = full;
    syncing = false;
    changed();
  };
  sync();

  return h('div', { class: 'guests' },
    h('div', { class: 'title' }, h('h2', {}, 'À ta table ce soir'), count),
    h('p', { class: 'hint' }, `Touche jusqu’à ${MAX_OPPONENTS} joueurs pour les asseoir. Chacun garde son caractère d’une partie à l’autre : à toi de le deviner.`),
    h('div', { class: 'faces', role: 'group', 'aria-label': 'Joueurs' }, ...faces),
    strangers, add);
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

export function setupScreen(root: HTMLElement, go: {
  play(game: SavedGame): void; connect(): void; host(saved?: SavedGame): void; join(code?: string): void; rejoin(code: string): void;
}): void {
  const prefs = loadPrefs();
  const save = () => savePrefs(prefs);

  const connected = loadConnection() !== null;
  const saved = loadGame();
  const human = prefs.human.trim() || 'Moi';
  const opponents = () => {
    const used = new Set<string>();
    const names = prefs.opponents.map((o) => o.trim()).filter(Boolean);
    return (names.length ? names : [TOURNAMENT_NAMES[0]]).map((name) => {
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

  const view = h('div', { class: 'view' });
  const seats = picker(prefs.opponents, () => {
    save();
    view.replaceChildren(scene(looksFor(prefs.opponents.map((o) => o.trim()))));
  });

  root.replaceChildren(h('main', { class: 'lobby' },
    h('div', { class: 'poster' }, view, h('h1', {}, 'Poker'), settingsButton()),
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
      seats,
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
}
