/**
 * 情景模拟：某一只持仓涨跌、卖出一部分、或追加投入后，总资产和这只的占比会怎么变。
 * 单因素算术，不考虑费用、税和其他持仓的联动；只用于试算，不改持仓。
 */
export type ScenarioKind = 'price' | 'sell' | 'inflow';

export interface ScenarioInput {
  kind: ScenarioKind;
  /** price：涨跌 %（≥ −100）；sell：卖出直接持仓的 %（0–100）；inflow：追加的美元 */
  amount: number;
  /** 现在的总资产（含现金） */
  total: number;
  cash: number;
  /** 直接持有的市值 */
  direct: number;
  /** 经 ETF 间接持有的市值（ETF 本身填 0） */
  viaEtf: number;
}

export interface ScenarioResult {
  amount: number;
  exposureBefore: number;
  exposureAfter: number;
  totalAfter: number;
  diff: number;
  /** 占总资产 %，总资产为 0 时为 null */
  pctBefore: number | null;
  pctAfter: number | null;
  directDelta: number;
  viaEtfDelta: number;
  cashAfter: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r1 = (v: number) => Math.round(v * 10) / 10;

export function simulateScenario(i: ScenarioInput): ScenarioResult {
  const direct = Math.max(0, i.direct);
  const via = Math.max(0, i.viaEtf);
  const before = direct + via;
  let amount = Number.isFinite(i.amount) ? i.amount : 0;
  let directDelta = 0;
  let viaEtfDelta = 0;
  let cashAfter = i.cash;
  let totalAfter = i.total;
  if (i.kind === 'price') {
    amount = Math.max(-100, amount);
    directDelta = (direct * amount) / 100;
    viaEtfDelta = (via * amount) / 100;
    totalAfter = i.total + directDelta + viaEtfDelta;
  } else if (i.kind === 'sell') {
    amount = Math.min(100, Math.max(0, amount));
    directDelta = -(direct * amount) / 100;
    cashAfter = i.cash - directDelta;
  } else {
    amount = Math.max(0, amount);
    directDelta = amount;
    totalAfter = i.total + amount;
  }
  const after = before + directDelta + viaEtfDelta;
  return {
    amount,
    exposureBefore: r2(before),
    exposureAfter: r2(after),
    totalAfter: r2(totalAfter),
    diff: r2(totalAfter - i.total),
    pctBefore: i.total > 0 ? r1((before / i.total) * 100) : null,
    pctAfter: totalAfter > 0 ? r1((after / totalAfter) * 100) : null,
    directDelta: r2(directDelta),
    viaEtfDelta: r2(viaEtfDelta),
    cashAfter: r2(cashAfter),
  };
}
