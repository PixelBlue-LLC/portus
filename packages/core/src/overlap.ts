/**
 * ETF 重叠：直接持有的股票如果也在你持有的 ETF 前十大成分里，
 * 把 ETF 里对应的那部分市值（按权重估算）挪到这只股票名下，ETF 只留其余部分。
 * 总额不变，只是换一种看法：一只股票你到底有多少，以及每个账户里的钱落在哪里。
 * 只用于显示和「含 ETF」的占比提醒，不改持仓本身。
 */
import { canonSymbol, etfTop } from './etf';

export interface OverlapItem {
  account: string;
  symbol: string;
  value: number;
  /** 当日盈亏；没有昨收时为 null */
  dayPnl: number | null;
}

export interface OverlapRow {
  symbol: string;
  isEtf: boolean;
  /** 直接持有的市值 */
  direct: number;
  /** 股票：从 ETF 挪进来的（正数）；ETF：挪出去的（负数） */
  moved: number;
  /** 合并后的市值 = direct + moved */
  value: number;
  /** 合并后的当日盈亏；ETF 或这只股票没有昨收时为 null */
  dayPnl: number | null;
  /** 合并后每个账户里的市值 */
  byAccount: Record<string, number>;
  /** 股票：从哪些 ETF 挪进来多少 */
  sources: Record<string, number>;
}

export interface OverlapResult {
  rows: OverlapRow[];
  /** 一共挪了多少（重叠部分） */
  movedTotal: number;
}

type QuoteMap = Record<string, { price?: number; changePct: number | null }>;

const r2 = (v: number) => Math.round(v * 100) / 100;

export function etfOverlap(
  items: OverlapItem[],
  custom: Record<string, Array<[string, number]>> = {},
  quotes: QuoteMap = {},
): OverlapResult {
  const rows = new Map<string, OverlapRow & { dayKnown: boolean; dayRaw: number }>();
  for (const it of items) {
    if (!(it.value > 0)) continue;
    const sym = canonSymbol(it.symbol.toUpperCase());
    let r = rows.get(sym);
    if (!r) {
      r = { symbol: sym, isEtf: !!etfTop(sym, custom, quotes), direct: 0, moved: 0, value: 0, dayPnl: null, byAccount: {}, sources: {}, dayKnown: true, dayRaw: 0 };
      rows.set(sym, r);
    }
    r.direct += it.value;
    r.byAccount[it.account] = (r.byAccount[it.account] ?? 0) + it.value;
    if (it.dayPnl == null) r.dayKnown = false;
    else r.dayRaw += it.dayPnl;
  }

  let movedTotal = 0;
  for (const etf of [...rows.values()].filter((r) => r.isEtf)) {
    const top = etfTop(etf.symbol, custom, quotes)!.top;
    const accounts = { ...etf.byAccount };
    const etfDay = etf.dayKnown ? etf.dayRaw : null;
    // 自己填的成分表合计可能超过 100%，最多挪走整只 ETF
    let left = 1;
    for (const [raw, w] of top) {
      const stock = rows.get(canonSymbol(raw.toUpperCase()));
      if (!stock || stock.isEtf || stock === etf || !(w > 0)) continue;
      const share = Math.min(w / 100, left);
      if (share <= 0) break;
      left -= share;
      for (const [acct, v] of Object.entries(accounts)) {
        const m = v * share;
        stock.byAccount[acct] = (stock.byAccount[acct] ?? 0) + m;
        etf.byAccount[acct] = (etf.byAccount[acct] ?? 0) - m;
        stock.moved += m;
        etf.moved -= m;
        stock.sources[etf.symbol] = (stock.sources[etf.symbol] ?? 0) + m;
        movedTotal += m;
      }
      if (etfDay == null) stock.dayKnown = false;
      else {
        stock.dayRaw += etfDay * share;
        etf.dayRaw -= etfDay * share;
      }
    }
  }

  const out: OverlapRow[] = [...rows.values()].map(({ dayKnown, dayRaw, ...r }) => ({
    ...r,
    direct: r2(r.direct),
    moved: r2(r.moved),
    value: r2(r.direct + r.moved),
    dayPnl: dayKnown ? r2(dayRaw) : null,
    byAccount: Object.fromEntries(Object.entries(r.byAccount).map(([k, v]) => [k, r2(v)])),
    sources: Object.fromEntries(Object.entries(r.sources).map(([k, v]) => [k, r2(v)])),
  }));
  out.sort((a, b) => b.value - a.value || a.symbol.localeCompare(b.symbol));
  return { rows: out, movedTotal: r2(movedTotal) };
}
