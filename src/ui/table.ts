import { LEVELS, STYLES } from '../../relay/src/roster';
import { RelayFailure } from '../ai/relay';
import { cardLabel, cardName, rankLabel, suitOf, suitSymbol, type Card } from '../engine/cards';
import { handName } from '../engine/evaluate';
import type { Action, HandEvent } from '../engine/hand';
import { HUMAN, type Session, type TableView } from '../session';
import { setPlaying } from '../update';
import { dialog, formatChips, h } from './dom';

interface SeatView {
  stack: number;
  /** Jetons posés devant le joueur, pas encore réunis au pot. */
  bet: number;
  folded: boolean;
  last: string;
  shown: Card[] | null;
  winner: boolean;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const STREETS: Record<string, string> = { preflop: 'Avant le flop', flop: 'Flop', turn: 'Turn', river: 'River' };

function cardEl(c: Card | null, small = false): HTMLElement {
  const size = small ? ' small' : '';
  if (c === null) return h('span', { class: `card back${size}`, role: 'img', 'aria-label': 'carte cachée' });
  const red = suitOf(c) === 1 || suitOf(c) === 2;
  return h('span', { class: `card${red ? ' red' : ''}${size}`, role: 'img', 'aria-label': cardName(c) },
    h('span', { class: 'rank' }, rankLabel(c)), h('span', { class: 'suit' }, suitSymbol(c)));
}

/** Ce qui est posé devant un joueur : sa mise du tour et sa dernière action. */
const frontOf = (s: SeatView | undefined, thinking = false) => h('p', { class: 'front' },
  !!s?.bet && h('span', { class: 'bet' }, formatChips(s.bet)),
  h('span', { class: 'last' }, thinking ? 'réfléchit…' : s?.last ?? ''));

export function tableScreen(root: HTMLElement, session: Session, quit: () => void): void {
  const { game } = session;
  const names = Object.fromEntries(game.players.map((p) => [p.id, p.name]));
  const seats: Record<string, SeatView> = {};
  let board: Card[] = [];
  let pot = 0;
  let thinkingId: string | null = null;
  let speech: { id: string; text: string } | null = null;
  let closed = false;

  const top = h('header', { class: 'topbar' });
  const rivals = h('section', { class: 'rivals', 'aria-label': 'Adversaires' });
  const speechEl = h('p', { class: 'speech', 'aria-live': 'polite' });
  const center = h('section', { class: 'board', 'aria-label': 'Tableau' });
  const me = h('section', { class: 'me', 'aria-label': 'Ta main' });
  const controls = h('section', { class: 'controls', 'aria-label': 'Tes actions' });
  root.replaceChildren(h('main', { class: 'table' }, top, rivals, speechEl, center, me, controls));

  const leave = () => {
    closed = true;
    setPlaying(false);
    session.stop();
    quit();
  };
  const askLeave = async () => {
    const answer = await dialog('Quitter la table ?', [h('p', {}, 'La main en cours sera annulée. Tu pourras reprendre la partie au début de cette main.')],
      [{ label: 'Rester', value: 'no' }, { label: 'Quitter', value: 'yes', primary: true }]);
    if (answer === 'yes') leave();
  };

  const draw = () => {
    if (closed) return;
    const hand = session.hand!;
    const buttonId = hand.seats[hand.button].id;
    top.replaceChildren(
      h('button', { class: 'icon', 'aria-label': 'Quitter la table', onclick: askLeave }, '‹'),
      h('span', {}, `Main ${game.handNo}`),
      h('span', {}, `Blinds ${hand.smallBlind}/${hand.bigBlind}`),
      h('span', { class: 'cost', title: 'Part du quota gratuit utilisée aujourd’hui' },
        game.demo ? 'Démo' : session.quota ? `Quota ${Math.ceil((100 * session.quota.used) / session.quota.limit)} %` : ''));

    rivals.replaceChildren(...game.players.flatMap((p, i) => {
      if (!p.spec) return [];
      const s = seats[p.id];
      const cls = ['rival', `seat-${i}`, !s ? 'out' : '', s?.folded ? 'folded' : '', s?.winner ? 'winner' : '', thinkingId === p.id ? 'thinking' : ''];
      return [h('article', { class: cls.filter(Boolean).join(' ') }, h('div', { class: 'tile' },
        h('div', { class: 'rival-top' },
          h('span', { class: 'avatar', 'aria-hidden': 'true' }, p.name.charAt(0).toUpperCase()),
          s && !s.folded && h('span', { class: 'hole' }, ...(s.shown ?? [null, null]).map((c) => cardEl(c, true)))),
        h('strong', {}, p.name, p.id === buttonId && h('span', { class: 'dealer', title: 'Bouton' }, 'D')),
        h('span', { class: 'traits' }, `${LEVELS[p.spec.level].label}, ${STYLES[p.spec.style].label.toLowerCase()}`),
        h('span', { class: 'stack' }, s ? formatChips(s.stack) : 'Éliminé')),
        frontOf(s, thinkingId === p.id))];
    }));

    const onTable = Object.values(seats).reduce((sum, s) => sum + s.bet, 0);
    speechEl.replaceChildren(...(speech ? [h('b', {}, names[speech.id]), ` « ${speech.text} »`] : []));
    center.replaceChildren(
      h('div', { class: 'cards' }, ...Array.from({ length: 5 }, (_, i) => (board[i] === undefined ? h('span', { class: 'slot' }) : cardEl(board[i])))),
      h('p', { class: 'pot' }, 'Pot ', h('strong', {}, formatChips(pot)),
        h('span', { class: 'total' }, onTable ? `${formatChips(pot + onTable)} avec les mises` : '')));

    const mine = seats[HUMAN];
    const hole = hand.seats.find((s) => s.id === HUMAN)?.cards ?? [];
    me.className = `me${mine.folded ? ' folded' : ''}${mine.winner ? ' winner' : ''}`;
    me.replaceChildren(
      frontOf(mine),
      h('div', { class: 'cards' }, ...hole.map((c) => cardEl(c))),
      h('div', { class: 'me-info' },
        h('strong', {}, names[HUMAN], buttonId === HUMAN && h('span', { class: 'dealer', title: 'Bouton' }, 'D')),
        h('span', { class: 'stack' }, formatChips(mine.stack)),
        board.length > 0 && !mine.folded && h('span', { class: 'made' }, handName([...hole, ...board]))));
  };

  /** Fin du tour d'enchères : les mises rejoignent le pot. */
  const collect = () => {
    for (const s of Object.values(seats)) {
      pot += s.bet;
      s.bet = 0;
    }
  };

  const apply = (e: HandEvent) => {
    if (e.type === 'show' || e.type === 'win') collect();
    if (e.type === 'street') {
      collect();
      board = e.board;
      for (const s of Object.values(seats)) {
        if (!s.folded && s.stack > 0) s.last = '';
      }
      return;
    }
    const s = seats[e.id];
    switch (e.type) {
      case 'blind':
        s.stack -= e.amount;
        s.bet += e.amount;
        s.last = 'Blind';
        break;
      case 'action': {
        s.stack -= e.amount;
        s.bet = e.to;
        if (e.action === 'fold') s.folded = true;
        const word = { fold: 'Couché', check: 'Parole', call: 'Suit', raise: e.opening ? 'Mise' : 'Relance' }[e.action];
        s.last = e.allIn ? 'Tapis' : word;
        break;
      }
      case 'refund':
        s.stack += e.amount;
        // Selon le moment, la part non suivie est encore devant lui ou déjà au pot.
        if (s.bet >= e.amount) s.bet -= e.amount;
        else pot -= e.amount;
        break;
      case 'show':
        s.shown = e.cards;
        if (e.id !== HUMAN) s.last = e.hand;
        break;
      case 'win':
        s.stack += e.amount;
        s.winner = true;
        s.last = `Gagne ${formatChips(e.amount)}`;
        break;
    }
  };

  const view: TableView = {
    async update(event) {
      if (closed) return;
      if (!event) {
        for (const id of Object.keys(seats)) delete seats[id];
        for (const p of session.alive) seats[p.id] = { stack: p.stack, bet: 0, folded: false, last: '', shown: null, winner: false };
        board = [];
        pot = 0;
        speech = null;
        controls.replaceChildren();
        draw();
        return;
      }
      // Laisse voir la dernière action avant de ramasser les mises.
      const ends = event.type === 'street' || event.type === 'show' || event.type === 'win';
      if (ends && Object.values(seats).some((s) => s.bet > 0)) await wait(900);
      apply(event);
      draw();
      if (event.type === 'street') await wait(700);
      else if (event.type === 'action') await wait(350);
    },
    askHuman: () => new Promise<Action>((resolve) => {
      if (closed) return;
      const pick = (a: Action) => {
        controls.replaceChildren();
        resolve(a);
      };
      showActions(pick);
    }),
    thinking(id) {
      thinkingId = id;
      draw();
    },
    say(id, text) {
      speech = { id, text };
      draw();
    },
    async onFailure(name, error) {
      if (closed) return 'autopilot';
      const known = error instanceof RelayFailure;
      return (await dialog(`${name} ne répond pas`,
        [h('p', {}, known ? error.message : 'Une erreur inattendue est survenue.'),
          h('p', {}, known && error.code === 'quota'
            ? 'Le pilote automatique, sans IA, peut jouer pour tous tes adversaires jusqu’à ce que tu quittes la table.'
            : 'Tu peux réessayer, ou laisser le pilote automatique, sans IA, jouer ce coup à sa place.')],
        [{ label: 'Pilote automatique', value: 'autopilot' }, { label: 'Réessayer', value: 'retry', primary: true }])) as 'retry' | 'autopilot';
    },
  };

  function showActions(pick: (a: Action) => void): void {
    const hand = session.hand!;
    const legal = hand.legal();
    const seat = hand.seats[hand.toAct!];
    const raise = legal.raise;
    const main = h('div', { class: 'actions' },
      legal.canCheck
        ? h('button', { class: 'btn', onclick: () => pick({ type: 'check' }) }, 'Parole')
        : h('button', { class: 'btn', onclick: () => pick({ type: 'fold' }) }, 'Se coucher'),
      !legal.canCheck && h('button', { class: 'btn', onclick: () => pick({ type: 'call' }) },
        legal.callAmount === seat.stack ? `Tapis ${formatChips(legal.callAmount)}` : `Suivre ${formatChips(legal.callAmount)}`),
      raise && h('button', {
        class: 'btn primary',
        onclick: () => (raise.min === raise.max ? pick({ type: 'raise', to: raise.max }) : showRaise()),
      }, raise.min === raise.max ? `Tapis ${formatChips(raise.max)}` : hand.currentBet ? 'Relancer' : 'Miser'));
    controls.replaceChildren(main);

    const showRaise = () => {
      if (!raise) return;
      const step = Math.max(1, hand.smallBlind);
      let to = raise.min;
      const confirm = h('button', { class: 'btn primary', onclick: () => pick({ type: 'raise', to }) });
      const range = h('input', { type: 'range', min: 0, max: Math.ceil((raise.max - raise.min) / step), step: 1, value: 0, 'aria-label': 'Montant' });
      const set = (v: number) => {
        to = Math.min(raise.max, Math.max(raise.min, Math.round(v)));
        range.value = String(to === raise.max ? range.max : Math.round((to - raise.min) / step));
        const verb = to === raise.max ? 'Tapis' : hand.currentBet ? 'Relancer à' : 'Miser';
        confirm.textContent = `${verb} ${formatChips(to)}`;
        range.setAttribute('aria-valuetext', formatChips(to));
      };
      range.addEventListener('input', () => set(raise.min + Number(range.value) * step));
      // Une relance « au pot » compte d'abord le montant à suivre.
      const potTo = (f: number) => hand.currentBet + f * (hand.pot + legal.callAmount);
      const preset = (label: string, v: number) => h('button', { class: 'btn small', onclick: () => set(v) }, label);
      set(raise.min);
      controls.replaceChildren(
        h('div', { class: 'presets' }, preset('Min', raise.min), preset('½ pot', potTo(0.5)), preset('Pot', potTo(1)), preset('Tapis', raise.max)),
        range,
        h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => controls.replaceChildren(main) }, 'Annuler'), confirm));
    };
  }

  const afterHand = () => new Promise<void>((next) => {
    const reasons = session.reasons;
    const result = session.result;
    const headline = result === 'won' ? 'Tu as gagné la partie.' : result === 'lost' ? 'Tu n’as plus de jetons.' : null;
    controls.replaceChildren(
      ...(headline ? [h('p', { class: 'headline', role: 'status' }, headline)] : []),
      h('div', { class: 'actions' },
        reasons.length > 0 && h('button', { class: 'btn', onclick: () => void showReasons() }, 'Ce qu’ils pensaient'),
        h('button', { class: 'btn primary', onclick: () => { controls.replaceChildren(); next(); } }, result ? 'Nouvelle partie' : 'Main suivante')));
    const showReasons = () => dialog('Ce qu’ils pensaient',
      [h('ul', { class: 'reasons' }, ...reasons.map((r) => {
        const cards = session.hand!.seats.find((s) => s.id === r.id)!.cards;
        return h('li', {}, h('b', {}, r.name), h('span', {}, ` ${cards.map(cardLabel).join(' ')}, ${STREETS[r.street].toLowerCase()}`), h('p', {}, r.text));
      }))],
      [{ label: 'Fermer', value: 'ok', primary: true }]);
  });

  void (async () => {
    while (!closed) {
      setPlaying(true);
      await session.playHand(view);
      if (closed) return;
      setPlaying(false);
      await afterHand();
      if (session.result) return leave();
    }
  })();
}
