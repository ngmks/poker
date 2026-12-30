import {
  ACTIONS, LEVELS, STYLES, systemPrompt,
  type Decision, type DecisionReply, type ErrorCode, type PlayerSpec, type Quota,
} from './roster';

interface Stub {
  fetch(url: string, init?: RequestInit): Promise<Response>;
}
export interface Env {
  AI: { run(model: string, input: unknown): Promise<unknown> };
  QUOTA: { idFromName(name: string): unknown; get(id: any): Stub };
  ACCESS_CODE?: string;
  ALLOWED_ORIGINS?: string;
  DAILY_NEURONS?: string;
}

interface Message {
  role: 'user' | 'assistant';
  content: string;
}

const MIN_CODE_LENGTH = 24;
const MAX_BODY_CHARS = 60_000;
const MAX_MESSAGES = 80;
const MAX_TOKENS = 3000;

/** Neurones par million de jetons, entrée / sortie : https://developers.cloudflare.com/workers-ai/platform/pricing/ (30/12/2026) */
const PRICES: Record<string, [number, number]> = {
  '@cf/meta/llama-4-scout-17b-16e-instruct': [24545, 77273],
  '@cf/mistralai/mistral-small-3.1-24b-instruct': [31876, 50488],
  '@cf/openai/gpt-oss-120b': [31818, 68182],
};
const neurons = (model: string, input: number, output: number) => (input * PRICES[model][0] + output * PRICES[model][1]) / 1e6;

const DECISION_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: [...ACTIONS] },
    relance_a: { type: 'integer' },
    replique: { type: 'string' },
    raisonnement: { type: 'string' },
  },
  required: ['action', 'relance_a', 'replique', 'raisonnement'],
  additionalProperties: false,
};

class RelayError extends Error {
  constructor(readonly status: number, readonly code: ErrorCode, message: string) {
    super(message);
  }
}

/** Compteur quotidien, remis à zéro à minuit UTC comme le quota de Workers AI. */
export class DailyQuota {
  constructor(private readonly state: { storage: { get(k: string): Promise<any>; put(k: string, v: unknown): Promise<void> } }) {}

  /** Ajoute `delta` si le total reste sous `limit` ; une valeur négative rend une réservation. */
  async fetch(request: Request): Promise<Response> {
    const { delta, limit } = (await request.json()) as { delta: number; limit: number };
    const day = new Date().toISOString().slice(0, 10);
    const saved = await this.state.storage.get('usage');
    let used: number = saved?.day === day ? saved.used : 0;
    const ok = delta <= 0 || used + delta <= limit;
    if (ok && delta !== 0) {
      used = Math.max(0, used + delta);
      await this.state.storage.put('usage', { day, used });
    }
    return Response.json({ ok, used });
  }
}

async function charge(env: Env, delta: number): Promise<Quota & { ok: boolean }> {
  const limit = Number(env.DAILY_NEURONS);
  if (!(limit > 0)) throw new RelayError(500, 'configuration', 'DAILY_NEURONS manque dans la configuration du relais.');
  const res = await env.QUOTA.get(env.QUOTA.idFromName('jour')).fetch('https://quota/', { method: 'POST', body: JSON.stringify({ delta, limit }) });
  const { ok, used } = (await res.json()) as { ok: boolean; used: number };
  return { ok, used: Math.round(used), limit };
}

/** Compare des empreintes de même longueur, pour que la durée ne révèle rien du code attendu. */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))));
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function authorize(request: Request, env: Env): Promise<void> {
  if (!env.ACCESS_CODE || env.ACCESS_CODE.length < MIN_CODE_LENGTH) {
    throw new RelayError(500, 'configuration', `Le relais n'est pas configuré : il lui faut un ACCESS_CODE d'au moins ${MIN_CODE_LENGTH} caractères.`);
  }
  const given = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  if (!(await sameSecret(given, env.ACCESS_CODE))) throw new RelayError(401, 'code_acces', "Code d'accès refusé.");
}

function badRequest(why: string): never {
  throw new RelayError(400, 'requete', `Requête invalide : ${why}.`);
}

/** Le relais n'accepte qu'une partie de poker : modèle, consignes et format sont décidés ici, pas par l'appelant. */
export function parseBody(raw: string): { player: PlayerSpec; messages: Message[] } {
  if (raw.length > MAX_BODY_CHARS) badRequest('trop longue');
  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    badRequest('JSON illisible');
  }
  const p = body?.player;
  const name = typeof p?.name === 'string' ? p.name.replace(/[^\p{L}\p{N} '-]/gu, '').trim().slice(0, 20) : '';
  if (!name || !Object.hasOwn(LEVELS, p.level) || !Object.hasOwn(STYLES, p.style)) badRequest('joueur inconnu');

  const messages = body.messages;
  if (!Array.isArray(messages) || messages.length > MAX_MESSAGES || messages.length % 2 === 0) badRequest('conversation mal formée');
  messages.forEach((m: any, i: number) => {
    if (m?.role !== (i % 2 ? 'assistant' : 'user') || typeof m.content !== 'string') badRequest('conversation mal formée');
  });
  return {
    player: { name, level: p.level, style: p.style },
    messages: messages.map((m: any) => ({ role: m.role, content: m.content })),
  };
}

function parseDecision(reply: any): Decision | null {
  const raw = reply?.choices?.[0]?.message?.content ?? reply?.response;
  try {
    const d = typeof raw === 'string' ? JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) : raw;
    if (!ACTIONS.includes(d.action)) return null;
    return {
      action: d.action,
      relance_a: Number.isFinite(Number(d.relance_a)) ? Number(d.relance_a) : 0,
      replique: typeof d.replique === 'string' ? d.replique : '',
      raisonnement: typeof d.raisonnement === 'string' ? d.raisonnement : '',
    };
  } catch {
    return null;
  }
}

async function decide(env: Env, player: PlayerSpec, history: Message[]): Promise<DecisionReply> {
  const { model, effort } = LEVELS[player.level];
  const messages = [{ role: 'system', content: systemPrompt(player) }, ...history];
  // Majorant : aucun jeton ne couvre moins d'un caractère dans ces textes.
  const worst = neurons(model, JSON.stringify(messages).length, MAX_TOKENS);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!(await charge(env, worst)).ok) {
      throw new RelayError(429, 'quota', 'Le quota gratuit du jour est épuisé. Il se recharge à minuit UTC.');
    }
    let actual = 0;
    let reply: any;
    try {
      reply = await env.AI.run(model, {
        messages,
        max_tokens: MAX_TOKENS,
        // Les modèles OpenAI attendent la forme nommée du schéma, les autres le schéma nu.
        response_format: {
          type: 'json_schema',
          json_schema: model.startsWith('@cf/openai/') ? { name: 'decision', schema: DECISION_SCHEMA, strict: true } : DECISION_SCHEMA,
        },
        ...(effort ? { reasoning_effort: effort } : {}),
      });
      const u = reply?.usage;
      actual = u ? neurons(model, u.prompt_tokens ?? 0, u.completion_tokens ?? 0) : worst;
    } finally {
      await charge(env, actual - worst);
    }
    const decision = parseDecision(reply);
    if (decision) {
      const { used, limit } = await charge(env, 0);
      return { decision, quota: { used, limit } };
    }
  }
  throw new RelayError(502, 'reponse_invalide', "Le modèle n'a pas donné de décision exploitable.");
}

function toRelayError(e: unknown): RelayError {
  if (e instanceof RelayError) return e;
  const message = e instanceof Error ? e.message : String(e);
  console.error(message);
  if (/3036|daily free allocation/i.test(message)) {
    return new RelayError(429, 'quota', 'Le quota gratuit du jour est épuisé. Il se recharge à minuit UTC.');
  }
  if (/3040|capacity|3007|timeout|rate limit/i.test(message)) return new RelayError(503, 'surcharge', 'Le modèle est surchargé. Réessaie dans un instant.');
  if (/5028|deprecated|5007|no such model|5035/i.test(message)) {
    return new RelayError(502, 'configuration', "Ce modèle n'est plus disponible chez Cloudflare. Choisis un autre niveau.");
  }
  return new RelayError(502, 'reponse_invalide', "L'appel au modèle a échoué.");
}

export async function handle(request: Request, env: Env): Promise<Response> {
  const origin = request.headers.get('Origin') ?? '';
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean).includes(origin);
  const headers: Record<string, string> = { Vary: 'Origin', 'Cache-Control': 'no-store' };
  if (allowed) headers['Access-Control-Allow-Origin'] = origin;

  if (request.method === 'OPTIONS') {
    if (allowed) {
      headers['Access-Control-Allow-Methods'] = 'GET, POST';
      headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
      headers['Access-Control-Max-Age'] = '7200';
    }
    return new Response(null, { status: allowed ? 204 : 403, headers });
  }

  try {
    if (!allowed) throw new RelayError(403, 'origine', 'Origine non autorisée.');
    await authorize(request, env);
    const route = `${request.method} ${new URL(request.url).pathname}`;
    if (route === 'GET /etat') {
      const { used, limit } = await charge(env, 0);
      return Response.json({ quota: { used, limit } }, { headers });
    }
    if (route === 'POST /decision') {
      const { player, messages } = parseBody(await request.text());
      return Response.json(await decide(env, player, messages), { headers });
    }
    throw new RelayError(404, 'requete', 'Adresse inconnue.');
  } catch (e) {
    const err = toRelayError(e);
    return Response.json({ error: { code: err.code, message: err.message } }, { status: err.status, headers });
  }
}

export default { fetch: (request: Request, env: Env) => handle(request, env) };
