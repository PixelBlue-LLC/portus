/**
 * 资产页（2026-12 改版）：首屏总资产 + 走势，下面是持仓列表。
 * 点开一行看各账户明细、成本和盈亏，还能直接设「含 ETF 的集中度上限」（就是一条 weight_above 提醒）。
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { accountName, accountOf, backfillNeedsFrom, backfillSeries, nameIn, snapshotSeries, totalCash, type Position, type Snapshot } from 'portus-core';
import type { Derived } from '../derived';
import { isHidden, MASK, num, signedPct, signedUsd, timeLabel, usd } from '../format';
import { getLang, t } from '../i18n';
import { setState, updateSettings, type AppState } from '../store';
import { Icon } from '../icons';
import { refreshHistory, todayLocal } from '../actions';
import { tone } from '../ui';
import { QuoteLink } from './Sectors';
import { ValuedNote } from './Holdings';
import { Welcome } from './Today';

const RANGES: Array<{ days: number; key: 'range.w' | 'range.m' | 'range.q' | 'range.y' | 'range.all' }> = [
  { days: 7, key: 'range.w' },
  { days: 31, key: 'range.m' },
  { days: 92, key: 'range.q' },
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
    if (s.historyLoading) notes.push({ text: t('bf.loading') });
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
                {signedUsd(v.dayPnl, 2)} &nbsp; {base > 0 ? signedPct((v.dayPnl / base) * 100) : ''}
              </span>
              <span className="label">{t('ov.day')}</span>
            </>
          ) : (
            <>
              <span className={`daily ${tone(v.totalPnl)}`}>{signedUsd(v.totalPnl, 2)}</span>
              <span className="label">{t('ov.vsCost')}</span>
            </>
          )}
        </div>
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

function HoldingsList({ s, d, acct, setAcct, scopeTotal }: { s: AppState; d: Derived; acct: string; setAcct: (a: string) => void; scopeTotal: number }) {
  const lang = getLang();
  const [open, setOpen] = useState('');
  const [sort, setSort] = useState<Sort>('none');
  const view = acct ? d.byAccount.find((a) => a.name === acct)!.view : d.view;
  const overlapRows = d.overlap.rows.filter((r) => r.moved !== 0);
  const canMerge = !acct && overlapRows.length > 0;
  const merged = canMerge && s.settings.mergeEtf;
  const pos = new Map(view.positions.map((p) => [p.symbol, p]));

  const subOf = (p: Position) => (p.noQuote ? '' : p.name || nameIn(p.theme, lang));
  let rows: Row[];
  if (merged) {
    rows = d.overlap.rows.map((r) => {
      const p = pos.get(r.symbol) ?? view.positions.find((x) => x.symbol === r.symbol);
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
  if (sort !== 'none') {
    const k = sort.startsWith('value') ? 'value' : 'day';
    const dir = sort.endsWith('desc') ? -1 : 1;
    rows.sort((a, b) => dir * (((a[k] as number | null) ?? -Infinity) - ((b[k] as number | null) ?? -Infinity)));
  }
  if (view.cash > 0) rows.push({ key: '$cash', symbol: '$', label: t('common.cash'), sub: cashSub(s, acct, lang), value: view.cash, moved: 0, day: null, isEtf: false, cash: true });
  const max = Math.max(...rows.map((r) => r.value), 1);

  const label = acct ? t('hl.items', { n: view.positions.length }) : merged ? t('hl.mergedN', { v: usd(d.overlap.movedTotal) }) : canMerge ? t('hl.overlapN', { n: overlapRows.filter((r) => !r.isEtf).length }) : t('hl.items', { n: view.positions.length });
  const nextSort = (k: 'value' | 'day'): Sort => (sort === `${k}-desc` ? `${k}-asc` : `${k}-desc`);

  return (
    <section aria-label={t('hl.title')}>
      <div className="tableTitle">
        <div className="noun">
          <h2>{t('hl.title')}</h2>
          <span className="label">{label}</span>
        </div>
        <div className="actionsRow">
          {s.settings.feedUrl && s.feedStatus?.ok ? <span className="label">{t('feed.inUse', { s: s.feedStatus.source ? t('feed.okSource', { s: s.feedStatus.source }) : '', t: timeLabel(s.feedStatus.at) })}</span> : null}
          <a className="linkbtn" href="#/holdings/edit">
            {t('hl.importEdit')}
          </a>
          {acct ? (
            <button className="linkbtn" onClick={() => setAcct('')}>
              {t('ov.allAccounts')}
            </button>
          ) : canMerge ? (
            <button className="toggle" role="switch" aria-checked={merged} onClick={() => updateSettings({ mergeEtf: !merged })}>
              {t('hl.merge')}
              <span className="switch" />
            </button>
          ) : null}
        </div>
      </div>
      <div className="hgrid hcols">
        <span>{t('hl.asset')}</span>
        <span>{t('hl.share')}</span>
        <button onClick={() => setSort(nextSort('value'))} aria-label={t('hl.sortValue')}>
          {merged ? t('hl.estValue') : t('hl.value')}
          <Icon name="sort" size={13} />
        </button>
        <button onClick={() => setSort(nextSort('day'))} aria-label={t('hl.sortDay')}>
          {t('hl.day')}
          <Icon name="sort" size={13} />
        </button>
        <span />
      </div>
      {rows.map((r) => {
        const extra = merged && r.moved > 0 ? r.moved : 0;
        const expanded = open === r.key;
        const capOver = !r.cash && !r.isEtf && isOver(s, d, r.symbol);
        return (
          <div className="hitem" key={r.key}>
            <button className="hgrid hrow" aria-expanded={expanded} onClick={() => setOpen(expanded ? '' : r.key)}>
              <span className="stk">
                <span className="logo" aria-hidden="true">
                  {r.cash ? '$' : r.label.slice(0, 1)}
                </span>
                <span style={{ minWidth: 0 }}>
                  <span className="sym">{r.label}</span>
                  {r.p?.noQuote ? (
                    <span className="name">
                      <ValuedNote at={r.p.valuedAt} />
                    </span>
                  ) : (
                    <span className="name">{r.sub}</span>
                  )}
                </span>
              </span>
              <span className="share">
                <span className="rail" aria-hidden="true">
                  <i style={{ width: `${(100 * (r.value - extra)) / max}%` }} />
                  {extra ? <i style={{ width: `${(100 * extra) / max}%` }} /> : null}
                </span>
                <span className={capOver ? 'warn' : ''}>{scopeTotal ? ((r.value / scopeTotal) * 100).toFixed(1) : '0'}%</span>
              </span>
              <span className="hval">{usd(r.value, 2)}</span>
              <span className={tone(r.day)}>{r.cash || r.day == null ? '—' : signedUsd(r.day, 2)}</span>
              <span className="chev">
                <Icon name="down" size={17} />
              </span>
            </button>
            {expanded ? (
              <div className="detail">
                <Detail s={s} d={d} r={r} acct={acct} merged={merged} />
              </div>
            ) : null}
          </div>
        );
      })}
      <p className="small-note">
        {merged ? (
          <>
            <i className="stripe" />
            {t('hl.noteMerged')}
          </>
        ) : (
          t('hl.note')
        )}
        {view.positions.some((p) => p.priceSource !== 'quote' && !p.noQuote) ? ` ${t('hl.noteNoQuote')}` : ''}
      </p>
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

const capId = (sym: string) => `cap-${sym}`;
const capRule = (s: AppState, sym: string) => s.alerts.find((a) => a.id === capId(sym));
/** 含 ETF 的敞口占总资产 % */
const exposurePct = (d: Derived, sym: string) => (d.view.totalValue ? ((d.exposure[sym] ?? 0) / d.view.totalValue) * 100 : 0);
function isOver(s: AppState, d: Derived, sym: string): boolean {
  const r = capRule(s, sym);
  return !!r && exposurePct(d, sym) > r.value;
}

function setCap(sym: string, value: number | null) {
  setState((st) => {
    const rest = st.alerts.filter((a) => a.id !== capId(sym));
    return { alerts: value == null ? rest : [...rest, { id: capId(sym), type: 'weight_above', symbol: sym, value, viaEtf: true }] };
  });
}

function Detail({ s, d, r, acct, merged }: { s: AppState; d: Derived; r: Row; acct: string; merged: boolean }) {
  const lang = getLang();
  if (r.cash) {
    const by = Object.entries(s.cashByAccount).filter(([a, v]) => v > 0 && (!acct || a === acct));
    return (
      <>
        <div className="lots">
          {by.map(([a, v]) => (
            <span key={a}>
              {accountName(a, lang)} · {usd(v, 2)}
            </span>
          ))}
        </div>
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
  return (
    <>
      <div className="lots">
        {lots.map((h, i) => (
          <span key={i}>
            {accountName(accountOf(h), lang)} · {num(h.qty, 4)} {t('hl.shares')} × {p ? usd(p.price, 2) : '—'}
          </span>
        ))}
      </div>
      {p ? (
        <div className="dgrid">
          <div>
            <span className="label">{t('hl.price')}</span>
            <b>{usd(p.price, 2)}</b>
            <span className={`label ${tone(p.dayChange)}`}>{p.dayChange != null ? `${signedUsd(p.dayChange, 2)} · ${signedPct(p.dayPct ?? 0)}` : p.priceSource === 'quote' ? '—' : t(p.priceSource === 'manual' ? 'hold.priceImport' : 'hold.priceCost')}</span>
          </div>
          <div>
            <span className="label">{t('hl.value')}</span>
            <b>{usd(p.marketValue, 2)}</b>
            <span className={`label ${tone(p.dayPnl)}`}>{p.dayPnl != null ? `${t('hl.day')} ${signedUsd(p.dayPnl, 2)}` : ' '}</span>
          </div>
          <div>
            <span className="label">{t('hl.cost')}</span>
            <b>{usd(p.cost, 2)}</b>
            <span className="label">
              {t('hl.avg')} {usd(p.costBasis, 2)}
            </span>
          </div>
          <div>
            <span className="label">{t('hl.unrealized')}</span>
            <b className={tone(p.totalPnl)}>{signedUsd(p.totalPnl, 2)}</b>
            <span className={`label ${tone(p.totalPct)}`}>{p.totalPct != null ? signedPct(p.totalPct) : '—'}</span>
          </div>
          {p.high52 && p.low52 ? (
            <div>
              <span className="label">{t('hl.range52')}</span>
              <b>
                {usd(p.low52, 2)} – {usd(p.high52, 2)}
              </b>
            </div>
          ) : null}
        </div>
      ) : null}
      {ov && ov.moved !== 0 ? (
        <p className="small-note" style={{ margin: 0 }}>
          {ov.isEtf
            ? t('hl.etfOverlap', { v: usd(-ov.moved), rest: usd(ov.value) })
            : t('hl.viaEtf', { d: usd(ov.direct), via: via.map(([e, v]) => `${e} ${usd(v)}`).join(lang === 'zh' ? '、' : ', '), p: exp.toFixed(1) })}
          {merged ? '' : ` ${t('hl.mergeHint')}`}
        </p>
      ) : !r.isEtf && d.exposure[r.symbol] && d.exposure[r.symbol]! > (p?.marketValue ?? 0) + 0.01 ? (
        <p className="small-note" style={{ margin: 0 }}>
          {t('hl.exposure', { p: exp.toFixed(1) })}
        </p>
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
            <a className="linkbtn" href="#/activity/alerts">
              {t('hl.addAlert')}
            </a>
            <a className="linkbtn" href="#/activity/plans">
              {t('hl.plan')}
            </a>
            <a className="linkbtn" href={`#/analysis/options`}>
              {t('hl.options')}
            </a>
            <span className="linkbtn">
              <QuoteLink s={s} symbol={r.symbol} />
            </span>
          </>
        ) : null}
      </div>
      {!r.isEtf && !p?.noQuote ? (
        <div className="caprow">
          <div className="row" style={{ gap: 12 }}>
            <button className="toggle" role="switch" aria-checked={!!capped} onClick={() => setCap(r.symbol, capped ? null : Math.max(5, Math.ceil(exp)))}>
              {t('hl.cap')}
              <span className="switch" />
            </button>
            {capped ? (
              <span className={`label ${exp > capped.value ? 'warn' : ''}`} aria-live="polite">
                {exp > capped.value ? t('hl.capOver', { p: exp.toFixed(1), d: (exp - capped.value).toFixed(1) }) : t('hl.capOk', { p: exp.toFixed(1) })}
              </span>
            ) : null}
          </div>
          {capped ? (
            <label className="limit">
              {t('hl.capLimit')}
              <input type="range" min={5} max={100} step={0.5} value={capped.value} onChange={(e) => setCap(r.symbol, Number(e.target.value))} />
              <output>{capped.value}%</output>
            </label>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
