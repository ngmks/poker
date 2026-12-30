import type { Card } from '../engine/cards';
import type { Action, Legal } from '../engine/hand';
import type { HandView, Table, TableView } from '../session';
import { setRush, wait } from '../ui/motion';
import type { PublicPlayer, Snapshot, ToGuest, ToHost } from './protocol';

type HandMessage = Extract<ToGuest, { t: 'hand' }>;
/** Au-delà, l'écran a pris du retard : il le rattrape sans animation. */
const BACKLOG = 10;
/** Temps minimum pour lire la fin de main avant la suivante. */
const READING = 3500;

/** La main telle qu'un invité la connaît : ses cartes, puis celles montrées à l'abattage. */
class GuestHand implements HandView {
  readonly seats: { id: string; stack: number; total: number; cards: Card[] }[];
  readonly button: number;
  readonly smallBlind: number;
  readonly bigBlind: number;
  pot = 0;
  currentBet = 0;
  toAct: number | null = null;
  private options: Legal | null = null;

  constructor(m: HandMessage) {
    this.seats = m.seated.map((id) => ({
      id, stack: m.players.find((p) => p.id === id)!.stack, total: 0, cards: id === m.you ? m.cards : [],
    }));
    this.button = m.button;
    [this.smallBlind, this.bigBlind] = m.blinds;
  }
  read(state: Snapshot, legal: Legal | null = null, me = ''): void {
    for (const s of state.seats) Object.assign(this.seats.find((o) => o.id === s.id)!, { stack: s.stack, total: s.total });
    this.pot = state.pot;
    this.currentBet = state.currentBet;
    this.options = legal;
    this.toAct = legal ? this.seats.findIndex((s) => s.id === me) : null;
  }
  legal(): Legal {
    if (!this.options) throw new Error('Ce n’est pas ton tour.');
    return this.options;
  }
}

/** La table d'un invité : elle suit les messages de l'organisateur, dans l'ordre et à son rythme. */
export class GuestTable implements Table {
  readonly me: string;
  readonly host: string;
  readonly solo = false;
  readonly label = '';
  readonly leaveText = 'Tu pourras revenir avec le même code tant que la table est ouverte. En attendant, ton tour passera.';
  players: PublicPlayer[];
  handNo = 0;
  hand: GuestHand | null = null;
  over = false;
  private queue: ToGuest[] = [];
  private wake: () => void = () => {};
  private view: TableView | null = null;
  private away: string[] = [];
  private stopped = false;

  constructor(first: HandMessage, private readonly send: (m: ToHost) => void) {
    this.me = first.you;
    this.host = first.host;
    this.players = first.players;
    this.queue.push(first);
  }

  receive(m: ToGuest): void {
    if (m.t === 'away') {
      this.away = m.ids;
      this.view?.away(m.ids);
      return;
    }
    this.queue.push(m);
    this.wake();
  }
  stop(): void {
    this.stopped = true;
    setRush(false);
    this.wake();
  }

  private async peek(): Promise<ToGuest | null> {
    while (!this.queue.length && !this.stopped) await new Promise<void>((r) => { this.wake = r; });
    return this.stopped ? null : this.queue[0];
  }

  async playHand(view: TableView): Promise<void> {
    this.view = view;
    for (;;) {
      const m = await this.peek();
      if (!m) return;
      this.queue.shift();
      setRush((m.t === 'event' && !!m.past) || (m.t === 'hand' && m.resync) || this.queue.length > BACKLOG);
      switch (m.t) {
        case 'hand':
          this.players = m.players;
          this.handNo = m.handNo;
          this.over = false;
          this.hand = new GuestHand(m);
          await view.update();
          view.away(this.away);
          break;
        case 'event': {
          const { event } = m;
          view.thinking(null);
          if (event.type === 'show') this.hand!.seats.find((s) => s.id === event.id)!.cards = event.cards;
          await view.update(event);
          break;
        }
        case 'thinking':
          if (m.id !== this.me) view.thinking(m.id);
          break;
        case 'ask': {
          this.hand!.read(m.state, m.legal, this.me);
          const action = await this.choose(view);
          if (action) this.send({ t: 'act', n: m.n, action });
          break;
        }
        case 'done':
          this.hand!.read(m.state);
          this.players = m.players;
          this.over = m.over;
          setRush(false);
          return;
      }
    }
  }

  /** Rend la main si l'organisateur a déjà passé ce tour : un nouveau message arrive avant la réponse. */
  private async choose(view: TableView): Promise<Action | null> {
    const cancel = new AbortController();
    const asked = view.askHuman(cancel.signal);
    void this.peek().then(() => cancel.abort());
    return asked;
  }

  async waitNext(): Promise<void> {
    await wait(READING);
    while ((await this.peek())?.t !== 'hand' && !this.stopped) this.queue.shift();
  }
}
