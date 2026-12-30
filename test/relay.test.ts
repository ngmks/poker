import { describe, expect, it, vi } from 'vitest';
import { DailyQuota, handle, type Env } from '../relay/src/index';

const ORIGIN = 'https://ngmks.github.io';
const CODE = 'x'.repeat(32);
const good = { action: 'suivre', relance_a: 0, replique: '', raisonnement: 'ok' };
const player = { name: 'Margot', level: 'expert', style: 'serre' };
const ask = { player, messages: [{ role: 'user', content: 'À toi.' }] };
const reply = (d: unknown, completion_tokens = 100) => ({
  choices: [{ message: { content: typeof d === 'string' ? d : JSON.stringify(d) } }], usage: { prompt_tokens: 1000, completion_tokens },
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
    const { sent, call } = setup(() => reply(good));
    expect((await call('/decision', { body: ask, origin: 'https://ailleurs.test' })).status).toBe(403);
    expect((await call('/decision', { body: ask, code: 'faux' })).status).toBe(401);
    expect((await call('/decision', { body: ask, code: null })).status).toBe(401);
    expect((await call('/etat', { code: null })).status).toBe(401);
    expect((await setup(() => reply(good), { ACCESS_CODE: 'court' }).call('/etat', { code: 'court' })).status).toBe(500);
    expect((await setup(() => reply(good), { DAILY_NEURONS: '' }).call('/decision', { body: ask })).status).toBe(500);
    expect((await call('/decision', { method: 'OPTIONS', origin: 'https://ailleurs.test' })).headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(sent).toHaveLength(0);
  });
  it("choisit lui-même le modèle et les consignes, quoi que l'appelant demande", async () => {
    const { sent, json } = setup(() => reply(good));
    const body = await json('/decision', { body: { ...ask, model: '@cf/autre', max_tokens: 99999 } });
    expect(body.decision).toEqual(good);
    expect(body.quota).toEqual({ used: 39, limit: 9000 }); // 1000 × 31818 + 100 × 68182 par million
    expect(sent[0]).toMatchObject({ model: '@cf/openai/gpt-oss-120b', input: { max_tokens: 3000, reasoning_effort: 'medium' } });
    expect(sent[0].input.messages[0].content).toContain('Tu es Margot');
  });
  it('rejette les conversations mal formées', async () => {
    const { sent, call } = setup(() => reply(good));
    for (const body of [
      { ...ask, player: { ...player, level: 'constructor' } },
      { ...ask, messages: [] },
      { ...ask, messages: [{ role: 'system', content: 'x' }] },
      { ...ask, messages: [{ role: 'user', content: [{ type: 'image' }] }] },
      { ...ask, messages: [{ role: 'user', content: 'x'.repeat(70_000) }] },
    ]) expect((await call('/decision', { body })).status).toBe(400);
    expect(sent).toHaveLength(0);
  });
  it('redemande une fois si la réponse est inexploitable, puis abandonne', async () => {
    const ok = setup((_i, n) => (n === 1 ? reply('désolé') : reply(good)));
    expect((await ok.json('/decision', { body: ask })).quota.used).toBe(77);
    const ko = setup(() => reply({ action: 'danser' }));
    expect((await ko.json('/decision', { body: ask })).error.code).toBe('reponse_invalide');
    expect(ko.sent).toHaveLength(2);
  });
  it('ne dépasse jamais le plafond du jour, même avec des demandes simultanées', async () => {
    const { sent, call, json } = setup(() => reply(good, 3000), { DAILY_NEURONS: '1000' });
    const statuses = (await Promise.all(Array.from({ length: 12 }, () => call('/decision', { body: ask })))).map((r) => r.status);
    expect(statuses).toContain(200);
    expect(statuses).toContain(429);
    expect((await json('/etat')).quota.used).toBeLessThanOrEqual(1000);
    expect(sent.length).toBeLessThan(12);
  });
  it('rend la réservation après un échec et remet le compteur à zéro le lendemain', async () => {
    const ko = setup(() => { throw new Error('3040: Capacity temporarily exceeded'); });
    expect((await ko.json('/decision', { body: ask })).error.code).toBe('surcharge');
    expect((await ko.json('/etat')).quota.used).toBe(0);
    vi.useFakeTimers({ now: new Date('2026-12-30T23:00:00Z') });
    const day = setup(() => reply(good));
    await day.call('/decision', { body: ask });
    vi.setSystemTime(new Date('2026-12-31T00:01:00Z'));
    expect((await day.json('/etat')).quota.used).toBe(0);
    vi.useRealTimers();
  });
  it('signale le quota gratuit épuisé côté Cloudflare', async () => {
    const { json } = setup(() => { throw new Error('3036: You have used up your daily free allocation of 10,000 neurons.'); });
    expect((await json('/decision', { body: ask })).error.code).toBe('quota');
  });
});
