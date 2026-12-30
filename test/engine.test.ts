import { describe, expect, it } from 'vitest';
import { parseCards, shuffledDeck } from '../src/engine/cards';
import { CATEGORIES, categoryOf, bestFive, describe as describeHand, evaluate, equity } from '../src/engine/evaluate';
import { Hand, type Action } from '../src/engine/hand';

const cat = (t: string) => CATEGORIES[categoryOf(evaluate(parseCards(t)))];
const ev = (t: string) => evaluate(parseCards(t));

/** Construit un paquet où les cartes sortent dans l'ordre voulu. */
function deckFor(deal: string): number[] {
  const wanted = parseCards(deal);
  const rest = shuffledDeck().filter((c) => !wanted.includes(c));
  return [...rest, ...wanted.reverse()];
}
const players = (...stacks: number[]) => stacks.map((stack, i) => ({ id: 'P' + i, stack }));
const raise = (to: number): Action => ({ type: 'raise', to });
const call: Action = { type: 'call' };
const check: Action = { type: 'check' };
const fold: Action = { type: 'fold' };

describe('évaluation', () => {
  it('reconnaît chaque catégorie', () => {
    expect(cat('As Ks Qs Js Ts 2d 3c')).toBe('quinte flush');
    expect(cat('5s 4s 3s 2s As Kd Kc')).toBe('quinte flush');
    expect(cat('9s 9d 9c 9h As Kd Kc')).toBe('carré');
    expect(cat('9s 9d 9c Kh Ks 2d 2c')).toBe('full');
    expect(cat('9s 9d 9c Kh Ks Kd 2c')).toBe('full');
    expect(cat('As 9s 7s 3s 2s Kd Kc')).toBe('couleur');
    expect(cat('Ah 2s 3d 4c 5h Kd Kc')).toBe('quinte');
    expect(cat('9s 9d 9c Kh Qs 2d 3c')).toBe('brelan');
    expect(cat('9s 9d Kc Kh Qs Qd 3c')).toBe('double paire');
    expect(cat('9s 9d Kc 2h 4s Qd 3c')).toBe('paire');
    expect(cat('9s 7d Kc 2h 4s Qd 3c')).toBe('carte haute');
  });
  it('retrouve les cinq cartes de la meilleure main', () => {
    const best = (t: string) => bestFive(parseCards(t)).sort((a, b) => a - b);
    const five = (t: string) => parseCards(t).sort((a, b) => a - b);
    expect(best('9s 9d 9c Kh Ks 2d 3c')).toEqual(five('9s 9d 9c Kh Ks'));
    expect(best('Ah 2s 3d 4c 5h Kd Kc')).toEqual(five('Ah 2s 3d 4c 5h'));
    expect(best('As 9s 7s 3s 2s Kd Kc')).toEqual(five('As 9s 7s 3s 2s'));
    expect(best('As Kd Qc Jh 9s')).toEqual(five('As Kd Qc Jh 9s'));
  });
  it('nomme la main en clair', () => {
    const name = (t: string) => describeHand(parseCards(t)).text;
    expect(name('6h 9d 2h Qh 8d Ts Jc')).toBe('quinte à la dame');
    expect(name('Tc Ac 2h Qh 8d Ts Jc')).toBe('paire de 10');
    expect(name('Ah 2s 3d 4c 5h Kd Kc')).toBe('quinte au 5');
    expect(name('Ah 2h 3h 4h 5h Kd Kc')).toBe('quinte flush au 5');
    expect(name('As Ad Kc Kh 4s 2d 3c')).toBe('double paire, as et rois');
    expect(name('9s 9d 9c Kh Ks 2d 2c')).toBe('full aux 9 par les rois');
    expect(name('As 9s 7s 3s 2s Kd Kc')).toBe('couleur à l’as');
    expect(name('9s 7d Kc 2h 4s Qd 3c')).toBe('roi en carte haute');
    expect(name('As 9d 7c 5h 2s')).toBe('as en carte haute');
    expect(name('As Ad Kc Jh 4s 2d 3c')).toBe('paire d’as');
  });
  it('dit quelle carte départage deux mains de même nom', () => {
    const board = 'Th 8d 4c 3s 2c';
    const versus = (a: string, b: string) => describeHand(parseCards(`${a} ${board}`), parseCards(`${b} ${board}`)).text;
    expect(versus('Ts Kd', 'Tc Jd')).toBe('paire de 10, kicker roi');
    expect(versus('Tc Jd', 'Ts Kd')).toBe('paire de 10, kicker valet');
    expect(versus('Ts Kd', 'Tc Kh')).toBe('paire de 10');
    expect(versus('Ts Kd', '9c 9h')).toBe('paire de 10');
  });
  it('un tapis court ne gagne que le pot principal, même avec la meilleure main', () => {
    // Bouton P0 ; P1 petite blind, P2 grosse blind, P3 à tapis pour 10. Cartes : P1, P2, P3, P0, deux tours, puis brûlée et tableau.
    const deck = deckFor('2c 7c As 3c 8h Kd 9d Jh 2d Qs 6h 5c 2h 6s 3h 4h');
    const hand = new Hand(players(1822, 148, 2000, 10), 0, 10, 20, deck);
    hand.act(call); // P3, tapis 10
    hand.act(fold); // P0
    hand.act(raise(40)); // P1
    hand.act(call); // P2
    hand.act(check); // P1
    hand.act(raise(20)); // P2 mise
    hand.act(fold); // P1
    const wins = hand.events.filter((e) => e.type === 'win').map((e) => [e.id, e.amount]);
    expect(wins).toEqual([['P3', 30], ['P2', 60]]);
    expect(hand.seats.reduce((n, s) => n + s.stack, 0)).toBe(3980);
  });
  it('ordonne et départage', () => {
    expect(ev('6s 5d 4c 3h 2s')).toBeGreaterThan(ev('5s 4d 3c 2h As'));
    expect(ev('Ks Kd Qc Qh As')).toBeGreaterThan(ev('Ks Kd Qc Qh Js'));
    expect(ev('As Kd Qc Jh 9s 3d 2c')).toBe(ev('Ad Kc Qh Js 9d 4d 2h'));
    expect(ev('Ks Kd Kc 2h 2s')).toBeGreaterThan(ev('Qs Qd Qc Ah As'));
  });
  it('retrouve la fréquence connue des mains de 5 cartes (échantillon complet)', () => {
    const n = new Array(9).fill(0);
    for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) for (let c = b + 1; c < 52; c++)
      for (let d = c + 1; d < 52; d++) for (let e = d + 1; e < 52; e++) n[categoryOf(evaluate([a, b, c, d, e]))]++;
    expect(n).toEqual([1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40]);
  }, 60_000);
  it("estime l'équité des as", () => {
    const e = equity(parseCards('As Ad'), [], 1, 4000);
    expect(e).toBeGreaterThan(0.8);
    expect(e).toBeLessThan(0.9);
  });
});

describe('enchères', () => {
  it('tête-à-tête : le bouton paie la petite blind, parle en premier puis en dernier', () => {
    const h = new Hand(players(1000, 1000), 0, 10, 20);
    expect(h.seats.map((s) => s.bet)).toEqual([10, 20]);
    expect(h.toAct).toBe(0);
    h.act(call);
    expect(h.toAct).toBe(1); // la grosse blind garde son option
    expect(h.legal().canCheck).toBe(true);
    h.act(check);
    expect(h.street).toBe('flop');
    expect(h.toAct).toBe(1);
  });
  it('impose la relance minimale', () => {
    const h = new Hand(players(1000, 1000, 1000), 0, 10, 20);
    expect(h.legal().raise).toEqual({ min: 40, max: 1000 });
    expect(() => h.act(raise(39))).toThrow();
    h.act(raise(100));
    expect(h.legal().raise!.min).toBe(180);
  });
  it('un tapis incomplet ne rouvre pas les enchères', () => {
    const h = new Hand(players(1000, 130, 1000), 0, 10, 20);
    h.act(raise(100));
    h.act(raise(130)); // tapis, relance de 30 seulement
    expect(h.toAct).toBe(2);
    expect(h.legal().raise).not.toBeNull(); // n'avait pas encore parlé
    h.act(call);
    expect(h.toAct).toBe(0);
    expect(h.legal().callAmount).toBe(30);
    expect(h.legal().raise).toBeNull();
  });
  it('gagne sans abattage quand tous se couchent, mise non suivie rendue', () => {
    const h = new Hand(players(1000, 1000, 1000), 0, 10, 20);
    h.act(raise(200));
    h.act(fold);
    h.act(fold);
    expect(h.finished).toBe(true);
    expect(h.seats.map((s) => s.stack)).toEqual([1030, 990, 980]);
    expect(h.events.some((e) => e.type === 'show')).toBe(false);
  });
});

describe('pots', () => {
  it('répartit pot principal et pot secondaire', () => {
    // Distribution : P1, P2, P0, P1, P2, P0 puis brûlée + flop, etc.
    const deck = deckFor('Ks Qs As Kd Qd Ad 2c 3h 8d 9c 2h 4s 2s 5c');
    const h = new Hand(players(100, 300, 1000), 0, 10, 20, deck);
    h.act(raise(100));
    h.act(raise(300));
    h.act(call);
    expect(h.finished).toBe(true);
    expect(h.board).toHaveLength(5);
    // As : pot principal 300 ; rois : pot secondaire 400 ; dames : rien.
    expect(h.seats.map((s) => s.stack)).toEqual([300, 400, 700]);
  });
  it('partage à égalité, jeton impair à gauche du bouton', () => {
    const deck = deckFor('2c 7d As 3d 8c Ah 4h Ks Qs Js 4c Ts 4d 9h');
    const h = new Hand(players(100, 100, 100), 0, 5, 10, deck);
    h.act(raise(25));
    h.act(call);
    h.act(call);
    while (!h.finished) h.act(check);
    const won = h.events.filter((e) => e.type === 'win');
    expect(h.seats.reduce((a, s) => a + s.stack, 0)).toBe(300);
    // P0 a l'as de pique : quinte flush royale, seul gagnant.
    expect(won).toHaveLength(1);
    const board = deckFor('2c 7d 3c 3d 8c 5h 4h Ks Qs Js 4c Ts 4d As');
    const g = new Hand(players(100, 100, 100), 0, 5, 10, board);
    g.act(raise(25));
    g.act(fold); // laisse 5 jetons morts : pot de 55 à partager en deux
    g.act(call);
    while (!g.finished) g.act(check);
    expect(g.seats.map((s) => s.stack)).toEqual([102, 95, 103]);
  });
  it('conserve les jetons et reste légal sur 3000 mains aléatoires', () => {
    for (let k = 0; k < 3000; k++) {
      const n = 2 + (k % 5);
      const stacks = Array.from({ length: n }, () => 1 + Math.floor(Math.random() * 400));
      const total = stacks.reduce((a, b) => a + b, 0);
      const h = new Hand(players(...stacks), k % n, 10, 20);
      let guard = 0;
      while (!h.finished) {
        if (++guard > 500) throw new Error('boucle');
        const l = h.legal();
        const r = Math.random();
        if (l.raise && r < 0.35) h.act(raise(l.raise.min + Math.floor(Math.random() * (l.raise.max - l.raise.min + 1))));
        else if (l.canCheck) h.act(check);
        else h.act(r < 0.6 ? fold : call);
      }
      expect(h.seats.reduce((a, s) => a + s.stack, 0)).toBe(total);
      expect(h.seats.every((s) => s.stack >= 0)).toBe(true);
    }
  });
});
