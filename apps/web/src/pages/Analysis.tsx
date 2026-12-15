/**
 * 分析页（2026-12 改版）：资金流向 / 穿透明细 / 风险 / 相关性 / 市场 / 期权，二级导航在标题下面。
 * 资金流向是新做的：每个账户的钱落在哪些持仓上（ETF 和直接持股重叠的部分已合到股票名下）。
 */
import { useEffect, useRef, useState } from 'react';
import { accountName, riskBandName, themeBreakdown, nameIn, RISK_WEIGHTS } from 'portus-core';
import type { Derived } from '../derived';
import { usd } from '../format';
import { getLang, t, type MsgKey } from '../i18n';
import type { AppState } from '../store';
import { Card, ConcRow, Money, Tile } from '../ui';
import { CorrelationCard, LookThroughCard } from './Risk';
import { Market } from './Market';
import { Options } from './Options';

const SUBS: Array<{ key: string; label: MsgKey; title: MsgKey }> = [
  { key: 'flow', label: 'sub.flow', title: 'an.flowTitle' },
  { key: 'lookthrough', label: 'sub.lookthrough', title: 'an.ltTitle' },
  { key: 'risk', label: 'sub.risk', title: 'an.riskTitle' },
  { key: 'correlation', label: 'sub.correlation', title: 'an.corrTitle' },
  { key: 'market', label: 'sub.market', title: 'an.marketTitle' },
  { key: 'options', label: 'sub.options', title: 'an.optionsTitle' },
];

export function PageTop({ title, subs, base, active, action }: { title: string; subs: Array<{ key: string; label: MsgKey }>; base: string; active: string; action?: React.ReactNode }) {
  return (
    <section className="page-top">
      <div className="between">
        <h1>{title}</h1>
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
  else if (sub.key === 'flow') body = <FlowView s={s} d={d} initial={arg} />;
  else if (sub.key === 'lookthrough') body = <LookThroughCard s={s} d={d} />;
  else if (sub.key === 'risk') body = <RiskView d={d} />;
  else if (sub.key === 'correlation') body = <CorrelationCard s={s} d={d} />;
  else if (sub.key === 'market') body = <div className="embedded col"><Market s={s} d={d} /></div>;
  else body = <div className="embedded col"><Options s={s} d={d} /></div>;
  return (
    <>
      <PageTop
        title={t(sub.title)}
        subs={SUBS}
        base="/analysis"
        active={sub.key}
        action={
          <a className="btn" href="#/ask">
            {t('an.ask')}
          </a>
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

function FlowView({ s, d, initial }: { s: AppState; d: Derived; initial: string }) {
  const lang = getLang();
  const accounts = d.accounts;
  const rows: FlowRow[] = d.overlap.rows
    .filter((r) => r.value > 0.005)
    .map((r) => {
      const p = d.view.positions.find((x) => x.symbol === r.symbol);
      return { id: r.symbol, label: p?.noQuote ? (p.name ?? r.symbol) : r.symbol, values: accounts.map((a) => Math.max(0, r.byAccount[a] ?? 0)), isEtf: r.isEtf };
    });
  const cash = accounts.map((a) => Math.max(0, s.cashByAccount[a] ?? 0));
  if (cash.some((c) => c > 0)) rows.push({ id: '$cash', label: t('common.cash'), values: cash, isEtf: false });
  const [sel, setSel] = useState(initial && rows.some((r) => r.id === initial) ? initial : rows[0]?.id ?? '');
  useEffect(() => {
    if (initial && rows.some((r) => r.id === initial)) setSel(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);
  const [ref, width] = useWidth<HTMLDivElement>();
  const total = rows.reduce((a, r) => a + r.values.reduce((x, y) => x + y, 0), 0);
  const overlapN = d.overlap.rows.filter((r) => !r.isEtf && r.moved > 0).length;
  const f = rows.find((r) => r.id === sel) ?? rows[0];
  const fTotal = f ? f.values.reduce((a, b) => a + b, 0) : 0;
  const tooMany = rows.length > 22 || accounts.length > 8;

  return (
    <>
      <p className="lead">{overlapN ? t('flow.lead', { v: usd(d.overlap.movedTotal), n: overlapN }) : t('flow.leadNone')}</p>
      <div className="flowTitle">
        <span>{accounts.length > 1 ? t('flow.accounts', { n: accounts.length }) : accountName(accounts[0] ?? '', lang)}</span>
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
                  <th>{t('flow.from')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <th>
                      <button className="linkbtn" onClick={() => setSel(r.id)}>
                        {r.label}
                      </button>
                    </th>
                    <td className="num">{usd(r.values.reduce((a, b) => a + b, 0))}</td>
                    <td>{r.values.map((v, i) => (v > 0 ? accountName(accounts[i]!, lang) : '')).filter(Boolean).join(lang === 'zh' ? '、' : ', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Sankey rows={rows} accounts={accounts} width={width} total={total} sel={sel} setSel={setSel} />
        )}
      </div>
      {f ? (
        <div className="inset">
          <div className="between" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0 }}>
              {f.label} · {total ? ((fTotal / total) * 100).toFixed(1) : 0}%
            </h3>
            {f.id !== '$cash' ? (
              <a className="linkbtn" href="#/">
                {t('flow.seeHolding')}
              </a>
            ) : null}
          </div>
          <p style={{ margin: '6px 0 0' }}>
            {f.values
              .map((v, i) => (v > 0.005 ? `${accountName(accounts[i]!, lang)} ${usd(v)}` : ''))
              .filter(Boolean)
              .join(' ＋ ')}
            {f.isEtf && (d.overlap.rows.find((r) => r.symbol === f.id)?.moved ?? 0) < 0 ? ` ${t('flow.etfNet')}` : ''}
          </p>
          {(() => {
            const src = Object.entries(d.overlap.rows.find((r) => r.symbol === f.id)?.sources ?? {});
            return src.length ? <p className="small-note">{t('flow.via', { s: src.map(([e, v]) => `${e} ${usd(v)}`).join(lang === 'zh' ? '、' : ', ') })}</p> : null;
          })()}
        </div>
      ) : null}
      <a className="linkbtn" href="#/analysis/lookthrough">
        {t('flow.checkLt')}
      </a>
    </>
  );
}

function Sankey({ rows, accounts, width, total, sel, setSel }: { rows: FlowRow[]; accounts: string[]; width: number; total: number; sel: string; setSel: (id: string) => void }) {
  const lang = getLang();
  const n = rows.length;
  const m = accounts.length;
  const small = width < 650;
  const h = Math.max(410, Math.max(n, m) * 56 + 158);
  const a = small ? width * 0.3 : 155;
  const b = width * (small ? 0.735 : 0.799);
  const mid = (a + b) / 2;
  const unit = (h - 52 * Math.max(n, m)) / total;
  const sum = (xs: number[]) => xs.reduce((x, y) => x + y, 0);
  const sources = accounts.map((_, j) => sum(rows.map((r) => r.values[j]!)));
  const ends = rows.map((r) => sum(r.values));
  const offsets = (arr: number[], i: number) => ((h - total * unit) * (i + 0.5)) / arr.length + sum(arr.slice(0, i)) * unit;

  const links: Array<{ key: string; active: boolean; d: string; color: string; id: string }> = [];
  sources.forEach((_, i) => {
    let pos = offsets(sources, i);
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
        d: `M${a + 5},${pos} C${mid},${pos} ${mid},${tY} ${b},${tY} v${w} C${mid},${tY + w} ${mid},${pos + w} ${a + 5},${pos + w}Z`,
      });
      pos += w;
    });
  });
  links.sort((x, y) => Number(x.active) - Number(y.active));

  return (
    <>
      <svg height={h} viewBox={`0 0 ${width} ${h}`} role="img" aria-label={t('flow.aria')}>
        {links.map((l) => (
          <path key={l.key} fill={l.color} opacity={l.active ? 0.88 : 0.25} d={l.d} onClick={() => setSel(l.id)} />
        ))}
        {sources.map((v, i) => (
          <rect key={'s' + i} x={a} y={offsets(sources, i)} width={5} height={Math.max(0, v * unit)} rx={1.5} fill={COLORS[i % COLORS.length]} />
        ))}
        {rows.map((r, j) => (
          <rect key={'e' + r.id} x={b} y={offsets(ends, j)} width={5} height={Math.max(0, ends[j]! * unit)} rx={1.5} fill={sel === r.id ? 'var(--ink)' : '#7991a6'} />
        ))}
      </svg>
      {sources.map((v, i) => (
        <div key={'sl' + i} className="node src" style={{ top: offsets(sources, i) + (v * unit) / 2, color: COLORS[i % COLORS.length] }}>
          <b>{accountName(accounts[i]!, lang)}</b>
          <small>{usd(v)}</small>
        </div>
      ))}
      {rows.map((r, j) => (
        <button key={'el' + r.id} className="node" aria-pressed={sel === r.id} style={{ top: offsets(ends, j) + (ends[j]! * unit) / 2 }} onClick={() => setSel(r.id)}>
          <b>{r.label}</b>
          <small>{usd(ends[j]!)}</small>
        </button>
      ))}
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
