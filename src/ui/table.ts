import { RelayFailure } from '../ai/relay';
import { cardLabel, type Card } from '../engine/cards';
import { bestFive, describe, evaluate } from '../engine/evaluate';
import type { Action, HandEvent } from '../engine/hand';
import type { Standing, Table, TableView } from '../session';
import { onSettings, pace, settings } from '../settings';
import { setPlaying } from '../update';
import { looksFor, portrait } from './avatars';
import { stayAwake } from './awake';
import { dialog, formatChips, h } from './dom';
import { calm, count, flyIn, flyOut, wait } from './motion';
import { helpDialog } from './help';
import { marksButton } from './marks';
import { cardEl, chipsEl, miniEl, reveal } from './pieces';
import { insightDialog } from './insight';
import { settingsButton } from './settings';
import { finalDialog, ordinal, standingsDialog } from './standings';
import { raiseSizes, wheel } from './wheel';

/** Places autour de la table, dans le sens du jeu, selon le nombre d'adversaires (voir style.css). */
const PLACES: Record<number, string[]> = {
  1: ['top'],
  2: ['left-up', 'right-up'],
  3: ['left-up', 'top', 'right-up'],
  4: ['left-low', 'left-up', 'right-up', 'right-low'],
  5: ['left-low', 'left-up', 'top', 'right-up', 'right-low'],
};

interface Seat {
  stack: number;
  /** Jetons posés devant le joueur, pas encore réunis au pot. */
  bet: number;
  /** Jetons gagnés dans cette main. */
  gain: number;
  folded: boolean;
  last: string;
  cards: HTMLElement[];
}

interface Spot {
  place: string;
  seat: HTMLElement;
  hole: HTMLElement;
  stack: HTMLElement;
  front: HTMLElement;
  chips: HTMLElement;
  amount: HTMLElement;
  last: HTMLElement;
}

/** Après ce délai, l'organisateur peut passer le tour d'un invité. */
const SKIP_AFTER = 30_000;

export interface TableScreen {
  /** Retire l'écran sans prévenir personne. */
  close(): void;
  /** Bandeau au-dessus de la table, pour l'état de la connexion. */
  notice(text: string): void;
  /** Marque les invités dont la connexion est coupée. */
  away(ids: string[]): void;
}

export function tableScreen(root: HTMLElement, session: Table, quit: () => void): TableScreen {
  const HUMAN = session.me;
  // Dans l'ordre du jeu, à partir de soi : chacun se voit en bas de la table.
  const first = session.players.findIndex((p) => p.id === HUMAN);
  const players = [...session.players.slice(first), ...session.players.slice(0, first)];
  const lineup = session.players.map((p) => p.id).join();
  const names = Object.fromEntries(players.map((p) => [p.id, p.name]));
  const seats: Record<string, Seat> = {};
  const spots: Record<string, Spot> = {};
  let board: Card[] = [];
  let boardEls: HTMLElement[] = [];
  let pot = 0;
  let wins: { id: string; amount: number; hand: string | null }[] = [];
  let shown: string[] = [];
  let log: string[] = [];
  let closed = false;

  const rivals = players.slice(1);
  // Entre amis, tout le monde voit les mêmes visages : ils sont choisis dans l'ordre commun de la table.
  const faces = session.field ?? (session.solo ? rivals : session.players);
  const chosen = looksFor(faces.map((p) => p.name));
  const looks = rivals.map((p) => chosen[faces.findIndex((f) => f.id === p.id)]);

  // Décor et pièces fixes : créés une fois, puis seulement déplacés ou mis à jour, pour que tout puisse s'animer.
  const handNo = h('span', { class: 'hand-no' });
  const blinds = h('strong', {});
  const quota = h('span', { class: 'quota', title: session.solo ? 'Part du quota gratuit utilisée aujourd’hui' : 'Code de la table' });
  const light = h('div', { class: 'light', 'aria-hidden': 'true' });
  const deck = h('span', { class: 'deck', 'aria-hidden': 'true' });
  const slots = h('div', { class: 'cards' });
  const potChips = h('span', { class: 'pot-chips' });
  const potAmount = h('strong', {});
  const potEl = h('p', { class: 'pot' }, potChips, h('span', {}, 'Pot'), potAmount);
  const dealer = h('span', { class: 'dealer', role: 'img' }, 'D');
  const made = h('span', { class: 'made' });
  const felt = h('div', { class: 'felt' }, light, h('span', { class: 'print', 'aria-hidden': 'true' }, 'Texas Hold’em'));
  const stage = h('div', { class: 'stage' }, h('div', { class: 'rail' }, felt), deck,
    h('section', { class: 'board', 'aria-label': 'Tableau' }, slots), potEl);

  for (const p of players) {
    const rival = rivals.indexOf(p);
    const place = rival < 0 ? 'me' : PLACES[rivals.length][rival];
    const hole = h('span', { class: 'hole' });
    const stack = h('span', { class: 'stack' });
    const chips = h('span', { class: 'bet-chips' });
    const amount = h('strong', {});
    const last = h('span', { class: 'last' });
    const front = h('p', { class: `front at-${place}` }, chips, amount, last);
    const seat = h('article', { class: `seat at-${place}`, 'aria-label': p.name },
      rival >= 0 && h('span', { class: 'avatar' }, portrait(looks[rival])),
      hole,
      h('div', { class: 'plate' }, h('strong', { class: 'name' }, p.name), stack, rival < 0 && made),
      rival >= 0 && marksButton(p.name));
    stage.append(front, seat);
    spots[p.id] = { place, seat, hole, stack, front, chips, amount, last };
  }
  let refreshInsight: (() => void) | null = null;
  const openInsight = async (id: string) => {
    const { body, refresh } = insightDialog(() => session.insight!(id));
    refreshInsight = refresh;
    await dialog(`Dans la tête de ${names[id]}`, [body], [{ label: 'Fermer', value: 'ok', primary: true }]);
    refreshInsight = null;
  };
  if (session.insight && session.solo) {
    for (const { id, name } of rivals) {
      spots[id].seat.append(h('button', { type: 'button', class: 'why-btn', 'aria-label': `Voir les décisions de ${name}`, onclick: () => void openInsight(id) }, h('span', {}, 'Décisions')));
    }
  }
  stage.append(dealer);

  const controls = h('section', { class: 'controls', 'aria-label': 'Tes actions' });
  const status = h('p', { class: 'status-line', role: 'status' });
  const say = (text: string) => { status.textContent = text; };
  /** Pendant que les autres jouent, le bas de l'écran raconte la main. */
  const feed = h('ul', { class: 'feed' });
  const tell = (text: string) => {
    log.push(text);
    feed.replaceChildren(...log.slice(-4).map((l) => h('li', {}, l)));
  };
  const idle = () => {
    feed.replaceChildren(...log.slice(-4).map((l) => h('li', {}, l)));
    controls.replaceChildren(feed, status);
  };
  const cardsOf = (id: string) => [...session.hand!.seats.find((s) => s.id === id)!.cards, ...board];

  // La table ne défile jamais : seules la roulette et les fenêtres de dialogue suivent le doigt.
  const freeze = (e: TouchEvent) => {
    if (e.cancelable && !(e.target as Element).closest?.('.wheel, dialog')) e.preventDefault();
  };
  document.documentElement.classList.add('frozen');
  document.addEventListener('touchmove', freeze, { passive: false });

  // Entre amis, l'écran reste toujours allumé (friends.ts).
  let sleep: (() => void) | null = null;
  const syncAwake = () => {
    if (session.solo && settings.awake && !closed) sleep ??= stayAwake();
    else sleep = (sleep?.(), null);
  };
  syncAwake();
  const unwatch = onSettings(syncAwake);

  let skipTimer: ReturnType<typeof setTimeout> | undefined;
  /** `keep` : la partie continue sur un nouvel écran. */
  const close = (keep = false) => {
    if (closed) return;
    closed = true;
    clearTimeout(skipTimer);
    unwatch();
    syncAwake();
    document.documentElement.classList.remove('frozen');
    document.removeEventListener('touchmove', freeze);
    setPlaying(false);
    if (!keep) session.stop();
  };
  const leave = () => {
    close();
    quit();
  };
  const askLeave = async () => {
    const answer = await dialog('Quitter la table ?', [h('p', {}, session.leaveText)],
      [{ label: 'Rester', value: 'no' }, { label: 'Quitter', value: 'yes', primary: true }]);
    if (answer === 'yes' && !closed) leave();
  };

  const standing = h('button', { class: 'standing', onclick: () => void standingsDialog(session, HUMAN) });
  /** Une fois éliminé, ta place se compte sur tous les inscrits. */
  const total = (now: Standing) => (now.ranks.find((r) => r.id === HUMAN)!.stack ? now.left : now.ranks.length);
  const renderStanding = () => {
    const now = session.standing;
    if (!now) return;
    const { place } = now.ranks.find((r) => r.id === HUMAN)!;
    standing.replaceChildren(h('span', {}, now.table), h('strong', {}, `${ordinal(place)} sur ${total(now)}`), h('span', {}, `Moyenne ${formatChips(now.average)}`), h('span', { class: 'more', 'aria-hidden': 'true' }, '›'));
    standing.setAttribute('aria-label', `${now.table}, ${ordinal(place)} sur ${total(now)} joueurs, tapis moyen ${formatChips(now.average)}. Voir le classement`);
  };

  const banner = h('p', { class: 'notice', role: 'status' });

  idle();
  root.replaceChildren(h('main', { class: 'table' },
    h('header', { class: 'topbar' },
      h('button', { class: 'icon', 'aria-label': 'Quitter la table', onclick: askLeave }, '‹'),
      h('span', { class: 'blinds' }, 'Blinds ', blinds), handNo, quota,
      h('button', { class: 'icon help', 'aria-label': 'Ordre des combinaisons', onclick: () => void helpDialog() }, '?'),
      settingsButton(),
      !!session.standing && standing),
    stage, controls, banner));

  const who = (id: string, you: string, they: string) => (id === HUMAN ? `Tu ${you}` : `${names[id]} ${they}`);

  /** Une fois couché, le joueur n'a plus rien à décider : la fin de la main va plus vite. */
  const pause = (ms: number) => wait(seats[HUMAN]?.folded ? ms * 0.6 : ms);

  const render = (id: string) => {
    const s = seats[id];
    const v = spots[id];
    v.seat.classList.toggle('out', !s);
    v.seat.classList.toggle('folded', !!s?.folded);
    if (s) count(v.stack, s.stack, formatChips);
    else v.stack.textContent = 'Éliminé';
    v.front.classList.toggle('empty', !s?.bet && !s?.last);
    v.front.classList.toggle('gain', !!s?.gain);
    v.front.classList.toggle('has-bet', !!s?.bet);
    if (v.chips.dataset.amount !== String(s?.bet ?? 0)) {
      v.chips.dataset.amount = String(s?.bet ?? 0);
      v.chips.replaceChildren(...(s?.bet ? [chipsEl(s.bet)] : []));
    }
    v.amount.textContent = s?.gain ? `+ ${formatChips(s.gain)}` : s?.bet ? formatChips(s.bet) : '';
    v.last.textContent = s?.last ?? '';
  };

  const renderPot = () => {
    potEl.classList.toggle('empty', pot === 0);
    if (pot) count(potAmount, pot, formatChips);
    potChips.replaceChildren(...(pot ? [chipsEl(pot, 6)] : []));
  };

  const renderMade = () => {
    const me = seats[HUMAN];
    made.textContent = board.length && me && !me.folded ? describe(cardsOf(HUMAN)).text : '';
  };

  const lightOn = (id: string | null) => { light.className = `light${id ? ` on at-${spots[id].place}` : ''}`; };

  /** Lance des jetons d'un point à un autre, par-dessus la table. */
  const toss = (amount: number, from: Element, to: Element, ms = 420) => {
    if (calm() || !amount) return;
    const el = chipsEl(amount);
    el.classList.add('flying');
    stage.append(el);
    const a = from.getBoundingClientRect();
    const o = stage.getBoundingClientRect();
    el.style.left = `${a.left + a.width / 2 - o.left}px`;
    el.style.top = `${a.top + a.height / 2 - o.top}px`;
    flyOut(el, to, { ms });
    setTimeout(() => el.remove(), ms * pace());
  };

  /** Fin du tour d'enchères : les mises rejoignent le pot. */
  const collect = async () => {
    const betting = Object.keys(seats).filter((id) => seats[id].bet > 0);
    if (!betting.length) return;
    await pause(800); // laisse voir la dernière action
    if (closed) return;
    potEl.classList.remove('empty');
    for (const id of betting) {
      toss(seats[id].bet, spots[id].chips, potChips);
      pot += seats[id].bet;
      seats[id].bet = 0;
      render(id);
    }
    await wait(calm() ? 0 : 400);
    renderPot();
  };

  const deal = async () => {
    const order = session.hand!.seats;
    const first = (session.hand!.button + 1) % order.length;
    const gap = calm() ? 0 : 75;
    let k = 0;
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < order.length; i++) {
        const { id } = order[(first + i) % order.length];
        const el = cardEl();
        seats[id].cards.push(el);
        spots[id].hole.append(el);
        flyIn(el, deck, { delay: gap * k++, spin: -160, scale: 0.6 });
      }
    }
    await wait(calm() ? 0 : gap * k + 330);
    const mine = order.find((s) => s.id === HUMAN)?.cards ?? [];
    seats[HUMAN]?.cards.forEach((el, i) => reveal(el, mine[i]));
    await wait(calm() ? 0 : 380);
  };

  const muck = (id: string) => {
    // Tes cartes restent visibles, assombries ; celles des autres partent.
    if (id === HUMAN) return;
    const gone = seats[id].cards;
    seats[id].cards = [];
    gone.forEach((el, i) => flyOut(el, deck, { spin: 120, scale: 0.6, fade: true, delay: i * 50 }));
    setTimeout(() => gone.forEach((el) => el.remove()), calm() ? 0 : 480 * pace());
  };

  const highlight = (id: string, hand: string | null) => {
    // Le gagnant d'un pot annexe touche ses jetons, mais seule la meilleure main est mise en valeur.
    if (hand && shown.some((o) => evaluate(cardsOf(o)) > evaluate(cardsOf(id)))) return;
    spots[id].seat.classList.add('winner');
    if (!hand) return;
    const best = new Set(bestFive(cardsOf(id)).map(String));
    stage.classList.add('showdown');
    for (const el of [...boardEls, ...seats[id].cards]) if (best.has(el.dataset.card!)) el.classList.add('best');
  };

  const reset = () => {
    for (const id of Object.keys(seats)) delete seats[id];
    for (const p of session.players) if (p.stack > 0) seats[p.id] = { stack: p.stack, bet: 0, gain: 0, folded: false, last: '', cards: [] };
    board = [];
    boardEls = [];
    wins = [];
    shown = [];
    log = [];
    pot = 0;
    stage.classList.remove('showdown', 'ended');
    slots.replaceChildren(...Array.from({ length: 5 }, () => h('span', { class: 'slot' })));
    for (const p of players) {
      spots[p.id].hole.replaceChildren();
      spots[p.id].seat.classList.remove('winner', 'shown', 'thinking');
      render(p.id);
    }
    const hand = session.hand!;
    const button = hand.seats[hand.button].id;
    dealer.className = `dealer at-${spots[button].place}`;
    dealer.setAttribute('aria-label', `Bouton : ${names[button]}`);
    handNo.textContent = `Main ${session.handNo}`;
    blinds.textContent = `${hand.smallBlind}/${hand.bigBlind}`;
    renderQuota();
    renderStanding();
    renderPot();
    renderMade();
    lightOn(null);
    idle();
    say('');
  };

  const renderQuota = () => {
    quota.textContent = session.label;
  };

  const apply = async (e: HandEvent): Promise<void> => {
    if (e.type === 'street') {
      await collect();
      if (closed) return;
      const fresh = e.board.slice(board.length);
      const from = board.length;
      board = e.board;
      for (const id of Object.keys(seats)) {
        if (!seats[id].folded && seats[id].stack > 0) seats[id].last = '';
        render(id);
      }
      const els = fresh.map((_, i) => {
        const el = cardEl();
        slots.children[from + i].replaceChildren(el);
        flyIn(el, deck, { delay: i * 110, spin: -90, scale: 0.6 });
        return el;
      });
      boardEls.push(...els);
      await wait(calm() ? 0 : 330 + fresh.length * 110);
      for (const [i, el] of els.entries()) {
        reveal(el, fresh[i]);
        await wait(calm() ? 0 : 130);
      }
      tell(`${{ preflop: '', flop: 'Flop', turn: 'Tournant', river: 'Rivière' }[e.street]} : ${fresh.map(cardLabel).join(' ')}`);
      renderMade();
      await pause(700);
      return;
    }

    const s = seats[e.id];
    const v = spots[e.id];
    switch (e.type) {
      case 'blind':
        s.stack -= e.amount;
        s.bet += e.amount;
        s.last = 'Blind';
        tell(`${who(e.id, 'paies', 'paie')} la ${e.kind === 'big' ? 'grosse' : 'petite'} blind, ${formatChips(e.amount)}`);
        toss(e.amount, v.seat, v.front, 300);
        await wait(calm() ? 0 : 240);
        render(e.id);
        if (e.kind === 'big') await deal();
        return;
      case 'action': {
        s.stack -= e.amount;
        s.bet = e.to;
        if (e.action === 'fold') s.folded = true;
        const word = { fold: 'Couché', check: 'Parole', call: 'Suit', raise: e.opening ? 'Mise' : 'Relance' }[e.action];
        s.last = e.allIn ? 'Tapis' : word;
        tell({
          fold: `${who(e.id, 'te couches', 'se couche')}`,
          check: `${who(e.id, 'dis', 'dit')} parole`,
          call: `${who(e.id, 'suis', 'suit')}, ${formatChips(e.amount)}`,
          raise: e.opening ? `${who(e.id, 'mises', 'mise')} ${formatChips(e.to)}` : `${who(e.id, 'relances', 'relance')} à ${formatChips(e.to)}`,
        }[e.action] + (e.allIn ? ', tapis !' : ''));
        if (e.amount) {
          toss(e.amount, v.seat, v.front, 340);
          await wait(calm() ? 0 : 300);
        }
        if (e.action === 'fold') muck(e.id);
        render(e.id);
        renderMade();
        if (!calm()) {
          v.last.animate([{ scale: 0.7, opacity: 0 }, { scale: 1.12, opacity: 1, offset: 0.6 }, { scale: 1 }], { duration: 260, easing: 'ease-out' });
          if (e.allIn) stage.animate([{ translate: '0 0' }, { translate: '0 5px' }, { translate: '0 -3px' }, { translate: '0 0' }], { duration: 260 });
        }
        await pause(650);
        return;
      }
      case 'refund':
        s.stack += e.amount;
        // Selon le moment, la part non suivie est encore devant lui ou déjà au pot.
        toss(e.amount, s.bet >= e.amount ? v.front : potChips, v.seat);
        if (s.bet >= e.amount) s.bet -= e.amount;
        else pot -= e.amount;
        render(e.id);
        renderPot();
        return;
      case 'show':
        await collect();
        if (closed) return;
        lightOn(null);
        shown.push(e.id);
        s.last = e.hand;
        render(e.id);
        if (e.id !== HUMAN) {
          v.seat.classList.add('shown');
          s.cards.forEach((el, i) => reveal(el, e.cards[i]));
          tell(`${names[e.id]} montre ${describe(cardsOf(e.id)).text}`);
          await wait(1000);
        }
        return;
      case 'win':
        await collect();
        if (closed) return;
        lightOn(e.id);
        wins.push(e);
        highlight(e.id, e.hand);
        await pause(e.hand ? 900 : 200);
        toss(e.amount, potChips, v.seat, 600);
        pot = Math.max(0, pot - e.amount);
        renderPot();
        await wait(calm() ? 0 : 560);
        s.stack += e.amount;
        s.gain += e.amount;
        s.last = e.hand ?? 'Gagne';
        render(e.id);
        await wait(300);
        return;
    }
  };

  const view: TableView = {
    async update(event) {
      if (closed) return;
      if (event) {
        await apply(event);
        refreshInsight?.();
        return;
      }
      reset();
      await wait(calm() ? 0 : 350); // le bouton rejoint sa place
    },
    askHuman: (signal) => new Promise<Action | null>((resolve) => {
      if (closed) return;
      let done = false;
      const end = (a: Action | null) => {
        if (done) return;
        done = true;
        signal?.removeEventListener('abort', cancel);
        if (closed) return;
        idle();
        say('');
        lightOn(null);
        resolve(a);
      };
      const cancel = () => end(null);
      signal?.addEventListener('abort', cancel);
      lightOn(HUMAN);
      showActions(end);
    }),
    away(ids) {
      if (closed) return;
      for (const [id, v] of Object.entries(spots)) v.seat.classList.toggle('away', ids.includes(id));
    },
    thinking(id, skip) {
      if (closed) return;
      clearTimeout(skipTimer);
      if (skip) {
        skipTimer = setTimeout(() => controls.append(h('button', {
          class: 'link skip', onclick: (e: Event) => { (e.target as HTMLButtonElement).remove(); skip(); },
        }, `Passer le tour de ${names[id!]}`)), SKIP_AFTER);
      }
      controls.querySelector('.skip')?.remove();
      for (const [other, v] of Object.entries(spots)) v.seat.classList.toggle('thinking', other === id);
      renderQuota();
      if (id) lightOn(id);
      say(id ? `${names[id]} réfléchit…` : '');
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

  /** Trois zones séparées : se coucher et suivre à gauche, la roulette au centre, miser à droite. */
  function showActions(choose: (a: Action) => void): void {
    const hand = session.hand!;
    const legal = hand.legal();
    const { stack } = hand.seats[hand.toAct!];
    const { raise } = legal;
    // Un appui parti juste avant l'apparition des boutons ne doit rien décider.
    const since = performance.now();
    const pick = (a: Action) => { if (performance.now() - since > 300) choose(a); };
    const allIn = async (a: Action) => {
      if (!settings.confirmAllIn) return pick(a);
      const answer = await dialog('Jouer tout ton tapis ?', [h('p', {}, `Tu engages tes ${formatChips(stack)} jetons.`)],
        [{ label: 'Annuler', value: 'no' }, { label: 'Tapis', value: 'yes', primary: true }]);
      if (answer === 'yes') pick(a);
    };

    const pad = h('div', { class: raise ? 'pad' : 'pad duo' },
      legal.canCheck
        ? h('button', { class: 'btn call whole', onclick: () => pick({ type: 'check' }) }, 'Parole')
        : h('button', { class: 'btn call', onclick: () => void (legal.callAmount === stack ? allIn : pick)({ type: 'call' }) },
          h('span', {}, legal.callAmount === stack ? 'Tapis' : 'Suivre'), h('strong', {}, formatChips(legal.callAmount))),
      !legal.canCheck && h('button', { class: 'btn fold', onclick: () => pick({ type: 'fold' }) }, 'Se coucher'));

    if (raise) {
      let to = raise.min;
      const verb = h('span', {});
      const amount = h('strong', {});
      // Une relance « au pot » compte d'abord le montant à suivre.
      const potTo = (f: number) => hand.currentBet + f * (hand.pot + legal.callAmount);
      const drum = wheel(raiseSizes(raise.min, raise.max, Math.max(1, hand.smallBlind), potTo(0.5), potTo(1)), (s) => {
        to = s.to;
        verb.textContent = to === raise.max ? 'Tapis' : hand.currentBet ? 'Relancer à' : 'Miser';
        amount.textContent = formatChips(to);
      });
      pad.append(drum, h('button', { class: 'btn raise', onclick: () => void (to === raise.max ? allIn : pick)({ type: 'raise', to }) }, verb, amount));
    }
    controls.replaceChildren(pad);
  }

  /** `last` : le seul joueur qui a encore des jetons. */
  const outcome = () => {
    const alive = session.players.filter((p) => p.stack > 0);
    const last = session.over && alive.length === 1 ? alive[0].id : null;
    return { last, won: last === HUMAN, lost: !!seats[HUMAN] && !alive.some((p) => p.id === HUMAN) };
  };

  /** Explique la fin de main : qui gagne, avec quelles cartes, et contre quoi. */
  const verdict = (): HTMLElement => {
    const { won, lost, last } = outcome();
    const score = (id: string) => evaluate(cardsOf(id));
    const list = (ids: string[]) => new Intl.ListFormat('fr').format(ids.map((id) => (id === HUMAN ? 'toi' : names[id])));
    const amountOf = (id: string) => wins.find((w) => w.id === id)?.amount ?? 0;
    // La meilleure main d'abord, même si un autre joueur touche plus de jetons grâce à un pot annexe.
    const sorted = wins.length > 1 ? [...wins].sort((a, b) => score(b.id) - score(a.id) || b.amount - a.amount) : wins;
    const [first] = sorted;
    const best = sorted.filter((w) => w === first || score(w.id) === score(first.id));
    const rest = sorted.filter((w) => !best.includes(w));
    const now = session.standing;
    const place = now?.ranks.find((r) => r.id === HUMAN)!.place;
    const end = lost ? (now ? `, tu finis ${ordinal(place!)} sur ${now.ranks.length}` : ', tu es éliminé')
      : won || last === first.id ? (now ? ' et le tournoi !' : ' et la partie !') : '';

    let headline: string;
    if (rest.length) {
      const put = session.hand!.seats.find((s) => s.id === first.id)!.total;
      const mine = first.id === HUMAN;
      const limit = best.length > 1
        ? `Meilleures mains : ${list(best.map((w) => w.id))}, limitées par leur tapis.`
        : `${mine ? 'Tu as' : `${names[first.id]} a`} la meilleure main, mais avec ${formatChips(put)} misés, ${mine ? 'ta' : 'sa'} part s’arrête à ${formatChips(first.amount)}.`;
      headline = `${limit} Le reste, ${formatChips(rest.reduce((n, w) => n + w.amount, 0))}, est pour ${list(rest.map((w) => w.id))}.`;
    } else if (best.length > 1) {
      headline = `Égalité : ${list(best.map((w) => w.id))} ${best.some((w) => w.id === HUMAN) ? 'partagez' : 'partagent'} le pot${end}`;
    } else {
      headline = `${who(first.id, 'gagnes', 'gagne')} ${formatChips(first.amount)}${end}`;
    }

    // Deux lignes : la meilleure main, puis le gagnant du reste, ou toi si tu as montré la tienne, ou la suivante.
    const others = shown.filter((id) => id !== first.id).sort((a, b) => amountOf(b) - amountOf(a) || score(b) - score(a));
    const second = rest.length && !amountOf(HUMAN) ? rest[0].id : others.includes(HUMAN) ? HUMAN : others[0];
    const row = (id: string, rival?: string) => {
      const { cards, text } = describe(cardsOf(id), rival ? cardsOf(rival) : undefined);
      return h('li', { class: best.some((w) => w.id === id) ? 'won' : '' },
        h('span', { class: 'who' },
          h('span', {}, h('strong', {}, id === HUMAN ? 'Toi' : names[id]), !!amountOf(id) && h('b', { class: 'part' }, `+ ${formatChips(amountOf(id))}`)),
          h('span', { class: 'what' }, text)),
        h('span', { class: 'five' }, ...cards.map(miniEl)));
    };
    return h('div', { class: 'verdict' },
      h('p', { class: rest.length ? 'split' : 'headline', role: 'status' }, headline),
      first.hand
        ? h('ul', { class: 'hands' }, row(first.id, second), !!second && row(second, first.id))
        : h('p', { class: 'why' }, first.id === HUMAN ? 'Tous les autres se sont couchés.' : 'Tous ses adversaires se sont couchés.'));
  };

  /** Pluie de jetons quand la partie est gagnée. */
  const celebrate = () => {
    if (calm()) return;
    const rain = h('div', { class: 'rain', 'aria-hidden': 'true' });
    const kinds = ['v1000', 'v500', 'v100', 'v25', 'v5'];
    for (let i = 0; i < 28; i++) {
      const chip = h('i', { class: `chip ${kinds[i % kinds.length]}` });
      chip.style.left = `${Math.random() * 100}%`;
      rain.append(chip);
      chip.animate([{ translate: '0 -10vh', rotate: '0deg' }, { translate: '0 110vh', rotate: `${360 + Math.random() * 500}deg` }],
        { duration: 1600 + Math.random() * 1400, delay: Math.random() * 1200, easing: 'cubic-bezier(.4,.1,.8,.6)', fill: 'both' });
    }
    document.body.append(rain);
    setTimeout(() => rain.remove(), 4400);
  };

  const afterHand = () => new Promise<void>((next) => {
    stage.classList.add('ended');
    if (outcome().won) celebrate();
    renderStanding();
    let timer: ReturnType<typeof setInterval> | undefined;
    const go = () => {
      clearInterval(timer);
      idle();
      next();
    };
    if (session.waitNext) {
      controls.replaceChildren(verdict(), h('p', { class: 'why' }, `${session.host} lance ${session.over ? 'la revanche' : 'la main suivante'}…`));
      void session.waitNext().then(() => { if (!closed) go(); });
      return;
    }
    const label = !session.over ? 'Main suivante' : session.standing ? 'Voir le classement' : session.solo ? 'Nouvelle partie' : 'Revanche';
    const button = h('button', { class: 'btn raise', onclick: go }, label);
    controls.replaceChildren(verdict(), h('div', { class: 'actions' }, button));
    if (session.over) return;
    // Le réglage est relu à chaque seconde ; une fenêtre ouverte ou l'app en arrière-plan suspend le décompte.
    let waited = 0;
    const tick = () => {
      if (closed) return clearInterval(timer);
      if (document.hidden || document.querySelector('dialog[open]')) return;
      const left = Number(settings.next) - waited++;
      if (!Number(settings.next)) {
        waited = 0;
        button.textContent = label;
      } else if (left > 0) button.textContent = `${label} (${left})`;
      else go();
    };
    timer = setInterval(tick, 1000);
    tick();
  });

  if (session.news) {
    banner.textContent = session.news;
    setTimeout(() => { banner.textContent = ''; }, 3500);
  }

  void (async () => {
    while (!closed) {
      setPlaying(true);
      await session.playHand(view);
      if (closed) return;
      setPlaying(false);
      await afterHand();
      if (session.over && session.standing) {
        await finalDialog(session, HUMAN);
        return leave();
      }
      // Tournoi : la table a changé, on en dresse une nouvelle.
      if (session.field && session.players.map((p) => p.id).join() !== lineup) {
        close(true);
        tableScreen(root, session, quit);
        return;
      }
      if (!session.over) continue;
      if (session.solo) return leave();
      session.rematch?.();
    }
  })();

  return { close, away: (ids) => view.away(ids), notice: (text) => { banner.textContent = text; } };
}
