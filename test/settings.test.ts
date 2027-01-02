import { beforeEach, expect, test, vi } from 'vitest';
import { trait, type Step } from '../src/ai/trace';
import { Hand } from '../src/engine/hand';
import { autopilot } from '../src/ai/autopilot';
import { pickAction, readSpot } from '../src/ai/agent';
import { newGame, newTournament, Session } from '../src/session';
import { changeSettings, DEFAULTS, parseSettings } from '../src/settings';
import { visibleSteps } from '../src/ui/insight';

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  changeSettings(DEFAULTS);
});

test('le bouton Décisions est masqué par défaut', () => {
  expect(parseSettings(null).insight).toBe(false);
});

test('un réglage illisible ou inconnu reprend sa valeur par défaut, sans toucher aux autres', () => {
  expect(parseSettings('{')).toEqual(DEFAULTS);
  expect(parseSettings('null')).toEqual(DEFAULTS);
  expect(parseSettings('{"felt":"toString","made":"non","pace":"rapide","insight":true,"inconnu":1}')).toEqual({ ...DEFAULTS, pace: 'rapide', insight: true });
});

test('chaque part de la fenêtre Décisions se masque seule', () => {
  const steps: Step[] = [
    { part: 'odds', title: 'A', lines: ['calcul', trait('niveau')] },
    { part: 'rules', title: 'B', lines: [trait('style')] },
    { part: 'sent', title: 'C', raw: 'envoi' },
    { part: 'received', title: 'D', raw: 'retour' },
  ];
  const titles = (change: object) => visibleSteps(steps, { ...DEFAULTS, ...change }).map((s) => s.title).join('');
  expect(titles({})).toBe('ABCD');
  expect(titles({ showOdds: false })).toBe('BCD');
  expect(titles({ showRules: false })).toBe('ACD');
  expect(titles({ showSent: false })).toBe('ABD');
  expect(titles({ showReceived: false })).toBe('ABC');
  // Sans l'effet du caractère, une étape qui ne parlait que de lui disparaît.
  expect(visibleSteps(steps, { ...DEFAULTS, showTraits: false }).map((s) => s.lines)).toEqual([['calcul'], [], []]);
});

test('sans l’effet du caractère, les calculs ne disent rien du niveau ni du style', () => {
  const spec = { name: 'Margot', level: 'expert', style: 'bluffeur' } as const;
  const steps: Step[] = [];
  for (let i = 0; i < 40; i++) {
    const hand = new Hand(['a', 'b', 'c'].map((id) => ({ id, stack: 1000 })), 0, 10, 20);
    autopilot(hand, spec, Math.random, (s) => steps.push(s));
    readSpot(hand, spec, Math.random, (s) => steps.push(s));
    pickAction(hand, spec, { fold: 0.3, passive: 0.3, raise: 0.4 }, Math.random, (s) => steps.push(s));
  }
  const text = JSON.stringify(visibleSteps(steps, { ...DEFAULTS, showTraits: false }));
  expect(text).toContain('tirages contre');
  expect(text).not.toMatch(/niveau|style|caractère/);
});

test('les règles choisies valent pour la prochaine partie, pas pour celle en cours', () => {
  const before = new Session(newGame('Moi', ['Margot'], true), null);
  changeSettings({ stack: '5000', every: '4' });
  const after = new Session(newGame('Moi', ['Margot'], true), null);
  before.game.handNo = after.game.handNo = 5;
  expect([before.players[0].stack, before.blinds[1]]).toEqual([1000, 20]);
  expect([after.players[0].stack, after.blinds[1]]).toEqual([5000, 30]);
  after.rematch();
  expect(after.players[0].stack).toBe(5000);
});

test('« Jamais » fige les blinds, sauf en tournoi', () => {
  changeSettings({ every: '0' });
  const game = new Session(newGame('Moi', ['Margot'], true), null);
  const tour = new Session(newTournament('Moi', Array.from({ length: 17 }, (_, i) => `J${i}`), true), null);
  game.game.handNo = tour.game.handNo = 500;
  expect(game.blinds[1]).toBe(20);
  expect(tour.blinds[1]).toBe(4000);
  expect(tour.standing!.average).toBe(1000);
});
