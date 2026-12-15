import { describe, expect, it } from 'vitest';
import { normalizeRoute } from '../src/routes';

describe('旧地址', () => {
  it('改版前的地址跳到新位置', () => {
    expect(normalizeRoute('')).toBe('/');
    expect(normalizeRoute('/holdings')).toBe('/');
    expect(normalizeRoute('/holdings/edit')).toBe('/holdings/edit');
    expect(normalizeRoute('/market/XLK')).toBe('/analysis/market/XLK');
    expect(normalizeRoute('/risk')).toBe('/analysis/lookthrough');
    expect(normalizeRoute('/plans')).toBe('/activity/alerts');
    expect(normalizeRoute('/calendar')).toBe('/activity/calendar');
    expect(normalizeRoute('/analysis/flow/NVDA')).toBe('/analysis/flow/NVDA');
    expect(normalizeRoute('/marketing')).toBe('/marketing');
  });
});
