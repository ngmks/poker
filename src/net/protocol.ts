import type { Card } from '../engine/cards';
import type { Action, HandEvent, Legal } from '../engine/hand';

/** À augmenter si les messages changent : deux versions différentes de l'app ne peuvent pas jouer ensemble. */
export const PROTOCOL = 1;
export const MAX_PLAYERS = 6;
export const MAX_NAME = 14;

export interface PublicPlayer {
  id: string;
  name: string;
  stack: number;
}

/** Ce que la table entière peut voir de l'état de la main. */
export interface Snapshot {
  seats: { id: string; stack: number; total: number }[];
  pot: number;
  currentBet: number;
}

export type ToHost =
  /** `token` : secret propre à l'appareil, qui permet de retrouver sa place après une coupure. */
  | { t: 'hello'; v: number; name: string; token: string }
  | { t: 'act'; n: number; action: Action }
  | { t: 'leave' }
  | { t: 'ping' };

export type Refusal = 'version' | 'pleine' | 'commencee' | 'retire';

export type ToGuest =
  | { t: 'pong' }
  | { t: 'refused'; why: Refusal }
  | { t: 'lobby'; host: string; names: string[] }
  /** `cards` : les deux cartes du destinataire, jamais celles des autres. `resync` : reprise après une coupure. */
  | {
    t: 'hand'; you: string; host: string; resync: boolean; players: PublicPlayer[]; handNo: number;
    seated: string[]; button: number; blinds: [number, number]; cards: Card[];
  }
  | { t: 'event'; event: HandEvent; past?: true }
  | { t: 'thinking'; id: string | null }
  | { t: 'ask'; n: number; legal: Legal; state: Snapshot }
  | { t: 'done'; state: Snapshot; players: PublicPlayer[]; over: boolean }
  | { t: 'away'; ids: string[] }
  /** L'organisateur a quitté la table ; elle peut rouvrir avec le même code. */
  | { t: 'closed' };

/** Une liaison ouverte avec un autre appareil. */
export interface Link<Out> {
  send(message: Out): void;
  close(): void;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans I, O, 0 ni 1, faciles à confondre
export const CODE_LENGTH = 5;

export function randomCode(): string {
  return [...crypto.getRandomValues(new Uint8Array(CODE_LENGTH))].map((x) => ALPHABET[x % ALPHABET.length]).join('');
}
export const normalizeCode = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);

export const cleanName = (name: unknown) => (typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim() : '') || 'Invité';

/** Ajoute un numéro aux homonymes, en restant dans la longueur permise. */
export function uniqueName(name: string, used: readonly string[]): string {
  let out = name;
  for (let k = 2; used.includes(out); k++) out = `${name.slice(0, MAX_NAME - 2)} ${k}`;
  return out;
}
