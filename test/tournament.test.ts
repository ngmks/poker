import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FIELD, nextAlive, openTour, settleTour, snapshot, type Tour } from '../src/tournament';
import { HUMAN, Session, loadGame, newTournament, type TableView } from '../src/session';
import { looksFor } from '../src/ui/avatars';
import { TOURNAMENT_NAMES } from '../src/ui/prefs';

const ids = Array.from({ length: FIELD }, (_, i) => `p${i}`);
const table = (no: number, seats: string[], buttonId = seats[0]) => ({ no, seats, buttonId });
const tourOf = (...tables: Tour['tables']): Tour => ({ tables, out: [], stages: [snapshot(tables)] });
const settle = (tour: Tour, stacks: Record<string, number> = {}, before: Record<string, number> = {}) =>
  settleTour(tour, (id) => stacks[id] ?? 1000, before, 'moi');

describe('places du tournoi', () => {
  it('assoit chacun une seule fois, à trois tables de six', () => {
    const { tables } = openTour(ids);
    expect(tables.map((t) => t.seats.length)).toEqual([6, 6, 6]);
    expect(tables.flatMap((t) => t.seats).sort()).toEqual([...ids].sort());
    for (const t of tables) expect(t.seats).toContain(t.buttonId);
  });

  it('le bouton saute un joueur éliminé', () => {
    expect(nextAlive(['a', 'b', 'c'], 'a', (id) => (id === 'b' ? 0 : 5))).toBe('c');
  });

  it('égalise : la prochaine grosse blind part et paie la grosse blind à sa nouvelle table', () => {
    const tour = tourOf(table(1, ['a', 'b', 'c', 'd', 'e', 'f']), table(2, ['g', 'h', 'i', 'j', 'k', 'l']));
    settle(tour, { j: 0, k: 0 });
    const [one, two] = tour.tables;
    // Boutons avancés : b et h. La grosse blind serait d ; à la table 2, h est bouton et i petite blind.
    expect(one.seats).toEqual(['a', 'b', 'c', 'e', 'f']);
    expect(two.seats).toEqual(['g', 'h', 'i', 'd', 'l']);
    // Historique : d reste à sa table de départ, avec sa destination.
    const start = [{ no: 1, seats: ['a', 'b', 'c', 'd', 'e', 'f'] }, { no: 2, seats: ['g', 'h', 'i', 'j', 'k', 'l'] }];
    expect(tour.stages).toEqual([[{ ...start[0], moved: { d: 2 } }, start[1]]]);
  });

  it('ferme une table dès que les autres suffisent, sans asseoir personne entre le bouton et la petite blind', () => {
    for (let k = 0; k < 50; k++) {
      const tour = tourOf(table(1, ['a', 'b', 'c', 'd']), table(2, ['e', 'f', 'g', 'h']), table(3, ['i', 'j', 'k', 'l', 'm']));
      settle(tour, { m: 0 });
      expect(tour.tables.map((t) => t.seats.length)).toEqual([6, 6]);
      expect(tour.stages.map((x) => x.length)).toEqual([3, 2]);
      expect(new Set(tour.tables.flatMap((t) => t.seats)).size).toBe(12);
      for (const t of tour.tables) {
        const small = t.seats[(t.seats.indexOf(t.buttonId) + 1) % 6];
        expect(t.no === 2 ? 'g' : 'k').toBe(small);
      }
    }
  });

  it('éliminés de la même main : le plus gros tapis de départ finit devant', () => {
    const tour = tourOf(table(1, ['a', 'b', 'c']));
    settle(tour, { a: 0, b: 0 }, { a: 900, b: 300, c: 10 });
    expect(tour.out).toEqual(['b', 'a']);
  });
});

it('chaque inscrit a son propre visage', () => {
  expect(new Set(looksFor(TOURNAMENT_NAMES.slice(0, 17))).size).toBe(17);
  expect(new Set(looksFor(['Papi', 'Tata', ...TOURNAMENT_NAMES].slice(0, 17))).size).toBe(17);
});

describe('tournoi complet', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    vi.stubGlobal('setTimeout', (f: () => void) => { queueMicrotask(f); return 0; });
  });

  it('se joue jusqu’au bout, avec reprise, sans perdre un jeton ni un joueur', async () => {
    for (let game = 0; game < 4; game++) {
      let session = new Session(newTournament('Moi', TOURNAMENT_NAMES.slice(0, 17), true), null);
      const view: TableView = {
        update: async () => {}, thinking: () => {}, away: () => {}, onFailure: async () => 'autopilot',
        askHuman: async () => {
          const { canCheck, raise } = session.hand!.legal();
          return raise && Math.random() < 0.2 ? { type: 'raise', to: raise.max } : { type: canCheck ? 'check' : 'call' };
        },
      };
      while (!session.over) {
        expect(session.players.length).toBeGreaterThan(1);
        await session.playHand(view);
        const { ranks, left } = session.standing!;
        expect(new Set(ranks.map((r) => r.id)).size).toBe(FIELD);
        expect(ranks.reduce((n, r) => n + r.stack, 0)).toBe(FIELD * 1000);
        expect(ranks.filter((r) => r.stack).length).toBe(left);
        const sizes = session.game.tour!.tables.map((t) => t.seats.length);
        expect(sizes.length).toBe(Math.ceil(left / 6));
        expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThan(2);
        if (!session.over) session = new Session(loadGame()!, null);
      }
      const mine = session.standing!.ranks.find((r) => r.id === HUMAN)!;
      expect(mine.stack ? mine.place === 1 : mine.place > session.standing!.left).toBe(true);
      expect(loadGame()).toBeNull();

      // Éliminé : le tournoi va jusqu'au vainqueur, sans changer la place obtenue.
      while (session.playOn());
      const end = session.standing!;
      expect(end.left).toBe(1);
      const met = end.stages.map((x) => x.flatMap((t) => t.seats));
      expect(met[0].length).toBe(FIELD);
      for (const x of end.stages) expect(Math.max(...x.map((t) => t.seats.length)) - Math.min(...x.map((t) => t.seats.length))).toBeLessThan(2);
      expect(end.stages.at(-1)!.length).toBe(1);
      for (const [i, x] of met.entries()) {
        expect(new Set(x).size).toBe(x.length);
        // Ceux qui ne passent pas à l'étape suivante sont les moins bien classés.
        const passed = met[i + 1];
        if (passed) expect(end.ranks.slice(0, passed.length).map((r) => r.id).sort()).toEqual([...passed].sort());
      }
      expect(end.ranks[0].stack).toBe(FIELD * 1000);
      expect(end.ranks.map((r) => r.place)).toEqual(Array.from({ length: FIELD }, (_, i) => i + 1));
      expect(end.ranks.find((r) => r.id === HUMAN)!.place).toBe(mine.place);
    }
  });
});
