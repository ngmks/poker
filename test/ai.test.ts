import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEVELS, STYLES, type LevelId, type PlayerSpec, type StyleId } from '../relay/src/roster';
import { decide, pickAction, readSpot } from '../src/ai/agent';
import { autopilot } from '../src/ai/autopilot';
import { normalizeUrl } from '../src/ai/relay';
import { cardCode, parseCards } from '../src/engine/cards';
import { Hand } from '../src/engine/hand';
import { newGame } from '../src/session';

const newHand = () => new Hand(['a', 'b', 'c'].map((id) => ({ id, stack: 1000 })), 0, 10, 20);
const spec = (level: LevelId, style: StyleId): PlayerSpec => ({ name: 'Ana', level, style });
const signal = new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

describe('adversaires IA', () => {
  it("n'envoient que leurs propres cartes, en une ligne, et jouent toujours légalement", async () => {
    let body: any;
    vi.stubGlobal('fetch', async (_u: string, init: any) => {
      body = JSON.parse(init.body);
      return Response.json({ odds: { fold: 0.2, passive: 0.4, raise: 0.4 }, quota: { used: 1, limit: 9000 } });
    });
    const levels = Object.keys(LEVELS) as LevelId[];
    const styles = Object.keys(STYLES) as StyleId[];
    for (let k = 0; k < 48; k++) {
      const hand = newHand();
      while (!hand.finished) {
        const { cards } = hand.seats[hand.toAct!];
        body = null;
        const { action } = await decide(hand, spec(levels[k % 4], styles[k % 6]), { url: 'https://relais.test', code: 'k' }, signal);
        if (body) {
          expect(Object.keys(body)).toEqual(['hand', 'win', 'need', 'raise']);
          if (!hand.board.length) expect(body.hand).toBe(cards.map(cardCode).join(' '));
        }
        hand.act(action);
      }
      expect(hand.seats.reduce((t, s) => t + s.stack, 0)).toBe(3000);
    }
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

it('niveaux et styles sont tirés au sort à chaque partie, avec ou sans IA', () => {
  for (const demo of [true, false]) {
    const drawn = Array.from({ length: 60 }, () => newGame('Moi', ['Ana', 'Bob', 'Cam'], demo).players.slice(1).map((p) => p.spec!)).flat();
    expect(new Set(drawn.map((s) => s.level)).size).toBe(4);
    expect(new Set(drawn.map((s) => s.style)).size).toBe(6);
  }
});
