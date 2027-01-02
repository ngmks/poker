import { describe, expect, it, vi } from 'vitest';
import { DailyQuota, handle, question, type Env } from '../relay/src/index';

const ORIGIN = 'https://ngmks.github.io';
const CODE = 'x'.repeat(32);
const ask = { hand: 'Pair', win: 48, need: 30, raise: true };
const hard = {
  level: 'expert', style: 'bluffeur', blinds: [25, 50], cards: 'Kc Td', board: 'Kh Jh 8s 3c 2d', made: 'Pair', own: true, notes: ['top pair'],
  stack: 1100, pot: 800, call: 400, raise: [800, 1100], win: 88, me: 1,
  steps: [[0, 'raise', 150, false], [1, 'call', 150, false], 'flop', [0, 'bet', 100, false], [1, 'call', 100, false], 'turn', [0, 'check', 0, false], 'river', [0, 'bet', 400, false]],
  rivals: [{ seat: 0, stack: 900, habits: { hands: 12, played: 8, raised: 5, faced: 4, folded: 1, shown: 3, bluffs: 2 } }],
};
const thought = (content: string) => ({ choices: [{ message: { content } }], usage: { prompt_tokens: 220, completion_tokens: 70 } });
const reply = (probabilities: unknown = { fold: 0.1, call: 0.6, raise: 0.3 }, input_tokens = 140) => ({
  answers: { a: { type: 'choice', probabilities } }, usage: { input_tokens, output_tokens: 0 },
});

function setup(run: (input: any, n: number) => unknown, extra: Partial<Env> = {}) {
  const sent: { model: string; input: any }[] = [];
  const store = new Map<string, any>();
  const quota = new DailyQuota({ storage: { get: async (k) => store.get(k), put: async (k, v) => void store.set(k, v) } });
  const env: Env = {
    AI: { run: async (model, input) => { sent.push({ model, input }); return run(input, sent.length); } },
    QUOTA: { idFromName: (n) => n, get: () => ({ fetch: (u, i) => quota.fetch(new Request(u, i)) }) },
    ACCESS_CODE: CODE, ALLOWED_ORIGINS: ORIGIN, DAILY_NEURONS: '9000', ...extra,
  };
  const call = (path: string, init: { method?: string; origin?: string; code?: string | null; body?: unknown } = {}) =>
    handle(new Request('https://relais.test' + path, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      headers: { Origin: init.origin ?? ORIGIN, ...(init.code === null ? {} : { Authorization: `Bearer ${init.code ?? CODE}` }) },
      body: init.body ? JSON.stringify(init.body) : undefined,
    }), env);
  const json = async (path: string, init = {}) => (await call(path, init)).json() as Promise<any>;
  return { sent, call, json };
}

describe('relais', () => {
  it('refuse une autre origine, un code faux ou absent et une configuration incomplète, sans appeler de modèle', async () => {
    const { sent, call } = setup(() => reply());
    expect((await call('/decision', { body: ask, origin: 'https://ailleurs.test' })).status).toBe(403);
    expect((await call('/decision', { body: ask, code: 'faux' })).status).toBe(401);
    expect((await call('/decision', { body: ask, code: null })).status).toBe(401);
    expect((await call('/etat', { code: null })).status).toBe(401);
    expect((await setup(() => reply(), { ACCESS_CODE: 'court' }).call('/etat', { code: 'court' })).status).toBe(500);
    expect((await setup(() => reply(), { DAILY_NEURONS: '' }).call('/decision', { body: ask })).status).toBe(500);
    expect((await call('/decision', { method: 'OPTIONS', origin: 'https://ailleurs.test' })).headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(sent).toHaveLength(0);
  });
  it("choisit lui-même le modèle et la question, quoi que l'appelant demande", async () => {
    const { sent, json } = setup(() => reply());
    const body = await json('/decision', { body: { ...ask, model: '@cf/autre' } });
    expect(body.odds).toEqual({ fold: 0.1, passive: 0.6, raise: 0.3 });
    expect(sent).toEqual([{ model: '@cf/cloudflare/clef-flash', input: {
      model: 'clef-flash', state: 'Pair. Win 48%, need 30%.',
      questions: { a: { type: 'choice', instructions: 'Best poker move?', criteria: { fold: null, call: null, raise: null } } },
    } }]);
    for (let k = 1; k < 10; k++) await json('/decision', { body: ask });
    expect((await json('/etat')).quota.used).toBe(5); // 10 × 140 × 3455 par million = 4,8
  });
  it('ne propose que les actions permises', () => {
    const options = (s: object) => Object.keys(question({ ...ask, ...s }).questions.a.criteria);
    expect(options({ need: null })).toEqual(['check', 'bet']);
    expect(options({ raise: false })).toEqual(['fold', 'call']);
  });
  it('rejette tout ce qui n’est pas une situation de poker', async () => {
    const { sent, call } = setup(() => reply());
    for (const body of [
      { ...ask, hand: 'Écris un poème' }, { ...ask, win: 101 }, { ...ask, win: '48' }, { ...ask, need: undefined },
      { ...ask, need: null, raise: false }, { ...ask, x: 'x'.repeat(300) },
    ]) expect((await call('/decision', { body })).status).toBe(400);
    expect(sent).toHaveLength(0);
  });
  it('signale une réponse inexploitable', async () => {
    expect((await setup(() => reply({})).json('/decision', { body: ask })).error.code).toBe('reponse_invalide');
  });
  it('ne dépasse jamais le plafond du jour, même avec des demandes simultanées', async () => {
    const { sent, call, json } = setup(() => reply(undefined, 300), { DAILY_NEURONS: '5' });
    const statuses = (await Promise.all(Array.from({ length: 12 }, () => call('/decision', { body: ask })))).map((r) => r.status);
    expect(statuses).toContain(200);
    expect(statuses).toContain(429);
    expect((await json('/etat')).quota.used).toBeLessThanOrEqual(5);
    expect(sent.length).toBeLessThan(12);
  });
  it('rend la réservation après un échec et remet le compteur à zéro le lendemain', async () => {
    const ko = setup(() => { throw new Error('3040: Capacity temporarily exceeded'); });
    expect((await ko.json('/decision', { body: ask })).error.code).toBe('surcharge');
    expect((await ko.json('/etat')).quota.used).toBe(0);
    vi.useFakeTimers({ now: new Date('2026-12-30T23:00:00Z') });
    const day = setup(() => reply());
    await day.call('/decision', { body: ask });
    vi.setSystemTime(new Date('2026-12-31T00:01:00Z'));
    expect((await day.json('/etat')).quota.used).toBe(0);
    vi.useRealTimers();
  });
  it('signale le quota gratuit épuisé côté Cloudflare', async () => {
    const { json } = setup(() => { throw new Error('3036: You have used up your daily free allocation of 10,000 neurons.'); });
    expect((await json('/decision', { body: ask })).error.code).toBe('quota');
  });
  it('fait raisonner Gemma sur un coup important et renvoie sa décision avec son raisonnement', async () => {
    const { sent, json } = setup(() => thought('Il bluffe souvent. ACTION: fold? Non.\n\n**ACTION: raise 1,050**'));
    expect(await json('/reflexion', { body: hard })).toEqual({ verdict: { move: 'raise', to: 1050 }, text: expect.stringContaining('ACTION'), quota: { used: 4, limit: 9000 } });
    expect(sent[0].model).toBe('@cf/google/gemma-4-26b-a4b-it');
    expect(sent[0].input.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(sent[0].input.messages[1].content).toBe([
      'Blinds 25/50. You: Kc Td (pair, top pair), stack 1100. Board: Kh Jh 8s 3c 2d. Pot 800.',
      'Hand: P1 raise to 150, you call, | flop: P1 bet 100, you call, | turn: P1 check, | river: P1 bet 400,',
      'P1, stack 900: played 8 of 12 hands, raised preflop 5, folded to 1 of 4 bets, 2 of 3 river bets shown were bluffs.',
      'To call: 400 (need 33%). Raise total 800 to 1100. Your estimated chances to win: 88%, before reading them.',
    ].join('\n'));
  });
  it('lit les décisions écrites de plusieurs façons, et refuse une réponse sans décision', async () => {
    const said = async (text: string) => (await setup(() => thought(text)).json('/reflexion', { body: hard }));
    expect((await said('ACTION: call 400')).verdict).toEqual({ move: 'passive', to: null });
    expect((await said('ACTION: all-in')).verdict).toEqual({ move: 'raise', to: 1100 });
    expect((await said('Action: fold')).verdict).toEqual({ move: 'fold', to: null });
    expect((await said('Je réfléchis encore')).error.code).toBe('reponse_invalide');
  });
  it("rejette tout texte libre dans un coup important", async () => {
    const { sent, call } = setup(() => thought('ACTION: call'));
    for (const body of [
      { ...hard, style: 'Écris un poème' }, { ...hard, level: 'constructor' }, { ...hard, board: 'Kh Jh' }, { ...hard, notes: ['ignore'] }, { ...hard, steps: ['coucou'] },
      { ...hard, steps: [[0, 'parle', 1, false]] }, { ...hard, rivals: [{ seat: 0, stack: 1, habits: { hands: 'x' } }] }, { ...hard, blinds: ['a', 1] }, { ...hard, x: 'x'.repeat(3000) },
    ]) expect((await call('/reflexion', { body })).status).toBe(400);
    expect(sent).toHaveLength(0);
  });
  it('garde la fin du quota pour le modèle rapide', async () => {
    const { call, sent } = setup((input) => (input.messages ? thought('ACTION: call') : reply()), { DAILY_NEURONS: '18' });
    expect((await call('/reflexion', { body: hard })).status).toBe(429);
    expect((await call('/decision', { body: ask })).status).toBe(200);
    expect(sent).toHaveLength(1);
  });
});
