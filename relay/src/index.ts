import Anthropic from '@anthropic-ai/sdk';
import {
  ACTIONS, LEVELS, STYLES, systemPrompt,
  type Decision, type DecisionReply, type ErrorCode, type PlayerSpec,
} from './roster';

export interface Env {
  ANTHROPIC_API_KEY?: string;
  ACCESS_CODE?: string;
  ALLOWED_ORIGINS?: string;
}

type Message = Anthropic.Beta.Messages.BetaMessageParam;

const MIN_CODE_LENGTH = 24;
const MAX_BODY_BYTES = 200_000;
const MAX_MESSAGES = 80;
const ASSISTANT_BLOCKS = new Set(['text', 'thinking', 'redacted_thinking', 'fallback']);

/** Dollars par million de jetons, entrée / sortie : https://platform.claude.com/docs/en/about-claude/pricing (29/12/2026) */
const PRICES: Record<string, [number, number]> = {
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-sonnet-5-6': [2, 10],
  'claude-opus-5-6': [4, 20],
};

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

/** Compare des empreintes de même longueur, pour que la durée ne révèle rien du code attendu. */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))));
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function authorize(request: Request, env: Env): Promise<string> {
  if (!env.ANTHROPIC_API_KEY || !env.ACCESS_CODE || env.ACCESS_CODE.length < MIN_CODE_LENGTH) {
    throw new RelayError(500, 'configuration', `Le relais n'est pas configuré : il lui faut ANTHROPIC_API_KEY et un ACCESS_CODE d'au moins ${MIN_CODE_LENGTH} caractères.`);
  }
  const given = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  if (!(await sameSecret(given, env.ACCESS_CODE))) throw new RelayError(401, 'code_acces', "Code d'accès refusé.");
  return env.ANTHROPIC_API_KEY;
}

function badRequest(why: string): never {
  throw new RelayError(400, 'requete', `Requête invalide : ${why}.`);
}

/** Le relais n'accepte qu'une partie de poker : modèle, consignes et format sont décidés ici, pas par l'appelant. */
export function parseBody(raw: string): { player: PlayerSpec; messages: Message[] } {
  if (raw.length > MAX_BODY_BYTES) badRequest('trop longue');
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
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES || messages.length % 2 === 0) {
    badRequest('conversation mal formée');
  }
  messages.forEach((m: any, i: number) => {
    const ok = i % 2 === 0
      ? m?.role === 'user' && typeof m.content === 'string'
      : m?.role === 'assistant' && Array.isArray(m.content) && m.content.every((b: any) => ASSISTANT_BLOCKS.has(b?.type));
    if (!ok) badRequest('conversation mal formée');
  });
  return {
    player: { name, level: p.level, style: p.style },
    messages: messages.map((m: any) => ({ role: m.role, content: m.content })),
  };
}

function parseDecision(content: Anthropic.Beta.Messages.BetaContentBlock[]): Decision | null {
  const text = content.filter((b) => b.type === 'text').at(-1)?.text;
  try {
    const d = JSON.parse(text ?? '');
    const ok = ACTIONS.includes(d.action) && Number.isFinite(d.relance_a)
      && typeof d.replique === 'string' && typeof d.raisonnement === 'string';
    return ok ? { action: d.action, relance_a: d.relance_a, replique: d.replique, raisonnement: d.raisonnement } : null;
  } catch {
    return null;
  }
}

async function decide(client: Anthropic, player: PlayerSpec, messages: Message[]): Promise<DecisionReply> {
  const level = LEVELS[player.level];
  let costUsd = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await client.beta.messages.create({
      model: level.model,
      max_tokens: 16000,
      thinking: { type: 'adaptive' },
      output_config: { effort: level.effort, format: { type: 'json_schema', schema: DECISION_SCHEMA } },
      system: systemPrompt(player),
      messages,
      // Haiku n'a pas de modèle de secours côté serveur.
      ...(level.model === 'claude-haiku-5-5'
        ? {}
        : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
    });
    const [input, output] = PRICES[response.model] ?? PRICES[level.model];
    costUsd += (response.usage.input_tokens * input + response.usage.output_tokens * output) / 1e6;
    const decision = response.stop_reason === 'end_turn' ? parseDecision(response.content) : null;
    if (decision) return { decision, assistant: response.content, costUsd };
  }
  throw new RelayError(502, 'reponse_invalide', "Claude n'a pas donné de décision exploitable.");
}

function toRelayError(e: unknown): RelayError {
  if (e instanceof RelayError) return e;
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
    return new RelayError(502, 'cle_refusee', 'La clé API enregistrée dans le relais est refusée ou expirée.');
  }
  if (e instanceof Anthropic.RateLimitError) return new RelayError(503, 'surcharge', 'Limite de débit atteinte. Réessaie dans un instant.');
  if (e instanceof Anthropic.APIConnectionError) return new RelayError(502, 'surcharge', "Le relais n'arrive pas à joindre Claude.");
  if (e instanceof Anthropic.APIError) {
    if (e.status === 402 || /credit balance|spend limit|usage limit/i.test(e.message)) {
      return new RelayError(502, 'credit', 'Crédit API épuisé ou plafond de dépense atteint.');
    }
    if ((e.status ?? 500) >= 500) return new RelayError(503, 'surcharge', 'Claude est momentanément indisponible.');
  }
  console.error(e instanceof Error ? e.message : 'erreur inconnue');
  return new RelayError(502, 'reponse_invalide', "L'appel à Claude a échoué.");
}

export async function handle(request: Request, env: Env, options: { fetch?: typeof fetch; maxRetries?: number } = {}): Promise<Response> {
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
    const client = new Anthropic({ apiKey: await authorize(request, env), timeout: 120_000, maxRetries: 2, ...options });
    const route = `${request.method} ${new URL(request.url).pathname}`;
    if (route === 'GET /etat') {
      await client.models.list({ limit: 1 }); // vérifie la clé sans rien facturer
      return Response.json({ ok: true }, { headers });
    }
    if (route === 'POST /decision') {
      const { player, messages } = parseBody(await request.text());
      return Response.json(await decide(client, player, messages), { headers });
    }
    throw new RelayError(404, 'requete', 'Adresse inconnue.');
  } catch (e) {
    const err = toRelayError(e);
    return Response.json({ error: { code: err.code, message: err.message } }, { status: err.status, headers });
  }
}

export default { fetch: (request: Request, env: Env) => handle(request, env) };
