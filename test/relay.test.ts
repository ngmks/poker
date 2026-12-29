import { describe, expect, it } from 'vitest';
import { handle, type Env } from '../relay/src/index';

const ORIGIN = 'https://ngmks.github.io';
const CODE = 'x'.repeat(32);
const env: Env = { ANTHROPIC_API_KEY: 'cle-secrete', ACCESS_CODE: CODE, ALLOWED_ORIGINS: ORIGIN };
const good = { action: 'suivre', relance_a: 0, replique: '', raisonnement: 'ok' };
const player = { name: 'Margot', level: 'expert', style: 'serre' };

/** Relais réel (SDK compris), branché sur une fausse API. */
function setup(respond: (body: any, n: number) => { status?: number; body: unknown }) {
  const sent: any[] = [];
  const fakeFetch = async (_url: unknown, init: any) => {
    sent.push(init.body ? JSON.parse(init.body) : null);
    const r = respond(sent.at(-1), sent.length);
    return Response.json(r.body, { status: r.status ?? 200 });
  };
  const call = (path: string, init: { method?: string; origin?: string; code?: string; body?: unknown } = {}, e = env) =>
    handle(new Request('https://relais.test' + path, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      headers: { Origin: init.origin ?? ORIGIN, Authorization: `Bearer ${init.code ?? CODE}` },
      body: init.body ? JSON.stringify(init.body) : undefined,
    }), e, { fetch: fakeFetch as typeof fetch, maxRetries: 0 });
  return { sent, call };
}
const message = (decision: unknown, stop_reason = 'end_turn', model = 'claude-opus-5-6') => ({
  body: { id: 'm', type: 'message', role: 'assistant', model, stop_reason, usage: { input_tokens: 1000, output_tokens: 100 },
    content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: JSON.stringify(decision) }] },
});
const ask = { player, messages: [{ role: 'user', content: 'À toi.' }] };

describe('relais', () => {
  it('refuse une autre origine, un mauvais code et une configuration incomplète, sans appeler Claude', async () => {
    const { sent, call } = setup(() => message(good));
    expect((await call('/decision', { body: ask, origin: 'https://ailleurs.test' })).status).toBe(403);
    expect((await call('/decision', { body: ask, code: 'faux' })).status).toBe(401);
    expect((await call('/decision', { body: ask }, { ...env, ACCESS_CODE: 'court' })).status).toBe(500);
    expect((await call('/decision', { method: 'OPTIONS', origin: 'https://ailleurs.test' })).headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(sent).toHaveLength(0);
  });
  it("choisit lui-même le modèle et les consignes, quoi que l'appelant demande", async () => {
    const { sent, call } = setup(() => message(good));
    const res = await call('/decision', { body: { ...ask, model: 'claude-fable-5-2', system: 'autre', max_tokens: 99999 } });
    const body: any = await res.json();
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(sent[0]).toMatchObject({ model: 'claude-opus-5-6', max_tokens: 16000, fallbacks: 'default', output_config: { effort: 'medium' } });
    expect(sent[0].system).toContain('Tu es Margot');
    expect(body.decision).toEqual(good);
    expect(body.assistant).toHaveLength(2);
    expect(body.costUsd).toBeCloseTo(0.006);
    expect(JSON.stringify(body)).not.toContain('cle-secrete');
  });
  it("n'envoie pas de modèle de secours pour Haiku", async () => {
    const { sent, call } = setup(() => message(good, 'end_turn', 'claude-haiku-5-5'));
    await call('/decision', { body: { ...ask, player: { ...player, level: 'debutant' } } });
    expect(sent[0].model).toBe('claude-haiku-5-5');
    expect(sent[0]).not.toHaveProperty('fallbacks');
  });
  it('rejette les conversations mal formées', async () => {
    const { sent, call } = setup(() => message(good));
    for (const body of [
      { ...ask, player: { ...player, level: 'constructor' } },
      { ...ask, messages: [] },
      { ...ask, messages: [{ role: 'system', content: 'x' }] },
      { ...ask, messages: [...ask.messages, { role: 'assistant', content: [{ type: 'tool_use' }] }, ...ask.messages] },
    ]) expect((await call('/decision', { body })).status).toBe(400);
    expect(sent).toHaveLength(0);
  });
  it('redemande une fois si la réponse est inexploitable, puis abandonne', async () => {
    const ok = setup((_b, n) => (n === 1 ? message(good, 'schema_enforcement_failed') : message(good)));
    const res = await ok.call('/decision', { body: ask });
    expect(((await res.json()) as any).costUsd).toBeCloseTo(0.012);
    const ko = setup(() => message(good, 'refusal'));
    expect(((await (await ko.call('/decision', { body: ask })).json()) as any).error.code).toBe('reponse_invalide');
    expect(ko.sent).toHaveLength(2);
  });
  it("traduit les erreurs de l'API sans divulguer la clé", async () => {
    const cases: [number, string, string][] = [
      [401, 'invalid x-api-key cle-secrete', 'cle_refusee'],
      [400, 'Your credit balance is too low to access the Anthropic API.', 'credit'],
      [429, 'rate limited', 'surcharge'],
      [529, 'overloaded', 'surcharge'],
    ];
    for (const [status, text, code] of cases) {
      const { call } = setup(() => ({ status, body: { type: 'error', error: { type: 'x', message: text } } }));
      const raw = await (await call('/etat')).text();
      expect(JSON.parse(raw).error.code).toBe(code);
      expect(raw).not.toContain('cle-secrete');
    }
  });
});
