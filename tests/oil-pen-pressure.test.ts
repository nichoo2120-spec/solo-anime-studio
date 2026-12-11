import {describe, expect, it} from 'vitest';
import {oilPaintLoad, oilWidthPressure} from '../src/core/impasto';
import {mapPenPressure, penPresets} from '../src/core/penPressure';

describe('oil pen pressure', () => {
  const brush = {impastoVersion: 7} as const;
  const previous = {impastoVersion: 6} as const;
  const normal = {curve: penPresets.Normal, min: 0, max: 1};

  it('reduces the width swing from light contact to full pressure', () => {
    const light = mapPenPressure(.2, normal);
    expect(oilWidthPressure(brush, light)).toBeGreaterThan(oilWidthPressure(previous, light) + .1);
    expect(oilWidthPressure(brush, 1)).toBe(1);
  });

  it('retains a light pickup range and eases into selected paint earlier', () => {
    expect(oilPaintLoad(brush, mapPenPressure(.22, normal))).toBe(0);
    expect(oilPaintLoad(brush, .5)).toBeGreaterThan(0);
    expect(oilPaintLoad(previous, .5)).toBe(0);
    expect(oilPaintLoad(brush, 1)).toBe(1);
    expect(oilPaintLoad({...brush, oilMinLoad: .2, oilMaxLoad: .8}, 1)).toBeCloseTo(.8);
  });

  it('leaves a small trace at the reported light pressures in v27 and preserves v26', () => {
    const oil = {impastoVersion: 27} as const;
    for (const pressure of [.051, .137, .258]) {
      expect(oilPaintLoad(oil, pressure)).toBeGreaterThan(0);
      expect(oilPaintLoad(oil, pressure)).toBeLessThan(.22);
      expect(oilPaintLoad({impastoVersion: 26}, pressure)).toBe(0);
    }
    expect(oilPaintLoad(oil, 0)).toBe(0);
    expect(oilPaintLoad(oil, 1)).toBe(1);
    expect(oilPaintLoad({...oil, oilMaxLoad: 0}, .258)).toBe(0);
  });
});
