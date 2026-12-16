import { describe, expect, it } from 'vitest';
import { applyFeed, parseFeed } from '../src';

// 虚构数据
const FEED = {
  portus: 1,
  source: 'example adapter',
  asOf: '2026-12-07T21:00:00Z',
  accounts: [
    {
      name: 'Broker A',
      cash: 1250.5,
      holdings: [
        { symbol: 'aapl', qty: 10, avgCost: 180 },
        { symbol: 'VTI', qty: 2.5, totalCost: 700, price: 300.1 },
        { symbol: "US-T Note 1.5 Jan30'30", qty: 1, totalCost: 995, marketValue: 987.7 },
      ],
    },
    { name: 'Broker B', holdings: [{ symbol: 'MSFT', qty: '4', avgCost: '420' }] },
  ],
};

describe('数据接口格式', () => {
  it('读出账户、现金、持仓；没有代码的按市值、不拉行情', () => {
    const f = parseFeed(FEED, 'en');
    expect(f.errors).toEqual([]);
    expect(f.source).toBe('example adapter');
    expect(f.accounts.map((a) => a.name)).toEqual(['Broker A', 'Broker B']);
    expect(f.accounts[0]!.cash).toBe(1250.5);
    const [aapl, vti, bond] = f.accounts[0]!.holdings;
    expect(aapl).toEqual({ symbol: 'AAPL', qty: 10, costBasis: 180, account: 'Broker A' });
    expect(vti).toMatchObject({ symbol: 'VTI', qty: 2.5, costBasis: 280, manualPrice: 300.1 });
    expect(bond).toMatchObject({ noQuote: true, manualPrice: 987.7, costBasis: 995, valuedAt: '2026-12-07T21:00:00Z', name: "US-T Note 1.5 Jan30'30" });
    // 字符串形式的数字也认
    expect(f.accounts[1]!.holdings[0]).toMatchObject({ symbol: 'MSFT', qty: 4, costBasis: 420 });
    expect(f.warnings).toEqual([]);
  });
  it('也能直接读 JSON 文本', () => {
    expect(parseFeed(JSON.stringify(FEED)).accounts).toHaveLength(2);
  });
  it('整份用不了时给出原因', () => {
    expect(parseFeed('{oops', 'en').errors[0]).toBe('Not valid JSON');
    expect(parseFeed([], 'en').errors[0]).toContain('object');
    expect(parseFeed({ portus: 2, accounts: [] }, 'en').errors[0]).toContain('version');
    expect(parseFeed({ portus: 1, accounts: [] }, 'en').errors[0]).toContain('at least one');
    expect(parseFeed({ portus: 1, accounts: [{ holdings: [] }] }, 'en').errors[0]).toBe('No usable accounts');
  });
  it('有问题的行跳过并说明，其余照常', () => {
    const f = parseFeed(
      {
        portus: 1,
        accounts: [
          {
            name: 'X',
            holdings: [{ qty: 1, avgCost: 1 }, { symbol: 'A', qty: 0, avgCost: 1 }, { symbol: 'T 2030 note', qty: 1, totalCost: 1000 }, { symbol: 'B', qty: 1, price: 50 }, { symbol: 'C', qty: 1 }],
          },
        ],
      },
      'zh',
    );
    expect(f.accounts[0]!.holdings.map((h) => h.symbol)).toEqual(['B']);
    expect(f.accounts[0]!.holdings[0]!.costBasis).toBe(50);
    expect(f.warnings).toHaveLength(5);
    expect(f.warnings[0]).toContain('没有 "symbol"');
    expect(f.warnings[2]).toContain('marketValue');
  });
});

describe('把读到的账户放进现有持仓', () => {
  const current = {
    holdings: [
      { symbol: 'OLD', qty: 1, costBasis: 1, account: 'Broker A' },
      { symbol: 'KEEP', qty: 1, costBasis: 1, account: 'Manual' },
    ],
    cash: { 'Broker A': 10, Manual: 5 },
  };
  it('同名账户整体替换，其他账户不动', () => {
    const r = applyFeed(current, parseFeed(FEED).accounts);
    expect(r.holdings.map((h) => `${h.account}:${h.symbol}`).sort()).toEqual(
      ['Broker A:AAPL', 'Broker A:VTI', "Broker A:US-T NOTE 1.5 JAN30'30", 'Broker B:MSFT', 'Manual:KEEP'].sort(),
    );
    expect(r.cash).toEqual({ 'Broker A': 1250.5, Manual: 5 });
  });
  it('正在看示例数据时，示例数据整个丢掉', () => {
    const r = applyFeed(current, parseFeed(FEED).accounts, { wasSample: true });
    expect(r.holdings.some((h) => h.account === 'Manual')).toBe(false);
    expect(r.holdings).toHaveLength(4);
  });
});

describe('数据接口里的买入记录', () => {
  it('读 lots，格式不对的跳过并提示；重新导入同一账户时保留原来的买入记录', async () => {
    const { parseFeed, applyImport } = await import('../src');
    const r = parseFeed(
      JSON.stringify({ portus: 1, accounts: [{ name: 'Demo', holdings: [{ symbol: 'aaa', qty: 3, avgCost: 10, lots: [{ date: '2026-01-05', qty: 2, price: 9 }, { date: 'x', qty: 1, price: 1 }] }] }] }),
      'zh',
    );
    const h = r.accounts![0]!.holdings[0]!;
    expect(h.lots).toEqual([{ date: '2026-01-05', qty: 2, price: 9 }]);
    expect(r.warnings.some((w) => w.includes('lots'))).toBe(true);
    const applied = applyImport({ holdings: [{ ...h, account: 'Demo' }], cash: {} }, { holdings: [{ symbol: 'AAA', qty: 4, costBasis: 10 }] }, { mode: 'add', account: 'Demo' });
    expect(applied.holdings[0]!.lots).toEqual([{ date: '2026-01-05', qty: 2, price: 9 }]);
  });
});
