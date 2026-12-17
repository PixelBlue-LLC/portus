/**
 * 每只股票的「集中度上限」：就是一条 weight_above 提醒（id cap-代码，viaEtf: true），
 * 按含 ETF 间接持有的敞口判断。资产页的标记和持仓详情面板的滑块都用这里。
 */
import type { Derived } from './derived';
import { setState, type AppState } from './store';

export const capId = (sym: string) => `cap-${sym}`;
export const capRule = (s: AppState, sym: string) => s.alerts.find((a) => a.id === capId(sym));
/** 含 ETF 的敞口（美元） */
export const exposureOf = (d: Derived, sym: string) => d.exposure[sym] ?? 0;
/** 含 ETF 的敞口占总资产 % */
export const exposurePct = (d: Derived, sym: string) => (d.view.totalValue ? (exposureOf(d, sym) / d.view.totalValue) * 100 : 0);
export function isOver(s: AppState, d: Derived, sym: string): boolean {
  const r = capRule(s, sym);
  return !!r && exposurePct(d, sym) > r.value;
}
export function setCap(sym: string, value: number | null) {
  setState((st) => {
    const rest = st.alerts.filter((a) => a.id !== capId(sym));
    return { alerts: value == null ? rest : [...rest, { id: capId(sym), type: 'weight_above', symbol: sym, value, viaEtf: true }] };
  });
}

/** 打开右侧的「持仓详情」面板 */
export function openHolding(sym: string) {
  setState({ drawer: sym.toUpperCase() });
}
export function closeHolding() {
  setState({ drawer: undefined });
}
