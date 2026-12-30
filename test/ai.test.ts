import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClaudeAgent } from '../src/ai/agent';
import { autopilot } from '../src/ai/autopilot';
import { emptyStats, toAction, type TableInfo } from '../src/ai/prompt';
import { normalizeUrl } from '../src/ai/relay';
import { cardCode } from '../src/engine/cards';
import { Hand, type Legal } from '../src/engine/hand';

const info: TableInfo = {
  handNo: 1, recent: [], names: { a: 'Ana', b: 'Bob', c: 'Cam' },
  stats: { a: emptyStats(), b: emptyStats(), c: emptyStats() },
};
const newHand = () => new Hand(['a', 'b', 'c'].map((id) => ({ id, stack: 1000 })), 0, 10, 20);
const connection = { url: 'https://relais.test', code: 'k' };
afterEach(() => vi.unstubAllGlobals());

describe('instances de Claude', () => {
  it("ne reçoivent que leurs propres cartes, et gardent chacune leur conversation", async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', async (_u: string, init: any) => {
      bodies.push(JSON.parse(init.body));
      return Response.json({ decision: { action: 'suivre', relance_a: 0, replique: '', raisonnement: '' }, assistant: [{ type: 'text', text: '{}' }], costUsd: 0 });
    });
    const hand = newHand();
    const agents = ['a', 'b', 'c'].map((id) => new ClaudeAgent(id, { name: info.names[id], level: 'expert', style: 'serre' }, connection));
    while (!hand.finished) hand.act((await agents[hand.toAct!].decide(hand, info, new AbortController().signal)).action);
    expect(bodies.length).toBeGreaterThan(8);
    for (const b of bodies) {
      const text = b.messages.filter((m: any) => m.role === 'user').map((m: any) => m.content).join('\n');
      for (const s of hand.seats) {
        // Mot entier : « Ac » est aussi le début de « Actions ».
        const seen = s.cards.some((c) => new RegExp(`\\b${cardCode(c)}\\b`).test(text));
        expect(seen).toBe(info.names[s.id] === b.player.name);
      }
    }
    const last = bodies.at(-1);
    expect(last.messages).toHaveLength(7); // quatre tours d'enchères, trois réponses
  });
  it('repose la même question après un échec', async () => {
    const bodies: string[] = [];
    vi.stubGlobal('fetch', async (_u: string, init: any) => {
      bodies.push(init.body);
      return bodies.length === 1
        ? Response.json({ error: { code: 'surcharge', message: 'x' } }, { status: 503 })
        : Response.json({ decision: { action: 'parole', relance_a: 0, replique: '', raisonnement: '' }, assistant: [], costUsd: 0 });
    });
    const hand = newHand();
    const agent = new ClaudeAgent('a', { name: 'Ana', level: 'debutant', style: 'large' }, connection);
    await expect(agent.decide(hand, info, new AbortController().signal)).rejects.toMatchObject({ code: 'surcharge' });
    await agent.decide(hand, info, new AbortController().signal);
    expect(bodies[1]).toBe(bodies[0]);
  });
  it('voient leurs décisions ramenées à une action légale', () => {
    const d = (action: any, relance_a = 0) => ({ action, relance_a, replique: '', raisonnement: '' });
    const facing: Legal = { canCheck: false, callAmount: 20, raise: { min: 40, max: 500 } };
    const free: Legal = { canCheck: true, callAmount: 0, raise: null };
    expect(toAction(d('se_coucher'), free)).toEqual({ type: 'check' });
    expect(toAction(d('parole'), facing)).toEqual({ type: 'fold' });
    expect(toAction(d('relancer', 9999), facing)).toEqual({ type: 'raise', to: 500 });
    expect(toAction(d('relancer', 1), facing)).toEqual({ type: 'raise', to: 40 });
    expect(toAction(d('tapis'), { ...facing, raise: null })).toEqual({ type: 'call' });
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
