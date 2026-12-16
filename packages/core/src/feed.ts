/**
 * Portus 数据接口（feed）：Portus 自己不接任何券商或数据商，只规定一种持仓数据格式。
 * 任何程序（用户自己写的「适配器」）只要输出这种 JSON，Portus 就能导入，或者从用户填的地址读取。
 * 格式说明见 docs/DATA-FEED.md，这里的校验和那份文档保持一致。
 */
import { applyImport, type CashByAccount } from './accounts';
import type { Lang } from './lang';
import type { Holding } from './types';
import { validLot } from './backfill';

export const FEED_VERSION = 1;
const MAX_ACCOUNTS = 50;
const MAX_HOLDINGS = 2000;
/** 每个持仓最多读多少笔买入记录 */
const MAX_LOTS = 500;
const TICKER = /^[A-Z][A-Z0-9.\-/]{0,9}$/;

export interface FeedAccount {
  name: string;
  cash?: number;
  holdings: Holding[];
}

export interface ParsedFeed {
  source?: string;
  /** 适配器读取数据的时间（ISO） */
  asOf?: string;
  accounts: FeedAccount[];
  /** 整份数据用不了的原因（格式不对、版本不认识）；有错误时 accounts 为空 */
  errors: string[];
  /** 跳过的行、自动补的值 */
  warnings: string[];
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const r4 = (v: number) => Math.round(v * 10000) / 10000;

export function parseFeed(input: unknown, lang: Lang = 'zh'): ParsedFeed {
  const zh = lang === 'zh';
  const fail = (zhMsg: string, enMsg: string): ParsedFeed => ({ accounts: [], errors: [zh ? zhMsg : enMsg], warnings: [] });
  let data = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input);
    } catch {
      return fail('不是有效的 JSON', 'Not valid JSON');
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('最外层应该是一个对象 { … }', 'The top level must be an object { … }');
  const d = data as Record<string, unknown>;
  if (d.portus !== FEED_VERSION)
    return fail(`缺少 "portus": ${FEED_VERSION}，或者版本不认识（这个 Portus 认 ${FEED_VERSION}）`, `Missing "portus": ${FEED_VERSION}, or an unknown version (this Portus reads version ${FEED_VERSION})`);
  if (!Array.isArray(d.accounts) || !d.accounts.length) return fail('"accounts" 应该是至少有一个账户的数组', '"accounts" must be an array with at least one account');
  if (d.accounts.length > MAX_ACCOUNTS) return fail(`账户太多（最多 ${MAX_ACCOUNTS} 个）`, `Too many accounts (at most ${MAX_ACCOUNTS})`);

  const warnings: string[] = [];
  const accounts: FeedAccount[] = [];
  const seen = new Set<string>();
  let total = 0;
  d.accounts.forEach((a, ai) => {
    const acc = (a ?? {}) as Record<string, unknown>;
    const name = str(acc.name);
    if (!name) return warnings.push(zh ? `第 ${ai + 1} 个账户没有 "name"，跳过` : `Account ${ai + 1} has no "name"; skipped`);
    if (seen.has(name)) return warnings.push(zh ? `账户「${name}」重复出现，只用第一个` : `Account "${name}" appears twice; using the first`);
    seen.add(name);
    const cash = acc.cash == null ? undefined : num(acc.cash);
    if (acc.cash != null && cash == null) warnings.push(zh ? `「${name}」的 "cash" 不是数字，忽略` : `"cash" in "${name}" is not a number; ignored`);
    const rows = Array.isArray(acc.holdings) ? acc.holdings : [];
    if (acc.holdings != null && !Array.isArray(acc.holdings)) warnings.push(zh ? `「${name}」的 "holdings" 应该是数组` : `"holdings" in "${name}" must be an array`);
    const holdings: Holding[] = [];
    rows.forEach((row, hi) => {
      if (total >= MAX_HOLDINGS) return;
      const h = (row ?? {}) as Record<string, unknown>;
      const where = zh ? `「${name}」第 ${hi + 1} 行` : `"${name}" row ${hi + 1}`;
      const symbol = str(h.symbol);
      const qty = num(h.qty);
      if (!symbol) return warnings.push(zh ? `${where}没有 "symbol"，跳过` : `${where} has no "symbol"; skipped`);
      if (qty == null || qty <= 0) return warnings.push(zh ? `${where}（${symbol}）的 "qty" 不是正数，跳过` : `${where} (${symbol}): "qty" is not a positive number; skipped`);
      const price = num(h.price);
      const mv = num(h.marketValue);
      const avg = num(h.avgCost);
      const tot = num(h.totalCost);
      // 没有股票代码的（债券、期权合约等）不拉行情，价格用市值 ÷ 数量
      const noQuote = h.noQuote === true || !TICKER.test(symbol.toUpperCase());
      const unitValue = mv != null && mv > 0 ? mv / qty : price != null && price > 0 ? price : null;
      if (noQuote && unitValue == null) return warnings.push(zh ? `${where}（${symbol}）没有行情，需要 "marketValue" 或 "price"，跳过` : `${where} (${symbol}) has no live price and needs "marketValue" or "price"; skipped`);
      let cost = avg != null && avg > 0 ? avg : tot != null && tot > 0 ? tot / qty : null;
      if (cost == null) {
        cost = unitValue;
        if (cost == null) return warnings.push(zh ? `${where}（${symbol}）缺少成本（"avgCost" 或 "totalCost"），跳过` : `${where} (${symbol}) has no cost ("avgCost" or "totalCost"); skipped`);
        warnings.push(zh ? `${where}（${symbol}）没有成本，暂时按现价算` : `${where} (${symbol}) has no cost; using the price for now`);
      }
      const out: Holding = { symbol: noQuote ? symbol : symbol.toUpperCase(), qty, costBasis: r4(cost), account: name };
      const label = str(h.name);
      if (label) out.name = label;
      if (noQuote) {
        out.noQuote = true;
        out.manualPrice = r4(unitValue!);
        if (!out.name) out.name = symbol;
        if (str(d.asOf)) out.valuedAt = str(d.asOf);
      } else if (price != null && price > 0) out.manualPrice = r4(price);
      // 可选：每笔买入 [{date, qty, price}]，资产页的走势按这些日期往回推
      if (h.lots != null && !noQuote) {
        const raw = Array.isArray(h.lots) ? h.lots.slice(0, MAX_LOTS) : [];
        const lots = raw
          .map((l) => {
            const x = (l ?? {}) as Record<string, unknown>;
            return { date: str(x.date).slice(0, 10), qty: num(x.qty) ?? NaN, price: num(x.price) ?? NaN };
          })
          .filter(validLot);
        if (lots.length < raw.length || !Array.isArray(h.lots))
          warnings.push(zh ? `${where}（${symbol}）有 ${Array.isArray(h.lots) ? raw.length - lots.length : 1} 条 "lots" 格式不对，忽略` : `${where} (${symbol}): ${Array.isArray(h.lots) ? raw.length - lots.length : 1} "lots" entries are invalid; ignored`);
        if (lots.length) out.lots = lots;
      }
      holdings.push(out);
      total++;
    });
    accounts.push({ name, ...(cash != null ? { cash } : {}), holdings });
  });
  if (total >= MAX_HOLDINGS) warnings.push(zh ? `持仓太多，只读了前 ${MAX_HOLDINGS} 行` : `Too many holdings; read the first ${MAX_HOLDINGS}`);
  if (!accounts.length) return { accounts: [], errors: [zh ? '没有可用的账户' : 'No usable accounts'], warnings };
  return { ...(str(d.source) ? { source: str(d.source) } : {}), ...(str(d.asOf) ? { asOf: str(d.asOf) } : {}), accounts, errors: [], warnings };
}

/**
 * 把读到的账户放进现有持仓：同名账户整体替换（等于重新导入这个账户），其他账户不动。
 * 正在看示例数据时，示例数据整个丢掉。
 */
export function applyFeed(
  current: { holdings: Holding[]; cash: CashByAccount },
  accounts: FeedAccount[],
  opts: { wasSample?: boolean } = {},
): { holdings: Holding[]; cash: CashByAccount } {
  let state = current;
  accounts.forEach((a, i) => {
    const r = applyImport(state, { holdings: a.holdings, ...(a.cash != null ? { cash: a.cash } : {}) }, { mode: 'add', account: a.name, wasSample: !!opts.wasSample && i === 0 });
    state = { holdings: r.holdings, cash: r.cash };
  });
  return state;
}
