/**
 * 分析页（2026-12 改版）：资金流向 / 穿透明细 / 风险 / 相关性 / 市场 / 期权，二级导航在标题下面。
 * 资金流向是新做的：每个账户的钱落在哪些持仓上（ETF 和直接持股重叠的部分已合到股票名下）。
 */
import { useEffect, useRef, useState } from 'react';
import { accountName, riskBandName, simulateScenario, themeBreakdown, nameIn, RISK_WEIGHTS, type ScenarioKind } from 'portus-core';
import type { Derived } from '../derived';
import { signedPct, signedUsd, usd } from '../format';
import { getLang, t, type MsgKey } from '../i18n';
import { newId, setState, type AppState } from '../store';
import { Icon } from '../icons';
import { capRule, exposureOf, exposurePct, openHolding } from '../cap';
import { Bars, exposureItems } from './HoldingDrawer';
import { Card, ConcRow, Money, Tile, tone } from '../ui';
import { CorrelationCard, LookThroughCard } from './Risk';
import { Market } from './Market';
import { Options } from './Options';

const SUBS: Array<{ key: string; label: MsgKey }> = [
  { key: 'flow', label: 'sub.flow' },
  { key: 'lookthrough', label: 'sub.lookthrough' },
  { key: 'risk', label: 'sub.risk' },
  { key: 'correlation', label: 'sub.correlation' },
  { key: 'market', label: 'sub.market' },
  { key: 'options', label: 'sub.options' },
];

export function PageTop({ title, sub, subs, base, active, action }: { title: string; sub?: string; subs: Array<{ key: string; label: MsgKey }>; base: string; active: string; action?: React.ReactNode }) {
  return (
    <section className="page-top">
      <div className="between">
        <div>
          <h1>{title}</h1>
          {sub ? <p className="label" style={{ margin: '4px 0 0' }}>{sub}</p> : null}
        </div>
        {action}
      </div>
      <nav className="subnav" aria-label={title}>
        {subs.map((x) => (
          <a key={x.key} href={`#${base}${x.key ? '/' + x.key : ''}`} aria-current={active === x.key ? 'page' : undefined}>
            {t(x.label)}
          </a>
        ))}
      </nav>
    </section>
  );
}

export function Analysis({ s, d, route }: { s: AppState; d: Derived; route: string }) {
  const parts = route.split('/').filter(Boolean); // ['analysis', sub, arg]
  const simulate = parts[1] === 'simulate';
  const sub = SUBS.find((x) => x.key === parts[1]) ?? SUBS[0]!;
  const arg = parts[2] ? decodeURIComponent(parts[2]) : '';
  const empty = !d.view.positions.length && !d.view.cash;
  let body;
  if (empty && sub.key !== 'market' && sub.key !== 'options')
    body = (
      <div className="inset">
        {t('risk.emptyTitle')} <a href="#/holdings/edit">{t('welcome.enter')}</a>
      </div>
    );
  else if (simulate) body = <SimulateView d={d} initial={arg} />;
  else if (sub.key === 'flow') body = <FlowView s={s} d={d} initial={arg} />;
  else if (sub.key === 'lookthrough') body = <LookThroughCard s={s} d={d} />;
  else if (sub.key === 'risk') body = <RiskView d={d} />;
  else if (sub.key === 'correlation') body = <CorrelationCard s={s} d={d} />;
  else if (sub.key === 'market') body = <div className="embedded col"><Market s={s} d={d} /></div>;
  else body = <div className="embedded col"><Options s={s} d={d} /></div>;
  return (
    <>
      <PageTop
        title={simulate ? t('sub.simulate') : t('an.title')}
        sub={t('an.sub', { v: usd(d.view.totalValue, 2) })}
        subs={SUBS}
        base="/analysis"
        active={simulate ? '' : sub.key}
        action={
          <div className="row" style={{ gap: 8 }}>
            <a className="btn" href="#/ask">
              {t('an.ask')}
            </a>
            {simulate ? (
              <a className="btn primary" href="#/analysis/flow">
                {t('sim.back')}
              </a>
            ) : (
              <a className="btn primary" href="#/analysis/simulate">
                <Icon name="wave" size={16} />
                {t('sub.simulate')}
              </a>
            )}
          </div>
        }
      />
      {body}
    </>
  );
}

// ---------------- 资金流向 ----------------

const COLORS = ['#326e99', '#188476', '#9475b4', '#be722e', '#687879', '#b0517a', '#4f7f2f', '#7a6a2f'];

interface FlowRow {
  id: string;
  label: string;
  values: number[];
  isEtf: boolean;
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(900);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 900));
    ro.observe(el);
    setW(el.clientWidth || 900);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

type FlowMode = 'hold' | 'acct';

/** 按持有方式：左边是「直接持有」和每只 ETF，右边是合并后的持仓；ETF 剩下的部分和没有重叠的持仓并成「其他」 */
function holdRows(d: Derived, cash: number, sel: string): { sources: string[]; rows: FlowRow[] } {
  const etfs = d.overlap.rows.filter((r) => r.isEtf).map((r) => r.symbol);
  const sources = ['$direct', ...etfs];
  const label = (sym: string) => {
    const p = d.view.positions.find((x) => x.symbol === sym);
    return p?.noQuote ? (p.name ?? sym) : sym;
  };
  let rows: FlowRow[] = d.overlap.rows.map((r) => ({
    id: r.symbol,
    label: label(r.symbol),
    isEtf: r.isEtf,
    values: sources.map((src) => (src === '$direct' ? (r.isEtf ? 0 : r.direct) : src === r.symbol ? Math.max(0, r.value) : r.sources[src] ?? 0)),
  }));
  if (cash > 0) rows.push({ id: '$cash', label: t('common.cash'), isEtf: false, values: sources.map((src) => (src === '$direct' ? cash : 0)) });
  const keep = rows.filter((r) => (d.overlap.rows.find((x) => x.symbol === r.id)?.moved ?? 0) > 0 || r.id === sel);
  const rest = rows.filter((r) => !keep.includes(r));
  keep.sort((a, b) => b.values.reduce((x, y) => x + y, 0) - a.values.reduce((x, y) => x + y, 0));
  if (rest.length >= 2 && keep.length) rows = [...keep, { id: '$rest', label: t('flow.rest'), isEtf: false, values: sources.map((_, j) => rest.reduce((a, r) => a + r.values[j]!, 0)) }];
  return { sources, rows: rows.filter((r) => r.values.some((v) => v > 0.005)) };
}

function acctRows(s: AppState, d: Derived): { sources: string[]; rows: FlowRow[] } {
  const accounts = d.accounts;
  const rows: FlowRow[] = d.overlap.rows
    .filter((r) => r.value > 0.005)
    .map((r) => {
      const p = d.view.positions.find((x) => x.symbol === r.symbol);
      return { id: r.symbol, label: p?.noQuote ? (p.name ?? r.symbol) : r.symbol, values: accounts.map((a) => Math.max(0, r.byAccount[a] ?? 0)), isEtf: r.isEtf };
    });
  const cash = accounts.map((a) => Math.max(0, s.cashByAccount[a] ?? 0));
  if (cash.some((c) => c > 0)) rows.push({ id: '$cash', label: t('common.cash'), values: cash, isEtf: false });
  return { sources: accounts, rows };
}

function FlowView({ s, d, initial }: { s: AppState; d: Derived; initial: string }) {
  const lang = getLang();
  const overlapped = d.overlap.rows.filter((r) => !r.isEtf && r.moved > 0).sort((a, b) => b.moved - a.moved);
  const hasEtf = d.overlap.rows.some((r) => r.isEtf);
  const [mode, setMode] = useState<FlowMode>(hasEtf ? 'hold' : 'acct');
  const first = overlapped[0]?.symbol ?? d.view.positions[0]?.symbol ?? '';
  const [sel, setSel] = useState(initial || first);
  useEffect(() => {
    if (initial) setSel(initial);
  }, [initial]);
  const [ref, width] = useWidth<HTMLDivElement>();
  const { sources, rows } = mode === 'hold' ? holdRows(d, d.view.cash, sel) : acctRows(s, d);
  const srcLabel = (x: string) => (mode === 'acct' ? accountName(x, lang) : x === '$direct' ? t('flow.direct') : x);
  const total = rows.reduce((a, r) => a + r.values.reduce((x, y) => x + y, 0), 0);
  const tooMany = rows.length > 22 || sources.length > 8;
  const pick = (id: string) => {
    if (id === '$rest') location.hash = '#/analysis/lookthrough';
    else if (id !== '$cash') setSel(id);
  };

  return (
    <>
      <div className="flowwrap">
        <div>
          <div className="between-row" style={{ alignItems: 'flex-start' }}>
            <div>
              <h2 style={{ margin: 0 }}>{overlapped.length ? t('flow.headN', { n: overlapped.length }) : t('flow.headNone')}</h2>
              <p className="small-note" style={{ marginTop: 4 }}>
                {overlapped.length ? t('flow.lead2', { v: usd(d.overlap.movedTotal), p: ((d.overlap.movedTotal / (d.view.totalValue || 1)) * 100).toFixed(1) }) : t('flow.leadNone')}
              </p>
            </div>
            {hasEtf && d.accounts.length > 1 ? (
              <div className="seg mode" role="group" aria-label={t('flow.modeAria')}>
                <button className={mode === 'hold' ? 'on' : ''} aria-pressed={mode === 'hold'} onClick={() => setMode('hold')}>
                  {t('flow.byHold')}
                </button>
                <button className={mode === 'acct' ? 'on' : ''} aria-pressed={mode === 'acct'} onClick={() => setMode('acct')}>
                  {t('flow.byAcct')}
                </button>
              </div>
            ) : null}
          </div>
          <div className="flowTitle">
            <span>{mode === 'hold' ? t('flow.howHeld') : t('flow.accounts', { n: sources.length })}</span>
            <span>{t('flow.after')}</span>
          </div>
          <div className="flowmap" ref={ref}>
            {tooMany || !total ? (
              <div className="htable-wrap">
                <table className="htable">
                  <thead>
                    <tr>
                      <th>{t('hl.asset')}</th>
                      <th className="num">{t('flow.amount')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <th>
                          <button className="linkbtn" onClick={() => pick(r.id)}>
                            {r.label}
                          </button>
                        </th>
                        <td className="num">{usd(r.values.reduce((a, b) => a + b, 0))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Sankey rows={rows} sources={sources.map(srcLabel)} width={width} total={total} sel={sel} setSel={pick} />
            )}
          </div>
        </div>
        <Breakdown s={s} d={d} sym={sel} />
      </div>
      <div className="lower">
        <span className="small-note" style={{ margin: 0 }}>
          {t('flow.lowerNote')}
        </span>
        <a className="linkbtn" href="#/analysis/lookthrough">
          {t('flow.checkLt')} <Icon name="arrow" size={15} />
        </a>
      </div>
      {overlapped.length ? (
        <section>
          <h2 className="minor-h">{t('flow.findings')}</h2>
          {overlapped.slice(0, 3).map((r) => {
            const direct = d.view.totalValue ? (r.direct / d.view.totalValue) * 100 : 0;
            const capped = capRule(s, r.symbol);
            const exp = exposurePct(d, r.symbol);
            return (
              <div className="finding" key={r.symbol}>
                <span className="logo" aria-hidden="true">
                  {r.symbol.slice(0, 1)}
                </span>
                <div>
                  <b>{t('flow.findLine', { s: r.symbol, a: direct.toFixed(1), b: exp.toFixed(1) })}</b>
                  <small>
                    {capped && exp > capped.value ? <span className="warn">{t('flow.findOver', { d: (exp - capped.value).toFixed(1) })}　</span> : null}
                    {Object.keys(r.sources).join(' / ')}
                  </small>
                </div>
                <a className="linkbtn" href={`#/analysis/simulate/${encodeURIComponent(r.symbol)}`}>
                  {t('flow.tryIt')} <Icon name="arrow" size={15} />
                </a>
              </div>
            );
          })}
        </section>
      ) : null}
    </>
  );
}

/** 资金流向右边：选中那只的构成 */
function Breakdown({ s, d, sym }: { s: AppState; d: Derived; sym: string }) {
  const p = d.view.positions.find((x) => x.symbol === sym);
  const ov = d.overlap.rows.find((x) => x.symbol === sym);
  if (!p || !ov) return <aside className="breakdown" />;
  const { items, base } = exposureItems(d, sym);
  const value = ov.isEtf ? ov.direct : exposureOf(d, sym) || ov.value;
  const pct = d.view.totalValue ? (value / d.view.totalValue) * 100 : 0;
  const capped = capRule(s, sym);
  return (
    <aside className="breakdown" aria-live="polite">
      <div className="drawtitle">
        <span className="logo" aria-hidden="true">
          {sym.slice(0, 1)}
        </span>
        <div>
          <h2 style={{ margin: 0 }}>{p.noQuote ? (p.name ?? sym) : sym}</h2>
          {p.name && !p.noQuote ? <span className="label">{p.name}</span> : null}
        </div>
      </div>
      <div className="bigstat">{usd(value, 2)}</div>
      <span className="label">
        {ov.isEtf ? t('flow.fundValue') : t('flow.totalExposure')} · {pct.toFixed(1)}%
      </span>
      {items.length > 1 ? <Bars items={items} base={base} /> : null}
      {capped && !ov.isEtf && pct > capped.value ? <p className="warn">{t('hl.overCap', { p: capped.value })}</p> : null}
      <div className="actionsRow">
        <button className="btn" onClick={() => openHolding(sym)}>
          {t('hl.details')}
        </button>
        {!p.noQuote ? (
          <a className="btn primary" href={`#/analysis/simulate/${encodeURIComponent(sym)}`}>
            {t('flow.simulate')}
          </a>
        ) : null}
      </div>
    </aside>
  );
}

function Sankey({ rows, sources, width, total, sel, setSel }: { rows: FlowRow[]; sources: string[]; width: number; total: number; sel: string; setSel: (id: string) => void }) {
  const n = rows.length;
  const m = sources.length;
  const small = width < 520;
  const h = Math.max(355, Math.max(n, m) * 44 + 140);
  const a = small ? 76 : 120;
  const b = width - (small ? 74 : 110);
  const mid = (a + b) / 2;
  const unit = (h - 34 * Math.max(n, m)) / total;
  const sum = (xs: number[]) => xs.reduce((x, y) => x + y, 0);
  const srcTotals = sources.map((_, j) => sum(rows.map((r) => r.values[j]!)));
  const ends = rows.map((r) => sum(r.values));
  const offsets = (arr: number[], i: number) => ((h - total * unit) * (i + 0.5)) / arr.length + sum(arr.slice(0, i)) * unit;

  const links: Array<{ key: string; active: boolean; d: string; color: string; id: string; title: string }> = [];
  srcTotals.forEach((_, i) => {
    let pos = offsets(srcTotals, i);
    const color = COLORS[i % COLORS.length]!;
    rows.forEach((r, j) => {
      const w = r.values[i]! * unit;
      if (w < 0.00001) return;
      const tY = offsets(ends, j) + sum(r.values.slice(0, i)) * unit;
      links.push({
        key: `${i}-${r.id}`,
        id: r.id,
        active: sel === r.id,
        color,
        title: `${sources[i]} → ${r.label} · ${usd(r.values[i]!)}`,
        d: `M${a + 5},${pos} C${mid},${pos} ${mid},${tY} ${b},${tY} v${w} C${mid},${tY + w} ${mid},${pos + w} ${a + 5},${pos + w}Z`,
      });
      pos += w;
    });
  });
  links.sort((x, y) => Number(x.active) - Number(y.active));
  const pct = (v: number) => `${((v / total) * 100).toFixed(1)}%`;

  return (
    <>
      <svg height={h} viewBox={`0 0 ${width} ${h}`} role="img" aria-label={t('flow.aria')}>
        {links.map((l) => (
          <path key={l.key} fill={l.color} opacity={l.active ? 0.92 : 0.3} d={l.d} onClick={() => setSel(l.id)}>
            <title>{l.title}</title>
          </path>
        ))}
        {srcTotals.map((v, i) => (
          <rect key={'s' + i} x={a} y={offsets(srcTotals, i)} width={5} height={Math.max(0.4, v * unit)} rx={1.7} fill={COLORS[i % COLORS.length]} />
        ))}
        {rows.map((r, j) => (
          <rect key={'e' + r.id} x={b} y={offsets(ends, j)} width={5} height={Math.max(0.4, ends[j]! * unit)} rx={1.7} fill={sel === r.id ? 'var(--ink)' : '#597b9a'} />
        ))}
      </svg>
      {srcTotals.map((v, i) => (
        <div key={'sl' + i} className="node src" style={{ top: offsets(srcTotals, i) + (v * unit) / 2, color: COLORS[i % COLORS.length], maxWidth: a - 8 }}>
          <b>{sources[i]}</b>
          <small>{pct(v)}</small>
        </div>
      ))}
      {rows.map((r, j) => (
        <button key={'el' + r.id} className="node" aria-pressed={sel === r.id} style={{ top: offsets(ends, j) + (ends[j]! * unit) / 2, width: width - b - 10 }} onClick={() => setSel(r.id)}>
          <b>{r.label}</b>
          <small>{pct(ends[j]!)}</small>
        </button>
      ))}
    </>
  );
}

// ---------------- 情景模拟 ----------------

const SIM_KINDS: Array<{ k: ScenarioKind; label: MsgKey; field: MsgKey; presets: number[] }> = [
  { k: 'price', label: 'sim.price', field: 'sim.priceField', presets: [-30, -20, -10, 10] },
  { k: 'sell', label: 'sim.sell', field: 'sim.sellField', presets: [25, 50, 75, 100] },
  { k: 'inflow', label: 'sim.inflow', field: 'sim.inflowField', presets: [1000, 5000, 10000, 25000] },
];

function SimulateView({ d, initial }: { d: Derived; initial: string }) {
  const opts = d.view.positions.filter((p) => !p.noQuote);
  const [sym, setSym] = useState(opts.some((p) => p.symbol === initial) ? initial : opts[0]?.symbol ?? '');
  useEffect(() => {
    if (opts.some((p) => p.symbol === initial)) setSym(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);
  const [kind, setKind] = useState<ScenarioKind>('price');
  const [amounts, setAmounts] = useState<Record<ScenarioKind, number>>({ price: -20, sell: 50, inflow: 10000 });
  const [saved, setSaved] = useState(false);
  if (!opts.length) return <div className="inset">{t('sim.empty')}</div>;
  const p = opts.find((x) => x.symbol === sym) ?? opts[0]!;
  const ov = d.overlap.rows.find((r) => r.symbol === p.symbol);
  const isEtf = !!ov?.isEtf;
  const direct = p.marketValue;
  const viaEtf = isEtf ? 0 : Math.max(0, exposureOf(d, p.symbol) - direct);
  const amount = amounts[kind];
  const r = simulateScenario({ kind, amount, total: d.view.totalValue, cash: d.view.cash, direct, viaEtf });
  const cfg = SIM_KINDS.find((x) => x.k === kind)!;
  const setAmt = (v: number) => {
    setAmounts((a) => ({ ...a, [kind]: v }));
    setSaved(false);
  };
  const fmtAmt = (v: number) => (kind === 'inflow' ? usd(v) : `${v > 0 && kind === 'price' ? '+' : ''}${v}%`);
  const memo = () => {
    const what = kind === 'price' ? t('sim.memoPrice', { v: fmtAmt(amount) }) : kind === 'sell' ? t('sim.memoSell', { v: `${amount}%` }) : t('sim.memoInflow', { v: usd(amount) });
    const text = t('sim.memo', { s: p.symbol, w: what, t: usd(r.totalAfter, 2), a: r.pctBefore ?? 0, b: r.pctAfter ?? 0 });
    setState((st) => ({ notes: [{ id: newId('n'), at: new Date().toISOString(), text }, ...(st.notes ?? [])].slice(0, 300) }));
    setSaved(true);
  };
  const maxBar = Math.max(d.view.totalValue, r.totalAfter);

  return (
    <>
      <div className="lab">
        <div>
          <h2 style={{ margin: 0 }}>{t('sim.head', { s: p.symbol })}</h2>
          <p className="small-note">{t('sim.only')}</p>
          <div className="seg" role="group" aria-label={t('sim.kindAria')} style={{ display: 'inline-flex', marginTop: 10 }}>
            {SIM_KINDS.map((x) => (
              <button key={x.k} className={kind === x.k ? 'on' : ''} aria-pressed={kind === x.k} onClick={() => { setKind(x.k); setSaved(false); }}>
                {t(x.label)}
              </button>
            ))}
          </div>
          <label className="sel">
            {t('sim.pick')}
            <select className="input" value={p.symbol} onChange={(e) => { setSym(e.target.value); setSaved(false); }}>
              {opts.map((x) => (
                <option key={x.symbol} value={x.symbol}>
                  {x.symbol}
                  {x.name ? ` · ${x.name}` : ''}
                </option>
              ))}
            </select>
          </label>
          <div className="between-row minortop">
            <label htmlFor="sim-slider">{t(cfg.field)}</label>
            <b>{fmtAmt(r.amount)}</b>
          </div>
          <input
            id="sim-slider"
            type="range"
            style={{ width: '100%' }}
            min={kind === 'price' ? -100 : 0}
            max={kind === 'inflow' ? 50000 : 100}
            step={kind === 'inflow' ? 500 : 1}
            value={amount}
            onChange={(e) => setAmt(Number(e.target.value))}
          />
          <div className="between-row label">
            <span>{kind === 'price' ? '−100%' : '0'}</span>
            <span>{kind === 'inflow' ? usd(50000) : '100%'}</span>
          </div>
          <div className="actionsRow" style={{ marginTop: 16, gap: 8 }}>
            {cfg.presets.map((v) => (
              <button key={v} className="btn small" onClick={() => setAmt(v)}>
                {fmtAmt(v)}
              </button>
            ))}
            <button className="linkbtn" onClick={() => setAmt(0)}>
              {t('sim.zero')}
            </button>
          </div>
        </div>
        <div className="outcome" aria-live="polite">
          <span className="label">{t('sim.after')}</span>
          <div className="bigstat">{usd(r.totalAfter, 2)}</div>
          <b className={tone(r.diff)}>
            {signedUsd(r.diff, 2)}　{d.view.totalValue ? signedPct((r.diff / d.view.totalValue) * 100) : ''}
          </b>
          <Bars
            items={[
              { label: t('sim.before'), value: d.view.totalValue },
              { label: t('sim.afterShort'), value: r.totalAfter },
            ]}
            base={maxBar}
          />
          <div className="sumline">
            <span>{t(isEtf ? 'sim.fundShare' : 'sim.share', { s: p.symbol })}</span>
            <b>
              {r.pctBefore ?? '—'}% → {r.pctAfter ?? '—'}%
            </b>
          </div>
          {kind === 'price' ? (
            <>
              <div className="sumline">
                <span>{t('sim.directDelta')}</span>
                <b>{signedUsd(r.directDelta, 2)}</b>
              </div>
              {!isEtf ? (
                <div className="sumline">
                  <span>{t('sim.viaDelta')}</span>
                  <b>{signedUsd(r.viaEtfDelta, 2)}</b>
                </div>
              ) : null}
            </>
          ) : kind === 'sell' ? (
            <div className="sumline">
              <span>{t('sim.cash')}</span>
              <b>
                {usd(d.view.cash, 2)} → {usd(r.cashAfter, 2)}
              </b>
            </div>
          ) : (
            <div className="sumline">
              <span>{t('sim.added')}</span>
              <b>{usd(r.amount, 2)}</b>
            </div>
          )}
          <div className="actionsRow">
            <button className="linkbtn" onClick={() => openHolding(p.symbol)}>
              {t('sim.check')}
            </button>
            <button className="linkbtn" onClick={memo} disabled={saved}>
              {saved ? t('sim.saved') : t('sim.save')}
            </button>
          </div>
        </div>
      </div>
      <div className="lower">
        <span className="small-note" style={{ margin: 0 }}>
          {t('sim.note')}
        </span>
        <a className="linkbtn" href={`#/analysis/flow/${encodeURIComponent(p.symbol)}`}>
          {t('dr.flow')} <Icon name="arrow" size={15} />
        </a>
      </div>
    </>
  );
}

// ---------------- 风险 ----------------

const COMPONENT_LABEL: Record<keyof typeof RISK_WEIGHTS, MsgKey> = {
  single_position: 'rk.single',
  sector: 'rk.sector',
  theme: 'rk.theme',
  cash: 'rk.cash',
  margin: 'rk.margin',
  options: 'rk.options',
  earnings: 'rk.earnings',
  tech_beta: 'rk.tech',
};

function RiskView({ d }: { d: Derived }) {
  const lang = getLang();
  const { view } = d;
  const themes = themeBreakdown(view);
  const overN = d.over.length;
  return (
    <>
      <div className="tiles">
        <Tile label={t('tile.risk')} value={<>{d.risk.score}<span className="label" style={{ fontWeight: 400 }}> / 100 {riskBandName(d.risk.band, lang)}</span></>}>
          <div className="bar">
            <i style={{ width: `${d.risk.score}%` }} />
          </div>
        </Tile>
        <Tile label={t('common.cash')} value={`${view.totalValue ? ((view.cash / view.totalValue) * 100).toFixed(1) : '0'}%`} sub={usd(view.cash)} />
        <Tile label={t('tile.totalPnl')} value={<Money v={view.totalPnl} />} sub={t('tile.positions', { n: view.positions.length })} />
        <Tile label={t('tile.over')} value={t('tile.items', { n: overN })} sub={t('tile.rules', { n: d.concentration.length })} />
      </div>
      <div className="grid2">
        <Card>
          <div className="card-head">
            <h2>{t('hold.conc')}</h2>
            <span className="label" style={{ color: overN ? 'var(--warn-text)' : undefined, fontWeight: 600 }}>
              {t('hold.concCount', { o: overN, k: d.concentration.length - overN })}
            </span>
          </div>
          {d.concentration.map((c) => (
            <ConcRow key={c.type + c.label} c={c} />
          ))}
          <span className="label">
            {d.accounts.length > 1 ? t('hold.concMulti') : ''}
            {t('hold.concNote')} <a href="#/settings">{t('nav.settings')}</a>
          </span>
        </Card>
        <Card>
          <h2>{t('rk.components')}</h2>
          <div className="table">
            <div className="tr head">
              <span>{t('rk.item')}</span>
              <span>{t('rk.points')}</span>
              <span>{t('rk.max')}</span>
              <span />
            </div>
            {(Object.keys(RISK_WEIGHTS) as Array<keyof typeof RISK_WEIGHTS>).map((k) => (
              <div className="tr" key={k}>
                <span>{t(COMPONENT_LABEL[k])}</span>
                <span style={{ fontWeight: 600 }}>{d.risk.components[k]}</span>
                <span className="muted">{RISK_WEIGHTS[k]}</span>
                <span />
              </div>
            ))}
          </div>
          <span className="label">{t('rk.note')}</span>
        </Card>
      </div>
      <Card>
        <h2>{t('rk.themes')}</h2>
        <div className="col" style={{ gap: 8 }}>
          {themes.map((x) => (
            <div key={x.theme} className="share" style={{ gridTemplateColumns: 'minmax(110px, 0.6fr) 1fr 55px' }}>
              <span>{nameIn(x.theme, lang)}</span>
              <span className="rail" aria-hidden="true">
                <i style={{ width: `${Math.min(100, x.weight)}%` }} />
              </span>
              <span style={{ textAlign: 'right' }}>{x.weight}%</span>
            </div>
          ))}
        </div>
      </Card>
      {d.alerts.length ? (
        <Card>
          <h2>{t('rk.alerts')}</h2>
          <ul className="list" style={{ fontSize: 14 }}>
            {d.alerts.map((a) => (
              <li key={a.rule + a.message}>
                <b>{a.rule}</b> {a.message}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </>
  );
}
