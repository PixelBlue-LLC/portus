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
import { AlertsSummary, Attribution, NextSteps, UpcomingCard } from './Today';
import { Card } from '../ui';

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

function Brief({ s, d }: { s: AppState; d: Derived }) {
  if (!d.view.positions.length) return null;
  return (
    <>
      <Card>
        <span className="label">{t('brief.title')}</span>
        <h2 style={{ fontSize: '1.35rem', lineHeight: 1.4 }}>{d.headline}</h2>
        {d.subline ? <p className="lead">{d.subline}</p> : null}
      </Card>
      <Card>
        <h2>{t('today.what')}</h2>
        <Attribution s={s} d={d} />
      </Card>
      <Card>
        <h2>{t('today.watch')}</h2>
        {d.watch.length ? (
          <ol className="list">
            {d.watch.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ol>
        ) : (
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            {t('today.watchEmpty')}
          </p>
        )}
      </Card>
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
      <div>
        {notes.map((n) => (
          <NoteRow key={n.id} n={n} />
        ))}
      </div>
    ) : (
      <div className="inset">{t('note.empty')}</div>
    );
  else
    body = (
      <>
        <NextSteps s={s} />
        <AlertsSummary s={s} d={d} />
        <Brief s={s} d={d} />
        <UpcomingCard s={s} />
        {notes.length ? (
          <section>
            <div className="groupTitle">{t('note.recent')}</div>
            {notes.slice(0, 3).map((n) => (
              <NoteRow key={n.id} n={n} />
            ))}
            {notes.length > 3 ? (
              <a className="linkbtn" href="#/activity/notes">
                {t('note.all', { n: notes.length })}
              </a>
            ) : null}
          </section>
        ) : null}
      </>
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
