import { readFileSync } from 'node:fs';
import { beforeEach, expect, test, vi } from 'vitest';
import { marksOf, toggleMark } from '../src/marks';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
});

test('les marqueurs sont gardés par joueur, se cumulent et se retirent', () => {
  toggleMark('Margot', 'bluffeur');
  toggleMark('Margot', 'debutant');
  toggleMark('Hugo', 'large');
  expect(marksOf('Margot')).toEqual(['debutant', 'bluffeur']);
  toggleMark('Margot', 'bluffeur');
  expect(marksOf('Margot')).toEqual(['debutant']);
  expect(marksOf('Hugo')).toEqual(['large']);
  expect(marksOf('Nour')).toEqual([]);
});

test('une sauvegarde illisible ou un marqueur inconnu ne bloque pas la table', () => {
  store.set('poker-ia.marqueurs', '{"Margot":["inconnu","serre"],"Hugo":3}');
  expect(marksOf('Margot')).toEqual(['serre']);
  expect(marksOf('Hugo')).toEqual([]);
  store.set('poker-ia.marqueurs', '{');
  expect(marksOf('Margot')).toEqual([]);
});

test('les marqueurs ignorent le vrai caractère des joueurs', () => {
  for (const file of ['src/marks.ts', 'src/ui/marks.ts']) {
    expect(readFileSync(file, 'utf8')).not.toMatch(/from '.*(cast|roster|session)'/);
  }
});
