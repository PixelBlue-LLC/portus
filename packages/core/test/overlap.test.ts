// ETF 重叠合并、总资产快照、含 ETF 的占比提醒。虚构持仓，固定日期。
import { describe, expect, it } from 'vitest';
import { buildPortfolio, etfOverlap, evaluateAlerts, describeAlert, recordSnapshot, snapshotSeries, type Holding } from '../src';

describe('ETF 重叠合并', () => {
  const custom = { VOO: [['NVDA', 7], ['AAPL', 6], ['MSFT', 6], ['AMZN', 4]] as Array<[string, number]> };
  const items = [
    { account: '证券账户', symbol: 'NVDA', value: 5000, dayPnl: 100 },
    { account: '证券账户', symbol: 'AAPL', value: 3000, dayPnl: -30 },
    { account: '退休账户', symbol: 'VOO', value: 2000, dayPnl: 20 },
    { account: '证券账户', symbol: 'VOO', value: 1000, dayPnl: 10 },
  ];

  it('把 ETF 里直接持有的成分挪到股票名下，总额不变', () => {
    const r = etfOverlap(items, custom);
    const by = Object.fromEntries(r.rows.map((x) => [x.symbol, x]));
    expect(by.NVDA!.moved).toBe(210);
    expect(by.NVDA!.value).toBe(5210);
    expect(by.AAPL!.moved).toBe(180);
    expect(by.VOO!.moved).toBe(-390);
    expect(by.VOO!.value).toBe(2610);
    // MSFT、AMZN 没有直接持有，留在 ETF 里
    expect(by.MSFT).toBeUndefined();
    expect(r.movedTotal).toBe(390);
    const total = r.rows.reduce((s, x) => s + x.value, 0);
    expect(total).toBe(11000);
  });

  it('按账户拆开：退休账户里的 VOO 落到 NVDA 名下', () => {
    const r = etfOverlap(items, custom);
    const nvda = r.rows.find((x) => x.symbol === 'NVDA')!;
    expect(nvda.byAccount['退休账户']).toBe(140);
    expect(nvda.byAccount['证券账户']).toBe(5070);
    expect(nvda.sources).toEqual({ VOO: 210 });
  });

  it('当日盈亏按同样的权重挪；ETF 没有昨收时，被挪入的股票也不给数', () => {
    const r = etfOverlap(items, custom);
    expect(r.rows.find((x) => x.symbol === 'NVDA')!.dayPnl).toBe(102.1);
    expect(r.rows.find((x) => x.symbol === 'VOO')!.dayPnl).toBe(26.1);
    const r2 = etfOverlap(items.map((x) => (x.symbol === 'VOO' ? { ...x, dayPnl: null } : x)), custom);
    expect(r2.rows.find((x) => x.symbol === 'NVDA')!.dayPnl).toBeNull();
    expect(r2.rows.find((x) => x.symbol === 'MSFT')).toBeUndefined();
  });

  it('成分表合计超过 100% 时最多挪走整只 ETF', () => {
    const r = etfOverlap(
      [
        { account: 'A', symbol: 'XYZ', value: 100, dayPnl: 0 },
        { account: 'A', symbol: 'AAA', value: 50, dayPnl: 0 },
        { account: 'A', symbol: 'BBB', value: 50, dayPnl: 0 },
      ],
      { XYZ: [['AAA', 80], ['BBB', 80]] },
    );
    expect(r.rows.find((x) => x.symbol === 'XYZ')!.value).toBe(0);
    expect(r.rows.find((x) => x.symbol === 'BBB')!.moved).toBe(20);
  });

  it('GOOG 并到 GOOGL', () => {
    const r = etfOverlap(
      [
        { account: 'A', symbol: 'GOOG', value: 100, dayPnl: 0 },
        { account: 'A', symbol: 'GOOGL', value: 100, dayPnl: 0 },
      ],
      {},
    );
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]!.symbol).toBe('GOOGL');
  });
});

describe('总资产快照', () => {
  it('同一天只留最后一次，按日期排序，非法值忽略', () => {
    let list = recordSnapshot([], { date: '2026-12-02', total: 100 });
    list = recordSnapshot(list, { date: '2026-12-01', total: 90 });
    list = recordSnapshot(list, { date: '2026-12-02', total: 105.555, accounts: { A: 105.555 } });
    list = recordSnapshot(list, { date: 'bad', total: 1 });
    list = recordSnapshot(list, { date: '2026-12-03', total: 0 });
    expect(list).toEqual([
      { date: '2026-12-01', total: 90 },
      { date: '2026-12-02', total: 105.56, accounts: { A: 105.56 } },
    ]);
  });

  it('只保留最近 keep 天', () => {
    let list = [] as ReturnType<typeof recordSnapshot>;
    for (let d = 1; d <= 5; d++) list = recordSnapshot(list, { date: `2026-12-0${d}`, total: d }, 3);
    expect(list.map((s) => s.date)).toEqual(['2026-12-03', '2026-12-04', '2026-12-05']);
  });

  it('按范围和账户取点', () => {
    const list = [
      { date: '2026-11-01', total: 100, accounts: { A: 60 } },
      { date: '2026-12-10', total: 110 },
      { date: '2026-12-14', total: 120, accounts: { A: 70 } },
    ];
    expect(snapshotSeries(list, '2026-12-15', 3).map((x) => x.value)).toEqual([120]);
    expect(snapshotSeries(list, '2026-12-15', 0).length).toBe(3);
    expect(snapshotSeries(list, '2026-12-15', 0, 'A').map((x) => x.value)).toEqual([60, 70]);
  });
});

describe('含 ETF 的占比提醒', () => {
  const holdings: Holding[] = [
    { symbol: 'NVDA', qty: 10, costBasis: 100, manualPrice: 100 },
    { symbol: 'VOO', qty: 10, costBasis: 100, manualPrice: 100 },
  ];
  const view = buildPortfolio(holdings, {}, 0);
  const rule = { id: 'r1', type: 'weight_above' as const, symbol: 'NVDA', value: 52, viaEtf: true };

  it('有 exposure 时按含 ETF 的市值算', () => {
    expect(evaluateAlerts([rule], view, {}, 'zh')).toHaveLength(0);
    const hits = evaluateAlerts([rule], view, {}, 'zh', { NVDA: 1070 });
    expect(hits).toHaveLength(1);
    expect(hits[0]!.actual).toBe(53.5);
    expect(hits[0]!.text).toContain('含经 ETF 间接持有');
    expect(describeAlert(rule, 'en')).toContain('through ETFs');
  });

  it('只经 ETF 持有、没有直接持仓的代码也能判断', () => {
    const hits = evaluateAlerts([{ ...rule, symbol: 'AAPL', value: 5 }], view, {}, 'en', { AAPL: 120 });
    expect(hits[0]!.text).toContain('including through ETFs');
  });
});
