import { describe, expect, it } from 'vitest';
import { raiseSizes } from '../src/ui/wheel';

describe('montants de la roulette', () => {
  it('va du minimum au tapis, dans l\'ordre et sans doublon', () => {
    for (const [min, max, unit, half, pot] of [[40, 1000, 10, 35, 60], [20, 37, 10, 30, 60], [90, 4975, 15, 233, 465], [180, 180, 10, 90, 180], [800, 5000, 400, 1000, 2000]]) {
      const all = raiseSizes(min, max, unit, half, pot).map((s) => s.to);
      expect(all[0]).toBe(min);
      expect(all.at(-1)).toBe(max);
      expect(all).toEqual([...new Set(all)].sort((a, b) => a - b));
      expect(all.length).toBeLessThan(70);
    }
  });
  it('repère demi-pot, pot et tapis au jeton près', () => {
    const marks = raiseSizes(20, 1000, 10, 61, 122).filter((s) => s.label);
    expect(marks).toEqual([{ to: 20, label: 'Min' }, { to: 61, label: '½ pot' }, { to: 122, label: 'Pot' }, { to: 1000, label: 'Tapis' }]);
  });
});
