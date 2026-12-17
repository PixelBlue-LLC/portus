/**
 * 右侧滑出的「持仓详情」：一只持仓的各账户分布、含 ETF 敞口拆分、集中度上限、相关操作。
 * 从资产页的行、资金流向、搜索、盈亏贡献里都能打开（cap.ts 的 openHolding）。
 */
import { useEffect, useRef } from 'react';
import { accountName, accountOf } from 'portus-core';
import type { Derived } from '../derived';
import { num, signedPct, signedUsd, usd } from '../format';
import { getLang, t } from '../i18n';
import type { AppState } from '../store';
import { Icon } from '../icons';
import { tone } from '../ui';
import { capRule, closeHolding, exposureOf, exposurePct, setCap } from '../cap';

const BAR_COLORS = ['var(--rail)', '#008277', '#387ac4', '#7652ac', '#196281'];

export function Bars({ items, base }: { items: Array<{ label: string; value: number }>; base: number }) {
  return (
    <div className="meter">
      {items.map((x, i) => (
        <div className="meterline" key={x.label}>
          <div className="between-row">
            <span>{x.label}</span>
            <b>{usd(x.value, 2)}</b>
          </div>
          <div className="bar">
            <i style={{ width: `${Math.max(0, Math.min(100, base ? (x.value / base) * 100 : 0))}%`, background: BAR_COLORS[i % BAR_COLORS.length] }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** 一只持仓的构成：股票 = 直接持有 + 各 ETF；ETF = 其余成分 + 挪给各股票的部分 */
export function exposureItems(d: Derived, sym: string): { items: Array<{ label: string; value: number }>; base: number } {
  const ov = d.overlap.rows.find((r) => r.symbol === sym);
  if (!ov) return { items: [], base: 0 };
  if (ov.isEtf) {
    const out = d.overlap.rows.filter((r) => r.sources[sym]).map((r) => ({ label: r.symbol, value: r.sources[sym]! }));
    return { items: [{ label: t('hl.etfRest'), value: ov.value }, ...out], base: ov.direct };
  }
  const total = exposureOf(d, sym) || ov.value;
  return { items: [{ label: t('hl.held'), value: ov.direct }, ...Object.entries(ov.sources).map(([e, v]) => ({ label: e, value: v }))], base: total };
}

export function HoldingDrawer({ s, d }: { s: AppState; d: Derived }) {
  const ref = useRef<HTMLDialogElement>(null);
  const sym = s.drawer;
  const lang = getLang();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (sym && !el.open) el.showModal();
    else if (!sym && el.open) el.close();
  }, [sym]);
  useEffect(() => {
    const on = () => closeHolding();
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const p = sym ? d.view.positions.find((x) => x.symbol === sym) : undefined;
  const lots = sym ? s.holdings.filter((h) => h.symbol.toUpperCase() === sym) : [];
  const ov = sym ? d.overlap.rows.find((r) => r.symbol === sym) : undefined;
  const capped = sym ? capRule(s, sym) : undefined;
  const exp = sym ? exposurePct(d, sym) : 0;
  const { items, base } = sym ? exposureItems(d, sym) : { items: [], base: 0 };
  const plans = sym ? s.plans.filter((x) => x.symbol.toUpperCase() === sym) : [];
  const isEtf = !!ov?.isEtf;

  return (
    <dialog
      ref={ref}
      className="panel sheet"
      aria-labelledby="drawer-title"
      onClose={closeHolding}
      onClick={(e) => {
        if (e.target === ref.current) closeHolding();
      }}
    >
      {sym ? (
        <>
          <div className="panel-head">
            <span className="label">
              {t('ov.allAccounts')}　/　{t('hl.details')}
            </span>
            <button className="ibtn" onClick={closeHolding} aria-label={t('top.close')}>
              <Icon name="close" />
            </button>
          </div>
          <div className="drawtitle">
            <span className="logo" aria-hidden="true">
              {sym.slice(0, 1)}
            </span>
            <h2 id="drawer-title">{p?.noQuote ? (p.name ?? sym) : sym}</h2>
            {p?.name && !p.noQuote ? <span className="label">{p.name}</span> : null}
          </div>
          {p ? (
            <>
              <div className="bigstat">{usd(p.marketValue, 2)}</div>
              <span className="label">
                {t('hl.directValue')} · {d.view.totalValue ? ((p.marketValue / d.view.totalValue) * 100).toFixed(1) : 0}%
              </span>
              <div className="sumline">
                <span>{t('hl.avg')}</span>
                <b>{usd(p.costBasis, 2)}</b>
              </div>
              <div className="sumline">
                <span>{t('hl.unrealized')}</span>
                <b className={tone(p.totalPnl)}>
                  {signedUsd(p.totalPnl, 2)} {p.totalPct != null ? signedPct(p.totalPct) : ''}
                </b>
              </div>
              {p.dayPnl != null ? (
                <div className="sumline">
                  <span>{t('hl.day')}</span>
                  <b className={tone(p.dayPnl)}>{signedUsd(p.dayPnl, 2)}</b>
                </div>
              ) : null}
            </>
          ) : null}

          <h3>{t('dr.accounts')}</h3>
          {lots.map((h, i) => (
            <div className="sumline" key={i}>
              <span>
                {accountName(accountOf(h), lang)}　{num(h.qty, 4)} × {p ? usd(p.price, 2) : '—'}
                {h.lots?.length ? <span className="label"> · {t('lot.count', { n: h.lots.length })}</span> : null}
              </span>
              <a className="linkbtn" href="#/holdings/edit">
                {t('dr.edit')}
              </a>
            </div>
          ))}

          {!p?.noQuote && items.length > 1 ? (
            <>
              <h3>{isEtf ? t('dr.etfOverlap', { v: usd(-(ov?.moved ?? 0)) }) : t('dr.exposure', { p: exp.toFixed(1) })}</h3>
              <Bars items={items} base={base} />
            </>
          ) : null}

          {!isEtf && !p?.noQuote ? (
            <div className="caprow">
              <div className="row" style={{ gap: 12 }}>
                <button className="toggle" role="switch" aria-checked={!!capped} onClick={() => setCap(sym, capped ? null : Math.max(5, Math.ceil(exp)))}>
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
                  <input type="range" min={5} max={100} step={0.5} value={capped.value} onChange={(e) => setCap(sym, Number(e.target.value))} />
                  <output>{capped.value}%</output>
                </label>
              ) : null}
            </div>
          ) : null}

          {!p?.noQuote ? (
            <>
              <div className="actionsRow" style={{ marginTop: 14 }}>
                <a className="btn" href={`#/analysis/flow/${encodeURIComponent(sym)}`}>
                  {t('dr.flow')}
                </a>
                <a className="btn primary" href={`#/analysis/simulate/${encodeURIComponent(sym)}`}>
                  <Icon name="wave" size={16} />
                  {t('hl.simulate')}
                </a>
              </div>
              <h3>{t('dr.track')}</h3>
              <div className="actionsRow">
                <a className="linkbtn" href="#/activity/alerts">
                  {t('dr.alert')}
                </a>
                <a className="linkbtn" href="#/activity/plans">
                  {t('hl.plan')}
                </a>
                <a className="linkbtn" href="#/activity/notes">
                  {t('dr.note')}
                </a>
                <a className="linkbtn" href="#/ask">
                  {t('an.ask')}
                </a>
                <a className="linkbtn" href="#/analysis/options">
                  {t('hl.options')}
                </a>
              </div>
              {plans.map((pl) => (
                <div className="sumline" key={pl.id}>
                  <span>
                    {pl.account ? accountName(pl.account, lang) + ' · ' : ''}
                    {t('dr.plan', { n: pl.tranches.length })}
                  </span>
                  <a className="linkbtn" href="#/activity/plans">
                    {t('dr.seePlan')}
                  </a>
                </div>
              ))}
            </>
          ) : null}
        </>
      ) : null}
    </dialog>
  );
}
