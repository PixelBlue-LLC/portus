// 情景模拟：虚构数字
import { describe, expect, it } from 'vitest';
import { simulateScenario } from '../src';

const base = { total: 10000, cash: 1000, direct: 2000, viaEtf: 500 };

describe('情景模拟', () => {
  it('价格变动：直接持有和经 ETF 的部分一起变，总资产跟着变', () => {
    const r = simulateScenario({ ...base, kind: 'price', amount: -20 });
    expect(r.directDelta).toBe(-400);
    expect(r.viaEtfDelta).toBe(-100);
    expect(r.totalAfter).toBe(9500);
    expect(r.exposureAfter).toBe(2000);
    expect(r.pctBefore).toBe(25);
    expect(r.pctAfter).toBe(21.1);
  });

  it('卖出转现金：总资产不变，现金增加，只卖直接持有的部分', () => {
    const r = simulateScenario({ ...base, kind: 'sell', amount: 50 });
    expect(r.totalAfter).toBe(10000);
    expect(r.diff).toBe(0);
    expect(r.cashAfter).toBe(2000);
    expect(r.exposureAfter).toBe(1500);
    expect(r.pctAfter).toBe(15);
  });

  it('追加投入：用外部资金买入，总资产增加', () => {
    const r = simulateScenario({ ...base, kind: 'inflow', amount: 5000 });
    expect(r.totalAfter).toBe(15000);
    expect(r.exposureAfter).toBe(7500);
    expect(r.pctAfter).toBe(50);
  });

  it('超出范围的输入被夹住', () => {
    expect(simulateScenario({ ...base, kind: 'price', amount: -150 }).amount).toBe(-100);
    expect(simulateScenario({ ...base, kind: 'sell', amount: 120 }).cashAfter).toBe(3000);
    expect(simulateScenario({ ...base, kind: 'inflow', amount: -5 }).diff).toBe(0);
    expect(simulateScenario({ ...base, total: 0, kind: 'sell', amount: 10 }).pctBefore).toBeNull();
  });
});
