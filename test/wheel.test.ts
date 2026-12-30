import { describe, expect, it } from 'vitest';
import { raiseSizes } from '../src/ui/wheel';

describe('montants de la roulette', () => {
  it('va du minimum au tapis, dans l\'ordre et sans doublon', () => {
    for (const [min, max, unit, half, pot] of [[40, 1000, 10, 35, 60], [20, 37, 10, 30, 60], [90, 4975, 15, 233, 465], [180, 180, 10, 90, 180], [800, 5000, 400, 1000, 2000], [454, 1003, 15, 460, 901], [421, 424, 15, 300, 600]]) {
      const all = raiseSizes(min, max, unit, half, pot).map((s) => s.to);
      expect(all[0]).toBe(Math.min(max, Math.ceil(min / 5) * 5));
      expect(all.slice(0, -1).filter((to) => to % 5)).toEqual([]);
      expect(all.at(-1)).toBe(max);
      expect(all).toEqual([...new Set(all)].sort((a, b) => a - b));
      expect(all.length).toBeLessThan(70);
    }
  });
  it('repère demi-pot, pot au jeton de 5 le plus proche, et le tapis exact', () => {
    const marks = raiseSizes(20, 1003, 10, 61, 123).filter((s) => s.label);
    expect(marks).toEqual([{ to: 20, label: 'Min' }, { to: 60, label: '½ pot' }, { to: 125, label: 'Pot' }, { to: 1003, label: 'Tapis' }]);
  });
});
