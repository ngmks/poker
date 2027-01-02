import { pace, settings } from '../settings';

/** Rattrapage : une main déjà commencée se rejoue d'un trait, sans animation ni pause. */
let rush = false;
export const setRush = (on: boolean) => { rush = on; };

export const wait = (ms: number) => (rush ? Promise.resolve() : new Promise<void>((r) => setTimeout(r, ms * pace())));

const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
export const calm = () => rush || !settings.motion || !!reduced?.matches;

const middle = (el: Element) => {
  const r = el.getBoundingClientRect();
  return [r.left + r.width / 2, r.top + r.height / 2];
};

interface Flight { ms?: number; delay?: number; spin?: number; scale?: number; fade?: boolean }

/** Fait arriver `el` à sa place depuis `from`. N'utilise que des propriétés composées, fluides sur téléphone. */
export function flyIn(el: HTMLElement, from: Element, { ms = 380, delay = 0, spin = 0, scale = 1 }: Flight = {}): void {
  if (calm()) return;
  const [x, y] = middle(el);
  const [fx, fy] = middle(from);
  el.animate([
    { translate: `${fx - x}px ${fy - y}px`, rotate: `${spin}deg`, scale, opacity: 0 },
    { opacity: 1, offset: 0.15 },
    { translate: '0px 0px', rotate: '0deg', scale: 1, opacity: 1 },
  ], { duration: ms * pace(), delay: delay * pace(), easing: 'cubic-bezier(.2,.75,.25,1)', fill: 'backwards' });
}

/** Envoie `el` vers `to` ; l'appelant le retire ensuite. */
export function flyOut(el: HTMLElement, to: Element, { ms = 420, delay = 0, spin = 0, scale = 1, fade = false }: Flight = {}): void {
  if (calm()) return;
  const [x, y] = middle(el);
  const [tx, ty] = middle(to);
  el.animate([
    { translate: '0px 0px', rotate: '0deg', scale: 1, opacity: 1 },
    { opacity: 1, offset: 0.6 },
    { translate: `${tx - x}px ${ty - y}px`, rotate: `${spin}deg`, scale, opacity: fade ? 0 : 1 },
  ], { duration: ms * pace(), delay: delay * pace(), easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'forwards' });
}

const running = new WeakMap<HTMLElement, number>();
const shown = new WeakMap<HTMLElement, number>();

/** Fait défiler un nombre jusqu'à sa nouvelle valeur. */
export function count(el: HTMLElement, to: number, format: (n: number) => string): void {
  const from = shown.get(el) ?? to;
  shown.set(el, to);
  cancelAnimationFrame(running.get(el) ?? 0);
  if (from === to || calm()) {
    el.textContent = format(to);
    return;
  }
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / 420));
    el.textContent = format(Math.round(from + (to - from) * (1 - (1 - t) ** 3)));
    if (t < 1) running.set(el, requestAnimationFrame(step));
  };
  running.set(el, requestAnimationFrame(step));
}
