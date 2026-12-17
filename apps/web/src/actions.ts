import { applyFeed, parseFeed, watchStatus, alertSymbols, attributionPrompt, askPrompt, etfMovers, nameIn, sectorPrompt, SECTOR_ETFS, TRANSLATE_SYSTEM_PROMPT } from 'portus-core';
import { askClaude } from './data/anthropic';
import { fetchHeadlines, fetchMarket, fetchQuotes } from './data/finnhub';
import { fetchFeedText } from './data/feed';
import { getLang, t } from './i18n';
import { getState, setState } from './store';

/** 要报价的代码：持仓（不含债券、期权等没有代码的行）+ 提醒、计划、相关性候选里的代码 */
function quoteSymbols(s: ReturnType<typeof getState>): { held: string[]; extra: string[] } {
  return {
    held: s.holdings.filter((h) => !h.noQuote).map((h) => h.symbol),
    extra: [...alertSymbols(s.alerts), ...s.plans.filter((p) => !p.archived).map((p) => p.symbol), ...s.candidates, ...(s.watchlist ?? []).map((w) => w.symbol)],
  };
}

/**
 * 从数据接口读持仓（用户自己的适配器）：同名账户整体更新，其他账户不动。
 * 返回错误文字，成功返回 null。
 */
export async function readFeed(): Promise<string | null> {
  const s = getState();
  const url = s.settings.feedUrl.trim();
  if (!url) return null;
  const at = new Date().toISOString();
  try {
    const parsed = parseFeed(await fetchFeedText(url), getLang());
    if (parsed.errors.length) {
      setState({ feedStatus: { at, ok: false, error: parsed.errors[0] } });
      return parsed.errors[0]!;
    }
    // 没写 asOf 的适配器：债券等没有行情的持仓按读取时间登记
    const accounts = parsed.accounts.map((a) => ({ ...a, holdings: a.holdings.map((h) => (h.noQuote && !h.valuedAt ? { ...h, valuedAt: at } : h)) }));
    setState((st) => {
      const next = applyFeed({ holdings: st.holdings, cash: st.cashByAccount }, accounts, { wasSample: !!st.isSample });
      return {
        holdings: next.holdings,
        cashByAccount: next.cash,
        isSample: false,
        attribution: undefined,
        feedStatus: { at, ok: true, source: parsed.source, asOf: parsed.asOf, accounts: accounts.map((a) => a.name), warnings: parsed.warnings.slice(0, 5) },
      };
    });
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    setState({ feedStatus: { at, ok: false, error: msg } });
    return msg;
  }
}

/** 顶栏的「刷新」：先读数据接口（设了的话），再刷新行情 */
export async function refreshAll(): Promise<void> {
  const s = getState();
  if (s.settings.feedUrl && s.settings.feedOnRefresh) await readFeed();
  await refreshMarket();
}

/** 完整刷新：报价、52 周区间、新闻、财报、行业。手动点「刷新」、保存持仓、每小时第一次自动刷新时用 */
export async function refreshMarket(): Promise<void> {
  const s = getState();
  if (!s.settings.finnhubKey || s.loading) return;
  setState({ loading: true });
  try {
    const { held, extra } = quoteSymbols(s);
    const r = await fetchMarket(held, s.settings.finnhubKey, s.market.industries ?? {}, extra);
    const now = new Date().toISOString();
    // 这次没拉到的（限流、网络）保留上次的，不让页面变空
    setState({
      market: {
        quotes: { ...s.market.quotes, ...r.quotes },
        sectors: r.sectors.length ? r.sectors : s.market.sectors,
        news: r.news.length ? r.news : s.market.news,
        earnings: r.earnings,
        earningsHour: r.earningsHour,
        industries: { ...s.market.industries, ...r.industries },
        errors: r.errors,
        fetchedAt: now,
        fullAt: now,
      },
      attribution: undefined,
    });
    backfillWatch();
  } catch (e) {
    setState((st) => ({ market: { ...st.market, errors: [e instanceof Error ? e.message : String(e)] } }));
  } finally {
    setState({ loading: false });
  }
}

/** 只更新报价（自动刷新用）。52 周高低沿用上次完整刷新的值 */
export async function refreshQuotes(): Promise<void> {
  const s = getState();
  if (!s.settings.finnhubKey || s.loading) return;
  setState({ loading: true });
  try {
    const { held, extra } = quoteSymbols(s);
    const r = await fetchQuotes([...held, ...extra], s.settings.finnhubKey);
    setState((st) => {
      const quotes = { ...st.market.quotes };
      for (const [sym, q] of Object.entries(r.quotes)) quotes[sym] = { ...q, high52: quotes[sym]?.high52, low52: quotes[sym]?.low52 };
      return {
        // AI 解读不作废：几分钟的价格变化不值得让用户重新花一次 AI 调用，页面上会标出解读的时间
        market: { ...st.market, quotes, sectors: r.sectors.length ? r.sectors : st.market.sectors, errors: r.errors, fetchedAt: new Date().toISOString() },
      };
    });
    backfillWatch();
  } catch (e) {
    setState((st) => ({ market: { ...st.market, errors: [e instanceof Error ? e.message : String(e)] } }));
  } finally {
    setState({ loading: false });
  }
}

/**
 * 观望列表：还没有起点价的，用刚拉到的报价补上；第一次到达用户设的目标价时记下时间。
 */
function backfillWatch() {
  setState((st) => {
    const list = st.watchlist ?? [];
    let changed = false;
    const next = list.map((w) => {
      const q = st.market.quotes[w.symbol];
      if (!q) return w;
      let x = w;
      if (x.addedPrice == null) x = { ...x, addedPrice: q.price };
      if (!x.reachedAt && watchStatus(x, q.price).reached) x = { ...x, reachedAt: new Date().toISOString() };
      if (x !== w) changed = true;
      return x;
    });
    return changed ? { watchlist: next } : {};
  });
}

/** 板块成分股的报价：点开板块时按需拉，5 分钟内拉过的不重复拉 */
const pickedAt = new Map<string, number>();
export async function refreshSymbols(symbols: string[]): Promise<string | null> {
  const s = getState();
  if (!s.settings.finnhubKey) return null;
  const now = Date.now();
  const todo = [...new Set(symbols.map((x) => x.toUpperCase()))].filter((x) => !s.market.quotes[x] || now - (pickedAt.get(x) ?? 0) > 5 * 60000);
  if (!todo.length) return null;
  try {
    const r = await fetchQuotes(todo, s.settings.finnhubKey, false);
    for (const x of todo) pickedAt.set(x, now);
    setState((st) => {
      const quotes = { ...st.market.quotes };
      for (const [sym, q] of Object.entries(r.quotes)) quotes[sym] = { ...q, high52: quotes[sym]?.high52, low52: quotes[sym]?.low52 };
      return { market: { ...st.market, quotes } };
    });
    backfillWatch();
    return r.errors[0] ?? null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/**
 * 板块 AI 解读：板块今天的涨跌 + 前十大里贡献最大的几只 + 这几只最近两天的新闻标题。
 * 用户自己的 Anthropic key；结果按板块存在本地。
 */
export async function explainSector(etf: string, changePct: number): Promise<void> {
  const s = getState();
  const m = etfMovers(etf, s.market.quotes, s.etfCustom);
  if (!m) return;
  const top = m.rows.filter((r) => r.contribution != null).slice(0, 5);
  const news = s.settings.finnhubKey ? await fetchHeadlines(top.slice(0, 3).map((r) => r.symbol), s.settings.finnhubKey) : {};
  const lang = getLang();
  const prompt = sectorPrompt({ etf, name: nameIn(SECTOR_ETFS[etf] ?? etf, lang), changePct, movers: top, news, coveredPct: m.coveredPct }, lang);
  const r = await askClaude(s.settings.anthropicKey, s.settings.aiModel, [{ role: 'user', content: prompt }]);
  setState((st) => ({ sectorNotes: { ...st.sectorNotes, [etf]: { text: r.text, at: new Date().toISOString() } } }));
}

/** 自动刷新：距上次完整刷新超过一小时就做完整刷新，否则只拉报价 */
export function autoRefresh(): Promise<void> {
  const fullAt = getState().market.fullAt;
  const old = !fullAt || Date.now() - Date.parse(fullAt) > 60 * 60000;
  // 每小时一次的完整刷新顺便读数据接口；5 分钟一次的报价刷新不读
  return old ? refreshAll() : refreshQuotes();
}

export async function runAttribution(facts: string): Promise<void> {
  const s = getState();
  const r = await askClaude(s.settings.anthropicKey, s.settings.aiModel, [{ role: 'user', content: attributionPrompt(facts, getLang()) }]);
  setState({ attribution: { text: r.text, at: new Date().toISOString() } });
}

export async function sendChat(question: string, facts: string): Promise<void> {
  const s = getState();
  const history = s.chat.slice(-6);
  const nextChat = [...s.chat, { role: 'user' as const, text: question }];
  setState({ chat: nextChat });
  try {
    const messages = [
      ...history.map((m) => ({ role: m.role, content: m.text })),
      { role: 'user' as const, content: askPrompt(question, facts, getLang()) },
    ];
    const r = await askClaude(s.settings.anthropicKey, s.settings.aiModel, messages);
    setState({ chat: [...nextChat, { role: 'assistant', text: r.text }] });
  } catch (e) {
    setState({ chat: [...nextChat, { role: 'assistant', text: t('chat.error', { e: e instanceof Error ? e.message : String(e) }) }] });
  }
}

/** 最多缓存多少条译文，旧的先丢 */
const MAX_TRANSLATIONS = 400;

/**
 * 把还没翻译的新闻标题翻成中文，用用户自己的 Anthropic key。
 * 翻译结果只存在本地；失败时保留原文，返回错误信息给页面显示。
 */
export async function translateTitles(titles: string[]): Promise<string | null> {
  const s = getState();
  if (!s.settings.anthropicKey || s.translating) return null;
  const done = s.translations ?? {};
  const todo = [...new Set(titles)].filter((x) => x && !done[x]).slice(0, 12);
  if (!todo.length) return null;
  setState({ translating: true });
  try {
    const r = await askClaude(s.settings.anthropicKey, s.settings.aiModel, [{ role: 'user', content: JSON.stringify(todo) }], {
      system: TRANSLATE_SYSTEM_PROMPT,
      maxTokens: 4000,
      // 这里是翻译第三方新闻，不是 AI 的建议；原文里的措辞照实翻译
      checkAdvice: false,
    });
    const json = r.text.slice(r.text.indexOf('['), r.text.lastIndexOf(']') + 1);
    const out = JSON.parse(json) as unknown;
    if (!Array.isArray(out) || out.length !== todo.length) throw new Error('bad translation format');
    const merged = { ...(getState().translations ?? {}) };
    todo.forEach((src, i) => {
      const zh = out[i];
      if (typeof zh === 'string' && zh.trim()) merged[src] = zh.trim();
    });
    const keys = Object.keys(merged);
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_TRANSLATIONS))) delete merged[k];
    setState({ translations: merged });
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  } finally {
    setState({ translating: false });
  }
}

/** 本地日期 YYYY-MM-DD（按浏览器所在时区） */
export function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * 拉日线：只拉今天还没拉过的代码。没有 Twelve Data key 时什么也不做。
 * from：至少要覆盖到哪天（资产页按买入日期回推走势时要更早的日线）；今天拉过、但不够早的也重拉。
 * onProgress 用来在页面上显示「第几批」。
 */
/** 拉日线还要多久（分钟）：免费档每分钟 8 只，第一批不用等 */
export function historyEtaMin(p: { done: number; total: number }): number {
  const left = Math.ceil(Math.max(0, p.total - p.done) / 8);
  return p.done === 0 ? Math.max(0, left - 1) : left;
}

/** 状态行和走势图下面共用的进度文字 */
export function historyProgressText(p: { done: number; total: number }): string {
  const eta = historyEtaMin(p);
  return `${t('hist.progress', { done: p.done, total: p.total })} · ${eta < 1 ? t('hist.soon') : t('hist.eta', { n: eta })}`;
}

export async function refreshHistory(symbols: string[], onProgress?: (done: number, total: number) => void, from?: string): Promise<void> {
  const s = getState();
  const key = s.settings.twelveDataKey;
  if (!key || s.historyLoading) return;
  const today = todayLocal();
  const covers = s.history.coversFrom ?? {};
  const todo = [...new Set(symbols.map((x) => x.toUpperCase()))].filter((x) => s.history.fetchedOn[x] !== today || (from && (covers[x] ?? '9999') > from));
  if (!todo.length) return;
  setState({ historyLoading: true, historyProgress: { done: 0, total: todo.length } });
  const progress = (done: number, total: number) => {
    setState({ historyProgress: { done, total } });
    onProgress?.(done, total);
  };
  try {
    const { fetchDaily, barsSince, HISTORY_DAYS } = await import('./data/twelvedata');
    const size = from ? barsSince(from, today) : HISTORY_DAYS;
    // 这次请求大约覆盖到哪天（按日历天估，用来判断下次要不要重拉）
    const reach = new Date(Date.parse(`${today}T00:00:00Z`) - Math.floor(((size - 15) * 7) / 5) * 864e5).toISOString().slice(0, 10);
    const r = await fetchDaily(todo, key, progress, size);
    setState((st) => {
      const fetchedOn = { ...st.history.fetchedOn };
      const coversFrom = { ...(st.history.coversFrom ?? {}) };
      for (const sym of Object.keys(r.bars)) {
        fetchedOn[sym] = today;
        coversFrom[sym] = from && from > reach ? from : reach;
      }
      return { history: { bars: { ...st.history.bars, ...r.bars }, fetchedOn, coversFrom, errors: r.errors } };
    });
  } finally {
    setState({ historyLoading: false, historyProgress: undefined });
  }
}
