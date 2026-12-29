import { checkConnection, clearConnection, generateCode, loadConnection, normalizeUrl, saveConnection } from '../ai/relay';
import { h } from './dom';

const DEPLOY_URL = 'https://deploy.workers.cloudflare.com/?url=https://github.com/ngmks/poker/tree/main/relay';
const KEYS_URL = 'https://platform.claude.com/keys/api-keys';
const LIMITS_URL = 'https://platform.claude.com/spending/spend-limits';

const link = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);

export function connectScreen(root: HTMLElement, back: () => void): void {
  const current = loadConnection();
  const status = h('p', { class: 'status', role: 'status' });
  const url = h('input', {
    type: 'text', inputmode: 'url', placeholder: 'poker-relais.exemple.workers.dev', value: current?.url ?? '',
    autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', required: true,
  });
  const code = h('input', {
    type: 'password', value: current?.code ?? '', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', required: true,
  });
  const submit = h('button', { class: 'btn primary', type: 'submit' }, 'Vérifier et connecter');

  const onsubmit = async (e: Event) => {
    e.preventDefault();
    submit.disabled = true;
    status.className = 'status';
    status.textContent = 'Vérification…';
    try {
      const connection = { url: normalizeUrl(url.value), code: code.value.trim() };
      await checkConnection(connection);
      saveConnection(connection);
      back();
    } catch (err) {
      status.className = 'status error';
      status.textContent = (err as Error).message;
    } finally {
      submit.disabled = false;
    }
  };

  const generate = async () => {
    code.value = generateCode();
    code.type = 'text';
    status.className = 'status';
    try {
      await navigator.clipboard.writeText(code.value);
      status.textContent = 'Code copié. Colle-le dans ACCESS_CODE sur Cloudflare.';
    } catch {
      status.textContent = 'Copie ce code dans ACCESS_CODE sur Cloudflare.';
    }
  };

  root.replaceChildren(h('main', { class: 'setup' },
    h('button', { class: 'link', onclick: back }, '‹ Retour'),
    h('h1', {}, 'Connecter Claude'),
    h('p', { class: 'lede' }, 'Ta clé API reste dans un petit relais sur ton compte Cloudflare. Cette app ne la voit jamais : elle ne connaît que l’adresse du relais et un code d’accès, qui ne sert qu’à jouer au poker.'),
    h('ol', { class: 'steps' },
      h('li', {}, h('strong', {}, 'Crée une clé API'), h('p', {}, 'Dans la ', link(KEYS_URL, 'Claude Console'), ', limite-la à un workspace réservé au poker, puis fixe un ', link(LIMITS_URL, 'plafond de dépense mensuel'), ' à ce workspace.')),
      h('li', {}, h('strong', {}, 'Génère un code d’accès'), h('p', {}, h('button', { class: 'btn small', type: 'button', onclick: generate }, 'Générer et copier'))),
      h('li', {}, h('strong', {}, 'Installe le relais'), h('p', {}, link(DEPLOY_URL, 'Ouvre Cloudflare'), ' et colle la clé dans ANTHROPIC_API_KEY et le code dans ACCESS_CODE. Ne colle jamais la clé ici.'))),
    h('form', { onsubmit },
      h('label', { class: 'field' }, 'Adresse du relais', url),
      h('label', { class: 'field' }, 'Code d’accès', code),
      status, submit),
    current && h('button', { class: 'link', onclick: () => { clearConnection(); back(); } }, 'Oublier cette connexion')));
}
