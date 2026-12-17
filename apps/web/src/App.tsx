import { useEffect, useRef, useState } from 'react';
import { APP_NAME } from './brand';
import { useDerived } from './derived';
import { Ask } from './pages/Ask';
import { HoldingsEditor } from './pages/Holdings';
import { Settings } from './pages/Settings';
import { Portfolio } from './pages/Portfolio';
import { Analysis } from './pages/Analysis';
import { Activity } from './pages/Activity';
import { resolveLang, setLang, t, type MsgKey } from './i18n';
import { exitSample, getState, setState, updateSettings, useAppState } from './store';
import { TopBar } from './TopBar';
import { autoRefresh, readFeed, todayLocal } from './actions';
import { recordSnapshot, shouldAutoRefresh } from 'portus-core';
import { setHidden } from './format';
import { Icon, Logo } from './icons';
import { normalizeRoute } from './routes';
import { HoldingDrawer } from './pages/HoldingDrawer';
import { openHolding } from './cap';

const NAV: ReadonlyArray<{ path: string; label: MsgKey }> = [
  { path: '/', label: 'nav.assets' },
  { path: '/analysis', label: 'nav.analysis' },
  { path: '/activity', label: 'nav.activity' },
];

/** 上次尝试自动刷新的时间：出错（比如 key 失效）时也不会每 30 秒重试一次 */
let lastAttempt = 0;

/** 盘中按设置的间隔自动刷新；页面在后台时不刷，回到前台时检查一次 */
function useAutoRefresh() {
  useEffect(() => {
    const tick = () => {
      const st = getState();
      const every = st.settings.autoRefreshMin;
      if (!st.settings.finnhubKey || st.loading || every <= 0 || document.visibilityState !== 'visible') return;
      if (Date.now() - lastAttempt < Math.max(1, every) * 60000 * 0.9) return;
      const last = st.market.fetchedAt ? new Date(st.market.fetchedAt) : null;
      if (!shouldAutoRefresh(new Date(), last, every)) return;
      lastAttempt = Date.now();
      void autoRefresh();
    };
    tick();
    // 只设了数据接口、没有行情 key 时，打开页面读一次持仓
    const st0 = getState();
    if (!st0.settings.finnhubKey && st0.settings.feedUrl && st0.settings.feedOnRefresh) void readFeed();
    const id = setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
}

function useRoute(): string {
  const read = () => normalizeRoute(location.hash.replace(/^#/, ''));
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => {
      setRoute(read());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

/** 全部工具：⌘K / Ctrl K 打开，可搜索 */
const TOOLS: Array<[href: string, name: MsgKey, sub: MsgKey]> = [
  ['#/analysis/simulate', 'sub.simulate', 'tools.simSub'],
  ['#/holdings/edit', 'tools.manage', 'tools.manageSub'],
  ['#/analysis/flow', 'sub.flow', 'tools.flowSub'],
  ['#/analysis/lookthrough', 'sub.lookthrough', 'tools.ltSub'],
  ['#/analysis/risk', 'sub.risk', 'tools.riskSub'],
  ['#/analysis/correlation', 'sub.correlation', 'tools.corrSub'],
  ['#/analysis/market', 'sub.market', 'tools.marketSub'],
  ['#/analysis/options', 'sub.options', 'tools.optionsSub'],
  ['#/activity/alerts', 'sub.alerts', 'tools.alertsSub'],
  ['#/activity/plans', 'sub.plans', 'tools.plansSub'],
  ['#/activity/calendar', 'sub.calendar', 'tools.calSub'],
  ['#/activity/notes', 'sub.notes', 'tools.notesSub'],
  ['#/ask', 'nav.ask', 'tools.askSub'],
  ['#/settings', 'nav.settings', 'tools.settingsSub'],
];

function ToolsPanel({ open, onClose, holdings }: { open: boolean; onClose: () => void; holdings: Array<{ symbol: string; name: string }> }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setQ('');
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);
  const needle = q.trim().toLowerCase();
  const shown = TOOLS.filter(([, a, b]) => `${t(a)} ${t(b)}`.toLowerCase().includes(needle));
  const held = holdings.filter((h) => `${h.symbol} ${h.name}`.toLowerCase().includes(needle));
  const first = () => (document.querySelector('.toolgrid .tool') as HTMLElement | null)?.click();
  return (
    <dialog
      ref={ref}
      className="panel"
      aria-labelledby="tools-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="panel-head">
        <h2 id="tools-title">{t('tools.title')}</h2>
        <button className="ibtn" onClick={onClose} aria-label={t('top.close')}>
          <Icon name="close" />
        </button>
      </div>
      <input
        className="input toolfind"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            first();
          }
        }}
        placeholder={t('tools.find')}
        aria-label={t('tools.find')}
        autoFocus
      />
      <div className="toolgrid">
        {needle
          ? held.map((h) => (
              <button
                key={'h' + h.symbol}
                className="tool"
                onClick={() => {
                  onClose();
                  openHolding(h.symbol);
                }}
              >
                <b>{h.symbol}</b>
                <small>{h.name || t('tools.holding')}</small>
              </button>
            ))
          : null}
        {shown.map(([href, a, b]) => (
          <a key={href} className="tool" href={href} onClick={onClose}>
            <b>{t(a)}</b>
            <small>{t(b)}</small>
          </a>
        ))}
      </div>
    </dialog>
  );
}

/** 每天记一次总资产（示例数据不记）。同一天只留最后一次。 */
function useSnapshots(total: number, accounts: Record<string, number>, ok: boolean) {
  const key = JSON.stringify([total, accounts]);
  useEffect(() => {
    if (!ok || !(total > 0)) return;
    const date = todayLocal();
    const cur = getState().snapshots ?? [];
    const last = cur[cur.length - 1];
    if (last && last.date === date && last.total === Math.round(total * 100) / 100 && JSON.stringify(last.accounts) === JSON.stringify(accounts)) return;
    setState({ snapshots: recordSnapshot(cur, { date, total, accounts }) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ok]);
}

export function App() {
  const s = useAppState();
  const lang = resolveLang(s.settings.lang);
  setLang(lang);
  setHidden(s.settings.hideAmounts);
  const d = useDerived(s);
  const route = useRoute();
  const [tools, setTools] = useState(false);
  useAutoRefresh();

  const acctTotals = Object.fromEntries(d.byAccount.map((a) => [a.name, a.view.totalValue]));
  useSnapshots(d.view.totalValue, acctTotals, !s.isSample && s.holdings.length > 0);

  useEffect(() => {
    const root = document.documentElement;
    if (s.settings.theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', s.settings.theme);
    root.setAttribute('data-colors', s.settings.colorConvention);
    root.setAttribute('lang', lang === 'zh' ? 'zh-CN' : 'en');
  }, [s.settings.theme, s.settings.colorConvention, lang]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setTools(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const section = route.startsWith('/analysis') ? '/analysis' : route.startsWith('/activity') ? '/activity' : route === '/' ? '/' : '';
  const attention = d.alertHits.length > 0 || d.watchReached > 0;

  let page;
  if (route === '/holdings/edit') page = <HoldingsEditor s={s} />;
  else if (route.startsWith('/analysis')) page = <Analysis s={s} d={d} route={route} />;
  else if (route.startsWith('/activity')) page = <Activity s={s} d={d} route={route} />;
  else if (route.startsWith('/ask')) page = <Ask s={s} d={d} />;
  else if (route.startsWith('/settings')) page = <Settings s={s} />;
  else page = <Portfolio s={s} d={d} />;

  useEffect(() => {
    const name = section === '/analysis' ? t('nav.analysis') : section === '/activity' ? t('nav.activity') : section === '/' ? t('nav.assets') : '';
    document.title = name ? `${name} · ${APP_NAME}` : APP_NAME;
  }, [section, lang]);

  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>
        {t('a11y.skip')}
      </a>
      <header className="site">
        <div className="wrap top">
          <a href="#/" className="brand">
            <Logo />
            {APP_NAME}
          </a>
          <nav className="topnav" aria-label={t('nav.main')}>
            {NAV.map((n) => (
              <a key={n.path} href={`#${n.path}`} aria-current={section === n.path ? 'page' : undefined}>
                {t(n.label)}
                {n.path === '/activity' && attention ? <span className="dot" title={t('nav.attention')} /> : null}
              </a>
            ))}
          </nav>
          <div className="tools">
            {s.isSample ? <span className="sample-tag">{t('sample.tag')}</span> : null}
            <button className="search-btn" onClick={() => setTools(true)} title={t('tools.hint')} aria-label={t('tools.hint')}>
              <Icon name="search" size={17} />
              <span>{t('tools.btn')}</span>
              <kbd>⌘ K</kbd>
            </button>
            <button
              className="ibtn"
              aria-label={s.settings.hideAmounts ? t('mask.show') : t('mask.hide')}
              aria-pressed={s.settings.hideAmounts}
              title={s.settings.hideAmounts ? t('mask.show') : t('mask.hide')}
              onClick={() => updateSettings({ hideAmounts: !s.settings.hideAmounts })}
            >
              <Icon name={s.settings.hideAmounts ? 'closed' : 'eye'} size={20} />
            </button>
            <a className="ibtn" href="#/settings" aria-label={t('nav.settings')} title={t('nav.settings')} aria-current={route.startsWith('/settings') ? 'page' : undefined}>
              <Icon name="settings" size={21} />
            </a>
          </div>
        </div>
      </header>
      <div className="wrap statusline">
        <TopBar s={s} />
      </div>
      <main className="wrap main" id="main" tabIndex={-1}>
        {s.isSample && route !== '/holdings/edit' ? (
          <div className="sample-bar" role="status">
            <span>{t('sample.viewing')}</span>
            <span className="row" style={{ flexWrap: 'nowrap' }}>
              <button
                className="btn small primary"
                onClick={() => {
                  exitSample();
                  location.hash = '#/holdings/edit';
                }}
              >
                {t('sample.enter')}
              </button>
              <button
                className="btn small"
                onClick={() => {
                  exitSample();
                  location.hash = '#/';
                }}
              >
                {t('sample.exit')}
              </button>
            </span>
          </div>
        ) : null}
        {page}
      </main>
      <footer className="wrap foot-line">
        <span>
          {APP_NAME} · {t('foot.local')}
        </span>
        <a href="https://github.com/PixelBlue-LLC/portus" target="_blank" rel="noreferrer">
          GitHub
        </a>
      </footer>
      <ToolsPanel open={tools} onClose={() => setTools(false)} holdings={d.view.positions.filter((p) => !p.noQuote).map((p) => ({ symbol: p.symbol, name: p.name ?? '' }))} />
      <HoldingDrawer s={s} d={d} />
    </>
  );
}
