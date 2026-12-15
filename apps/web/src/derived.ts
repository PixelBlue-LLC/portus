import { useMemo } from 'react';
import {
  accountNames,
  aggregateBySymbol,
  attributionFacts,
  buildPortfolio,
  computeConcentration,
  headline,
  portfolioRisk,
  riskAlerts,
  sectorLabels,
  sortedSectors,
  subline,
  tomorrowWatch,
  totalCash,
  accountOf,
  evaluateAlerts,
  etfOverlap,
  etfTop,
  lookThrough,
  watchStatus,
} from 'portus-core';
import { resolveLang } from './i18n';
import type { AppState } from './store';

/** 从状态算出各页要用的数据。全部来自 core 的纯函数。 */
export function useDerived(s: AppState) {
  const lang = resolveLang(s.settings.lang);
  return useMemo(() => {
    const ind = s.market.industries ?? {};
    // 风险和集中度永远按跨账户合并后的真实仓位算
    const view = buildPortfolio(aggregateBySymbol(s.holdings), s.market.quotes, totalCash(s.cashByAccount), ind);
    const accounts = accountNames(s.holdings, s.cashByAccount);
    const byAccount = accounts.map((name) => ({
      name,
      view: buildPortfolio(s.holdings.filter((h) => accountOf(h) === name), s.market.quotes, s.cashByAccount[name] ?? 0, ind),
    }));
    const concentration = computeConcentration(view, s.settings.rules);
    const held = new Set(view.positions.map((p) => p.symbol));
    const today = new Date();
    const earningsSoon = Object.entries(s.market.earnings).some(([sym, d]) => held.has(sym) && Date.parse(d) - today.getTime() < 14 * 864e5);
    const risk = portfolioRisk(view, { earningsSoon });
    const sectors = sortedSectors(s.market.sectors);
    // ETF 重叠：直接持有的股票也在 ETF 前十大里时，把那部分挪到股票名下（资产页开关、资金流向图用）
    const overlap = etfOverlap(
      byAccount.flatMap(({ name, view: v }) => v.positions.map((p) => ({ account: name, symbol: p.symbol, value: p.marketValue, dayPnl: p.dayPnl }))),
      s.etfCustom,
      s.market.quotes,
    );
    // 穿透后的敞口（含只经 ETF 持有的公司），给「含 ETF」的占比提醒用
    const lt = lookThrough(view.positions, view.totalValue, s.etfCustom, (sym) => !!etfTop(sym, s.etfCustom), s.market.quotes);
    const exposure = Object.fromEntries(lt.rows.map((r) => [r.symbol, r.total]));
    const watchReached = (s.watchlist ?? []).filter((w) => w.target && watchStatus(w, s.market.quotes[w.symbol]?.price).reached).length;
    return {
      overlap,
      exposure,
      watchReached,
      view,
      accounts,
      byAccount,
      concentration,
      over: concentration.filter((c) => c.over),
      risk,
      alerts: riskAlerts(view, s.settings.rules, lang),
      sectors,
      labels: sectorLabels(sectors, lang),
      headline: headline(view, sectors, lang),
      subline: subline(view, lang),
      watch: tomorrowWatch({ view, sectors, concentration, earnings: s.market.earnings, lang }),
      facts: attributionFacts(view, sectors, s.market.news, lang),
      lang,
      newsHeld: s.market.news.filter((n) => held.has(n.symbol)),
      hasQuotes: view.positions.some((p) => p.priceSource === 'quote'),
      alertHits: evaluateAlerts(s.alerts, view, s.market.quotes, lang, exposure),
    };
  }, [s.holdings, s.cashByAccount, s.market, s.settings.rules, s.alerts, s.etfCustom, s.watchlist, lang]);
}

export type Derived = ReturnType<typeof useDerived>;
