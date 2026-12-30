import { STYLES, LEVELS, type PlayerSpec, type Quota } from '../relay/src/roster';
import { AiAgent, type Choice } from './ai/agent';
import { autopilot } from './ai/autopilot';
import { emptyStats, summarize, type Stats, type TableInfo } from './ai/prompt';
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
  stats: Stats;
}

export interface SavedGame {
  version: 1;
  demo: boolean;
  players: PlayerState[];
  buttonId: string;
  handNo: number;
  recent: string[];
}

export interface TableView {
  /** Sans argument : nouvelle main, tapis de départ. Avec : rejoue cet événement à l'écran. */
  update(event?: HandEvent): Promise<void>;
  askHuman(): Promise<Action>;
  thinking(id: string | null): void;
  say(id: string, text: string): void;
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

export function newGame(humanName: string, opponents: PlayerSpec[], demo: boolean): SavedGame {
  const players: PlayerState[] = [
    { id: HUMAN, name: humanName, stack: START_STACK, stats: emptyStats() },
    ...opponents.map((spec, i) => ({ id: `ia${i + 1}`, spec, name: spec.name, stack: START_STACK, stats: emptyStats() })),
  ];
  return { version: 1, demo, players, buttonId: players[randomInt(players.length)].id, handNo: 0, recent: [] };
}

export class Session {
  hand: Hand | null = null;
  /** Raisonnements de la main en cours, à ne montrer qu'une fois la main finie. */
  reasons: { name: string; id: string; street: string; text: string }[] = [];
  /** Consommation du jour, telle que rapportée par le relais. */
  quota: Quota | null = null;
  private quotaSpent = false;
  private agents = new Map<string, AiAgent>();
  private abort = new AbortController();

  constructor(readonly game: SavedGame, connection: Connection | null) {
    if (!game.demo) {
      if (!connection) throw new Error('Connexion à l’IA manquante.');
      for (const p of game.players) if (p.spec) this.agents.set(p.id, new AiAgent(p.id, p.spec, connection));
    }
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
    this.reasons = [];
    const seated = this.alive;
    const [sb, bb] = this.blinds;
    const button = seated.findIndex((p) => p.id === game.buttonId);
    const hand = new Hand(seated.map((p) => ({ id: p.id, stack: p.stack })), Math.max(0, button), sb, bb);
    this.hand = hand;

    const info: TableInfo = {
      handNo: game.handNo,
      names: Object.fromEntries(game.players.map((p) => [p.id, p.name])),
      stats: Object.fromEntries(game.players.map((p) => [p.id, p.stats])),
      recent: [...game.recent],
    };

    await view.update();
    // Peut aller jusqu'à l'abattage si les blinds mettent tout le monde à tapis.
    for (const e of [...hand.events]) await view.update(e);
    while (!hand.finished) {
      const player = seated[hand.toAct!];
      const from = hand.events.length;
      const street = hand.street;
      let action: Action;
      if (player.id === HUMAN) {
        action = await view.askHuman();
      } else {
        view.thinking(player.id);
        const choice = await this.choose(player, hand, info, view);
        view.thinking(null);
        action = choice.action;
        if (choice.speech) view.say(player.id, choice.speech);
        if (choice.reason) this.reasons.push({ name: player.name, id: player.id, street, text: choice.reason });
        if (choice.quota) this.quota = choice.quota;
      }
      if (this.abort.signal.aborted) return;
      hand.act(action);
      for (const e of hand.events.slice(from)) await view.update(e);
    }

    hand.seats.forEach((s, i) => (seated[i].stack = s.stack));
    this.record(hand, seated);
    game.recent = [...game.recent, summarize(hand, game.handNo, info.names)].slice(-5);
    game.buttonId = this.nextButton(game.buttonId);
    if (this.result) clearGame();
    else this.save();
  }

  private async choose(player: PlayerState, hand: Hand, info: TableInfo, view: TableView): Promise<Choice> {
    const agent = this.agents.get(player.id);
    const auto = (): Choice => ({ action: autopilot(hand, player.spec!), speech: '', reason: '' });
    if (!agent || this.quotaSpent) {
      await new Promise((r) => setTimeout(r, 500 + Math.random() * 500));
      return auto();
    }
    for (;;) {
      try {
        return await agent.decide(hand, info, this.abort.signal);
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

  private record(hand: Hand, seated: PlayerState[]): void {
    for (const p of seated) {
      const mine = hand.events.filter((e) => e.type === 'action' && e.id === p.id);
      const pre = mine.filter((e) => e.type === 'action' && e.street === 'preflop');
      const did = (list: HandEvent[], a: Action['type']) => list.filter((e) => e.type === 'action' && e.action === a).length;
      p.stats.hands++;
      if (did(pre, 'call') + did(pre, 'raise')) p.stats.entered++;
      if (did(pre, 'raise')) p.stats.raised++;
      p.stats.aggressive += did(mine, 'raise');
      p.stats.calls += did(mine, 'call');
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
