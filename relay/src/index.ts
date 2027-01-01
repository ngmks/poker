import { HANDS, type DecisionReply, type ErrorCode, type Odds, type Quota, type Spot, type VerdictReply } from './roster';
import { parseDilemma, parseVerdict, prompt } from './think';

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

const MIN_CODE_LENGTH = 24;
const MAX_BODY_CHARS = 200;

/**
 * Modèle de décision : il ne génère pas de texte, il renvoie une probabilité par option permise.
 * Seuls les jetons d'entrée sont comptés, 3 455 neurones par million :
 * https://developers.cloudflare.com/workers-ai/platform/pricing/ (30/12/2026)
 */
const MODEL = 'clef-flash';
const NEURONS_PER_TOKEN = 3455 / 1e6;
/** Réservé avant chaque appel ; une décision réelle fait environ 135 jetons, dont 113 incompressibles. */
const MAX_TOKENS = 300;

/**
 * Coups importants : Gemma 4 écrit un court raisonnement avant de jouer. Sa réflexion intégrée est coupée,
 * elle coûte sept fois plus pour les mêmes coups (essais du 30/12/2026). Tarifs : même page que ci-dessus.
 */
const THINKER = '@cf/google/gemma-4-26b-a4b-it';
const THINKER_IN = 9091 / 1e6;
const THINKER_OUT = 27273 / 1e6;
const THINKER_MAX_IN = 1200;
const THINKER_MAX_OUT = 220;
const MAX_DILEMMA_CHARS = 3000;
/** Au-delà de cette part du plafond, on ne raisonne plus : le reste suffit au modèle de décision. */
const THINKER_SHARE = 0.9;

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

async function charge(env: Env, delta: number, share = 1): Promise<Quota & { ok: boolean }> {
  const limit = Number(env.DAILY_NEURONS);
  if (!(limit > 0)) throw new RelayError(500, 'configuration', 'DAILY_NEURONS manque dans la configuration du relais.');
  const res = await env.QUOTA.get(env.QUOTA.idFromName('jour')).fetch('https://quota/', { method: 'POST', body: JSON.stringify({ delta, limit: limit * share }) });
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

const CARDS = /^[2-9TJQKA][cdhs] [2-9TJQKA][cdhs]$/;
const isPercent = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 100;

/** Le relais n'accepte qu'une situation de poker : modèle, question et options sont décidés ici, pas par l'appelant. */
export function parseSpot(raw: string): Spot {
  if (raw.length > MAX_BODY_CHARS) badRequest('trop longue');
  let b: any;
  try {
    b = JSON.parse(raw);
  } catch {
    badRequest('JSON illisible');
  }
  if (typeof b?.hand !== 'string' || !(CARDS.test(b.hand) || (HANDS as readonly string[]).includes(b.hand))) badRequest('main inconnue');
  if (!isPercent(b.win) || !(b.need === null || isPercent(b.need)) || typeof b.raise !== 'boolean') badRequest('situation mal formée');
  if (b.need === null && !b.raise) badRequest('aucun choix à faire');
  return { hand: b.hand, win: b.win, need: b.need, raise: b.raise };
}

export function question(s: Spot) {
  const options = s.need === null ? ['check', 'bet'] : ['fold', 'call', ...(s.raise ? ['raise'] : [])];
  return {
    model: MODEL,
    state: `${s.hand}. Win ${s.win}%${s.need === null ? '' : `, need ${s.need}%`}.`,
    questions: { a: { type: 'choice', instructions: 'Best poker move?', criteria: Object.fromEntries(options.map((o) => [o, null])) } },
  };
}

function parseOdds(reply: any): Odds | null {
  const p = reply?.answers?.a?.probabilities;
  const get = (...keys: string[]) => keys.reduce((t, k) => t + (Number(p?.[k]) || 0), 0);
  const odds = { fold: get('fold'), passive: get('check', 'call'), raise: get('bet', 'raise') };
  return odds.fold + odds.passive + odds.raise > 0 ? odds : null;
}

/** Réserve le coût maximal, appelle le modèle, puis ne compte que la consommation réelle. */
async function metered(env: Env, worst: number, share: number, run: () => Promise<any>, cost: (usage: any) => number): Promise<{ reply: any; quota: Quota }> {
  if (!(await charge(env, worst, share)).ok) {
    throw new RelayError(429, 'quota', 'Le quota gratuit du jour est épuisé. Il se recharge à minuit UTC.');
  }
  let actual = 0;
  let reply: any;
  let quota: Quota;
  try {
    reply = await run();
    const spent = cost(reply?.usage);
    actual = Number.isFinite(spent) ? spent : worst;
  } finally {
    const { used, limit } = await charge(env, actual - worst);
    quota = { used, limit };
  }
  return { reply, quota };
}

async function decide(env: Env, spot: Spot): Promise<DecisionReply> {
  const { reply, quota } = await metered(env, MAX_TOKENS * NEURONS_PER_TOKEN, 1,
    () => env.AI.run(`@cf/cloudflare/${MODEL}`, question(spot)), (u) => u?.input_tokens * NEURONS_PER_TOKEN);
  const odds = parseOdds(reply);
  if (!odds) throw new RelayError(502, 'reponse_invalide', "Le modèle n'a pas donné de décision exploitable.");
  return { odds, quota };
}

async function think(env: Env, raw: string): Promise<VerdictReply> {
  if (raw.length > MAX_DILEMMA_CHARS) badRequest('trop longue');
  const dilemma = parseDilemma(raw) ?? badRequest('situation mal formée');
  const { reply, quota } = await metered(env, THINKER_MAX_IN * THINKER_IN + THINKER_MAX_OUT * THINKER_OUT, THINKER_SHARE,
    () => env.AI.run(THINKER, { messages: prompt(dilemma), chat_template_kwargs: { enable_thinking: false }, max_tokens: THINKER_MAX_OUT }),
    (u) => u?.prompt_tokens * THINKER_IN + u?.completion_tokens * THINKER_OUT);
  const text = reply?.choices?.[0]?.message?.content;
  const verdict = parseVerdict(text, dilemma);
  if (!verdict) throw new RelayError(502, 'reponse_invalide', "Le modèle n'a pas donné de décision exploitable.");
  return { verdict, text, quota };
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
    return new RelayError(502, 'configuration', "Le modèle n'est plus disponible chez Cloudflare. Le relais doit être mis à jour.");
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
      return Response.json(await decide(env, parseSpot(await request.text())), { headers });
    }
    if (route === 'POST /reflexion') {
      return Response.json(await think(env, await request.text()), { headers });
    }
    throw new RelayError(404, 'requete', 'Adresse inconnue.');
  } catch (e) {
    const err = toRelayError(e);
    return Response.json({ error: { code: err.code, message: err.message } }, { status: err.status, headers });
  }
}

export default { fetch: (request: Request, env: Env) => handle(request, env) };
