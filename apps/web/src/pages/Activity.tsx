/**
 * 动态页（2026-12 改版）：全部 / 提醒与自选 / 分批计划 / 日历 / 我的记录。
 * 「全部」把触发的提醒、今天的组合简报、接下来的事件和最近的笔记排成一列。
 */
import { useEffect, useRef, useState } from 'react';
import type { Derived } from '../derived';
import { t, getLang, type MsgKey } from '../i18n';
import { newId, setState, type AppState, type Note } from '../store';
import { Icon } from '../icons';
import { PageTop } from './Analysis';
import { AlertsCard, PlansSection } from './Plans';
import { WatchlistCard } from './Watchlist';
import { Calendar } from './Calendar';
import { Attribution, NextSteps } from './Today';
import { eventTag, eventTime, upcomingEvents } from './Calendar';
import { accountName, watchStatus } from 'portus-core';
import { usd } from '../format';
import { todayLocal } from '../actions';
import { openHolding } from '../cap';

const SUBS: Array<{ key: string; label: MsgKey }> = [
  { key: '', label: 'sub.all' },
  { key: 'alerts', label: 'sub.alerts' },
  { key: 'plans', label: 'sub.plans' },
  { key: 'calendar', label: 'sub.calendar' },
  { key: 'notes', label: 'sub.notes' },
];

const NOTE_MAX = 2000;
const NOTES_KEEP = 300;

function noteTime(iso: string): string {
  const d = new Date(iso);
  const lang = getLang();
  return d.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', { month: lang === 'zh' ? 'numeric' : 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function NoteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setText('');
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="panel narrow" aria-labelledby="note-title" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const v = text.trim();
          if (!v) return;
          const note: Note = { id: newId('n'), at: new Date().toISOString(), text: v.slice(0, NOTE_MAX) };
          setState((st) => ({ notes: [note, ...(st.notes ?? [])].slice(0, NOTES_KEEP) }));
          onClose();
          location.hash = '#/activity/notes';
        }}
      >
        <div className="panel-head">
          <h2 id="note-title">{t('note.title')}</h2>
          <button type="button" className="ibtn" onClick={onClose} aria-label={t('top.close')}>
            <Icon name="close" />
          </button>
        </div>
        <textarea className="input" style={{ marginTop: 14 }} value={text} onChange={(e) => setText(e.target.value)} maxLength={NOTE_MAX} placeholder={t('note.placeholder')} aria-label={t('note.title')} autoFocus required />
        <p className="small-note">{t('note.local')}</p>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn primary">
            {t('note.save')}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function NoteRow({ n }: { n: Note }) {
  const [sure, setSure] = useState(false);
  return (
    <article className="event">
      <time dateTime={n.at}>{noteTime(n.at)}</time>
      <div>
        <h3>{t('note.kind')}</h3>
        <p>{n.text}</p>
      </div>
      <div className="acts">
        {sure ? (
          <>
            <button className="btn small" onClick={() => setSure(false)}>
              {t('common.cancel')}
            </button>
            <button className="btn small primary" onClick={() => setState((st) => ({ notes: (st.notes ?? []).filter((x) => x.id !== n.id) }))}>
              {t('note.confirmDelete')}
            </button>
          </>
        ) : (
          <button className="btn small" onClick={() => setSure(true)}>
            {t('common.delete')}
          </button>
        )}
      </div>
    </article>
  );
}

type TL = { date: string; when: string; title: string; body?: string; warn?: boolean; actions?: React.ReactNode; key: string };

function TLRow({ x }: { x: TL }) {
  return (
    <article className={`event tl ${x.warn ? 'is-warn' : ''}`}>
      <span className={`when ${x.warn ? 'warn' : ''}`}>{x.when}</span>
      <div>
        <h3>{x.title}</h3>
        {x.body ? <p>{x.body}</p> : null}
      </div>
      <div className="acts">{x.actions}</div>
    </article>
  );
}

const mmdd = (ymd: string) => `${ymd.slice(5, 7)}-${ymd.slice(8, 10)}`;
const localDay = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

/** 「全部」：今天 / 即将发生 / 过去 的时间线 */
function Timeline({ s, d }: { s: AppState; d: Derived }) {
  const lang = getLang();
  const today = todayLocal();
  const [why, setWhy] = useState(false);
  const todayItems: TL[] = [];
  const next: TL[] = [];
  const past: TL[] = [];

  for (const h of d.alertHits) {
    const cap = h.id.startsWith('cap-');
    todayItems.push({
      key: 'a' + h.id + h.subject,
      date: today,
      when: cap ? t('tl.capHit') : t('tl.alertHit'),
      warn: true,
      title: cap ? t('tl.capTitle', { s: h.subject, p: h.actual }) : h.subject,
      body: h.text,
      actions: cap ? (
        <>
          <button className="btn small" onClick={() => openHolding(h.subject)}>
            {t('hl.details')}
          </button>
          <a className="linkbtn" href={`#/analysis/simulate/${encodeURIComponent(h.subject)}`}>
            {t('flow.tryIt')}
          </a>
        </>
      ) : (
        <a className="linkbtn" href="#/activity/alerts">
          {t('tl.manage')}
        </a>
      ),
    });
  }
  for (const w of s.watchlist ?? []) {
    const q = s.market.quotes[w.symbol];
    if (!w.target || !watchStatus(w, q?.price).reached) continue;
    todayItems.push({ key: 'w' + w.symbol, date: today, when: t('tl.watchHit'), warn: true, title: t('watch.hit', { s: w.symbol, t: w.target.toFixed(2), p: q!.price.toFixed(2) }), actions: <a className="linkbtn" href="#/activity/alerts">{t('tl.manage')}</a> });
  }
  if (d.view.positions.length)
    todayItems.push({
      key: 'brief',
      date: today,
      when: t('brief.title'),
      title: d.headline,
      body: d.subline,
      actions: (
        <button className="linkbtn" aria-expanded={why} onClick={() => setWhy((x) => !x)}>
          {why ? t('tl.hideWhy') : t('tl.why')}
        </button>
      ),
    });

  // 分批计划的每一批
  s.plans
    .filter((p) => !p.archived)
    .forEach((p) =>
      p.tranches.forEach((tr, j) => {
        if (tr.status === 'cancelled') return;
        const date = tr.status === 'filled' ? tr.filledOn ?? tr.date ?? '' : tr.date ?? '';
        if (!date) return;
        const side = p.side === 'buy' ? t('tl.buy') : t('tl.sell');
        const item: TL = {
          key: `p${p.id}-${tr.id}`,
          date,
          when: mmdd(date),
          title: t('tl.tranche', { s: p.symbol, n: j + 1, side }),
          body: `${p.account ? accountName(p.account, lang) + '　' : ''}${tr.status === 'filled' && tr.fillQty && tr.fillPrice ? t('tl.filled', { q: tr.fillQty, p: usd(tr.fillPrice, 2) }) : t(tr.status === 'placed' ? 'tl.placed' : 'tl.planned', { q: tr.qty ?? '—', p: tr.limit ? usd(tr.limit, 2) : '—' })}`,
          warn: tr.status !== 'filled' && date < today,
          actions: <a className="linkbtn" href="#/activity/plans">{t('tl.seeTranche')}</a>,
        };
        (date === today ? todayItems : date > today ? next : past).push(item);
      }),
    );

  // 接下来 30 天的日程（最多 6 条）
  for (const e of upcomingEvents(s, 30).slice(0, 6)) {
    const time = eventTime(e, s);
    const item: TL = { key: 'e' + e.date + e.kind + (e.symbol ?? ''), date: e.date, when: mmdd(e.date), title: e.title, body: [eventTag(e), time].filter(Boolean).join(' · '), actions: <a className="linkbtn" href="#/activity/calendar">{t('tl.calendar')}</a> };
    (e.date === today ? todayItems : next).push(item);
  }

  for (const n of (s.notes ?? []).slice(0, 8)) {
    const day = localDay(n.at);
    const item: TL = { key: 'n' + n.id, date: day, when: day === today ? t('note.kind') : mmdd(day), title: t('note.kind'), body: n.text, actions: <a className="linkbtn" href="#/activity/notes">{t('tl.notes')}</a> };
    (day === today ? todayItems : past).push(item);
  }

  next.sort((a, b) => a.date.localeCompare(b.date));
  past.sort((a, b) => b.date.localeCompare(a.date));
  const group = (title: string, items: TL[], extra?: React.ReactNode) =>
    items.length || extra ? (
      <div className="group">
        <h2>{title}</h2>
        {items.map((x) => (
          <TLRow key={x.key} x={x} />
        ))}
        {extra}
      </div>
    ) : null;

  return (
    <>
      <NextSteps s={s} />
      {group(
        `${t('tl.today')}　${today.slice(5).replace('-', ' / ')}`,
        todayItems,
        why ? (
          <div className="inset" style={{ marginLeft: 26 }}>
            <Attribution s={s} d={d} />
            {d.watch.length ? (
              <>
                <h3 style={{ marginTop: 12 }}>{t('today.watch')}</h3>
                <ol className="list">
                  {d.watch.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ol>
              </>
            ) : null}
          </div>
        ) : null,
      )}
      {group(t('tl.next'), next.slice(0, 12))}
      {group(t('tl.past'), past.slice(0, 10))}
      {!todayItems.length && !next.length && !past.length ? <div className="inset">{t('tl.empty')}</div> : null}
    </>
  );
}

export function Activity({ s, d, route }: { s: AppState; d: Derived; route: string }) {
  const key = route.split('/').filter(Boolean)[1] ?? '';
  const sub = SUBS.find((x) => x.key === key) ?? SUBS[0]!;
  const [noteOpen, setNoteOpen] = useState(false);
  const notes = s.notes ?? [];

  let body;
  if (sub.key === 'alerts')
    body = (
      <>
        <AlertsCard s={s} d={d} />
        <WatchlistCard s={s} d={d} />
      </>
    );
  else if (sub.key === 'plans') body = <PlansSection s={s} d={d} />;
  else if (sub.key === 'calendar') body = <div className="embedded col"><Calendar s={s} /></div>;
  else if (sub.key === 'notes')
    body = notes.length ? (
      <div className="readable">
        {notes.map((n) => (
          <NoteRow key={n.id} n={n} />
        ))}
      </div>
    ) : (
      <div className="inset readable">{t('note.empty')}</div>
    );
  else
    body = (
      <div className="readable">
        <Timeline s={s} d={d} />
      </div>
    );

  return (
    <div className="stream">
      <PageTop
        title={t('act.title')}
        subs={SUBS}
        base="/activity"
        active={sub.key}
        action={
          <button className="btn primary" onClick={() => setNoteOpen(true)}>
            {t('note.title')}
          </button>
        }
      />
      {body}
      <NoteDialog open={noteOpen} onClose={() => setNoteOpen(false)} />
    </div>
  );
}
