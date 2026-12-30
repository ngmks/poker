import { STYLES, LEVELS, type LevelId, type PlayerSpec, type Quota, type StyleId } from '../relay/src/roster';
import { decide, type Choice } from './ai/agent';
import { autopilot } from './ai/autopilot';
import { observe, type HabitBook } from './ai/habits';
import { RelayFailure, type Connection } from './ai/relay';
import { randomInt, type Card } from './engine/cards';
import { Hand, type Action, type HandEvent, type Legal } from './engine/hand';
import type { PublicPlayer } from './net/protocol';
import type { Guest, Room } from './net/room';

export const HUMAN = 'moi';
export const START_STACK = 1000;
const LEVEL_EVERY = 8;
const BLINDS = [[10, 20], [15, 30], [25, 50], [50, 100], [75, 150], [100, 200], [200, 400], [400, 800]];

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
  /** Code de la table, pour une partie entre amis. */
  room?: string;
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
  waitNext?(): Promise<void>;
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
      && g.players.every((p) => Number.isInteger(p.stack) && (p.id === HUMAN || typeof p.token === 'string' || (p.spec && p.spec.level in LEVELS && p.spec.style in STYLES)));
    return ok ? g : null;
  } catch {
    return null;
  }
}
export const clearGame = () => localStorage.removeItem(SAVE_KEY);

const pick = <T extends string>(table: Record<T, unknown>): T => {
  const keys = Object.keys(table) as T[];
  return keys[randomInt(keys.length)];
};

/** Mélange les places autour de la table ; l'organisateur reste en tête de liste. */
function shuffleSeats(players: PlayerState[]): void {
  for (let i = players.length - 1; i > 1; i--) {
    const j = 1 + randomInt(i);
    [players[i], players[j]] = [players[j], players[i]];
  }
}

/** Niveau et style de chaque adversaire sont tirés au sort à chaque partie, et restent inconnus du joueur. */
const drawSpec = (name: string): PlayerSpec => ({ name, level: pick<LevelId>(LEVELS), style: pick<StyleId>(STYLES) });

export function newGame(humanName: string, opponents: string[], demo: boolean, guests: Guest[] = [], room?: string): SavedGame {
  const players: PlayerState[] = [
    { id: HUMAN, name: humanName, stack: START_STACK },
    ...guests.map(({ id, name, token }) => ({ id, name, token, stack: START_STACK })),
    ...opponents.map((name, i) => ({ id: `ia${i + 1}`, name, stack: START_STACK, spec: drawSpec(name) })),
  ];
  if (room) shuffleSeats(players);
  return { version: 1, demo, ...(room && { room }), players, buttonId: players[randomInt(players.length)].id, handNo: 0 };
}

export class Session implements Table {
  readonly me = HUMAN;
  hand: Hand | null = null;
  /** Consommation du jour, telle que rapportée par le relais. */
  quota: Quota | null = null;
  private quotaSpent = false;
  private abort = new AbortController();

  constructor(readonly game: SavedGame, private readonly connection: Connection | null, private readonly room: Room | null = null) {
    if (!game.demo && !connection) throw new Error('Connexion à l’IA manquante.');
  }

  get alive(): PlayerState[] {
    return this.game.players.filter((p) => p.stack > 0);
  }
  /** Sans les niveaux, styles ni secrets : c'est aussi ce que reçoivent les invités. */
  get players(): PublicPlayer[] {
    return this.game.players.map(({ id, name, stack }) => ({ id, name, stack }));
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
  get blinds(): number[] {
    const step = Math.floor(Math.max(0, this.game.handNo - 1) / LEVEL_EVERY);
    return BLINDS[Math.min(step, BLINDS.length - 1)];
  }
  /** La partie s'arrête quand il reste un seul joueur, ou plus aucun humain. */
  get over(): boolean {
    return this.alive.length === 1 || !this.alive.some((p) => !p.spec);
  }

  /** Nouvelle partie avec les mêmes joueurs ; les adversaires IA changent de caractère. */
  rematch(): void {
    const { game } = this;
    for (const p of game.players) {
      p.stack = START_STACK;
      if (p.spec) p.spec = drawSpec(p.name);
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
    const button = seated.findIndex((p) => p.id === game.buttonId);
    const hand = new Hand(seated.map((p) => ({ id: p.id, stack: p.stack })), Math.max(0, button), sb, bb);
    this.hand = hand;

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
        const choice = await this.choose(player, hand, view);
        view.thinking(null);
        action = choice.action;
        if (choice.quota) this.quota = choice.quota;
      }
      if (this.abort.signal.aborted) return;
      hand.act(action);
      for (const e of hand.events.slice(from)) await show(e);
    }

    hand.seats.forEach((s, i) => (seated[i].stack = s.stack));
    game.habits = observe(game.habits ?? {}, hand);
    game.buttonId = this.nextButton(game.buttonId);
    if (this.over) clearGame();
    else this.save();
    this.room?.done(this.players, this.over);
  }

  private async choose(player: PlayerState, hand: Hand, view: TableView): Promise<Choice> {
    const auto = (): Choice => ({ action: autopilot(hand, player.spec!) });
    if (this.game.demo || this.quotaSpent) {
      await new Promise((r) => setTimeout(r, 500 + Math.random() * 500));
      return auto();
    }
    for (;;) {
      try {
        const watched = hand.live.some((s) => !this.game.players.find((p) => p.id === s.id)!.spec);
        return await decide(hand, player.spec!, this.connection!, this.abort.signal, this.game.habits, watched);
      } catch (e) {
        if (this.abort.signal.aborted) return auto();
        if ((await view.onFailure(player.name, e as Error)) === 'autopilot') {
          // Quota épuisé : inutile de reposer la question à chaque coup.
          if (e instanceof RelayFailure && e.code === 'quota') this.quotaSpent = true;
          return auto();
        }
      }
    }
  }

  private nextButton(current: string): string {
    const all = this.game.players;
    const i = all.findIndex((p) => p.id === current);
    for (let k = 1; k <= all.length; k++) {
      const p = all[(i + k) % all.length];
      if (p.stack > 0) return p.id;
    }
    return current;
  }
}
