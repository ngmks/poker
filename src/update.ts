import { h } from './ui/dom';

/** Remplacés à la compilation (vite.config.ts) : numéro de version et date du dernier commit. */
declare const __APP_VERSION__: number;
declare const __APP_DATE__: string;

export const versionLabel = `Version ${__APP_VERSION__}, ${__APP_DATE__}`;

const CHECK_EVERY = 30 * 60_000;
const MIN_GAP = 60_000;
const INSTALL_TIMEOUT = 15_000;

let lastCheck = 0;
let available = 0;
let dismissed = 0;
let playing = false;
let banner: HTMLElement | null = null;

/** Pendant une main, le bandeau attend : recharger annulerait la main. */
export function setPlaying(value: boolean): void {
  playing = value;
  show();
}

function show(): void {
  const wanted = available > __APP_VERSION__ && available !== dismissed && !playing;
  if (!wanted) {
    banner?.remove();
    banner = null;
    return;
  }
  if (banner) return;
  const go = h('button', { class: 'btn small', onclick: () => {
    go.disabled = true;
    go.textContent = 'Mise à jour…';
    void install();
  } }, 'Mettre à jour');
  banner = h('div', { class: 'update', role: 'status' },
    h('span', {}, 'Nouvelle version disponible'), go,
    h('button', { class: 'icon', 'aria-label': 'Plus tard', onclick: () => { dismissed = available; show(); } }, '×'));
  document.body.append(banner);
}

async function check(force = false): Promise<void> {
  if (!navigator.onLine || (!force && Date.now() - lastCheck < MIN_GAP)) return;
  lastCheck = Date.now();
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const version = Number((await res.json()).version);
    if (version > available) available = version;
    show();
  } catch { /* hors ligne : prochain essai plus tard */ }
}

/** Attend que la nouvelle version soit installée (15 s au plus), puis recharge. */
async function install(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.update();
      const worker = reg.installing ?? reg.waiting ?? (reg.active?.state === 'activated' ? null : reg.active);
      if (worker) {
        await Promise.race([
          new Promise<void>((resolve) => {
            const done = () => { if (worker.state === 'activated' || worker.state === 'redundant') resolve(); };
            worker.addEventListener('statechange', done);
            done();
          }),
          new Promise((resolve) => setTimeout(resolve, INSTALL_TIMEOUT)),
        ]);
      }
    }
  } catch { /* on recharge quand même : la page est demandée au réseau d'abord */ }
  location.reload();
}

/** Vérifie au démarrage, à chaque retour dans l'app et toutes les 30 minutes. */
export function watchUpdates(): void {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  const ifVisible = () => { if (document.visibilityState === 'visible') void check(); };
  document.addEventListener('visibilitychange', ifVisible);
  setInterval(ifVisible, CHECK_EVERY);
  setTimeout(() => void check(true), 3000);
}
