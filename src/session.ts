import { STYLES, LEVELS, type LevelId, type PlayerSpec, type Quota, type StyleId } from '../relay/src/roster';
import { decide, type Choice } from './ai/agent';
import { autopilot } from './ai/autopilot';
import { observe, type HabitBook } from './ai/habits';
import { RelayFailure, type Connection } from './ai/relay';
import { randomInt } from './engine/cards';
import { Hand, type Action, type HandEvent } from './engine/hand';

export const HUMAN = 'moi';
export const START_STACK = 1000;
const LEVEL_EVERY = 8;
const BLINDS = [[10, 20], [15, 30], [25, 50], [50, 100], [75, 150], [100, 200], [200, 400], [400, 800]];

export interface PlayerState {
  id: string;
  /** Absent pour l'humain. */
  spec?: PlayerSpec;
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
}

export interface TableView {
  /** Sans argument : nouvelle main, tapis de départ. Avec : rejoue cet événement à l'écran. */
  update(event?: HandEvent): Promise<void>;
  askHuman(): Promise<Action>;
  thinking(id: string | null): void;
  /** Le modèle n'a pas répondu : faut-il réessayer, ou laisser le pilote automatique jouer ce coup ? */
  onFailure(name: string, error: Error): Promise<'retry' | 'autopilot'>;
}

const SAVE_KEY = 'poker-ia.partie';

export function loadGame(): SavedGame | null {
  try {
    const g = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null') as SavedGame | null;
    const ok = g?.version === 1 && g.players.length > 1
      && g.players.every((p) => Number.isInteger(p.stack) && (p.id === HUMAN || (p.spec && p.spec.level in LEVELS && p.spec.style in STYLES)));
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

/** Niveau et style de chaque adversaire sont tirés au sort à chaque partie, et restent inconnus du joueur. */
export function newGame(humanName: string, opponents: string[], demo: boolean): SavedGame {
  const players: PlayerState[] = [
    { id: HUMAN, name: humanName, stack: START_STACK },
    ...opponents.map((name, i) => ({
      id: `ia${i + 1}`, name, stack: START_STACK,
      spec: { name, level: pick<LevelId>(LEVELS), style: pick<StyleId>(STYLES) },
    })),
  ];
  return { version: 1, demo, players, buttonId: players[randomInt(players.length)].id, handNo: 0 };
}

export class Session {
  hand: Hand | null = null;
  /** Consommation du jour, telle que rapportée par le relais. */
  quota: Quota | null = null;
  private quotaSpent = false;
  private abort = new AbortController();

  constructor(readonly game: SavedGame, private readonly connection: Connection | null) {
    if (!game.demo && !connection) throw new Error('Connexion à l’IA manquante.');
  }

  get alive(): PlayerState[] {
    return this.game.players.filter((p) => p.stack > 0);
  }
  get human(): PlayerState {
    return this.game.players.find((p) => p.id === HUMAN)!;
  }
  get blinds(): number[] {
    const step = Math.floor(Math.max(0, this.game.handNo - 1) / LEVEL_EVERY);
    return BLINDS[Math.min(step, BLINDS.length - 1)];
  }
  /** null tant que la partie continue. */
  get result(): 'won' | 'lost' | null {
    if (this.human.stack === 0) return 'lost';
    return this.alive.length === 1 ? 'won' : null;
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

    await view.update();
    // Peut aller jusqu'à l'abattage si les blinds mettent tout le monde à tapis.
    for (const e of [...hand.events]) await view.update(e);
    while (!hand.finished) {
      const player = seated[hand.toAct!];
      const from = hand.events.length;
      let action: Action;
      if (player.id === HUMAN) {
        action = await view.askHuman();
      } else {
        view.thinking(player.id);
        const choice = await this.choose(player, hand, view);
        view.thinking(null);
        action = choice.action;
        if (choice.quota) this.quota = choice.quota;
      }
      if (this.abort.signal.aborted) return;
      hand.act(action);
      for (const e of hand.events.slice(from)) await view.update(e);
    }

    hand.seats.forEach((s, i) => (seated[i].stack = s.stack));
    game.habits = observe(game.habits ?? {}, hand);
    game.buttonId = this.nextButton(game.buttonId);
    if (this.result) clearGame();
    else this.save();
  }

  private async choose(player: PlayerState, hand: Hand, view: TableView): Promise<Choice> {
    const auto = (): Choice => ({ action: autopilot(hand, player.spec!) });
    if (this.game.demo || this.quotaSpent) {
      await new Promise((r) => setTimeout(r, 500 + Math.random() * 500));
      return auto();
    }
    for (;;) {
      try {
        const watched = hand.live.some((s) => s.id === HUMAN);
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
