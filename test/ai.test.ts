import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEVELS, STYLES, type LevelId, type PlayerSpec, type StyleId } from '../relay/src/roster';
import { parseDilemma } from '../relay/src/think';
import { decide, notesOn, pickAction, readSpot, settle } from '../src/ai/agent';
import { autopilot } from '../src/ai/autopilot';
import type { Step } from '../src/ai/trace';
import { improvesBoard, observe, type HabitBook } from '../src/ai/habits';
import { normalizeUrl } from '../src/ai/relay';
import { cardCode, parseCards } from '../src/engine/cards';
import { Hand } from '../src/engine/hand';
import { CAST } from '../src/cast';
import { newGame, newTournament, Session } from '../src/session';
import { loadPrefs, TOURNAMENT_NAMES } from '../src/ui/prefs';

const newHand = () => new Hand(['a', 'b', 'c'].map((id) => ({ id, stack: 1000 })), 0, 10, 20);
const spec = (level: LevelId, style: StyleId): PlayerSpec => ({ name: 'Ana', level, style });
const signal = new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

describe('adversaires IA', () => {
  it("n'envoient que leurs propres cartes, dans un format que le relais accepte, et jouent toujours légalement", async () => {
    const bodies: { path: string; body: any }[] = [];
    const verdicts = [{ move: 'fold', to: null }, { move: 'passive', to: null }, { move: 'raise', to: 1 }, { move: 'raise', to: 99999 }, { move: 'raise', to: null }];
    vi.stubGlobal('fetch', async (u: string, init: any) => {
      const path = new URL(u).pathname;
      bodies.push({ path, body: init.body });
      const quota = { used: 1, limit: 9000 };
      if (path === '/reflexion') return Response.json({ verdict: verdicts[bodies.length % 5], quota });
      return Response.json({ odds: { fold: 0.2, passive: 0.4, raise: 0.4 }, quota });
    });
    const levels = Object.keys(LEVELS) as LevelId[];
    const styles = Object.keys(STYLES) as StyleId[];
    let book: HabitBook = {};
    let thought = 0;
    for (let k = 0; k < 48; k++) {
      const hand = newHand();
      while (!hand.finished) {
        const { cards } = hand.seats[hand.toAct!];
        const others = hand.seats.filter((s) => s.cards !== cards).flatMap((s) => s.cards.map(cardCode));
        bodies.length = 0;
        const { action } = await decide(hand, spec(levels[k % 4], styles[k % 6]), { url: 'https://relais.test', code: 'k' }, signal, book);
        expect(bodies.length).toBeLessThanOrEqual(1);
        for (const { path, body } of bodies) {
          for (const c of others) expect(body).not.toMatch(new RegExp(`[" ]${c}[" ]`));
          if (path === '/decision') expect(Object.keys(JSON.parse(body))).toEqual(['hand', 'win', 'need', 'raise']);
          else {
            thought++;
            expect(body.length).toBeLessThan(3000);
            const d = parseDilemma(body)!;
            expect(d).toMatchObject({ cards: cards.map(cardCode).join(' '), me: hand.toAct });
            if (d.level === 'debutant') expect(d.rivals.every((r) => r.habits === null)).toBe(true);
          }
        }
        hand.act(action);
      }
      expect(hand.seats.reduce((t, s) => t + s.stack, 0)).toBe(3000);
      book = observe(book, hand);
    }
    expect(thought).toBeGreaterThan(20);
    expect(book.a.hands).toBe(48);
  });
  it('gardent le modèle rapide quand personne ne regarde, ou quand le raisonnement échoue', async () => {
    const paths: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => {
      paths.push(new URL(u).pathname);
      if (paths.at(-1) === '/reflexion') return Response.json({ error: { code: 'quota', message: '' } }, { status: 429 });
      return Response.json({ odds: { fold: 0, passive: 1, raise: 0 }, quota: { used: 1, limit: 9000 } });
    });
    const play = async (watched: boolean) => {
      const hand = newHand();
      hand.act({ type: 'raise', to: 60 });
      hand.seats[hand.toAct!].cards = parseCards('Ah As');
      paths.length = 0;
      expect((await decide(hand, spec('expert', 'equilibre'), { url: 'https://relais.test', code: 'k' }, signal, {}, watched)).action.type).toBe('call');
      return [...paths];
    };
    expect(await play(false)).toEqual(['/decision']);
    expect(await play(true)).toEqual(['/reflexion', '/decision']);
  });
  it('ne se couchent ni gratuitement ni avec une main imbattable', () => {
    const river = (cards: string, bet: boolean) => {
      const hand = new Hand(['a', 'b'].map((id) => ({ id, stack: 1000 })), 0, 10, 20);
      hand.act({ type: 'call' });
      while (hand.street !== 'river') hand.act({ type: 'check' });
      hand.board.splice(0, 5, ...parseCards('Qh 7h 2h 9c 3d'));
      hand.act(bet ? { type: 'raise', to: 40 } : { type: 'check' });
      hand.seats[hand.toAct!].cards = parseCards(cards);
      return hand;
    };
    const fold = { move: 'fold', to: null } as const;
    expect(settle(river('5c 4c', false), fold).type).toBe('check');
    expect(settle(river('5c 4c', true), fold).type).toBe('fold');
    expect(settle(river('Ah Kh', true), fold).type).toBe('call');
  });
  it('savent si leur main est à eux ou sur le tableau', () => {
    const note = (cards: string, board: string) => notesOn(parseCards(cards), parseCards(board));
    expect(improvesBoard(parseCards('Kd 8s'), parseCards('Td 3d Tc 4c 7h'))).toBe(false);
    expect(improvesBoard(parseCards('Ah 2c'), parseCards('Kh 9h 7h 4h 3h'))).toBe(true);
    expect(note('Kd 8s', 'Td 3d Tc 4c 7h')).toEqual([]);
    expect(note('Kc Td', 'Kh Jh 8s 3c 2d')).toEqual(['top pair']);
    expect(note('Tc Ts', '9c 2d 6s')).toEqual(['overpair']);
    expect(note('3d 8s', 'As 3s Qc')).toEqual(['bottom pair']);
    expect(note('Ah 5h', 'Kh 9h 4c 2s')).toEqual(['flush draw', 'gutshot']);
    expect(note('5s 7s', 'Ah 6h 9s')).toEqual(['gutshot']);
    expect(note('9s 7s', 'Ah 6h 8s')).toEqual(['straight draw']);
    expect(note('Kc 2d', '5s 6h 7s 8d')).toEqual([]);
  });
  it('voient leur style changer leurs coups à probabilités égales', () => {
    const count = (style: StyleId, type: string) => {
      const hand = newHand();
      let n = 0;
      for (let k = 0; k < 1000; k++) if (pickAction(hand, spec('intermediaire', style), { fold: 0.4, passive: 0.35, raise: 0.25 }).type === type) n++;
      return n;
    };
    expect(count('serre', 'fold')).toBeGreaterThan(count('payeur', 'fold') + 200);
    expect(count('payeur', 'call')).toBeGreaterThan(count('large', 'call') + 200);
    expect(count('bluffeur', 'raise')).toBeGreaterThan(count('prudent', 'raise') + 200);
  });
  it('misent des multiples de 5 au-dessus de la relance minimale, sauf à tapis, même avec des tapis irréguliers', () => {
    const odds = { fold: 0.1, passive: 0.45, raise: 0.45 };
    const kinds = { exact: 0, allIn: 0 };
    for (let k = 0; k < 150; k++) {
      const hand = new Hand(['a', 'b', 'c'].map((id) => ({ id, stack: 31 + Math.floor(Math.random() * 1200) })), 0, 15, 30);
      while (!hand.finished) {
        const { raise } = hand.legal();
        const own = spec('avance', 'bluffeur');
        const action = [
          () => pickAction(hand, own, odds),
          () => autopilot(hand, own),
          () => settle(hand, { move: 'raise', to: Math.random() < 0.3 ? null : Math.floor(Math.random() * 600) }),
        ][Math.floor(Math.random() * 3)]();
        if (action.type === 'raise') {
          expect(action.to).toBeGreaterThanOrEqual(raise!.min);
          if (action.to === raise!.max) kinds.allIn++;
          else {
            expect(action.to % 5).toBe(0);
            kinds.exact++;
          }
        }
        hand.act(action);
      }
    }
    expect(Math.min(kinds.exact, kinds.allIn)).toBeGreaterThan(10);
  });
  it('écartent les options négligeables', () => {
    for (let k = 0; k < 300; k++) expect(pickAction(newHand(), spec('debutant', 'serre'), { fold: 0.04, passive: 0.36, raise: 0.6 }).type).not.toBe('fold');
  });
  it('estiment leurs chances selon leur niveau', () => {
    const hand = newHand();
    hand.seats[hand.toAct!].cards = parseCards('Ah As');
    const spread = (level: LevelId) => {
      const w = Array.from({ length: 40 }, () => readSpot(hand, spec(level, 'equilibre')).win);
      return Math.max(...w) - Math.min(...w);
    };
    expect(spread('debutant')).toBeGreaterThan(spread('expert'));
    expect(readSpot(hand, spec('expert', 'equilibre'))).toMatchObject({ hand: 'Ah As', need: 40, raise: true });
  });
});

it('le pilote automatique joue toujours légalement', () => {
  for (let k = 0; k < 150; k++) {
    const hand = newHand();
    while (!hand.finished) hand.act(autopilot(hand, { level: 'debutant', style: k % 2 ? 'bluffeur' : 'payeur' }));
    expect(hand.seats.reduce((t, s) => t + s.stack, 0)).toBe(3000);
  }
});

it("l'adresse du relais est réduite à une origine https", () => {
  expect(normalizeUrl(' poker.moi.workers.dev/etat ')).toBe('https://poker.moi.workers.dev');
  expect(() => normalizeUrl('http://poker.moi.workers.dev')).toThrow();
});

describe('caractère des joueurs', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  });
  const specs = (names: string[], demo = true) => newGame('Moi', names, demo).players.slice(1).map((p) => p.spec!);

  it('chaque joueur prédéfini a le sien, toujours le même, avec ou sans IA et en tournoi', () => {
    const first = specs(TOURNAMENT_NAMES);
    expect(first.map(({ level, style }) => ({ level, style }))).toEqual(TOURNAMENT_NAMES.map((n) => CAST[n]));
    expect(new Set(first.map((s) => `${s.level} ${s.style}`)).size).toBe(TOURNAMENT_NAMES.length);
    expect(specs(TOURNAMENT_NAMES, false)).toEqual(first);
    expect(newTournament('Moi', TOURNAMENT_NAMES.slice(0, 17), true).players.slice(1).map((p) => p.spec)).toEqual(first.slice(0, 17));
    expect(store.size).toBe(0);
  });

  it('la table choisie est relue sans doublon, sans nom vide et avec cinq adversaires au plus', () => {
    const load = (opponents: unknown) => {
      store.set('poker-ia.table', JSON.stringify({ human: 'Moi', opponents }));
      return loadPrefs().opponents;
    };
    expect(load(['Sacha', 'Zoé', 'Papi'])).toEqual(['Sacha', 'Zoé', 'Papi']);
    expect(load([{ name: 'Awa', level: 'x' }, ' Awa ', ''])).toEqual(['Awa']);
    expect(load(TOURNAMENT_NAMES)).toEqual(TOURNAMENT_NAMES.slice(0, 5));
    expect(load(['', ' '])).toHaveLength(3);
  });

  it('un nom modifié en reçoit un au hasard, puis le garde, même à la revanche', () => {
    const names = Array.from({ length: 200 }, (_, i) => `Inconnu ${i}`);
    const drawn = specs(names);
    expect(new Set(drawn.map((s) => s.level)).size).toBe(4);
    expect(new Set(drawn.map((s) => s.style)).size).toBe(6);
    expect(specs(names)).toEqual(drawn);
    const session = new Session(newGame('Moi', ['Inconnu 1', 'Margot'], true), null);
    const before = session.game.players.map((p) => p.spec);
    session.rematch();
    expect(session.game.players.map((p) => p.spec)).toEqual(before);
  });

  it('un stockage abîmé ne bloque pas la partie', () => {
    for (const bad of ['{', 'null', '{"Ana":{"level":"x","style":"serre"}}']) {
      store.set('poker-ia.caracteres', bad);
      expect(specs(['Ana'])[0].level in LEVELS).toBe(true);
    }
  });
});

it('le carnet retient les bluffs montrés à la river', () => {
  const hand = new Hand(['a', 'b'].map((id) => ({ id, stack: 1000 })), 0, 10, 20);
  hand.seats[0].cards = parseCards('6s 5s');
  hand.seats[1].cards = parseCards('Kc Td');
  hand.act({ type: 'raise', to: 60 });
  hand.act({ type: 'call' });
  while (hand.street !== 'river') hand.act({ type: 'check' });
  hand.board.splice(0, 5, ...parseCards('Kh 7c 8d 2c Qd'));
  hand.act({ type: 'check' });
  hand.act({ type: 'raise', to: 100 });
  hand.act({ type: 'call' });
  const book = observe({}, hand);
  expect(book.a).toEqual({ hands: 1, played: 1, raised: 1, faced: 0, folded: 0, shown: 1, bluffs: 1 });
  expect(book.b).toEqual({ hands: 1, played: 1, raised: 0, faced: 1, folded: 0, shown: 0, bluffs: 0 });
});

describe('journal des décisions', () => {
  const view = { update: async () => {}, askHuman: async () => ({ type: 'call' as const }), thinking() {}, away() {}, onFailure: async () => 'autopilot' as const };

  it('explique chaque coup des adversaires, sans IA', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
    vi.stubGlobal('setTimeout', (f: () => void) => { queueMicrotask(f); return 0; });
    const session = new Session(newGame('Moi', ['Margot', 'Hugo'], true), null);
    await session.playHand({ ...view, askHuman: async () => ({ type: session.hand!.legal().canCheck ? 'check' : 'call' }) });
    for (const id of ['ia1', 'ia2']) {
      const { decisions, cards, spec } = session.insight(id)!;
      const played = session.hand!.events.filter((e) => e.type === 'action' && e.id === id);
      expect(decisions.map((d) => d.event)).toEqual(played);
      expect(cards).toHaveLength(2);
      expect(spec.level in LEVELS).toBe(true);
      for (const d of decisions) expect(d.steps.map((s) => s.title)).toEqual(expect.arrayContaining(['Joueur sans IA', 'Chances de gagner']));
    }
    expect(session.insight('moi')).toBeNull();
  });

  it('ne montre rien entre amis', async () => {
    const room = { code: 'ABCDE' } as never;
    const session = new Session(newGame('Moi', ['Margot'], true, [], 'ABCDE'), null, room);
    session.hand = new Hand(session.game.players.map(({ id, stack }) => ({ id, stack })), 0, 10, 20);
    expect(session.insight('ia1')).toBeNull();
  });

  it('montre les textes échangés avec les modèles', async () => {
    const quota = { used: 1, limit: 9000 };
    vi.stubGlobal('fetch', async (u: string) => Response.json(u.endsWith('/reflexion')
      ? { verdict: { move: 'passive', to: null }, text: 'Je suis.\nACTION: call', quota } : { odds: { fold: 0, passive: 1, raise: 0 }, quota }));
    const raws = async (raiseTo: number, watched: boolean) => {
      const hand = newHand();
      hand.seats[1].cards = parseCards('Ah As');
      hand.act({ type: 'raise', to: raiseTo });
      const steps: Step[] = [];
      await decide(hand, spec('expert', 'serre'), { url: 'https://relais.test', code: 'k' }, signal, {}, watched, (s) => steps.push(s));
      return steps.flatMap((s) => s.raw ?? []).join('\n');
    };
    const thought = await raws(400, true);
    expect(thought).toMatch(/You: Ah As/);
    expect(thought).toMatch(/Je suis\.\nACTION: call/);
    expect(await raws(400, false)).toMatch(/Ah As\. Win \d+%[^]*"passive": 1/);
  });
});
