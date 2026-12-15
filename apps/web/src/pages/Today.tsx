import { useState } from 'react';
import { attributionFallback } from 'portus-core';
import { runAttribution } from '../actions';
import type { Derived } from '../derived';
import { timeLabel } from '../format';
import { t } from '../i18n';
import { loadSample, setState, type AppState } from '../store';
import { EventLine, upcomingEvents } from './Calendar';
import { overdueTranches, staleDayOrders, watchStatus } from 'portus-core';
import { todayLocal } from '../actions';
import { Card } from '../ui';

export function Attribution({ s, d }: { s: AppState; d: Derived }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fallback = attributionFallback(d.view, d.sectors, d.lang);
  if (!d.hasQuotes) return <p className="muted" style={{ margin: 0, fontSize: 14 }}>{t('attr.needQuotes')}</p>;
  return (
    <>
      {s.attribution ? (
        <p className="body" style={{ margin: 0, fontSize: 14, lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>
          {s.attribution.text}
        </p>
      ) : (
        <ul className="list" style={{ fontSize: 14 }}>
          {fallback.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
      {s.settings.anthropicKey ? (
        <div className="row">
          <button
            className="btn small"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setErr('');
              try {
                await runAttribution(d.facts);
              } catch (e) {
                setErr(e instanceof Error ? e.message : String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? t('attr.busy') : s.attribution ? t('attr.redo') : t('attr.run')}
          </button>
          {s.attribution && !busy ? <span className="label">{t('attr.at', { t: timeLabel(s.attribution.at) })}</span> : null}
          {err ? <span className="neg" style={{ fontSize: 13 }}>{err}</span> : null}
        </div>
      ) : (
        <span className="label">
          {t('attr.needKey1')}
          <a href="#/settings">{t('nav.settings')}</a>
          {t('attr.needKey2')}
        </span>
      )}
    </>
  );
}

export function Welcome() {
  return (
    <>
      <section className="sec" style={{ paddingTop: 24 }}>
        <h1 className="headline">{t('welcome.title')}</h1>
        <p className="lead">{t('welcome.lead')}</p>
      </section>
      <ol className="steps">
        <li>
          <strong>{t('welcome.s1')}</strong>
          <span>{t('welcome.s1b')}</span>
          <a className="btn primary small" href="#/holdings/edit">
            {t('welcome.enter')}
          </a>
        </li>
        <li>
          <strong>{t('welcome.s2')}</strong>
          <span>{t('welcome.s2b')}</span>
          <a className="btn small" href="#/settings">
            {t('common.goSettings')}
          </a>
        </li>
        <li>
          <strong>{t('welcome.s3')}</strong>
          <span>{t('welcome.s3b')}</span>
        </li>
      </ol>
      <div className="row" style={{ padding: '0 6px' }}>
        <button className="btn" onClick={loadSample}>
          {t('welcome.sample')}
        </button>
      </div>
      <div className="notice" style={{ margin: '8px 6px 0' }}>
        {t('welcome.notice')}
      </div>
    </>
  );
}

/** 有持仓以后的「下一步」：还没接行情、还没设提醒时提示一次，可以关掉 */
export function NextSteps({ s }: { s: AppState }) {
  if (s.welcomeDismissed || s.isSample) return null;
  const todo: Array<{ key: string; text: string; href: string; link: string }> = [];
  if (!s.settings.finnhubKey) todo.push({ key: 'k', text: t('next.key'), href: '#/settings', link: t('common.goSettings') });
  if (!s.alerts.length) todo.push({ key: 'a', text: t('next.alerts'), href: '#/plans', link: t('next.alertsLink') });
  if (!todo.length) return null;
  return (
    <div className="notice next-steps" role="note">
      <div className="card-head">
        <strong style={{ color: 'var(--ink)' }}>{t('next.title')}</strong>
        <button className="linkbtn" onClick={() => setState({ welcomeDismissed: true })}>
          {t('next.dismiss')}
        </button>
      </div>
      <ul className="list">
        {todo.map((x) => (
          <li key={x.key}>
            {x.text} <a href={x.href}>{x.link}</a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 触发了的提醒，以及分批计划里需要核对的批次 */
export function AlertsSummary({ s, d }: { s: AppState; d: Derived }) {
  const today = todayLocal();
  const active = s.plans.filter((p) => !p.archived);
  const overdue = active.reduce((n, p) => n + overdueTranches(p, today).length, 0);
  const stale = active.reduce((n, p) => n + staleDayOrders(p, today).length, 0);
  // 观望列表里到了用户自己设的目标价的
  const watchHits = (s.watchlist ?? []).filter((w) => w.target && watchStatus(w, s.market.quotes[w.symbol]?.price).reached);
  if (!d.alertHits.length && !overdue && !stale && !watchHits.length) return null;
  return (
    <Card className="alert-card">
      <div className="card-head">
        <h2>{d.alertHits.length ? t('alerts.hitTitle', { n: d.alertHits.length }) : t('alerts.planTitle')}</h2>
        <a href="#/plans" style={{ fontSize: 14 }}>
          {t('alerts.manage')}
        </a>
      </div>
      <ul className="list" style={{ fontSize: 14 }}>
        {d.alertHits.map((h) => (
          <li key={h.id + h.subject}>{h.text}</li>
        ))}
        {watchHits.map((w) => (
          <li key={'w' + w.symbol}>{t('watch.hit', { s: w.symbol, t: w.target!.toFixed(2), p: s.market.quotes[w.symbol]!.price.toFixed(2) })}</li>
        ))}
        {overdue ? <li>{t('plan.overdue', { n: overdue })}</li> : null}
        {stale ? <li>{t('plan.staleDay', { n: stale })}</li> : null}
      </ul>
    </Card>
  );
}

/** 未来 7 天的事件 */
export function UpcomingCard({ s }: { s: AppState }) {
  const events = upcomingEvents(s, 7).slice(0, 6);
  if (!events.length) return null;
  return (
    <Card>
      <div className="card-head">
        <h2>{t('today.week')}</h2>
        <a href="#/calendar" style={{ fontSize: 14 }}>
          {t('today.weekAll')}
        </a>
      </div>
      <div className="ev-list">
        {events.map((e) => (
          <div key={e.date + e.kind + (e.symbol ?? '')} className="ev-row">
            <span className="label ev-d">{e.date.slice(5)}</span>
            <EventLine e={e} s={s} />
          </div>
        ))}
      </div>
    </Card>
  );
}
