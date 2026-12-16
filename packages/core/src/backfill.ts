/**
 * 按买入记录往回推总资产走势：某一天的市值 = 那天已经买入的股数 × 那天的收盘价，
 * 投入成本 = 那天之前买入的股数 × 成交价。两条线的差距就是那天的浮动盈亏。
 *
 * 限制（页面上都写着）：
 * - 只知道现在还持有的；以前卖掉的不在里面。
 * - 现金、债券这类没有历史价格的，按现在的值当常数加进去（两条线都加，不影响差距）。
 * - 没有买入记录的持仓（或买入记录少于现有股数的部分）当作一直持有，成本按均价。
 */
import type { DailyBar } from './correlation';
import type { Holding, Lot } from './types';

const round2 = (v: number) => Math.round(v * 100) / 100;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function validLot(l: Lot): boolean {
  return DATE_RE.test(l.date) && Number.isFinite(l.qty) && l.qty > 0 && Number.isFinite(l.price) && l.price >= 0;
}

/** 买入记录合计：股数、均价（按股数加权），录入页用来填 qty 和 costBasis */
export function lotTotals(lots: Lot[]): { qty: number; costBasis: number } | null {
  const ok = lots.filter(validLot);
  const qty = ok.reduce((s, l) => s + l.qty, 0);
  if (!(qty > 0)) return null;
  const cost = ok.reduce((s, l) => s + l.qty * l.price, 0);
  return { qty: Math.round(qty * 1e6) / 1e6, costBasis: Math.round((cost / qty) * 10000) / 10000 };
}

export interface BackfillPoint {
  date: string;
  /** 市值（含按现值计的现金和没有行情的持仓） */
  value: number;
  /** 累计投入成本（同样含现金和没有行情的持仓） */
  cost: number;
}

export interface BackfillResult {
  points: BackfillPoint[];
  /** 有行情、但缺日线（还没拉或拉不到）的代码：这些不在曲线里 */
  missing: string[];
  /** 没有买入记录、当作一直持有的代码 */
  undated: string[];
  /** 最早一笔买入的日期 */
  firstLot?: string;
}

/**
 * holdings：要画的持仓（全部账户或某一个账户）
 * bars：代码 → 日线；cash：现金合计；from / to：日期范围（含两端）
 * today 的点用 livePrices（现价）而不是收盘价，这样最后一点和首屏总资产对得上。
 */
export function backfillSeries(
  holdings: Holding[],
  bars: Record<string, DailyBar[]>,
  cash: number,
  from: string,
  to: string,
  livePrices: Record<string, number> = {},
): BackfillResult {
  let constValue = Math.max(0, cash);
  let constCost = Math.max(0, cash);
  const missing = new Set<string>();
  const undated = new Set<string>();
  let firstLot: string | undefined;

  type Item = { sym: string; lots: Lot[]; undatedQty: number; undatedCost: number; closes: Map<string, number>; dates: string[] };
  const items: Item[] = [];
  for (const h of holdings) {
    if (!(h.qty > 0)) continue;
    const sym = h.symbol.toUpperCase();
    if (h.noQuote) {
      const px = h.manualPrice && h.manualPrice > 0 ? h.manualPrice : h.costBasis;
      constValue += h.qty * px;
      constCost += h.qty * h.costBasis;
      continue;
    }
    let lots = (h.lots ?? []).filter(validLot).sort((a, b) => a.date.localeCompare(b.date));
    // 买入记录比现在的股数多（后来卖了一部分）：按先进先出从最早的几笔里扣掉
    let extra = lots.reduce((s, l) => s + l.qty, 0) - h.qty;
    if (extra > 1e-9) {
      lots = lots
        .map((l) => {
          const cut = Math.min(l.qty, extra);
          extra -= cut;
          return { ...l, qty: l.qty - cut };
        })
        .filter((l) => l.qty > 1e-9);
    }
    const dated = lots.reduce((s, l) => s + l.qty, 0);
    const undatedQty = Math.max(0, h.qty - dated);
    if (undatedQty > 1e-9) undated.add(sym);
    for (const l of lots) if (!firstLot || l.date < firstLot) firstLot = l.date;
    const b = bars[sym];
    if (!b?.length) {
      missing.add(sym);
      continue;
    }
    const sorted = [...b].sort((x, y) => x.date.localeCompare(y.date));
    items.push({ sym, lots, undatedQty, undatedCost: h.costBasis, closes: new Map(sorted.map((x) => [x.date, x.close])), dates: sorted.map((x) => x.date) });
  }

  // 交易日：所有日线日期的并集，加上 today（to）
  const daySet = new Set<string>();
  for (const it of items) for (const d of it.dates) if (d >= from && d <= to) daySet.add(d);
  if (items.length || constValue > 0) daySet.add(to);
  const days = [...daySet].sort();

  const points: BackfillPoint[] = [];
  const lastClose = new Map<string, number>();
  // 先把 from 之前最后一个收盘价放好
  for (const it of items) {
    const before = it.dates.filter((d) => d < (days[0] ?? from));
    const d = before[before.length - 1];
    if (d) lastClose.set(it.sym, it.closes.get(d)!);
  }
  for (const day of days) {
    let value = constValue;
    let cost = constCost;
    let ok = true;
    for (const it of items) {
      const c = it.closes.get(day);
      if (c != null) lastClose.set(it.sym, c);
      const px = day === to && livePrices[it.sym] && livePrices[it.sym]! > 0 ? livePrices[it.sym]! : lastClose.get(it.sym);
      let qty = it.undatedQty;
      let lotCost = it.undatedQty * it.undatedCost;
      for (const l of it.lots)
        if (l.date <= day) {
          qty += l.qty;
          lotCost += l.qty * l.price;
        }
      if (qty <= 0) continue;
      // 买入当天之前没有日线（比如日线范围不够长）：这一天没法算，跳过
      if (px == null) {
        ok = false;
        break;
      }
      value += qty * px;
      cost += lotCost;
    }
    if (ok) points.push({ date: day, value: round2(value), cost: round2(cost) });
  }
  return { points, missing: [...missing], undated: [...undated], firstLot };
}

/** 需要多早的日线：最早一笔买入和 rangeStart 里更早的那个 */
export function backfillNeedsFrom(holdings: Holding[], rangeStart: string): string {
  let d = rangeStart;
  for (const h of holdings) for (const l of h.lots ?? []) if (validLot(l) && l.date < d) d = l.date;
  return d;
}
