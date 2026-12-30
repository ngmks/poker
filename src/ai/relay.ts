import type { DecisionReply, Dilemma, ErrorCode, Quota, Spot, VerdictReply } from '../../relay/src/roster';

export interface Connection {
  url: string;
  code: string;
}

export class RelayFailure extends Error {
  constructor(readonly code: ErrorCode, message: string) {
    super(message);
  }
}

const STORAGE_KEY = 'poker-ia.connexion';

export function loadConnection(): Connection | null {
  try {
    const c = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return c && typeof c.url === 'string' && typeof c.code === 'string' ? { url: c.url, code: c.code } : null;
  } catch {
    return null;
  }
}
export const saveConnection = (c: Connection) => localStorage.setItem(STORAGE_KEY, JSON.stringify(c));
export const clearConnection = () => localStorage.removeItem(STORAGE_KEY);

/** Garde l'origine seule ; https obligatoire, sauf en local. */
export function normalizeUrl(text: string): string {
  const t = text.trim();
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    throw new Error("Cette adresse n'est pas valide.");
  }
  if (u.protocol !== 'https:' && u.hostname !== 'localhost') throw new Error("L'adresse doit commencer par https://");
  return u.origin;
}

/** Code d'accès de 192 bits. */
export function generateCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_');
}

async function send<T>(c: Connection, path: string, init: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(c.url + path, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${c.code}` },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch (e) {
    if (init.signal?.aborted) throw e;
    throw new RelayFailure('reseau', "Le relais est injoignable. Vérifie la connexion internet et l'adresse du relais.");
  }
  const body: any = await res.json().catch(() => null);
  if (!res.ok || !body) {
    throw new RelayFailure(body?.error?.code ?? 'reseau', body?.error?.message ?? `Réponse inattendue du relais (${res.status}).`);
  }
  return body as T;
}

export const checkConnection = (c: Connection) => send<{ quota: Quota }>(c, '/etat', {});

const post = <T>(c: Connection, path: string, body: unknown, signal: AbortSignal) =>
  send<T>(c, path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });

export const requestDecision = (c: Connection, spot: Spot, signal: AbortSignal) => post<DecisionReply>(c, '/decision', spot, signal);
export const requestVerdict = (c: Connection, dilemma: Dilemma, signal: AbortSignal) => post<VerdictReply>(c, '/reflexion', dilemma, signal);
