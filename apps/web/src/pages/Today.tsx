import { useState } from 'react';
import { attributionFallback } from 'portus-core';
import { runAttribution } from '../actions';
import type { Derived } from '../derived';
import { timeLabel } from '../format';
import { t } from '../i18n';
import { loadSample, setState, type AppState } from '../store';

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

