import { randomInt } from '../engine/cards';
import { betTo, type Action, type Hand, type HandEvent } from '../engine/hand';
import {
  cleanName, MAX_PLAYERS, PROTOCOL, uniqueName, type Link, type PublicPlayer, type Refusal, type Snapshot, type ToGuest, type ToHost,
} from './protocol';

export interface Guest {
  id: string;
  name: string;
  token: string;
}

interface Place extends Guest {
  link: Link<ToGuest> | null;
  /** N'a pas répondu à temps, ou est parti : on ne l'attend plus tant qu'il ne revient pas. */
  gone: boolean;
}

interface Pending {
  n: number;
  id: string;
  hand: Hand;
  resolve(action: Action): void;
}

/** Temps laissé à un invité déconnecté pour revenir avant de passer son tour. */
export const GRACE = 30_000;
/** Pause avant de passer le tour d'un joueur déjà parti, pour que la table suive. */
const PASS_DELAY = 900;

export const snapshot = (hand: Hand): Snapshot => ({
  seats: hand.seats.map(({ id, stack, total }) => ({ id, stack, total })), pot: hand.pot, currentBet: hand.currentBet,
});

/** N'accepte d'un invité qu'un coup permis par les règles à cet instant. */
export function checkAction(raw: unknown, hand: Hand): Action | null {
  const a = raw as Action | null;
  const legal = hand.legal();
  switch (a?.type) {
    case 'fold': return { type: 'fold' };
    case 'check': return legal.canCheck ? { type: 'check' } : null;
    case 'call': return legal.canCheck ? null : { type: 'call' };
    case 'raise': return legal.raise && Number.isInteger(a.to) && a.to >= legal.raise.min && a.to <= legal.raise.max ? { type: 'raise', to: betTo(a.to, legal.raise) } : null;
    default: return null;
  }
}

/**
 * La table vue par l'appareil de l'organisateur : il distribue, arbitre et appelle l'IA.
 * Chaque invité ne reçoit que ses cartes et ce que toute la table voit.
 */
export class Room {
  private readonly places: Place[];
  private readonly banned = new Set<string>();
  private ids: number;
  private asks = randomInt(1e6);
  private pending: Pending | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private current: { hand: Hand; handNo: number; players: PublicPlayer[]; events: HandEvent[]; done: ToGuest | null } | null = null;
  private started: boolean;
  /** Prévient l'écran : arrivée, départ, coupure. */
  onChange: () => void = () => {};
  /** Noms des autres joueurs assis, pour la salle d'attente. */
  others: () => string[] = () => [];

  constructor(readonly code: string, readonly hostName: string, guests: Guest[] = [], started = false) {
    this.places = guests.map((g) => ({ ...g, link: null, gone: false }));
    this.ids = Math.max(0, ...guests.map((g) => Number(g.id.slice(1)) || 0));
    this.started = started;
  }

  get guests(): (Guest & { online: boolean })[] {
    return this.places.map(({ id, name, token, link }) => ({ id, name, token, online: link !== null }));
  }
  get away(): string[] {
    return this.places.filter((p) => !p.link).map((p) => p.id);
  }

  /** La partie commence : plus personne de nouveau ne s'assoit. Les absents perdent leur place, sauf à la reprise. */
  start(): Guest[] {
    if (!this.started) for (const p of this.places.filter((q) => !q.link)) this.drop(p);
    this.started = true;
    return this.guests.map(({ id, name, token }) => ({ id, name, token }));
  }

  remove(id: string): void {
    const place = this.places.find((p) => p.id === id);
    if (!place) return;
    this.banned.add(place.token);
    this.refuse(place.link, 'retire');
    this.drop(place);
    this.changed();
  }

  /** Appelé pour chaque appareil qui se connecte ; il n'a de place qu'après un « hello » accepté. */
  accept(link: Link<ToGuest>): { receive(message: unknown): void; closed(): void } {
    let place: Place | null = null;
    return {
      receive: (raw) => {
        const m = raw as ToHost | null;
        if (m?.t === 'ping') link.send({ t: 'pong' });
        else if (m?.t === 'hello' && !place) place = this.seat(m, link);
        else if (!place || place.link !== link) return;
        else if (m?.t === 'act') this.act(place, m);
        else if (m?.t === 'leave') this.quit(place);
      },
      closed: () => {
        if (!place || place.link !== link) return;
        place.link = null;
        this.changed();
      },
    };
  }

  close(): void {
    clearTimeout(this.timer);
    this.pending = null;
    for (const p of this.places) {
      p.link?.send({ t: 'closed' });
      p.link = null;
    }
  }

  // ——— Déroulement de la main, piloté par la session ———

  deal(hand: Hand, handNo: number, players: PublicPlayer[]): void {
    this.current = { hand, handNo, players, events: [], done: null };
    for (const p of this.places) this.sendHand(p, false);
  }
  event(event: HandEvent): void {
    this.current!.events.push(event);
    this.broadcast({ t: 'event', event });
  }
  thinking(id: string | null): void {
    this.broadcast({ t: 'thinking', id });
  }
  done(players: PublicPlayer[], over: boolean): void {
    const { hand } = this.current!;
    this.current!.done = { t: 'done', state: snapshot(hand), players, over };
    this.broadcast(this.current!.done);
  }

  /** Demande son coup à un invité. S'il a disparu trop longtemps, son tour passe : parole si possible, sinon il se couche. */
  ask(id: string, hand: Hand): Promise<Action> {
    return new Promise((resolve) => {
      this.pending = { n: ++this.asks, id, hand, resolve };
      const place = this.places.find((p) => p.id === id);
      if (place) this.sendAsk(place);
      this.watch();
    });
  }
  /** L'organisateur, ou l'attente trop longue, passe le tour demandé. */
  skip(): void {
    const { pending } = this;
    if (!pending) return;
    const place = this.places.find((p) => p.id === pending.id);
    if (place && !place.link) place.gone = true;
    this.answer({ type: pending.hand.legal().canCheck ? 'check' : 'fold' });
  }

  private answer(action: Action): void {
    const { pending } = this;
    clearTimeout(this.timer);
    this.pending = null;
    pending?.resolve(action);
  }

  private watch(): void {
    clearTimeout(this.timer);
    const place = this.pending && this.places.find((p) => p.id === this.pending!.id);
    if (!this.pending || place?.link) return;
    this.timer = setTimeout(() => this.skip(), !place || place.gone ? PASS_DELAY : GRACE);
  }

  private act(place: Place, m: { n: number; action: unknown }): void {
    const { pending } = this;
    if (!pending || pending.id !== place.id || pending.n !== m.n) return;
    const action = checkAction(m.action, pending.hand);
    if (action) this.answer(action);
    else this.sendAsk(place);
  }

  private quit(place: Place): void {
    place.link?.close();
    place.link = null;
    place.gone = true;
    if (!this.started) this.drop(place);
    this.changed();
  }

  private seat(m: { v: number; name: string; token: string }, link: Link<ToGuest>): Place | null {
    if (m.v !== PROTOCOL) return this.refuse(link, 'version');
    if (typeof m.token !== 'string' || m.token.length < 16 || m.token.length > 64 || this.banned.has(m.token)) return this.refuse(link, 'retire');
    let place = this.places.find((p) => p.token === m.token);
    if (!place) {
      if (this.started) return this.refuse(link, 'commencee');
      if (this.places.length >= MAX_PLAYERS - 1) return this.refuse(link, 'pleine');
      const name = uniqueName(cleanName(m.name), [this.hostName, ...this.places.map((p) => p.name)]);
      place = { id: `j${++this.ids}`, name, token: m.token, link: null, gone: false };
      this.places.push(place);
    }
    const old = place.link;
    place.link = link;
    place.gone = false;
    old?.close();
    this.changed();
    if (this.current) this.resync(place);
    return place;
  }

  private refuse(link: Link<ToGuest> | null, why: Refusal): null {
    link?.send({ t: 'refused', why });
    return null;
  }
  private drop(place: Place): void {
    place.link = null;
    this.places.splice(this.places.indexOf(place), 1);
  }

  private changed(): void {
    this.onChange();
    this.watch();
    this.announce();
  }
  /** Tient la salle d'attente, ou la liste des absents, à jour chez les invités. */
  announce(): void {
    this.broadcast(this.current
      ? { t: 'away', ids: this.away }
      : { t: 'lobby', host: this.hostName, names: [this.hostName, ...this.places.map((p) => p.name), ...this.others()] });
  }

  private broadcast(message: ToGuest): void {
    for (const p of this.places) p.link?.send(message);
  }

  private sendHand(place: Place, resync: boolean): void {
    const { hand, handNo, players } = this.current!;
    place.link?.send({
      t: 'hand', you: place.id, host: this.hostName, resync, players, handNo,
      seated: hand.seats.map((s) => s.id), button: hand.button, blinds: [hand.smallBlind, hand.bigBlind],
      cards: [...(hand.seats.find((s) => s.id === place.id)?.cards ?? [])],
    });
  }
  private sendAsk(place: Place): void {
    const { n, hand } = this.pending!;
    place.link?.send({ t: 'ask', n, legal: hand.legal(), state: snapshot(hand) });
  }

  /** Après une coupure : rejoue d'un trait ce que l'invité a manqué de la main en cours. */
  private resync(place: Place): void {
    const { events, done } = this.current!;
    this.sendHand(place, true);
    for (const event of events) place.link?.send({ t: 'event', event, past: true });
    place.link?.send({ t: 'away', ids: this.away });
    if (done) place.link?.send(done);
    else if (this.pending?.id === place.id) this.sendAsk(place);
  }
}
