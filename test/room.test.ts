import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEVELS, STYLES } from '../relay/src/roster';
import { Hand, type Action, type HandEvent } from '../src/engine/hand';
import { GuestTable } from '../src/net/guest';
import { normalizeCode, PROTOCOL, randomCode, uniqueName, type ToGuest, type ToHost } from '../src/net/protocol';
import { checkAction, GRACE, Room } from '../src/net/room';
import { HUMAN, loadGame, newGame, Session, type Table, type TableView } from '../src/session';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Un appareil invité, relié à la salle par des messages passés en JSON comme sur le réseau. */
function device(room: Room, name: string, token = `secret-de-${name}-0123456789`) {
  const got: ToGuest[] = [];
  let ends: ReturnType<Room['accept']>;
  let live = false;
  const onMessage: ((m: ToGuest) => void)[] = [];
  const send = (m: unknown) => { if (live) ends.receive(JSON.parse(JSON.stringify(m))); };
  const me = {
    got, send, onMessage,
    join(v = PROTOCOL) {
      live = true;
      ends = room.accept({
        send: (m) => {
          const copy = JSON.parse(JSON.stringify(m)) as ToGuest;
          got.push(copy);
          onMessage.forEach((f) => f(copy));
        },
        close: () => { live = false; },
      });
      send({ t: 'hello', v, name, token } satisfies ToHost);
      return me;
    },
    cut() {
      live = false;
      ends.closed();
    },
    last: () => got.at(-1)!,
    of: <T extends ToGuest['t']>(t: T) => got.filter((m) => m.t === t) as Extract<ToGuest, { t: T }>[],
  };
  return me;
}

function fakeView(play: () => Action | null): TableView & { seen: HandEvent[] } {
  const seen: HandEvent[] = [];
  return {
    seen,
    update: async (e) => { if (e) seen.push(e); },
    askHuman: async () => play(),
    thinking: () => {}, away: () => {}, onFailure: async () => 'autopilot',
  };
}
const passive = (table: () => Table) => (): Action => {
  const legal = table().hand!.legal();
  if (legal.raise && Math.random() < 0.25) return { type: 'raise', to: Math.random() < 0.3 ? legal.raise.max : legal.raise.min };
  return { type: legal.canCheck ? 'check' : 'call' };
};

describe('table entre amis', () => {
  it('joue des parties entières, IA comprise, et chacun suit exactement la même table sans voir les cartes des autres', async () => {
    for (let round = 0; round < 5; round++) {
      const room = new Room('ABCDE', 'Nora');
      const devices = [device(room, 'Sam').join(), device(room, 'Lou').join()];
      const session = new Session(newGame('Nora', ['Margot', 'Théo'], true, room.start(), room.code), null, room);
      const tables = devices.map((d) => {
        const kit = { game: null as GuestTable | null, view: null as ReturnType<typeof fakeView> | null, hands: 0 };
        d.onMessage.push((m) => {
          if (m.t === 'hand' && !kit.game) {
            const game = kit.game = new GuestTable(m, d.send);
            kit.view = fakeView(passive(() => game));
            void (async () => {
              for (;;) {
                await game.playHand(kit.view!);
                kit.hands++;
                await game.waitNext();
              }
            })();
          } else if (m.t !== 'lobby') kit.game?.receive(m);
        });
        return kit;
      });
      const view = fakeView(passive(() => session));
      while (!session.over && session.handNo < 200) {
        const from = view.seen.length;
        const shuffled = tables.map((t) => t.view?.seen.length ?? 0);
        const playing = session.playHand(view);
        let ended = false;
        void playing.then(() => { ended = true; });
        while (!ended) await vi.advanceTimersByTimeAsync(1000);
        await vi.advanceTimersByTimeAsync(5000);
        const total = session.players.reduce((n, p) => n + p.stack, 0);
        expect(total).toBe(5000);
        tables.forEach((t, i) => {
          expect(t.view!.seen.slice(shuffled[i])).toEqual(view.seen.slice(from));
          expect(t.game!.players).toEqual(session.players);
          expect(t.hands).toBe(session.handNo);
        });
      }
      expect(session.over).toBe(true);
      expect(tables.every((t) => t.game!.over)).toBe(true);

      for (const d of devices) {
        const wire = JSON.stringify(d.got);
        for (const secret of ['secret-de-', '"spec"', '"level"', '"style"', '"token"', ...Object.keys(LEVELS), ...Object.keys(STYLES)]) expect(wire).not.toContain(secret);
        // Des cartes ne circulent que dans la donne (les siennes), le tableau et l'abattage.
        for (const m of d.got) {
          const text = JSON.stringify(m);
          if (text.includes('"cards"')) expect(m.t === 'hand' || (m.t === 'event' && m.event.type === 'show')).toBe(true);
        }
      }
      const [a, b] = devices.map((d) => d.of('hand')[0].cards);
      expect(a).toHaveLength(2);
      expect(a.some((c) => b.includes(c))).toBe(false);
      expect(devices[0].of('hand')[0].you).not.toBe(devices[1].of('hand')[0].you);
    }
  });

  it("ramène la mise d'un invité à un multiple de 5, sauf son tapis", () => {
    const hand = new Hand(['a', 'b'].map((id) => ({ id, stack: 503 })), 0, 10, 20);
    const to = (n: number) => checkAction({ type: 'raise', to: n }, hand);
    expect(to(63)).toEqual({ type: 'raise', to: 65 });
    expect(to(503)).toEqual({ type: 'raise', to: 503 });
    expect(to(39)).toBeNull();
  });
  it('rend sa place et la main en cours à un invité coupé, et passe le tour de celui qui ne revient pas', async () => {
    const room = new Room('ABCDE', 'Nora');
    const sam = device(room, 'Sam').join();
    const game = newGame('Nora', [], true, room.start(), room.code);
    game.buttonId = 'j1'; // en tête-à-tête, le bouton parle en premier
    const session = new Session(game, null, room);
    void session.playHand(fakeView(passive(() => session)));
    await vi.advanceTimersByTimeAsync(10);
    const ask = sam.of('ask')[0];
    expect(ask).toBeDefined();

    // Coups interdits, périmés ou d'un inconnu : ignorés.
    const thief = device(room, 'Max').join();
    expect(thief.last()).toEqual({ t: 'refused', why: 'commencee' });
    thief.send({ t: 'act', n: ask.n, action: { type: 'fold' } });
    sam.send({ t: 'act', n: ask.n - 1, action: { type: 'fold' } });
    sam.send({ t: 'act', n: ask.n, action: { type: 'check' } });
    sam.send({ t: 'act', n: ask.n, action: { type: 'raise', to: 1e9 } });
    sam.send({ t: 'act', n: ask.n, action: null });
    sam.send(null);
    expect(session.hand!.toAct).toBe(session.hand!.seats.findIndex((s) => s.id === 'j1'));

    sam.cut();
    expect(room.away).toEqual(['j1']);
    await vi.advanceTimersByTimeAsync(GRACE - 1000);
    sam.got.length = 0;
    sam.join();
    const back = sam.of('hand')[0];
    expect(back.resync).toBe(true);
    expect(back.cards).toEqual(session.hand!.seats.find((s) => s.id === 'j1')!.cards);
    expect(sam.of('event').every((e) => e.past)).toBe(true);
    expect(sam.of('event')).toHaveLength(2);
    expect(sam.of('ask')[0].n).toBe(ask.n);

    sam.cut();
    await vi.advanceTimersByTimeAsync(GRACE + 10);
    expect(session.hand!.finished).toBe(true);
    expect(session.players.find((p) => p.id === HUMAN)!.stack).toBe(1010);
  });

  it('se rouvre avec le même code et les mêmes places', async () => {
    const room = new Room('ABCDE', 'Nora');
    device(room, 'Sam').join();
    new Session(newGame('Nora', ['Margot'], true, room.start(), room.code), null, room).save();
    const saved = loadGame()!;
    expect(saved.room).toBe('ABCDE');
    const again = new Room(saved.room!, 'Nora', saved.players.flatMap(({ id, name, token }) => (token ? [{ id, name, token }] : [])), true);
    expect(again.away).toEqual(['j1']);
    expect(device(again, 'Sam').join().last().t).toBe('lobby');
    expect(again.away).toEqual([]);
    expect(again.start()).toHaveLength(1);
  });

  it('filtre les arrivées : version, table pleine, joueur retiré, homonymes', () => {
    const room = new Room('ABCDE', 'Sam');
    expect(device(room, 'Vieux').join(PROTOCOL + 1).last()).toEqual({ t: 'refused', why: 'version' });
    device(room, 'Sam').join();
    expect(room.guests[0].name).toBe('Sam 2');
    const max = device(room, 'Max').join();
    room.remove(room.guests[1].id);
    expect(max.last()).toEqual({ t: 'refused', why: 'retire' });
    expect(max.join().last()).toEqual({ t: 'refused', why: 'retire' });
    for (const n of ['A', 'B', 'C', 'D']) device(room, n).join();
    expect(device(room, 'E').join().last()).toEqual({ t: 'refused', why: 'pleine' });
    expect(normalizeCode(' ab-c d9z ')).toBe('ABCD9');
    expect(randomCode()).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
    expect(uniqueName('Abcdefghijklmn', ['Abcdefghijklmn'])).toBe('Abcdefghijkl 2');
  });
});
