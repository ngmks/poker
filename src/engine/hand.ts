import { shuffledDeck, type Card } from './cards';
import { evaluate, handName } from './evaluate';

export type Street = 'preflop' | 'flop' | 'turn' | 'river';

export type Action =
  | { type: 'fold' }
  | { type: 'check' }
  | { type: 'call' }
  /** `to` = total misé par le joueur sur ce tour d'enchères (relance incluse). */
  | { type: 'raise'; to: number };

export interface Seat {
  id: string;
  stack: number;
  cards: Card[];
  /** Mise sur le tour d'enchères en cours. */
  bet: number;
  /** Mise totale dans la main. */
  total: number;
  folded: boolean;
  allIn: boolean;
  /** Niveau de mise en vigueur après sa dernière action sur ce tour, ou null s'il n'a pas agi. */
  actedAt: number | null;
}

export interface Legal {
  canCheck: boolean;
  /** Jetons à ajouter pour suivre (plafonnés au tapis) ; 0 si parole possible. */
  callAmount: number;
  /** Bornes du total de relance, ou null si la relance est interdite. */
  raise: { min: number; max: number } | null;
}

/** Plus petit jeton de la table : toutes les blinds en sont des multiples. */
export const CHIP = 5;

/** Mise jouable la plus proche de `target` : un multiple du plus petit jeton, jamais sous la relance minimale, ou le tapis exact. */
export function betTo(target: number, { min, max }: { min: number; max: number }): number {
  if (target >= max) return max;
  return Math.min(max, Math.max(Math.ceil(min / CHIP), Math.round(target / CHIP)) * CHIP);
}

/** Événements publics : visibles par toute la table, jamais les cartes cachées. */
export type HandEvent =
  | { type: 'blind'; id: string; amount: number; kind: 'small' | 'big' }
  | { type: 'action'; id: string; action: Action['type']; amount: number; to: number; allIn: boolean; opening: boolean; street: Street }
  | { type: 'street'; street: Street; board: Card[] }
  | { type: 'refund'; id: string; amount: number }
  | { type: 'show'; id: string; cards: Card[]; hand: string }
  | { type: 'win'; id: string; amount: number; hand: string | null };

const NEXT: Record<Street, Street | null> = { preflop: 'flop', flop: 'turn', turn: 'river', river: null };

export class Hand {
  readonly seats: Seat[];
  readonly events: HandEvent[] = [];
  readonly board: Card[] = [];
  street: Street = 'preflop';
  currentBet = 0;
  /** Taille de la dernière relance complète, donc relance minimale suivante. */
  minRaise: number;
  /** Index du joueur qui doit parler, ou null quand la main est finie. */
  toAct: number | null = null;
  finished = false;

  constructor(
    players: { id: string; stack: number }[],
    readonly button: number,
    readonly smallBlind: number,
    readonly bigBlind: number,
    private readonly deck: Card[] = shuffledDeck(),
  ) {
    if (players.length < 2) throw new Error('Il faut au moins deux joueurs.');
    this.deck = [...deck];
    this.seats = players.map((p) => ({
      id: p.id, stack: p.stack, cards: [], bet: 0, total: 0, folded: false, allIn: false, actedAt: null,
    }));
    this.minRaise = bigBlind;

    const n = players.length;
    // En tête-à-tête, le bouton paie la petite blind.
    const sb = n === 2 ? button : (button + 1) % n;
    const bb = (sb + 1) % n;
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < n; i++) this.seats[(sb + i) % n].cards.push(this.deck.pop()!);
    }
    this.events.push({ type: 'blind', id: this.seats[sb].id, amount: this.put(sb, smallBlind), kind: 'small' });
    this.events.push({ type: 'blind', id: this.seats[bb].id, amount: this.put(bb, bigBlind), kind: 'big' });
    this.currentBet = bigBlind;
    this.advance(bb);
  }

  get pot(): number {
    return this.seats.reduce((sum, s) => sum + s.total, 0);
  }

  get live(): Seat[] {
    return this.seats.filter((s) => !s.folded);
  }

  private put(i: number, amount: number): number {
    const s = this.seats[i];
    const paid = Math.min(amount, s.stack);
    s.stack -= paid;
    s.bet += paid;
    s.total += paid;
    if (s.stack === 0) s.allIn = true;
    return paid;
  }

  legal(i = this.toAct): Legal {
    if (i === null) throw new Error('Personne ne doit parler.');
    const s = this.seats[i];
    const owed = Math.max(0, this.currentBet - s.bet);
    const max = s.bet + s.stack;
    // Un tapis inférieur à une relance complète ne rouvre pas les enchères à qui a déjà parlé.
    const reopened = s.actedAt === null || this.currentBet - s.actedAt >= this.minRaise;
    const someoneCanAnswer = this.seats.some((o, j) => j !== i && !o.folded && !o.allIn);
    const canRaise = max > this.currentBet && reopened && someoneCanAnswer;
    return {
      canCheck: owed === 0,
      callAmount: Math.min(owed, s.stack),
      raise: canRaise ? { min: Math.min(this.currentBet + this.minRaise, max), max } : null,
    };
  }

  act(action: Action): void {
    const i = this.toAct;
    if (i === null) throw new Error('La main est finie.');
    const s = this.seats[i];
    const legal = this.legal(i);
    const before = s.bet;
    const opening = this.currentBet === 0;

    switch (action.type) {
      case 'fold':
        s.folded = true;
        break;
      case 'check':
        if (!legal.canCheck) throw new Error('Parole impossible : il y a une mise à suivre.');
        break;
      case 'call':
        if (legal.canCheck) throw new Error('Rien à suivre.');
        this.put(i, legal.callAmount);
        break;
      case 'raise': {
        if (!legal.raise) throw new Error('Relance interdite.');
        const { min, max } = legal.raise;
        if (!Number.isInteger(action.to) || action.to < min || action.to > max) {
          throw new Error(`Relance hors limites (${min} à ${max}).`);
        }
        const size = action.to - this.currentBet;
        this.put(i, action.to - s.bet);
        if (size >= this.minRaise) this.minRaise = size;
        this.currentBet = action.to;
        break;
      }
    }
    s.actedAt = this.currentBet;
    this.events.push({
      type: 'action', id: s.id, action: action.type, amount: s.bet - before, to: s.bet,
      allIn: s.allIn, opening, street: this.street,
    });
    this.advance(i);
  }

  /** Trouve le prochain joueur à parler après `from`, ou change de tour, ou termine la main. */
  private advance(from: number): void {
    if (this.live.length === 1) return this.finish();
    const next = this.nextToAct(from);
    if (next !== null) {
      this.toAct = next;
      return;
    }
    for (;;) {
      const street = NEXT[this.street];
      if (!street) return this.finish();
      this.street = street;
      this.currentBet = 0;
      this.minRaise = this.bigBlind;
      for (const s of this.seats) {
        s.bet = 0;
        s.actedAt = null;
      }
      this.deck.pop(); // carte brûlée
      for (let k = street === 'flop' ? 3 : 1; k > 0; k--) this.board.push(this.deck.pop()!);
      this.events.push({ type: 'street', street, board: [...this.board] });
      const first = this.nextToAct(this.button);
      if (first !== null) {
        this.toAct = first;
        return;
      }
    }
  }

  private nextToAct(from: number): number | null {
    const active = this.seats.filter((s) => !s.folded && !s.allIn);
    if (active.length === 0) return null;
    if (active.length === 1) {
      const others = this.live.filter((s) => s !== active[0]);
      if (active[0].bet >= Math.max(...others.map((s) => s.bet))) return null;
    }
    const n = this.seats.length;
    for (let k = 1; k <= n; k++) {
      const s = this.seats[(from + k) % n];
      if (!s.folded && !s.allIn && (s.actedAt === null || s.bet < this.currentBet)) return (from + k) % n;
    }
    return null;
  }

  private finish(): void {
    this.toAct = null;
    this.finished = true;

    // La part de mise que personne n'a pu suivre revient à son auteur.
    const sorted = [...this.seats].sort((a, b) => b.total - a.total);
    const excess = sorted[0].total - sorted[1].total;
    if (excess > 0 && !sorted[0].folded) {
      sorted[0].total -= excess;
      sorted[0].stack += excess;
      sorted[0].allIn = false;
      this.events.push({ type: 'refund', id: sorted[0].id, amount: excess });
    }

    const live = this.live;
    if (live.length === 1) {
      const amount = this.pot;
      live[0].stack += amount;
      this.events.push({ type: 'win', id: live[0].id, amount, hand: null });
      return;
    }

    const scores = new Map(live.map((s) => [s, evaluate([...s.cards, ...this.board])]));
    for (const s of live) {
      this.events.push({ type: 'show', id: s.id, cards: [...s.cards], hand: handName([...s.cards, ...this.board]) });
    }
    const won = new Map<Seat, number>();
    const levels = [...new Set(live.map((s) => s.total))].sort((a, b) => a - b);
    let floor = 0;
    levels.forEach((level, k) => {
      const last = k === levels.length - 1;
      let pot = 0;
      for (const s of this.seats) pot += Math.max(0, (last ? s.total : Math.min(s.total, level)) - floor);
      floor = level;
      const eligible = live.filter((s) => s.total >= level);
      const best = Math.max(...eligible.map((s) => scores.get(s)!));
      const winners = eligible.filter((s) => scores.get(s) === best).sort((a, b) => this.fromButton(a) - this.fromButton(b));
      const share = Math.floor(pot / winners.length);
      // Le jeton indivisible va au premier gagnant à gauche du bouton.
      winners.forEach((w, idx) => won.set(w, (won.get(w) ?? 0) + share + (idx < pot % winners.length ? 1 : 0)));
    });
    for (const [s, amount] of won) {
      s.stack += amount;
      this.events.push({ type: 'win', id: s.id, amount, hand: handName([...s.cards, ...this.board]) });
    }
  }

  private fromButton(s: Seat): number {
    const n = this.seats.length;
    return (this.seats.indexOf(s) - this.button - 1 + n) % n;
  }
}
