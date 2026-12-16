// 按买入记录回推走势。虚构持仓，固定日期。
import { describe, expect, it } from 'vitest';
import { backfillNeedsFrom, backfillSeries, lotTotals, type Holding } from '../src';

const bars = {
  AAA: [
    { date: '2026-12-01', close: 10 },
    { date: '2026-12-02', close: 11 },
    { date: '2026-12-03', close: 12 },
    { date: '2026-12-04', close: 13 },
  ],
  BBB: [
    { date: '2026-12-01', close: 100 },
    { date: '2026-12-02', close: 100 },
    { date: '2026-12-04', close: 110 },
  ],
};

describe('买入记录合计', () => {
  it('股数相加、均价按股数加权，无效的行忽略', () => {
    expect(lotTotals([{ date: '2026-12-01', qty: 10, price: 10 }, { date: '2026-12-03', qty: 30, price: 12 }, { date: 'bad', qty: 5, price: 1 }])).toEqual({ qty: 40, costBasis: 11.5 });
    expect(lotTotals([])).toBeNull();
  });
});

describe('按买入日期回推走势', () => {
  it('买入前不算，买入当天起市值和成本一起加', () => {
    const h: Holding[] = [{ symbol: 'AAA', qty: 40, costBasis: 11.5, lots: [{ date: '2026-12-01', qty: 10, price: 10 }, { date: '2026-12-03', qty: 30, price: 12 }] }];
    const r = backfillSeries(h, bars, 0, '2026-12-01', '2026-12-04');
    expect(r.points).toEqual([
      { date: '2026-12-01', value: 100, cost: 100 },
      { date: '2026-12-02', value: 110, cost: 100 },
      { date: '2026-12-03', value: 480, cost: 460 },
      { date: '2026-12-04', value: 520, cost: 460 },
    ]);
    expect(r.undated).toEqual([]);
    expect(r.firstLot).toBe('2026-12-01');
  });

  it('没有买入记录的当作一直持有；某只缺一天收盘价时沿用前一天', () => {
    const h: Holding[] = [
      { symbol: 'AAA', qty: 1, costBasis: 9, lots: [{ date: '2026-12-02', qty: 1, price: 11 }] },
      { symbol: 'BBB', qty: 2, costBasis: 90 },
    ];
    const r = backfillSeries(h, bars, 0, '2026-12-01', '2026-12-04');
    expect(r.undated).toEqual(['BBB']);
    expect(r.points.map((p) => p.value)).toEqual([200, 211, 212, 233]);
    expect(r.points.map((p) => p.cost)).toEqual([180, 191, 191, 191]);
  });

  it('现金和没有行情的持仓按现值当常数加进两条线；缺日线的代码列出来', () => {
    const h: Holding[] = [
      { symbol: 'AAA', qty: 1, costBasis: 10, lots: [{ date: '2026-12-01', qty: 1, price: 10 }] },
      { symbol: 'BOND X', qty: 10, costBasis: 9, manualPrice: 10, noQuote: true },
      { symbol: 'CCC', qty: 5, costBasis: 1 },
    ];
    const r = backfillSeries(h, bars, 50, '2026-12-03', '2026-12-04');
    expect(r.missing).toEqual(['CCC']);
    expect(r.points).toEqual([
      { date: '2026-12-03', value: 162, cost: 150 },
      { date: '2026-12-04', value: 163, cost: 150 },
    ]);
  });

  it('最后一天用现价，对上首屏总资产', () => {
    const h: Holding[] = [{ symbol: 'AAA', qty: 2, costBasis: 10 }];
    const r = backfillSeries(h, bars, 0, '2026-12-03', '2026-12-05', { AAA: 15 });
    expect(r.points.map((p) => [p.date, p.value])).toEqual([
      ['2026-12-03', 24],
      ['2026-12-04', 26],
      ['2026-12-05', 30],
    ]);
  });

  it('日线不够早时，算不出来的日子跳过', () => {
    const h: Holding[] = [{ symbol: 'AAA', qty: 1, costBasis: 10, lots: [{ date: '2026-11-20', qty: 1, price: 9 }] }];
    const r = backfillSeries(h, bars, 0, '2026-11-25', '2026-12-02');
    expect(r.points.map((p) => p.date)).toEqual(['2026-12-01', '2026-12-02']);
    expect(backfillNeedsFrom(h, '2026-11-25')).toBe('2026-11-20');
  });
});

describe('买入记录和导入', () => {
  it('买入记录比现有股数多时，按先进先出扣掉最早的', () => {
    const h: Holding[] = [{ symbol: 'AAA', qty: 15, costBasis: 11, lots: [{ date: '2026-12-01', qty: 10, price: 10 }, { date: '2026-12-03', qty: 10, price: 12 }] }];
    const r = backfillSeries(h, bars, 0, '2026-12-01', '2026-12-04');
    expect(r.points.map((p) => p.cost)).toEqual([50, 50, 170, 170]);
    expect(r.points[3]!.value).toBe(195);
  });
});
