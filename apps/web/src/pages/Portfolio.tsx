/**
 * 资产页（2026-12 改版）：首屏总资产 + 走势，下面是持仓列表。
 * 点开一行看各账户明细、成本和盈亏，还能直接设「含 ETF 的集中度上限」（就是一条 weight_above 提醒）。
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { accountName, accountOf, backfillNeedsFrom, backfillSeries, nameIn, snapshotSeries, totalCash, type Position, type Snapshot } from 'portus-core';
import type { Derived } from '../derived';
import { isHidden, MASK, num, signedPct, signedUsd, timeLabel, usd } from '../format';
import { getLang, t } from '../i18n';
import { updateSettings, type AppState } from '../store';
import { Icon } from '../icons';
import { historyProgressText, refreshHistory, todayLocal } from '../actions';
import { capRule, exposureOf, exposurePct, isOver, openHolding } from '../cap';
import { tone } from '../ui';
import { QuoteLink } from './Sectors';
import { ValuedNote } from './Holdings';
import { Welcome } from './Today';

const RANGES: Array<{ days: number; key: 'range.w' | 'range.m' | 'range.q' | 'range.h' | 'range.y' | 'range.all' }> = [
  { days: 7, key: 'range.w' },
  { days: 31, key: 'range.m' },
  { days: 92, key: 'range.q' },
  { days: 183, key: 'range.h' },
  { days: 365, key: 'range.y' },
  { days: 0, key: 'range.all' },
];

const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** 一个点：市值，以及（按买入记录回推时）投入成本 */
type Pt = { date: string; value: number; cost?: number };

export function Portfolio({ s, d }: { s: AppState; d: Derived }) {
  const [acct, setAcct] = useState('');
  const scoped = acct ? d.byAccount.find((a) => a.name === acct) : undefined;
  if (!d.view.positions.length && !d.view.cash) return <Welcome />;
  const scope = scoped?.view ?? d.view;
  return (
    <>
      <Overview s={s} d={d} acct={scoped ? acct : ''} setAcct={setAcct} />
      <HoldingsList s={s} d={d} acct={scoped ? acct : ''} setAcct={setAcct} scopeTotal={scope.totalValue} />
    </>
  );
}

// ---------------- 首屏 ----------------

function Amount({ v }: { v: number }) {
  if (isHidden()) return <h1 className="amount">{MASK}</h1>;
  const [whole, cents] = v.toFixed(2).split('.');
  return (
    <h1 className="amount">
      ${Number(whole).toLocaleString('en-US')}
      <small>.{cents}</small>
    </h1>
  );
}

/** 示例数据的走势（虚构）：最后一天落在当前总资产上 */
function sampleSeries(total: number, today: string): Snapshot[] {
  const anchors = [17804, 18150, 17980, 18550, 18180, 18690, 18620, 19150, 19280, 18800, 18930, 19320, 19425, 19880, 19540, 19595, 19970, 20130, 19850, 20080, 19790, 19720, 20040, 20465, 20310, 20715, 20520, 20825];
  const end = new Date(`${today}T00:00:00Z`).getTime();
  const days: string[] = [];
  for (let i = 92; i >= 0; i--) {
    const dt = new Date(end - i * 864e5);
    if (dt.getUTCDay() % 6 !== 0) days.push(dt.toISOString().slice(0, 10));
  }
  const last = anchors[anchors.length - 1]!;
  return days.map((date, i) => {
    const x = (i / (days.length - 1)) * (anchors.length - 1);
    const a = Math.floor(x);
    const base = anchors[a]! + (x - a) * ((anchors[a + 1] ?? anchors[a]!) - anchors[a]!);
    const wiggle = i === days.length - 1 ? 0 : Math.sin(i * 32.7) * 109 + Math.sin(i * 2.52) * 93;
    return { date, total: Math.round(((base + wiggle) / last) * total * 100) / 100 };
  });
}

function Overview({ s, d, acct, setAcct }: { s: AppState; d: Derived; acct: string; setAcct: (a: string) => void }) {
  const lang = getLang();
  const v = acct ? d.byAccount.find((a) => a.name === acct)!.view : d.view;
  const [days, setDays] = useState(92);
  const today = todayLocal();
  const list = useMemo(() => (s.isSample ? sampleSeries(d.view.totalValue, today) : s.snapshots ?? []), [s.isSample, s.snapshots, d.view.totalValue, today]);

  // 按买入记录回推：需要 Twelve Data 日线（用户自己的 key）
  const scoped = useMemo(() => (s.isSample ? [] : s.holdings.filter((h) => !acct || accountOf(h) === acct)), [s.isSample, s.holdings, acct]);
  const cash = acct ? Math.max(0, s.cashByAccount[acct] ?? 0) : totalCash(s.cashByAccount);
  const syms = useMemo(() => [...new Set(s.holdings.filter((h) => !h.noQuote && h.qty > 0).map((h) => h.symbol.toUpperCase()))], [s.holdings]);
  const needFrom = backfillNeedsFrom(s.isSample ? [] : s.holdings, addDays(today, -365));
  const tdKey = s.settings.twelveDataKey;
  useEffect(() => {
    if (tdKey && syms.length && !s.isSample) void refreshHistory(syms, undefined, needFrom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tdKey, syms.join(','), needFrom, s.isSample]);
  const live = useMemo(() => Object.fromEntries(Object.entries(s.market.quotes).map(([k, q]) => [k, q.price])), [s.market.quotes]);
  const bf = useMemo(() => backfillSeries(scoped, s.history.bars, cash, needFrom, today, live), [scoped, s.history.bars, cash, needFrom, today, live]);
  const quotedHere = new Set(scoped.filter((h) => !h.noQuote && h.qty > 0).map((h) => h.symbol.toUpperCase()));
  const useBackfill = !s.isSample && bf.points.length >= 2 && bf.missing.length < quotedHere.size;
  const from = days > 0 ? addDays(today, -days) : '';
  const series: Pt[] = useBackfill
    ? bf.points.filter((p) => p.date >= from)
    : snapshotSeries(list, today, days, acct || undefined);
  const showChart = useBackfill || series.length >= 2 || (list.length >= 2 && !acct);
  const notes: Array<{ text: string; warn?: boolean; href?: string; link?: string }> = [];
  if (useBackfill) {
    notes.push({ text: t('bf.basis') });
    if (bf.undated.length) notes.push({ text: t('bf.undated', { n: bf.undated.length, list: bf.undated.slice(0, 4).join(lang === 'zh' ? '、' : ', ') + (bf.undated.length > 4 ? '…' : '') }), warn: true, href: '#/holdings/edit', link: t('bf.addDates') });
    if (bf.missing.length) notes.push({ text: t('bf.missing', { list: bf.missing.slice(0, 4).join(lang === 'zh' ? '、' : ', ') + (bf.missing.length > 4 ? '…' : '') }), warn: true });
  } else if (!s.isSample) {
    if (s.historyLoading) notes.push({ text: t('bf.loading') + (s.historyProgress ? historyProgressText(s.historyProgress) : '…') });
    else if (!tdKey) notes.push({ text: t('bf.needKey'), href: '#/settings', link: t('bf.toSettings') });
  }
  const base = v.totalValue - (v.dayPnl ?? 0);
  const quoted = v.positions.filter((p) => !p.noQuote);

  return (
    <section className="overview" aria-label={t('ov.aria')}>
      <div>
        <div className="ov-label">
          {d.accounts.length > 1 ? (
            <span className="asel">
              <select value={acct} onChange={(e) => setAcct(e.target.value)} aria-label={t('ov.pickAccount')}>
                <option value="">{t('ov.allAccounts')}</option>
                {d.accounts.map((a) => (
                  <option key={a} value={a}>
                    {accountName(a, lang)}
                  </option>
                ))}
              </select>
              <Icon name="down" size={16} />
            </span>
          ) : null}
          <span>{t('ov.total')}</span>
        </div>
        <Amount v={v.totalValue} />
        <div className="amtline">
          {v.dayPnl != null && quoted.length ? (
            <>
              <span className={`daily ${tone(v.dayPnl)}`}>
                <Icon name={v.dayPnl >= 0 ? 'rise' : 'fall'} size={17} />
                {signedUsd(v.dayPnl, 2)} &nbsp; {base > 0 ? signedPct((v.dayPnl / base) * 100) : ''}
              </span>
              <span className="label">{t('ov.day')}</span>
            </>
          ) : (
            <>
              <span className={`daily ${tone(v.totalPnl)}`}>
                <Icon name={v.totalPnl >= 0 ? 'rise' : 'fall'} size={17} />
                {signedUsd(v.totalPnl, 2)}
              </span>
              <span className="label">{t('ov.vsCost')}</span>
            </>
          )}
        </div>
        <Contribution v={v} />
      </div>
      {showChart ? (
        <div className="chart">
          <Chart series={series} days={days} setDays={setDays} sample={!!s.isSample} />
          <ChartNotes notes={notes} />
        </div>
      ) : (
        <div className="chart">
          <AllocationBar s={s} v={v} count={list.length} />
          <ChartNotes notes={notes} />
        </div>
      )}
    </section>
  );
}

/** 首屏「NVDA 和 MU 今日贡献 $279」：点开看每只的贡献 */
function Contribution({ v }: { v: Derived['view'] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const day = v.dayPnl != null;
  const rows = v.positions
    .map((p) => ({ p, x: day ? p.dayPnl : p.totalPnl }))
    .filter((r): r is { p: Position; x: number } => r.x != null && !r.p.noQuote);
  const ranked = rows.slice().sort((a, b) => Math.abs(b.x) - Math.abs(a.x));
  const first = ranked[0];
  if (!first || !first.x) return null;
  const second = ranked[1];
  const both = !!second && second.x * first.x > 0;
  const sum = first.x + (both ? second!.x : 0);
  const label = day
    ? t(first.x > 0 ? 'ov.contribUp' : 'ov.contribDown', { s: both ? t('ov.and', { a: first.p.symbol, b: second!.p.symbol }) : first.p.symbol, v: usd(Math.abs(sum), 2) })
    : t('ov.contribCost');
  const total = rows.reduce((a, r) => a + r.x, 0);
  return (
    <>
      <button className="explain" onClick={() => ref.current?.showModal()}>
        {label}
        <Icon name="arrow" size={15} />
      </button>
      <dialog ref={ref} className="panel narrow" aria-labelledby="contrib-title" onClick={(e) => e.target === ref.current && ref.current?.close()}>
        <div className="panel-head">
          <h2 id="contrib-title">{t(day ? 'ov.contribTitle' : 'ov.contribTitleCost')}</h2>
          <button className="ibtn" onClick={() => ref.current?.close()} aria-label={t('top.close')}>
            <Icon name="close" />
          </button>
        </div>
        <p className="small-note">{t(day ? 'ov.contribNote' : 'ov.contribNoteCost')}</p>
        {rows
          .slice()
          .sort((a, b) => b.x - a.x)
          .map((r) => (
            <div className="sumline" key={r.p.symbol}>
              <button className="linkbtn" onClick={() => { ref.current?.close(); openHolding(r.p.symbol); }}>
                {r.p.symbol}
              </button>
              <b className={tone(r.x)}>{signedUsd(r.x, 2)}</b>
            </div>
          ))}
        <div className="sumline">
          <span>{t('ov.contribTotal')}</span>
          <b className={tone(total)}>{signedUsd(total, 2)}</b>
        </div>
      </dialog>
    </>
  );
}

function ChartNotes({ notes }: { notes: Array<{ text: string; warn?: boolean; href?: string; link?: string }> }) {
  if (!notes.length) return null;
  return (
    <>
      {notes.map((n, i) => (
        <p key={i} className={`chart-note ${n.warn ? 'warn-text' : ''}`}>
          {n.text}
          {n.href ? (
            <>
              {' '}
              <a href={n.href}>{n.link}</a>
            </>
          ) : null}
        </p>
      ))}
    </>
  );
}

function AllocationBar({ s, v, count }: { s: AppState; v: Derived['view']; count: number }) {
  const parts = [...v.positions.map((p) => ({ k: p.symbol, label: p.noQuote ? (p.name ?? p.symbol) : p.symbol, value: p.marketValue })), ...(v.cash > 0 ? [{ k: '$cash', label: t('common.cash'), value: v.cash }] : [])];
  const top = parts.slice().sort((a, b) => b.value - a.value)[0];
  return (
    <>
      <div className="charthead">
        <span>{t('ov.snapshot', { n: v.positions.length })}</span>
        <a href="#/holdings/edit" className="linkbtn">
          {t('hold.edit')}
        </a>
      </div>
      <div className="alloc" aria-hidden="true">
        {parts.map((p, i) => (
          <span key={p.k} title={`${p.label} ${((p.value / v.totalValue) * 100).toFixed(1)}%`} style={{ flex: p.value, background: `hsl(${201 + ((i * 16) % 54)} 41% ${32 + ((i * 11) % 48)}%)` }} />
        ))}
      </div>
      <p className="chart-empty">
        {top ? t('ov.largest', { s: top.label, p: ((top.value / v.totalValue) * 100).toFixed(1), c: usd(v.cash) }) : null}
        <br />
        {s.isSample ? null : count >= 1 ? t('ov.chartSoon', { n: count }) : t('ov.chartStart')}
      </p>
    </>
  );
}

function dateShort(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  const md = `${Number(m)}/${Number(d)}`;
  return y === String(new Date().getFullYear()) ? md : `${md}/${y!.slice(2)}`;
}

function Chart({ series, days, setDays, sample }: { series: Pt[]; days: number; setDays: (n: number) => void; sample: boolean }) {
  const [idx, setIdx] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const n = series.length;
  const last = n - 1;
  const hasCost = series.some((p) => p.cost != null);
  const vals = series.flatMap((p) => (p.cost != null ? [p.value, p.cost] : [p.value]));
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const yOf = (v: number) => 88 - ((v - lo) / (hi - lo || 1)) * 76;
  const xOf = (i: number) => (last ? (i / last) * 98 + 1 : 50);
  const pts = series.map((p, i) => [xOf(i), yOf(p.value)] as const);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(3)} ${y.toFixed(2)}`).join('');
  // 投入成本是阶梯线：买入那天才跳
  const costD = hasCost
    ? series
        .map((p, i) => {
          const y = yOf(p.cost ?? 0).toFixed(2);
          const x = xOf(i).toFixed(3);
          return i ? `H${x}V${y}` : `M${x} ${y}`;
        })
        .join('')
    : '';
  const first = series[0];
  const lastP = series[last];
  // 有成本线时，标题写区间盈亏变化；没有时写市值涨跌
  const change = n >= 2 && first!.value > 0 ? (lastP!.value / first!.value - 1) * 100 : 0;
  const pnlNow = lastP && lastP.cost != null ? lastP.value - lastP.cost : null;
  const shown = idx == null ? null : series[idx];
  const track = (e: PointerEvent<HTMLDivElement>) => {
    const b = ref.current!.getBoundingClientRect();
    setIdx(Math.max(0, Math.min(last, Math.round((((e.clientX - b.left) / b.width - 0.01) / 0.98) * last))));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setIdx((i) => Math.max(0, Math.min(last, (i ?? last) + (e.key === 'ArrowLeft' ? -1 : 1))));
  };
  const headText = shown
    ? `${dateShort(shown.date)} · ${usd(shown.value, 2)}${shown.cost != null ? ` · ${t('bf.pnl')} ${signedUsd(shown.value - shown.cost, 2)}` : ''}`
    : pnlNow != null
      ? `${t('ov.trend')} · ${t('bf.pnl')} ${signedUsd(pnlNow, 0)}`
      : `${sample ? t('ov.sampleTrend') : t('ov.trend')} · ${signedPct(change)}`;
  const ticks = n >= 4 ? [0, 0.33, 0.66, 1].map((f) => series[Math.round(last * f)]!) : n ? [series[0]!, series[last]!] : [];
  const p = idx == null ? null : pts[idx];

  return (
    <>
      <div className="charthead">
        <span>{headText}</span>
        <div className="range" role="group" aria-label={t('ov.range')}>
          {RANGES.map((r) => (
            <button key={r.days} aria-pressed={days === r.days} onClick={() => setDays(r.days)}>
              {t(r.key)}
            </button>
          ))}
        </div>
      </div>
      {n >= 2 ? (
        <div
          className="plot"
          ref={ref}
          tabIndex={0}
          role="slider"
          aria-label={t('ov.plotAria')}
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={idx ?? last}
          aria-valuetext={series[idx ?? last] ? `${series[idx ?? last]!.date} ${usd(series[idx ?? last]!.value, 2)}` : ''}
          onPointerMove={track}
          onPointerDown={track}
          onPointerLeave={() => setIdx(null)}
          onBlur={() => setIdx(null)}
          onKeyDown={onKey}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="#75badc" stopOpacity=".32" />
                <stop offset="1" stopColor="#75badc" stopOpacity=".015" />
              </linearGradient>
            </defs>
            <path d={`M1 ${pts[0]![1]} H99`} stroke="var(--line)" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
            <path d={`${d}L99 100H1Z`} fill="url(#sea)" />
            {costD ? <path d={costD} fill="none" stroke="var(--muted)" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" strokeWidth={1.4} /> : null}
            <path d={d} fill="none" stroke="var(--rail)" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.35} />
          </svg>
          {p ? (
            <div className="cursor" style={{ left: `${p[0]}%` }}>
              <i style={{ top: `calc(${p[1]}% - 5px)` }} />
            </div>
          ) : null}
        </div>
      ) : (
        <p className="chart-empty">{t('ov.rangeEmpty')}</p>
      )}
      <div className="axis">
        {ticks.map((x, i) => (
          <span key={i}>{dateShort(x.date)}</span>
        ))}
      </div>
      {hasCost ? (
        <div className="legend">
          <span>
            <i />
            {t('bf.value')}
          </span>
          <span>
            <i className="cost" />
            {t('bf.cost')}
          </span>
        </div>
      ) : null}
    </>
  );
}

// ---------------- 持仓列表 ----------------

interface Row {
  key: string;
  symbol: string;
  label: string;
  sub: string;
  value: number;
  /** 合并 ETF 后挪进来的部分（股票）；ETF 为负 */
  moved: number;
  day: number | null;
  isEtf: boolean;
  cash?: boolean;
  p?: Position;
}

type Sort = 'none' | 'value-desc' | 'value-asc' | 'day-desc' | 'day-asc';

/** 近一个月的小走势：用 Twelve Data 日线（用户自己的 key）；没有就显示 — */
function Spark({ s, sym }: { s: AppState; sym: string }) {
  const bars = s.history.bars[sym];
  if (!bars || bars.length < 5) return <span className="muted">—</span>;
  const v = bars.slice(-22).map((b) => b.close);
  const live = s.market.quotes[sym]?.price;
  if (live && live > 0) v.push(live);
  const lo = Math.min(...v);
  const span = Math.max(...v) - lo || 1;
  const step = 88 / Math.max(1, v.length - 1);
  const d = v.map((x, i) => `${i ? 'L' : 'M'}${(i * step + 2).toFixed(1)} ${(28 - (24 * (x - lo)) / span).toFixed(1)}`).join('');
  return (
    <svg className={`spark ${tone(v[v.length - 1]! - v[0]!)}`} viewBox="0 0 92 32" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function HoldingsList({ s, d, acct, setAcct, scopeTotal }: { s: AppState; d: Derived; acct: string; setAcct: (a: string) => void; scopeTotal: number }) {
  const lang = getLang();
  const [open, setOpen] = useState('');
  const [sort, setSort] = useState<Sort>('none');
  const view = acct ? d.byAccount.find((a) => a.name === acct)!.view : d.view;
  const overlapRows = d.overlap.rows.filter((r) => r.moved !== 0);
  const canMerge = !acct && overlapRows.length > 0;
  const merged = canMerge && s.settings.mergeEtf;
  const pos = new Map(view.positions.map((p) => [p.symbol, p]));
  const hasBars = Object.keys(s.history.bars).length > 0;

  const subOf = (p: Position) => (p.noQuote ? '' : p.name || nameIn(p.theme, lang));
  let rows: Row[];
  if (merged) {
    rows = d.overlap.rows.map((r) => {
      const p = pos.get(r.symbol);
      return {
        key: r.symbol,
        symbol: r.symbol,
        label: p?.noQuote ? (p.name ?? p.symbol) : r.symbol,
        sub: r.isEtf && r.moved < 0 ? t('hl.etfRest') : p ? subOf(p) : '',
        value: r.value,
        moved: r.moved,
        day: r.dayPnl,
        isEtf: r.isEtf,
        p,
      };
    });
  } else {
    rows = view.positions.map((p) => ({
      key: p.symbol,
      symbol: p.symbol,
      label: p.noQuote ? (p.name ?? p.symbol) : p.symbol,
      sub: subOf(p),
      value: p.marketValue,
      moved: 0,
      day: p.dayPnl,
      isEtf: !!d.overlap.rows.find((r) => r.symbol === p.symbol)?.isEtf,
      p,
    }));
  }
  if (view.cash > 0) rows.push({ key: '$cash', symbol: '$', label: t('common.cash'), sub: cashSub(s, acct, lang), value: view.cash, moved: 0, day: null, isEtf: false, cash: true });
  const k = sort.startsWith('day') ? 'day' : 'value';
  const dir = sort.endsWith('asc') ? 1 : -1;
  rows.sort((a, b) => dir * (((a[k] as number | null) ?? -Infinity) - ((b[k] as number | null) ?? -Infinity)));
  const max = Math.max(...rows.map((r) => r.value), 1);
  const nextSort = (key: 'value' | 'day'): Sort => (sort === `${key}-desc` ? `${key}-asc` : `${key}-desc`);
  const arrow = (key: 'value' | 'day') => (sort === `${key}-desc` ? ' ↓' : sort === `${key}-asc` ? ' ↑' : null);

  return (
    <section aria-label={t('hl.title')} className="ledger">
      <div className="tableTitle">
        <div className="noun">
          <h2>
            {t('hl.title')} <small>{view.positions.length}</small>
          </h2>
          {acct ? (
            <button className="linkbtn" onClick={() => setAcct('')}>
              {t('ov.allAccounts')}
            </button>
          ) : canMerge ? (
            <div className="seg mode" role="group" aria-label={t('hl.modeAria')}>
              <button className={merged ? '' : 'on'} aria-pressed={!merged} onClick={() => updateSettings({ mergeEtf: false })}>
                {t('hl.direct')}
              </button>
              <button className={merged ? 'on' : ''} aria-pressed={merged} onClick={() => updateSettings({ mergeEtf: true })}>
                <Icon name="layers" size={15} />
                {t('hl.lookthrough')}
              </button>
            </div>
          ) : null}
        </div>
        <div className="actionsRow tight">
          <a className="btn subtle" href="#/holdings/edit">
            <Icon name="upload" size={16} />
            {t('hl.import')}
          </a>
          <a className="btn primary" href="#/holdings/edit" aria-label={t('hl.add')}>
            <Icon name="add" size={17} />
            <span className="hide-sm">{t('hl.add')}</span>
          </a>
        </div>
      </div>
      {merged ? (
        <p className="hint">
          <i className="stripe" />
          {t('hl.noteMerged')}
        </p>
      ) : null}
      <div className="rowgrid hcols">
        <span>{t('hl.asset')}</span>
        <span className="c-price">{t('hl.price')}</span>
        <span className="c-trend">{hasBars ? t('hl.trend') : t('hl.avg')}</span>
        <span className="c-share">{t('hl.share')}</span>
        <button onClick={() => setSort(nextSort('value'))} aria-label={t('hl.sortValue')}>
          {merged ? t('hl.estValue') : t('hl.value')}
          {arrow('value') ?? <Icon name="sort" size={12} />}
        </button>
        <button onClick={() => setSort(nextSort('day'))} aria-label={t('hl.sortDay')}>
          {t('hl.day')}
          {arrow('day') ?? <Icon name="sort" size={12} />}
        </button>
        <span />
      </div>
      {rows.map((r) => {
        const extra = merged && r.moved > 0 ? r.moved : 0;
        const expanded = open === r.key;
        const over = !acct && !r.cash && !r.isEtf && isOver(s, d, r.symbol);
        const exp = exposurePct(d, r.symbol);
        return (
          <article className="hitem" key={r.key}>
            <button className="rowgrid hrow" aria-expanded={expanded} onClick={() => setOpen(expanded ? '' : r.key)}>
              <span className="stk">
                <span className="logo" aria-hidden="true">
                  {r.cash ? '$' : r.label.slice(0, 1)}
                </span>
                <span style={{ minWidth: 0 }}>
                  <span className="sym">
                    <span className="sym-t">{r.label}</span>
                    {over ? <span className="badge-warn">{merged ? t('hl.overBadge') : t('hl.overExp', { p: exp.toFixed(1) })}</span> : null}
                  </span>
                  {over ? <span className="sm-warn">{merged ? t('hl.overBadge') : t('hl.overExp', { p: exp.toFixed(1) })}</span> : null}
                  {r.p?.noQuote ? (
                    <span className="name">
                      <ValuedNote at={r.p.valuedAt} />
                    </span>
                  ) : (
                    <span className="name">{r.sub}</span>
                  )}
                </span>
              </span>
              <span className="c-price">{r.cash || !r.p ? '—' : usd(r.p.price, r.p.price < 2 && r.p.price !== 1 ? 3 : 2)}</span>
              <span className="c-trend">{r.cash || !r.p ? '—' : hasBars ? r.p.noQuote ? '—' : <Spark s={s} sym={r.symbol} /> : usd(r.p.costBasis, 2)}</span>
              <span className="share">
                <span className="rail" aria-hidden="true">
                  <i style={{ width: `${(100 * (r.value - extra)) / max}%` }} />
                  {extra ? <i style={{ width: `${(100 * extra) / max}%` }} /> : null}
                </span>
                <span>{scopeTotal ? ((r.value / scopeTotal) * 100).toFixed(1) : '0'}%</span>
              </span>
              <span className="hval">{usd(r.value, 2)}</span>
              <span className={tone(r.day)}>{r.cash || r.day == null ? '—' : signedUsd(r.day, 2)}</span>
              <span className="chev">
                <Icon name="down" size={15} />
              </span>
            </button>
            {expanded ? (
              <div className="detail">
                <Detail s={s} d={d} r={r} acct={acct} />
              </div>
            ) : null}
          </article>
        );
      })}
      <div className="footnote">
        <span>
          {s.isSample ? t('hl.footSample') : s.market.fetchedAt ? t('hl.footQuotes', { t: timeLabel(s.market.fetchedAt) }) : t('hl.footLocal')}
          {view.positions.some((p) => p.priceSource !== 'quote' && !p.noQuote) ? ` · ${t('hl.noteNoQuote')}` : ''}
        </span>
        <a className="linkbtn" href="#/holdings/edit">
          {t('hl.manage')}
        </a>
        <a className="linkbtn" href="#/settings">
          {t('hl.backup')}
        </a>
      </div>
    </section>
  );
}

/** 现金那一行的小字：一个账户写账户名，几个账户写「N 个账户」 */
function cashSub(s: AppState, acct: string, lang: 'zh' | 'en'): string {
  if (acct) return accountName(acct, lang);
  const withCash = Object.entries(s.cashByAccount).filter(([, c]) => c > 0);
  if (withCash.length === 1) return accountName(withCash[0]![0], lang);
  return withCash.length > 1 ? t('hl.cashAccounts', { n: withCash.length }) : 'USD';
}

function Detail({ s, d, r, acct }: { s: AppState; d: Derived; r: Row; acct: string }) {
  const lang = getLang();
  if (r.cash) {
    const by = Object.entries(s.cashByAccount).filter(([a, v]) => v > 0 && (!acct || a === acct));
    return (
      <>
        <span className="sources">{by.map(([a, v]) => `${accountName(a, lang)} · ${usd(v, 2)}`).join('　/　')}</span>
        <p className="small-note" style={{ margin: 0 }}>
          {t('hl.cashNote')}
        </p>
      </>
    );
  }
  const p = r.p;
  const lots = s.holdings.filter((h) => h.symbol.toUpperCase() === r.symbol && (!acct || accountOf(h) === acct));
  const ov = d.overlap.rows.find((x) => x.symbol === r.symbol);
  const via = Object.entries(ov?.sources ?? {});
  const capped = capRule(s, r.symbol);
  const exp = exposurePct(d, r.symbol);
  const qty = lots.reduce((a, h) => a + h.qty, 0);
  return (
    <>
      {p ? (
        <div className="metricsline">
          <div>
            <small>{t('hl.held')}</small>
            {num(qty, 4)} {p.noQuote ? t('hl.units') : t('hl.shares')}
          </div>
          <div>
            <small>{t('hl.avg')}</small>
            {usd(p.costBasis, 2)}
          </div>
          <div>
            <small>{t('hl.directValue')}</small>
            {usd(p.marketValue, 2)}
          </div>
          <div>
            <small>{t('hl.unrealized')}</small>
            <span className={tone(p.totalPnl)}>
              {signedUsd(p.totalPnl, 2)} {p.totalPct != null ? <small style={{ display: 'inline' }}>{signedPct(p.totalPct)}</small> : null}
            </span>
          </div>
        </div>
      ) : null}
      <div className="split-line">
        <span className="sources">{lots.map((h) => `${accountName(accountOf(h), lang)} · ${p ? usd(h.qty * p.price, 2) : '—'}`).join('　/　')}</span>
        <button className="linkbtn" onClick={() => openHolding(r.symbol)}>
          {t('hl.details')} <Icon name="arrow" size={15} />
        </button>
      </div>
      {ov && ov.moved > 0 ? (
        <div className="via">
          {t('hl.viaLine', { d: usd(ov.direct, 2), e: usd(ov.moved, 2) })} <b>{usd(exposureOf(d, r.symbol), 2)}（{exp.toFixed(1)}%）</b>{' '}
          <span className="small-note" style={{ margin: 0 }}>
            {via.map(([e, v]) => `${e} ${usd(v)}`).join(' · ')}
          </span>
          {capped && exp > capped.value ? <span className="warn"> {t('hl.overCap', { p: capped.value })}</span> : null}
        </div>
      ) : ov && ov.moved < 0 ? (
        <div className="via">{t('hl.etfOverlap', { v: usd(-ov.moved), rest: usd(ov.value) })}</div>
      ) : null}
      <div className="actionsRow">
        <a className="linkbtn" href="#/holdings/edit">
          {t('hl.edit')}
        </a>
        {!p?.noQuote ? (
          <>
            <a className="linkbtn" href={`#/analysis/flow/${encodeURIComponent(r.symbol)}`}>
              {t('hl.sources')}
            </a>
            <a className="linkbtn" href={`#/analysis/simulate/${encodeURIComponent(r.symbol)}`}>
              {t('hl.simulate')}
            </a>
            <a className="linkbtn" href="#/activity/alerts">
              {t('hl.addAlert')}
            </a>
            <a className="linkbtn" href="#/activity/plans">
              {t('hl.plan')}
            </a>
            <span className="linkbtn">
              <QuoteLink s={s} symbol={r.symbol} />
            </span>
          </>
        ) : null}
      </div>
    </>
  );
}
