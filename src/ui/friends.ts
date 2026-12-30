import { loadConnection } from '../ai/relay';
import { GuestTable } from '../net/guest';
import { joinRoom, openRoom, type JoinState, type Opened } from '../net/peer';
import { CODE_LENGTH, MAX_PLAYERS, normalizeCode, PROTOCOL, randomCode, uniqueName, cleanName, type Link, type Refusal, type ToHost } from '../net/protocol';
import { Room } from '../net/room';
import { clearGame, HUMAN, newGame, Session, type SavedGame } from '../session';
import { setPlaying } from '../update';
import { dialog, h } from './dom';
import { FALLBACK_NAMES, loadPrefs, savePrefs } from './prefs';
import { tableScreen, type TableScreen } from './table';

const TOKEN_KEY = 'poker-ia.appareil';
const INVITE_KEY = 'poker-ia.invitation';

/** Dernière table rejointe, pour y revenir depuis l'accueil. */
export const lastInvite = () => normalizeCode(localStorage.getItem(INVITE_KEY) ?? '') || null;

function deviceToken(): string {
  let token = localStorage.getItem(TOKEN_KEY);
  if (!token) localStorage.setItem(TOKEN_KEY, token = crypto.randomUUID());
  return token;
}

/** Empêche l'écran de s'éteindre : un téléphone verrouillé couperait la table. */
function stayAwake(): () => void {
  let lock: WakeLockSentinel | null = null;
  let stopped = false;
  const ask = async () => {
    if (document.visibilityState !== 'visible' || stopped) return;
    lock = await navigator.wakeLock?.request('screen').catch(() => null) ?? null;
    if (stopped) void lock?.release();
  };
  document.addEventListener('visibilitychange', ask);
  void ask();
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', ask);
    void lock?.release();
  };
}

const dot = (online: boolean) => h('span', { class: online ? 'dot on' : 'dot', role: 'img', 'aria-label': online ? 'connecté' : 'absent' });

/** Tes invités doivent te reconnaître : « Moi » ne leur dirait rien. */
function askName(root: HTMLElement, home: () => void, next: () => void): void {
  const name = h('input', { maxlength: 14, autocomplete: 'off', required: true });
  root.replaceChildren(h('main', { class: 'setup' },
    h('button', { class: 'link', onclick: home }, '‹ Retour'),
    h('h1', {}, 'Comment t’appelles-tu ?'),
    h('p', { class: 'lede' }, 'Tes invités verront ce nom à la table.'),
    h('form', { onsubmit: (e: Event) => {
      e.preventDefault();
      savePrefs({ ...loadPrefs(), human: cleanName(name.value) });
      next();
    } }, h('label', { class: 'field' }, 'Ton nom', name), h('button', { class: 'btn raise', type: 'submit' }, 'Ouvrir la table'))));
}

/** Salle d'attente de l'organisateur, pour une nouvelle table ou pour en rouvrir une. */
export function hostScreen(root: HTMLElement, home: () => void, saved: SavedGame | null = null): void {
  const prefs = loadPrefs();
  if (!saved && prefs.human === 'Moi') return askName(root, home, () => hostScreen(root, home));
  /** Seulement pour cette table : la liste de l'accueil ne change pas. */
  const opponents = [...prefs.opponents];
  const connection = loadConnection();
  const hostName = saved?.players[0].name ?? cleanName(prefs.human);
  const known = saved?.players.flatMap(({ id, name, token }) => (token ? [{ id, name, token }] : [])) ?? [];
  const room = new Room(saved?.room ?? randomCode(), hostName, known, !!saved);
  let opened: Opened | null = null;
  let closed = false;
  let playing = false;
  let reachable = false;
  let table: TableScreen | null = null;
  const sleep = stayAwake();
  setPlaying(true); // une mise à jour fermerait la table

  /** Les invités passent avant les adversaires IA s'il n'y a plus assez de chaises. */
  const rivals = (): string[] => {
    if (saved) return saved.players.filter((p) => p.spec).map((p) => p.name);
    const used = [hostName, ...room.guests.map((g) => g.name)];
    return opponents.slice(0, MAX_PLAYERS - used.length).map((o, i) => {
      const name = uniqueName(o.trim() || FALLBACK_NAMES[i], used);
      used.push(name);
      return name;
    });
  };
  room.others = rivals;

  const leave = () => {
    closed = true;
    setPlaying(false);
    sleep();
    opened?.close();
    home();
  };

  const url = `${location.origin}${location.pathname}?table=${room.code}`;
  const status = h('p', { class: 'hint', role: 'status' });
  const share = async () => {
    const text = `Rejoins ma table de poker avec le code ${room.code}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Poker', text, url });
      else {
        await navigator.clipboard.writeText(`${text} : ${url}`);
        status.textContent = 'Invitation copiée.';
      }
    } catch { /* partage annulé */ }
  };

  const list = h('ul', { class: 'seats' });
  const start = h('button', { class: 'btn raise', onclick: () => {
    const guests = room.start();
    if (!saved) clearGame();
    const game = saved ?? newGame(hostName, rivals(), !connection, guests, room.code);
    // Sans connexion à l'IA, une table rouverte continue avec les adversaires programmés.
    playing = true;
    table = tableScreen(root, new Session(connection ? game : { ...game, demo: true }, connection, room), leave);
    scrollTo(0, 0);
    refresh();
  } }, saved ? 'Reprendre la partie' : 'Distribuer les cartes');

  const changed = () => {
    draw();
    room.announce();
  };
  const draw = () => {
    const names = rivals();
    const free = MAX_PLAYERS - 1 - room.guests.length - names.length;
    list.replaceChildren(
      h('li', {}, dot(true), h('strong', {}, hostName), h('span', { class: 'hint' }, 'toi')),
      ...room.guests.map((g) => h('li', {}, dot(g.online), h('strong', {}, g.name), h('span', { class: 'hint' }, g.online ? 'à table' : 'absent'),
        !saved && h('button', { class: 'icon', 'aria-label': `Retirer ${g.name}`, onclick: () => room.remove(g.id) }, '×'))),
      ...names.map((name, i) => h('li', {}, h('span', { class: 'dot ai' }), h('strong', {}, name), h('span', { class: 'hint' }, connection ? 'IA' : 'programmé'),
        !saved && h('button', { class: 'icon', 'aria-label': `Retirer ${name}`, onclick: () => {
          opponents.splice(i, 1);
          changed();
        } }, '×'))));
    if (!saved && free > 0) {
      list.append(h('li', {}, h('button', { class: 'link', onclick: () => {
        opponents.push(FALLBACK_NAMES.find((n) => !opponents.includes(n)) ?? 'Invité');
        changed();
      } }, connection ? 'Ajouter un adversaire IA' : 'Ajouter un adversaire programmé')));
    }
    start.disabled = !room.guests.some((g) => g.online);
    status.textContent = !reachable ? 'Ouverture de la table…'
      : start.disabled ? 'La table est ouverte. En attente de ton premier invité…' : 'Tout le monde est là ? Tu peux commencer.';
  };
  const refresh = () => {
    if (closed) return;
    if (!playing) return draw();
    table?.away(room.away);
    table?.notice(reachable ? '' : 'Connexion au serveur d’invitation perdue, nouvelle tentative…');
  };
  room.onChange = refresh;

  root.replaceChildren(h('main', { class: 'setup' },
    h('button', { class: 'link', onclick: leave }, '‹ Retour'),
    h('h1', {}, saved ? 'Rouvrir la table' : 'Ta table est prête'),
    h('p', { class: 'lede' }, 'Donne ce code à tes invités : ils touchent « Rejoindre une table » dans l’app.'),
    h('p', { class: 'code', 'aria-label': `Code ${[...room.code].join(' ')}` }, room.code),
    h('button', { class: 'btn', onclick: share }, 'share' in navigator ? 'Envoyer l’invitation' : 'Copier l’invitation'),
    list, status, start,
    h('p', { class: 'hint' }, `Garde l’app ouverte : ton appareil distribue les cartes.${connection ? ' L’IA utilise ton compte Cloudflare, tes invités n’ont besoin de rien.' : ''}`)));
  draw();

  openRoom(room, (on) => {
    reachable = on;
    refresh();
  }).then((o) => {
    opened = o;
    if (closed) o.close();
  }, () => { status.textContent = 'Le jeu à plusieurs n’a pas pu se charger. Vérifie ta connexion internet.'; });
}

const REFUSED: Record<Refusal, string> = {
  version: 'Vos deux apps n’ont pas la même version. Fermez-les, rouvrez-les, puis réessaie.',
  pleine: 'La table est déjà complète.',
  commencee: 'La partie a déjà commencé. Demande à l’organisateur d’ouvrir une nouvelle table.',
  retire: 'L’organisateur a retiré ta place à cette table.',
};
const WAITING: Record<JoinState, string> = {
  connecting: 'Recherche de la table…',
  absent: 'Aucune table ouverte avec ce code pour l’instant. Vérifie-le et demande à l’organisateur de garder l’app ouverte. On continue de chercher…',
  offline: 'Connexion impossible pour l’instant. Nouvel essai…',
  online: 'Table trouvée…',
};

export function joinScreen(root: HTMLElement, home: () => void, given = ''): void {
  const prefs = loadPrefs();
  const name = h('input', { value: prefs.human === 'Moi' ? '' : prefs.human, maxlength: 14, autocomplete: 'off', required: true, placeholder: 'Comment on t’appelle ?' });
  const code = h('input', {
    class: 'code-input', value: given, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', required: true, placeholder: 'ABCDE',
    oninput: () => { code.value = normalizeCode(code.value); },
  });
  const status = h('p', { class: 'status error', role: 'status' });
  root.replaceChildren(h('main', { class: 'setup' },
    h('button', { class: 'link', onclick: home }, '‹ Retour'),
    h('h1', {}, 'Rejoindre une table'),
    h('p', { class: 'lede' }, 'Demande son code à l’organisateur. Tu n’as besoin d’aucun compte.'),
    h('form', { onsubmit: (e: Event) => {
      e.preventDefault();
      if (code.value.length !== CODE_LENGTH) {
        status.textContent = `Le code compte ${CODE_LENGTH} lettres ou chiffres.`;
        return;
      }
      prefs.human = cleanName(name.value);
      savePrefs(prefs);
      guestScreen(root, home, code.value);
    } },
    h('label', { class: 'field' }, 'Code de la table', code),
    h('label', { class: 'field' }, 'Ton nom', name),
    status, h('button', { class: 'btn raise', type: 'submit' }, 'Rejoindre'))));
}

/** Suit la table d'un organisateur : salle d'attente, puis parties, avec reconnexion automatique. */
export function guestScreen(root: HTMLElement, home: () => void, code: string): void {
  let link: Link<ToHost> | null = null;
  let table: { screen: TableScreen; game: GuestTable } | null = null;
  let closed = false;
  const sleep = stayAwake();
  setPlaying(true);

  const send = (m: ToHost) => link?.send(m);
  const end = () => {
    closed = true;
    sleep();
    table?.screen.close();
    table = null;
    setPlaying(false);
    link?.close();
  };
  const leave = () => {
    send({ t: 'leave' });
    end();
    home();
  };
  const stop = async (title: string, text: string) => {
    end();
    await dialog(title, [h('p', {}, text)], [{ label: 'Retour à l’accueil', value: 'ok', primary: true }]);
    home();
  };

  const title = h('h1', {}, 'On te cherche une chaise');
  const status = h('p', { class: 'lede', role: 'status' });
  const list = h('ul', { class: 'seats' });
  const lobby = () => root.replaceChildren(h('main', { class: 'setup' },
    h('button', { class: 'link', onclick: leave }, '‹ Quitter'), title, h('p', { class: 'code' }, code), status, list));
  lobby();

  joinRoom(code, {
    onState(state) {
      if (closed) return;
      if (state === 'online') send({ t: 'hello', v: PROTOCOL, name: cleanName(loadPrefs().human), token: deviceToken() });
      if (table) table.screen.notice(state === 'online' ? '' : 'Connexion perdue. On te ramène à la table…');
      else status.textContent = WAITING[state];
    },
    onMessage(m) {
      if (closed || m.t === 'pong') return;
      if (m.t === 'refused') {
        localStorage.removeItem(INVITE_KEY);
        void stop('Pas de place à cette table', REFUSED[m.why]);
      } else if (m.t === 'closed') {
        void stop('La table est fermée', 'L’organisateur a quitté la partie. S’il la rouvre, tu retrouveras ta place avec le même code.');
      } else if (m.t === 'lobby') {
        localStorage.setItem(INVITE_KEY, code);
        if (table) { // l'organisateur a rouvert l'app : on attend qu'il relance la partie
          table.screen.close();
          table = null;
          lobby();
        }
        title.textContent = `Tu es à la table de ${m.host}`;
        status.textContent = `${m.host} va distribuer les cartes. Garde l’app ouverte.`;
        list.replaceChildren(...m.names.map((n) => h('li', {}, h('strong', {}, n))));
      } else if (m.t === 'hand' && (!table || m.resync)) {
        table?.screen.close();
        const game = new GuestTable(m, send);
        table = { game, screen: tableScreen(root, game, leave) };
        scrollTo(0, 0);
      } else table?.game.receive(m);
    },
  }).then((l) => {
    link = l;
    if (closed) l.close();
  }, () => { status.textContent = 'Le jeu à plusieurs n’a pas pu se charger. Vérifie ta connexion internet.'; });
}

/** Une partie enregistrée entre amis se rouvre par la salle d'attente. */
export const isShared = (game: SavedGame) => !!game.room && game.players[0].id === HUMAN;
