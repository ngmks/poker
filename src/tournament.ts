import { randomInt } from './engine/cards';

export const TABLES = 3;
export const CHAIRS = 6;
export const FIELD = TABLES * CHAIRS;

export interface TourTable {
  /** Numéro affiché ; une table fermée ne rend pas le sien. */
  no: number;
  /** Joueurs assis, dans le sens du jeu. */
  seats: string[];
  /** Bouton de la prochaine main. */
  buttonId: string;
}

export interface Tour {
  tables: TourTable[];
  /** Joueurs éliminés, du premier sorti au dernier. */
  out: string[];
  /** Historique : une étape tant que le nombre de tables ne change pas. Chacun y figure à la table où il l'a commencée. */
  stages: Seating[][];
}

export interface Seating {
  no: number;
  seats: string[];
  /** Joueurs partis équilibrer une autre table pendant l'étape, et le numéro de celle-ci. */
  moved?: Record<string, number>;
}
export const snapshot = (tables: readonly TourTable[]): Seating[] => tables.map(({ no, seats }) => ({ no, seats: [...seats] }));

type Dice = (n: number) => number;

/** Règle TDA 8 : places tirées au sort. */
export function openTour(ids: readonly string[], dice: Dice = randomInt): Tour {
  const bag = [...ids];
  const draw = () => bag.splice(dice(bag.length), 1)[0];
  const tables = Array.from({ length: Math.ceil(ids.length / CHAIRS) }, (_, i) => {
    const seats = Array.from({ length: Math.min(CHAIRS, bag.length) }, draw);
    return { no: i + 1, seats, buttonId: seats[dice(seats.length)] };
  });
  return { tables, out: [], stages: [snapshot(tables)] };
}

/** Joueur suivant qui a encore des jetons, dans le sens du jeu. */
export function nextAlive(seats: readonly string[], current: string, stackOf: (id: string) => number): string {
  const i = seats.indexOf(current);
  for (let k = 1; k <= seats.length; k++) {
    const id = seats[(i + k) % seats.length];
    if (stackOf(id) > 0) return id;
  }
  return current;
}

/** Assoit un joueur `offset` places après le bouton. */
const sit = (t: TourTable, id: string, offset: number) => t.seats.splice(t.seats.indexOf(t.buttonId) + offset, 0, id);
const bySize = (tables: readonly TourTable[]) => [...tables].sort((a, b) => a.seats.length - b.seats.length);

/**
 * Après une main jouée à toutes les tables : avance les boutons, retire les éliminés, ferme les tables en trop et égalise les autres.
 * `before` : tapis au début de la main.
 */
export function settleTour(tour: Tour, stackOf: (id: string) => number, before: Record<string, number>, favorite: string, dice: Dice = randomInt): void {
  reseat(tour, stackOf, before, favorite, dice);
  const stage = tour.stages.at(-1)!;
  if (stage.length !== tour.tables.length) {
    tour.stages.push(snapshot(tour.tables));
    return;
  }
  // Joueur déplacé pour égaliser : il reste à sa table de départ dans l'historique, avec sa destination.
  for (const { no, seats } of tour.tables) {
    for (const id of seats) {
      const from = stage.find((t) => t.seats.includes(id))!;
      if (from.no !== no) (from.moved ??= {})[id] = no;
      else if (from.moved) delete from.moved[id];
    }
  }
}

function reseat(tour: Tour, stackOf: (id: string) => number, before: Record<string, number>, favorite: string, dice: Dice): void {
  const busted = tour.tables.flatMap((t) => t.seats).filter((id) => stackOf(id) <= 0);
  // Éliminés pendant la même main : le plus gros tapis de départ finit devant (principe de la règle TDA 22).
  busted.sort((a, b) => before[a] - before[b] || Number(a === favorite) - Number(b === favorite));
  tour.out.push(...busted);
  for (const t of tour.tables) {
    t.buttonId = nextAlive(t.seats, t.buttonId, stackOf);
    t.seats = t.seats.filter((id) => stackOf(id) > 0);
  }
  tour.tables = tour.tables.filter((t) => t.seats.length);

  const left = tour.tables.reduce((n, t) => n + t.seats.length, 0);
  while (tour.tables.length > Math.ceil(left / CHAIRS)) {
    const [closing, ...rest] = bySize(tour.tables);
    tour.tables = tour.tables.filter((t) => t !== closing);
    // Règle TDA 11 : nouvelles places au hasard, jamais entre le bouton et la petite blind.
    while (closing.seats.length) {
      const [id] = closing.seats.splice(dice(closing.seats.length), 1);
      const [host] = bySize(rest);
      const n = host.seats.length;
      sit(host, id, n < 2 ? 1 : 2 + dice(n - 1));
    }
  }
  for (;;) {
    const sorted = bySize(tour.tables);
    const [small, big] = [sorted[0], sorted.at(-1)];
    if (!small || !big || big.seats.length - small.seats.length < 2) return;
    // Règle TDA 12 : la prochaine grosse blind change de table et y paie la grosse blind.
    const n = big.seats.length;
    const [id] = big.seats.splice((big.seats.indexOf(big.buttonId) + 2) % n, 1);
    sit(small, id, 2);
  }
}
