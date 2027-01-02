import { STYLES, LEVELS, type PlayerSpec, type Quota } from '../relay/src/roster';
import { decide, type Choice } from './ai/agent';
import { autopilot } from './ai/autopilot';
import { observe, type HabitBook } from './ai/habits';
import type { Step } from './ai/trace';
import { RelayFailure, type Connection } from './ai/relay';
import { specFor } from './cast';
import { randomInt, type Card } from './engine/cards';
import { Hand, type Action, type HandEvent, type Legal } from './engine/hand';
import type { PublicPlayer } from './net/protocol';
import type { Guest, Room } from './net/room';
import { chosenRules, OLD_RULES, pace, type Rules } from './settings';
import { nextAlive, openTour, settleTour, snapshot, type Seating, type Tour, type TourTable } from './tournament';

export const HUMAN = 'moi';
const BLINDS = [[10, 20], [15, 30], [25, 50], [50, 100], [75, 150], [100, 200], [200, 400], [400, 800]];
/** Un tournoi réunit trois fois plus de jetons : les blinds montent plus haut. */
const TOUR_BLINDS = [...BLINDS, [600, 1200], [1000, 2000], [2000, 4000]];

export interface PlayerState {
  id: string;
  /** Absent pour un humain. */
  spec?: PlayerSpec;
  /** Invité : secret de son appareil, pour lui rendre sa place. Ne quitte jamais l'appareil de l'organisateur. */
  token?: string;
  name: string;
  stack: number;
}

export interface SavedGame {
  version: 1;
  demo: boolean;
  players: PlayerState[];
  buttonId: string;
  handNo: number;
  /** Ce que la table a vu de chacun ; absent des parties enregistrées par une ancienne version. */
  habits?: HabitBook;
  /** Absent des parties enregistrées par une ancienne version. */
  rules?: Rules;
  /** Code de la table, pour une partie entre amis. */
  room?: string;
  /** Tables et éliminés, pour un tournoi ; `players` réunit alors tous les inscrits. */
  tour?: Tour;
}

/** Un inscrit au classement : `place` tient compte des tapis, puis de l'ordre des éliminations. */
export interface Ranked extends PublicPlayer {
  place: number;
}
export interface Standing {
  /** Du premier au dernier. */
  ranks: Ranked[];
  left: number;
  average: number;
  table: string;
  /** Étapes jouées, de la première à celle en cours. */
  stages: readonly Seating[][];
}

/** Une décision d'un adversaire dans la main en cours, et tout ce qui y a mené. */
export interface Decision {
  board: readonly Card[];
  pot: number;
  call: number;
  steps: Step[];
  event: Extract<HandEvent, { type: 'action' }>;
}
/** Tout ce que cache un adversaire. Montré seulement quand le joueur le demande. */
export interface Insight {
  spec: PlayerSpec;
  cards: readonly Card[];
  decisions: readonly Decision[];
  /** Noms dans l'ordre des sièges : P1, P2… dans les textes envoyés à Gemma. */
  seats: readonly string[];
}

/** Ce que l'écran a besoin de savoir de la main. */
export interface HandView {
  readonly seats: readonly { id: string; stack: number; total: number; cards: readonly Card[] }[];
  readonly button: number;
  readonly smallBlind: number;
  readonly bigBlind: number;
  readonly toAct: number | null;
  readonly currentBet: number;
  readonly pot: number;
  legal(): Legal;
}

/** Une table à afficher : celle que cet appareil arbitre, ou celle d'un organisateur qu'il suit. */
export interface Table {
  /** Identifiant du joueur qui tient cet appareil. */
  readonly me: string;
  readonly players: readonly PublicPlayer[];
  readonly handNo: number;
  readonly hand: HandView | null;
  readonly over: boolean;
  /** Seul contre l'IA, sans autre humain. */
  readonly solo: boolean;
  /** Petite indication en haut à droite. */
  readonly label: string;
  readonly leaveText: string;
  /** Nom de l'organisateur, s'il lance les mains à ta place ; `waitNext` attend alors la suivante. */
  readonly host?: string;
  /** Tournoi : classement en direct, et tous les adversaires inscrits, pour que chacun garde son visage. */
  readonly standing?: Standing;
  readonly field?: readonly PublicPlayer[];
  /** Tournoi : ce qui a changé à ta table depuis la dernière main. */
  readonly news?: string;
  /** Tournoi, une fois éliminé : fait jouer une main aux tables restantes. Renvoie false quand il ne reste qu'un joueur. */
  playOn?(): boolean;
  waitNext?(): Promise<void>;
  /** Absent ou null si cet appareil ne doit pas le savoir : entre amis, ce serait de la triche. */
  insight?(id: string): Insight | null;
  playHand(view: TableView): Promise<void>;
  rematch?(): void;
  stop(): void;
}

export interface TableView {
  /** Sans argument : nouvelle main, tapis de départ. Avec : rejoue cet événement à l'écran. */
  update(event?: HandEvent): Promise<void>;
  /** Renvoie null si le signal annule la question. */
  askHuman(signal?: AbortSignal): Promise<Action | null>;
  /** `skip` permet de passer le tour d'un invité qui tarde trop. */
  thinking(id: string | null, skip?: () => void): void;
  /** Invités dont la connexion est coupée. */
  away(ids: string[]): void;
  /** Le modèle n'a pas répondu : faut-il réessayer, ou laisser le pilote automatique jouer ce coup ? */
  onFailure(name: string, error: Error): Promise<'retry' | 'autopilot'>;
}

const SAVE_KEY = 'poker-ia.partie';

export function loadGame(): SavedGame | null {
  try {
    const g = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null') as SavedGame | null;
    const ok = g?.version === 1 && g.players.length > 1
      && g.players.every((p) => Number.isInteger(p.stack) && (p.id === HUMAN || typeof p.token === 'string' || (p.spec && p.spec.level in LEVELS && p.spec.style in STYLES)))
      && (!g.tour || g.tour.tables.some((t) => t.seats.includes(HUMAN)));
    // Tournoi commencé avant la version 17 : l'historique part des tables actuelles.
    if (ok && g.tour) g.tour.stages ??= [snapshot(g.tour.tables)];
    return ok ? g : null;
  } catch {
    return null;
  }
}
export const clearGame = () => localStorage.removeItem(SAVE_KEY);

/** Mélange les places autour de la table ; l'organisateur reste en tête de liste. */
function shuffleSeats(players: PlayerState[]): void {
  for (let i = players.length - 1; i > 1; i--) {
    const j = 1 + randomInt(i);
    [players[i], players[j]] = [players[j], players[i]];
  }
}

export function newGame(humanName: string, opponents: string[], demo: boolean, guests: Guest[] = [], room?: string): SavedGame {
  const rules = chosenRules();
  const { stack } = rules;
  const players: PlayerState[] = [
    { id: HUMAN, name: humanName, stack },
    ...guests.map(({ id, name, token }) => ({ id, name, token, stack })),
    ...opponents.map((name, i) => ({ id: `ia${i + 1}`, name, stack, spec: specFor(name) })),
  ];
  if (room) shuffleSeats(players);
  return { version: 1, demo, rules, ...(room && { room }), players, buttonId: players[randomInt(players.length)].id, handNo: 0 };
}

/** Tournoi en solo : `names` contient tous les adversaires. */
export function newTournament(humanName: string, names: string[], demo: boolean): SavedGame {
  const game = newGame(humanName, names, demo);
  return { ...game, tour: openTour(game.players.map((p) => p.id)) };
}

export class Session implements Table {
  readonly me = HUMAN;
  news = '';
  hand: Hand | null = null;
  /** Consommation du jour, telle que rapportée par le relais. */
  quota: Quota | null = null;
  private quotaSpent = false;
  private decisions: Record<string, Decision[]> = {};
  private abort = new AbortController();

  constructor(readonly game: SavedGame, private readonly connection: Connection | null, private readonly room: Room | null = null) {
    if (!game.demo && !connection) throw new Error('Connexion à l’IA manquante.');
  }

  get alive(): PlayerState[] {
    return this.seats.filter((p) => p.stack > 0);
  }
  /** Les joueurs de ta table. */
  private get seats(): PlayerState[] {
    return this.table ? this.table.seats.map((id) => this.player(id)) : this.game.players;
  }
  private get table(): TourTable | undefined {
    return this.game.tour?.tables.find((t) => t.seats.includes(HUMAN));
  }
  private player(id: string): PlayerState {
    return this.game.players.find((p) => p.id === id)!;
  }
  /** Sans les niveaux, styles ni secrets : c'est aussi ce que reçoivent les invités. */
  get players(): PublicPlayer[] {
    return this.seats.map(({ id, name, stack }) => ({ id, name, stack }));
  }
  get field(): PublicPlayer[] | undefined {
    return this.game.tour && this.game.players.filter((p) => p.id !== HUMAN).map(({ id, name, stack }) => ({ id, name, stack }));
  }
  get standing(): Standing | undefined {
    const { tour, players } = this.game;
    if (!tour) return undefined;
    const alive = players.filter((p) => p.stack > 0).sort((a, b) => b.stack - a.stack);
    const order = [...alive, ...[...tour.out].reverse().map((id) => this.player(id))];
    return {
      // À tapis égal, même place.
      ranks: order.map(({ id, name, stack }, i) => ({ id, name, stack, place: stack ? 1 + alive.findIndex((p) => p.stack === stack) : i + 1 })),
      left: alive.length,
      average: Math.round((players.length * this.rules.stack) / alive.length),
      table: tour.tables.length === 1 ? 'Table finale' : this.table ? `Table ${this.table.no}` : '',
      stages: tour.stages,
    };
  }
  get handNo(): number {
    return this.game.handNo;
  }
  get solo(): boolean {
    return !this.room;
  }
  get label(): string {
    if (this.room) return `Table ${this.room.code}`;
    return this.game.demo ? 'Sans IA' : this.quota ? `Quota ${Math.ceil((100 * this.quota.used) / this.quota.limit)} %` : '';
  }
  get leaveText(): string {
    return this.room
      ? 'La table fermera pour tout le monde et la main en cours sera annulée. Tu pourras la rouvrir avec le même code.'
      : 'La main en cours sera annulée. Tu pourras reprendre la partie au début de cette main.';
  }
  private get rules(): Rules {
    return this.game.rules ?? OLD_RULES;
  }
  get blinds(): number[] {
    // Un tournoi sans hausse n'en finirait pas.
    const every = this.rules.every || (this.game.tour ? 16 : Infinity);
    const step = Math.floor(Math.max(0, this.game.handNo - 1) / every);
    const scale = this.game.tour ? TOUR_BLINDS : BLINDS;
    return scale[Math.min(step, scale.length - 1)];
  }
  /** La partie s'arrête quand il reste un seul joueur, ou plus aucun humain. */
  get over(): boolean {
    if (this.game.tour) return !this.player(HUMAN).stack || this.game.players.filter((p) => p.stack > 0).length === 1;
    return this.alive.length === 1 || !this.alive.some((p) => !p.spec);
  }

  insight(id: string): Insight | null {
    const spec = this.player(id)?.spec;
    const cards = this.hand?.seats.find((s) => s.id === id)?.cards;
    return !this.room && spec && cards ? { spec, cards, decisions: this.decisions[id] ?? [], seats: this.hand!.seats.map((s) => this.player(s.id).name) } : null;
  }

  /** Nouvelle partie avec les mêmes joueurs ; les adversaires IA gardent leur caractère. */
  rematch(): void {
    const { game } = this;
    for (const p of game.players) {
      p.stack = this.rules.stack;
      if (p.spec) p.spec = specFor(p.name);
    }
    game.handNo = 0;
    game.habits = {};
    game.buttonId = game.players[randomInt(game.players.length)].id;
  }

  save(): void {
    localStorage.setItem(SAVE_KEY, JSON.stringify(this.game));
  }
  stop(): void {
    this.abort.abort();
  }

  /** Joue une main complète. Les tapis ne sont enregistrés qu'à la fin : une main interrompue est annulée. */
  async playHand(view: TableView): Promise<void> {
    const { game } = this;
    this.save();
    game.handNo++;
    const seated = this.alive;
    const [sb, bb] = this.blinds;
    const button = seated.findIndex((p) => p.id === (this.table ?? game).buttonId);
    const hand = new Hand(seated.map((p) => ({ id: p.id, stack: p.stack })), Math.max(0, button), sb, bb);
    this.hand = hand;
    this.decisions = {};

    const show = async (e: HandEvent) => {
      this.room?.event(e);
      await view.update(e);
    };

    this.room?.deal(hand, game.handNo, this.players);
    await view.update();
    // Peut aller jusqu'à l'abattage si les blinds mettent tout le monde à tapis.
    for (const e of [...hand.events]) await show(e);
    while (!hand.finished) {
      const player = seated[hand.toAct!];
      const from = hand.events.length;
      let action: Action;
      const steps: Step[] = [];
      const scene = { board: [...hand.board], pot: hand.pot, call: hand.legal().callAmount };
      if (this.abort.signal.aborted) return;
      this.room?.thinking(player.id);
      if (player.id === HUMAN) {
        action = (await view.askHuman())!;
      } else if (!player.spec) {
        view.thinking(player.id, () => this.room!.skip());
        action = await this.room!.ask(player.id, hand);
        view.thinking(null);
      } else {
        view.thinking(player.id);
        const choice = await this.choose(player, hand, view, steps);
        view.thinking(null);
        action = choice.action;
        if (choice.quota) this.quota = choice.quota;
      }
      if (this.abort.signal.aborted) return;
      hand.act(action);
      const event = hand.events[from];
      if (player.spec && event.type === 'action') (this.decisions[player.id] ??= []).push({ ...scene, steps, event });
      for (const e of hand.events.slice(from)) await show(e);
    }

    const before = Object.fromEntries(game.players.map((p) => [p.id, p.stack]));
    hand.seats.forEach((s, i) => (seated[i].stack = s.stack));
    game.habits = observe(game.habits ?? {}, hand);
    const stackOf = (id: string) => this.player(id).stack;
    if (game.tour) this.advance(game.tour, before);
    else game.buttonId = nextAlive(game.players.map((p) => p.id), game.buttonId, stackOf);
    if (this.over) clearGame();
    else this.save();
    this.room?.done(this.players, this.over);
  }

  private async choose(player: PlayerState, hand: Hand, view: TableView, steps: Step[]): Promise<Choice> {
    const auto = (): Choice => ({ action: autopilot(hand, player.spec!, Math.random, (s) => steps.push(s)) });
    if (this.game.demo || this.quotaSpent) {
      steps.push({ part: 'rules', title: 'Joueur sans IA', lines: [this.game.demo ? 'Partie sans IA : ses règles fixes décident.' : 'Quota du jour épuisé : des règles fixes décident.'] });
      await new Promise((r) => setTimeout(r, (500 + Math.random() * 500) * pace()));
      return auto();
    }
    for (;;) {
      try {
        const watched = hand.live.some((s) => !this.game.players.find((p) => p.id === s.id)!.spec);
        return await decide(hand, player.spec!, this.connection!, this.abort.signal, this.game.habits, watched, (s) => steps.push(s));
      } catch (e) {
        if (this.abort.signal.aborted) return auto();
        steps.push({ part: 'rules', title: 'L’IA n’a pas répondu', lines: [(e as Error).message] });
        if ((await view.onFailure(player.name, e as Error)) === 'autopilot') {
          // Quota épuisé : inutile de reposer la question à chaque coup.
          if (e instanceof RelayFailure && e.code === 'quota') this.quotaSpent = true;
          steps.push({ part: 'rules', title: 'Joueur sans IA', lines: ['Tu as laissé le pilote automatique jouer : des règles fixes décident.'] });
          return auto();
        }
      }
    }
  }

  playOn(): boolean {
    const { game } = this;
    if (!game.tour || this.player(HUMAN).stack || this.standing!.left < 2) return false;
    game.handNo++;
    this.advance(game.tour, Object.fromEntries(game.players.map((p) => [p.id, p.stack])));
    return this.standing!.left > 1;
  }

  /** Tournoi : les autres tables jouent la même main en pilote automatique, sans toucher au quota, puis tout le monde se replace. */
  private advance(tour: Tour, before: Record<string, number>): void {
    const mine = this.table;
    const [sb, bb] = this.blinds;
    for (const t of tour.tables) {
      if (t === mine) continue;
      const seated = t.seats.map((id) => this.player(id));
      const hand = new Hand(seated.map((p) => ({ id: p.id, stack: p.stack })), t.seats.indexOf(t.buttonId), sb, bb);
      while (!hand.finished) hand.act(autopilot(hand, seated[hand.toAct!].spec!));
      hand.seats.forEach((s, i) => (seated[i].stack = s.stack));
    }
    const known = new Set(mine?.seats);
    const wasFinal = tour.tables.length === 1;
    settleTour(tour, (id) => this.player(id).stack, before, HUMAN);

    const now = this.table;
    const fresh = now?.seats.filter((id) => !known.has(id)).map((id) => this.player(id).name) ?? [];
    if (!now) this.news = '';
    else if (tour.tables.length === 1 && !wasFinal) this.news = 'Table finale !';
    else if (now !== mine) this.news = `Tu passes à la table ${now.no}`;
    else if (fresh.length) this.news = `${new Intl.ListFormat('fr').format(fresh)} ${fresh.length > 1 ? 'arrivent' : 'arrive'} à ta table`;
    else this.news = '';
  }
}
