import { describe, expect, it } from 'vitest';
import { niceCeil } from '../web/src/lib/axis';

describe('niceCeil', () => {
  it('stays close above the highest value', () => {
    expect([10, 60, 100, 101, 130, 201].map((v) => niceCeil(v))).toEqual([12, 60, 100, 120, 160, 240]);
    for (let v = 10; v <= 400; v++) {
      expect(niceCeil(v)).toBeGreaterThanOrEqual(v);
      expect(niceCeil(v)).toBeLessThan(v * 1.5);
    }
  });

  it('keeps steps whole unless told otherwise', () => {
    expect(niceCeil(1.1)).toBe(4);
    expect([1, 1.1, 2.1, 5.1].map((v) => niceCeil(v, false))).toEqual([1, 1.2, 2.4, 6].map((n) => expect.closeTo(n)));
  });
});
