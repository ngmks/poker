import type { Table } from '../session';
import { looksFor } from './avatars';
import { bracket, drawPaths, ordinal } from './bracket';
import { dialog, formatChips, h } from './dom';
import { calm, wait } from './motion';

export { ordinal };

/** Le classement, en tableau ou en liste. `follow` : l'étape en cours reste à l'écran tant que tu ne fais pas défiler. */
function board(session: Table, me: string) {
  const field = session.field!;
  const looks = looksFor(field.map((p) => p.name));
  const faces = Object.fromEntries(field.map((p, i) => [p.id, looks[i]]));
  let list = false;
  let follow = true;
  const pane = h('div', { class: 'pane' });
  const stop = () => { follow = false; };
  for (const e of ['pointerdown', 'wheel', 'touchstart']) pane.addEventListener(e, stop, { passive: true });
  const tabs = ['Tableau', 'Liste'].map((name, i) => h('button', {
    onclick: () => { list = i === 1; follow = true; pane.scrollTo(0, 0); show(); },
  }, name));

  let step = '';
  const show = () => {
    const now = session.standing!;
    tabs.forEach((t, i) => t.setAttribute('aria-pressed', String(list === (i === 1))));
    const { scrollLeft, scrollTop } = pane;
    if (list) {
      pane.replaceChildren(h('ol', { class: 'standings', role: 'list' }, ...now.ranks.map((r) => h('li', { class: `${r.id === me ? 'me' : ''}${r.stack ? '' : ' gone'}` },
        h('span', {}, ordinal(r.place)), h('span', {}, r.id === me ? 'Toi' : r.name), h('span', {}, r.stack ? formatChips(r.stack) : 'Éliminé')))));
    } else {
      const el = bracket(now, me, faces);
      pane.replaceChildren(el);
      drawPaths(el);
    }
    pane.scrollLeft = scrollLeft;
    pane.scrollTop = scrollTop;
    const next = `${list} ${now.stages.length} ${now.left === 1}`;
    if (follow && next !== step && !list) {
      const live = pane.querySelector<HTMLElement>('.live')!;
      pane.scrollTo({ left: live.offsetLeft + live.offsetWidth / 2 - pane.clientWidth / 2, behavior: step && !calm() ? 'smooth' : 'instant' });
    }
    step = next;
  };
  return { body: [h('div', { class: 'tabs' }, ...tabs), pane], show, open: () => { pane.closest('dialog')!.classList.add('cup'); show(); } };
}

export async function standingsDialog(session: Table, me: string): Promise<void> {
  const view = board(session, me);
  const answer = dialog('Classement', view.body, [{ label: 'Fermer', value: 'ok', primary: true }]);
  view.open();
  await answer;
}

/** Temps laissé à chaque main pour voir le classement bouger. */
const PACE = 70;

/** Fin de ton tournoi : s'il reste des joueurs, ils continuent sous tes yeux jusqu'au vainqueur. */
export async function finalDialog(session: Table, me: string): Promise<void> {
  const { ranks } = session.standing!;
  const { place } = ranks.find((r) => r.id === me)!;
  const state = h('p', { class: 'standings-state' });
  const view = board(session, me);
  const tell = () => {
    const now = session.standing!;
    state.textContent = now.left > 1 ? `Le tournoi continue : ${now.left} joueurs` : place === 1 ? 'Tu as tous les jetons.' : `${now.ranks[0].name} gagne le tournoi.`;
  };
  tell();
  let open = true;
  const answer = dialog(place === 1 ? 'Tournoi gagné !' : `Tu finis ${ordinal(place)} sur ${ranks.length}`,
    [state, ...view.body], [{ label: 'Retour à l’accueil', value: 'ok', primary: true }]).then(() => { open = false; });
  view.open();
  if (place > 1) {
    for (let more = true; open && more;) {
      await wait(PACE);
      if (!open) break;
      more = session.playOn!();
      tell();
      view.show();
    }
  }
  await answer;
}
