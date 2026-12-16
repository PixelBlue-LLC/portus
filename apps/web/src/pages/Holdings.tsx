import { useMemo, useRef, useState } from 'react';
import {
  accountNames,
  accountOf,
  applyImport,
  accountName,
  DEFAULT_ACCOUNT,
  joinList,
  mergeHoldings,
  parseHoldingsCsv,
  parsePastedHoldings,
  parseFeed,
  applyFeed,
  type CashByAccount,
  type Holding,
  type ImportMode,
  type Lot,
  lotTotals,
  validLot,
  type ImportResult,
} from 'portus-core';
import { refreshMarket } from '../actions';
import { usd } from '../format';
import { getLang, t } from '../i18n';
import { setState, updateSettings, type AppState } from '../store';
import { Card, Money } from '../ui';

/** 没有行情的持仓，市值登记超过这么多天就标黄提醒更新 */
const STALE_DAYS = 30;

function dateLabel(iso: string): string {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : 'en-US', { year: sameYear ? undefined : 'numeric', month: getLang() === 'zh' ? 'numeric' : 'short', day: 'numeric' });
}

/** 「不拉行情 · 市值登记于 11月18日」；超过 30 天或不知道日期时标黄 */
export function ValuedNote({ at }: { at?: string }) {
  if (!at) return <span className="warn-text">{t('ht.noQuote')} · {t('ht.valuedUnknown')}</span>;
  const days = Math.floor((Date.now() - Date.parse(at)) / 864e5);
  const old = days > STALE_DAYS;
  return (
    <span className={old ? 'warn-text' : undefined} title={new Date(at).toLocaleString()}>
      {t('ht.noQuote')} · {t('ht.valuedAt', { d: dateLabel(at) })}
      {old ? t('ht.valuedOld', { n: days }) : ''}
    </span>
  );
}

// ---------------- 录入 / 导入 ----------------

/**
 * 一行持仓。成本可以按每股填，也可以按总成本填（券商导出的 Cost Basis 一般是总成本）；
 * basis 记住用户最后改的是哪一个，保存时以它为准，避免来回换算丢精度。
 */
type LotRow = { date: string; qty: string; price: string };
type Row = { symbol: string; qty: string; cost: string; total: string; basis: 'cost' | 'total'; account: string; manualPrice?: number; name?: string; noQuote?: boolean; mv?: string; valuedAt?: string; lots?: LotRow[]; lotsOpen?: boolean };
const parseLots = (ls: LotRow[] = []): Lot[] => ls.map((l) => ({ date: l.date, qty: Number(l.qty), price: Number(l.price) })).filter(validLot);
/** 有买入记录时，数量和成本由买入记录算出来 */
function withLots(r: Row, lots: LotRow[]): Row {
  const tot = lotTotals(parseLots(lots));
  if (!tot) return { ...r, lots };
  return { ...r, lots, qty: String(tot.qty), cost: fmt2(tot.costBasis), total: fmt2(tot.costBasis * tot.qty), basis: 'cost' };
}
/** 不像股票代码（有空格等）：当作债券、期权这类没有行情的持仓，市值手填 */
const nonTicker = (sym: string) => !!sym.trim() && !/^[A-Za-z][A-Za-z0-9.\-/]{0,9}$/.test(sym.trim());
const isNoQuoteRow = (r: Row) => !!r.noQuote || nonTicker(r.symbol);
const fmt2 = (v: number) => (Number.isFinite(v) && v ? String(Math.round(v * 100) / 100) : '');
const toRow = (h: Holding): Row => ({
  symbol: h.symbol,
  qty: String(h.qty),
  cost: fmt2(h.costBasis),
  total: fmt2(h.costBasis * h.qty),
  basis: 'total',
  account: accountOf(h),
  ...(h.manualPrice ? { manualPrice: h.manualPrice } : {}),
  ...(h.name ? { name: h.name } : {}),
  ...(h.noQuote ? { noQuote: true, mv: fmt2((h.manualPrice ?? h.costBasis) * h.qty), ...(h.valuedAt ? { valuedAt: h.valuedAt } : {}) } : {}),
  ...(h.lots?.length ? { lots: h.lots.map((l) => ({ date: l.date, qty: String(l.qty), price: String(l.price) })) } : {}),
});
const blank = (account: string): Row => ({ symbol: '', qty: '', cost: '', total: '', basis: 'cost', account });

function rowCostPerShare(r: Row): number {
  const qty = Number(r.qty);
  if (r.basis === 'total') return qty > 0 ? (Number(r.total) || 0) / qty : 0;
  return Number(r.cost) || 0;
}

function rowsToHoldings(rs: Row[]): Holding[] {
  return rs
    .filter((r) => r.symbol.trim() && Number(r.qty) > 0)
    .map((r) => {
      const noQuote = isNoQuoteRow(r);
      const mv = Number(r.mv);
      const manualPrice = noQuote && mv > 0 ? mv / Number(r.qty) : r.manualPrice;
      const lots = noQuote ? [] : parseLots(r.lots);
      const tot = lotTotals(lots);
      return {
        symbol: noQuote ? r.symbol.trim() : r.symbol.trim().toUpperCase(),
        qty: tot ? tot.qty : Number(r.qty),
        costBasis: tot ? tot.costBasis : rowCostPerShare(r),
        account: r.account,
        ...(tot ? { lots: lots.sort((a, b) => a.date.localeCompare(b.date)) } : {}),
        ...(manualPrice ? { manualPrice } : {}),
        ...(r.name || noQuote ? { name: r.name ?? r.symbol.trim() } : {}),
        // 手动新加、还没记过日期的行，保存时记成现在
        ...(noQuote ? { noQuote: true, valuedAt: r.valuedAt ?? new Date().toISOString() } : {}),
      };
    });
}

const hasLots = (r: Row) => !isNoQuoteRow(r) && parseLots(r.lots).length > 0;

/** 一只股票的买入记录：每笔的日期、股数、成交价。数量和成本由这些算出来 */
function LotsEditor({ r, onChange }: { r: Row; onChange: (lots: LotRow[]) => void }) {
  const lots = r.lots ?? [];
  const set = (k: number, f: keyof LotRow, v: string) => onChange(lots.map((l, j) => (j === k ? { ...l, [f]: v } : l)));
  const today = new Date().toISOString().slice(0, 10);
  const bad = lots.filter((l) => (l.date || l.qty || l.price) && !validLot({ date: l.date, qty: Number(l.qty), price: Number(l.price) })).length;
  return (
    <div className="lots-editor">
      <div className="lots-head">
        <b>{t('lot.title', { s: r.symbol.trim().toUpperCase() || t('edit.thisRow') })}</b>
        <span className="label">{t('lot.hint')}</span>
      </div>
      {lots.map((l, k) => (
        <div className="lot-row" key={k}>
          <label>
            <span className="cell-label">{t('lot.date')}</span>
            <input className="input" type="date" max={today} value={l.date} aria-label={t('lot.date')} onChange={(e) => set(k, 'date', e.target.value)} />
          </label>
          <label>
            <span className="cell-label">{t('lot.qty')}</span>
            <input className="input" inputMode="decimal" value={l.qty} placeholder="10" aria-label={t('lot.qty')} onChange={(e) => set(k, 'qty', e.target.value)} />
          </label>
          <label>
            <span className="cell-label">{t('lot.price')}</span>
            <input className="input" inputMode="decimal" value={l.price} placeholder="150" aria-label={t('lot.price')} onChange={(e) => set(k, 'price', e.target.value)} />
          </label>
          <button type="button" className="btn icon small" aria-label={t('lot.remove')} onClick={() => onChange(lots.filter((_, j) => j !== k))}>
            ×
          </button>
        </div>
      ))}
      <div className="row">
        <button type="button" className="btn small" onClick={() => onChange([...lots, { date: '', qty: '', price: '' }])}>
          {t('lot.addRow')}
        </button>
        {bad ? <span className="label warn-text">{t('lot.bad', { n: bad })}</span> : null}
      </div>
    </div>
  );
}

type Pending = ImportResult & { source: 'csv' | 'paste' };

export function HoldingsEditor({ s }: { s: AppState }) {
  // 示例数据不带进录入页：用户录的是自己的持仓
  const startHoldings = s.isSample ? [] : s.holdings;
  const startCash = s.isSample ? {} : s.cashByAccount;
  const startAccounts = accountNames(startHoldings, startCash);
  const [rows, setRows] = useState<Row[]>(() => startHoldings.map(toRow));
  const [cash, setCash] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(startCash).map(([a, v]) => [a, String(v)])));
  const [extraAccounts, setExtraAccounts] = useState<string[]>([]);
  const [acct, setAcct] = useState(startAccounts[0] ?? DEFAULT_ACCOUNT);
  const [paste, setPaste] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [wasSample, setWasSample] = useState(!!s.isSample);
  const fileRef = useRef<HTMLInputElement>(null);

  const workingHoldings = rowsToHoldings(rows);
  const workingCash: CashByAccount = Object.fromEntries(Object.entries(cash).filter(([, v]) => Number(v) > 0).map(([a, v]) => [a, Number(v)]));
  const accounts = useMemo(() => {
    const names = accountNames(workingHoldings, workingCash);
    for (const a of [...extraAccounts, acct]) if (!names.includes(a)) names.push(a);
    return names;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, cash, extraAccounts, acct]);

  const visible = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.account === acct);
  const setCell = (i: number, k: 'symbol' | 'qty' | 'cost' | 'total', v: string) =>
    setRows((rs) =>
      rs.map((r, j) => {
        if (j !== i) return r;
        const next = { ...r, [k]: v };
        const qty = Number(next.qty);
        // 改每股就算总成本，改总成本就算每股；改数量时保持用户上次填的那一个不变
        if (k === 'cost') return { ...next, basis: 'cost', total: qty > 0 ? fmt2(Number(v) * qty) : next.total };
        if (k === 'total') return { ...next, basis: 'total', cost: qty > 0 ? fmt2(Number(v) / qty) : next.cost };
        if (k === 'qty') return next.basis === 'total' ? { ...next, cost: qty > 0 ? fmt2(Number(next.total) / qty) : next.cost } : { ...next, total: fmt2(Number(next.cost) * qty) };
        return next;
      }),
    );
  const priceOf = (r: Row) => {
    if (isNoQuoteRow(r)) return Number(r.mv) > 0 && Number(r.qty) > 0 ? Number(r.mv) / Number(r.qty) : r.manualPrice;
    return s.market.quotes[r.symbol.trim().toUpperCase()]?.price ?? r.manualPrice;
  };
  const acctTotals = visible.reduce(
    (t, { r }) => {
      const qty = Number(r.qty) || 0;
      const p = priceOf(r);
      return { cost: t.cost + rowCostPerShare(r) * qty, mv: t.mv + (p ? p * qty : 0), missing: t.missing || (!p && qty > 0) };
    },
    { cost: 0, mv: 0, missing: false },
  );

  const addAccount = () => {
    const name = prompt(t('edit.acctPrompt'))?.trim();
    if (!name) return;
    if (!accounts.includes(name)) setExtraAccounts((xs) => [...xs, name]);
    setAcct(name);
  };
  const removeAccount = () => {
    if (!confirm(t('edit.removeConfirm', { a: accountName(acct, getLang()) }))) return;
    setRows((rs) => rs.filter((r) => r.account !== acct));
    setCash((c) => {
      const { [acct]: _gone, ...rest } = c;
      return rest;
    });
    setExtraAccounts((xs) => xs.filter((x) => x !== acct));
    const left = accounts.filter((a) => a !== acct);
    setAcct(left[0] ?? DEFAULT_ACCOUNT);
  };

  const startImport = (r: ImportResult, source: Pending['source']) => {
    if (!r.holdings.length) {
      setMsg(r.skipped[0] ?? t('edit.noneFound'));
      return;
    }
    setMsg('');
    // 导入的债券、期权等：市值就是今天券商给的，记下登记时间
    const now = new Date().toISOString();
    setPending({ ...r, holdings: r.holdings.map((h) => (h.noQuote ? { ...h, valuedAt: now } : h)), source });
  };

  const save = () => {
    setState({ holdings: workingHoldings, cashByAccount: workingCash, attribution: undefined, isSample: false });
    location.hash = '#/';
    if (s.settings.finnhubKey) void refreshMarket();
  };

  return (
    <>
      <header className="page-head">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span className="title">{t('edit.title')}</span>
          <span className="label">{t('edit.sub')}</span>
        </div>
        <button className="btn primary" onClick={save}>
          {t('edit.save')}
        </button>
      </header>

      {pending ? (
        <ImportDialog
          pending={pending}
          current={{ holdings: workingHoldings, cash: workingCash }}
          wasSample={wasSample}
          defaultAccount={pending.broker ?? (pending.source === 'paste' ? acct : accounts.length === 1 && !workingHoldings.length ? accounts[0]! : '')}
          accountView={s.settings.accountView}
          onCancel={() => setPending(null)}
          onConfirm={(applied, account, view) => {
            setRows(applied.holdings.map(toRow));
            setCash(Object.fromEntries(Object.entries(applied.cash).map(([a, v]) => [a, String(v)])));
            setExtraAccounts([]);
            setAcct(account);
            setWasSample(false);
            if (view) updateSettings({ accountView: view });
            const sk = pending.skipped;
            const skip = sk.length ? t('edit.skipped', { n: sk.length, list: joinList(sk.slice(0, 3), getLang()) + (sk.length > 3 ? '…' : '') }) : '';
            setMsg(t('edit.imported', { n: pending.holdings.length, a: accountName(account, getLang()), skip }));
            setPending(null);
          }}
        />
      ) : null}

      <Card>
        <div className="card-head">
          <div className="chips-row" role="tablist" aria-label={t('edit.acctTabs')}>
            {accounts.map((a) => (
              <button key={a} role="tab" aria-selected={a === acct} className={`acct-chip ${a === acct ? 'on' : ''}`} onClick={() => setAcct(a)}>
                {accountName(a, getLang())}
              </button>
            ))}
            <button className="acct-chip add" onClick={addAccount}>
              {t('edit.addAcct')}
            </button>
          </div>
          {accounts.length > 1 ? (
            <button className="btn small" onClick={removeAccount}>
              {t('edit.delAcct')}
            </button>
          ) : null}
        </div>
        <div className="edit-list">
          <div className="edit-row edit-head">
            <span>{t('col.symbol')}</span>
            <span>{t('col.qty')}</span>
            <span>{t('col.cost')}</span>
            <span>{t('col.total')}</span>
            <span>{t('col.mv')}</span>
            <span />
          </div>
          {visible.map(({ r, i }) => (
            <div className="edit-row" key={i}>
              <div className="cell">
                <label className="cell" style={{ display: 'contents' }}>
                  <span className="cell-label">{t('col.symbol')}</span>
                  <input className="input" value={r.symbol} placeholder="AAPL" onChange={(e) => setCell(i, 'symbol', e.target.value)} />
                </label>
                {!isNoQuoteRow(r) ? (
                  <button type="button" className="lot-toggle" aria-expanded={!!r.lotsOpen} onClick={() => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, lotsOpen: !x.lotsOpen, lots: x.lots?.length ? x.lots : [{ date: '', qty: x.qty, price: x.cost }] } : x)))}>
                    {parseLots(r.lots).length ? t('lot.count', { n: parseLots(r.lots).length }) : t('lot.add')}
                  </button>
                ) : null}
              </div>
              <label className="cell"><span className="cell-label">{t('col.qty')}</span><input className="input" inputMode="decimal" value={r.qty} placeholder="10" readOnly={hasLots(r)} title={hasLots(r) ? t('lot.derived') : undefined} onChange={(e) => setCell(i, 'qty', e.target.value)} /></label>
              <label className="cell"><span className="cell-label">{t('col.cost')}</span><input className="input" inputMode="decimal" value={r.cost} placeholder="150" readOnly={hasLots(r)} title={hasLots(r) ? t('lot.derived') : undefined} onChange={(e) => setCell(i, 'cost', e.target.value)} /></label>
              <label className="cell"><span className="cell-label">{t('col.total')}</span><input className="input" inputMode="decimal" value={r.total} placeholder="1500" readOnly={hasLots(r)} title={hasLots(r) ? t('lot.derived') : undefined} onChange={(e) => setCell(i, 'total', e.target.value)} /></label>
              {isNoQuoteRow(r) ? (
                <label className="cell" title={t('edit.mvManual')}>
                  <span className="cell-label">{t('col.mv')}</span>
                  <input className="input" inputMode="decimal" value={r.mv ?? ''} placeholder={t('edit.mvPh')} aria-label={t('edit.mvManual')} onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, mv: e.target.value, valuedAt: new Date().toISOString() } : x)))} />
                  {r.valuedAt ? <span className="cell-name">{t('ht.valuedAt', { d: dateLabel(r.valuedAt) })}</span> : null}
                </label>
              ) : (
                <span className="cell mv" title={r.name}>
                  <span className="cell-label">{t('col.mv')}</span>
                  <span>{priceOf(r) && Number(r.qty) > 0 ? usd(priceOf(r)! * Number(r.qty), 2) : '—'}</span>
                  {r.name ? <span className="cell-name">{r.name}</span> : null}
                </span>
              )}
              <button className="btn icon small del" aria-label={t('edit.delRow', { s: r.symbol || t('edit.thisRow') })} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                ×
              </button>
              {r.lotsOpen && !isNoQuoteRow(r) ? <LotsEditor r={r} onChange={(lots) => setRows((rs) => rs.map((x, j) => (j === i ? withLots(x, lots) : x)))} /> : null}
            </div>
          ))}
          {!visible.length ? <span className="label">{t('edit.emptyAcct', { a: accountName(acct, getLang()) })}</span> : null}
          {visible.length ? (
            <div className="edit-total">
              {t('edit.totals', { a: accountName(acct, getLang()), c: usd(acctTotals.cost, 2), m: acctTotals.mv ? usd(acctTotals.mv, 2) : '—' })}
              {acctTotals.mv ? (
                <>
                  {t('edit.unreal')}
                  <Money v={acctTotals.mv - acctTotals.cost} digits={2} />
                </>
              ) : null}
              {Number(cash[acct]) > 0 ? t('edit.withCash', { v: usd(acctTotals.mv + Number(cash[acct]), 2) }) : null}
              {acctTotals.missing ? <span className="label">{t('edit.missing')}</span> : null}
            </div>
          ) : null}
        </div>
        <div className="row">
          <button className="btn small" onClick={() => setRows((rs) => [...rs, blank(acct)])}>
            {t('edit.addRow')}
          </button>
          <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <span>{t('edit.cashLabel', { a: accountName(acct, getLang()) })}</span>
            <input className="input" style={{ width: 140 }} inputMode="decimal" value={cash[acct] ?? ''} placeholder="0" onChange={(e) => setCash((c) => ({ ...c, [acct]: e.target.value }))} />
          </label>
        </div>
      </Card>

      <div className="grid2">
        <Card>
          <h2>{t('imp.csvTitle')}</h2>
          <p className="body" style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>
            {t('imp.csvBody')} {t('imp.jsonNote')}
          </p>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.json,text/csv,text/plain,application/json"
            className="sr"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const text = await f.text();
              e.target.value = '';
              // Portus 数据接口格式的 .json：可以一次含多个账户，同名账户整体替换
              if (/\.json$/i.test(f.name) || text.trimStart().startsWith('{')) {
                const feed = parseFeed(text, getLang());
                if (feed.errors.length) return setMsg(feed.errors[0]!);
                const now = new Date().toISOString();
                const accounts = feed.accounts.map((a) => ({ ...a, holdings: a.holdings.map((h) => (h.noQuote && !h.valuedAt ? { ...h, valuedAt: now } : h)) }));
                const applied = applyFeed({ holdings: workingHoldings, cash: workingCash }, accounts, { wasSample });
                setRows(applied.holdings.map(toRow));
                setCash(Object.fromEntries(Object.entries(applied.cash).map(([a, v]) => [a, String(v)])));
                setExtraAccounts([]);
                setAcct(accounts[0]!.name);
                setWasSample(false);
                setMsg(
                  t('feed.imported', {
                    n: accounts.length,
                    list: joinList(accounts.map((a) => a.name), getLang()),
                    warn: feed.warnings.length ? t('feed.importWarn', { n: feed.warnings.length }) : '',
                  }),
                );
                return;
              }
              startImport(parseHoldingsCsv(text, getLang()), 'csv');
            }}
          />
          <button className="btn" onClick={() => fileRef.current?.click()}>
            {t('imp.choose')}
          </button>
        </Card>
        <Card>
          <h2>{t('imp.pasteTitle')}</h2>
          <label className="field">
            <span>{t('imp.pasteHint')}</span>
            <textarea className="input" value={paste} placeholder={'NVDA 30 92\nAAPL 20 150'} rows={5} onChange={(e) => setPaste(e.target.value)} />
          </label>
          <button
            className="btn"
            disabled={!paste.trim()}
            onClick={() => {
              startImport(parsePastedHoldings(paste, getLang()), 'paste');
              setPaste('');
            }}
          >
            {t('imp.parse')}
          </button>
        </Card>
      </div>
      {msg ? <div className="banner">{msg}</div> : null}
    </>
  );
}

function ImportDialog({
  pending,
  current,
  wasSample,
  defaultAccount,
  accountView,
  onCancel,
  onConfirm,
}: {
  pending: Pending;
  current: { holdings: Holding[]; cash: CashByAccount };
  wasSample: boolean;
  defaultAccount: string;
  accountView: 'merged' | 'split';
  onCancel: () => void;
  onConfirm: (applied: { holdings: Holding[]; cash: CashByAccount }, account: string, view?: 'merged' | 'split') => void;
}) {
  const existing = accountNames(current.holdings, current.cash);
  const hasReal = !wasSample && current.holdings.length > 0;
  const [mode, setMode] = useState<ImportMode>('add');
  const [account, setAccount] = useState(defaultAccount);
  const name = account.trim();

  const preview = name ? applyImport(current, pending, { mode, account: name, wasSample }) : null;
  const updatesExisting = hasReal && mode === 'add' && existing.includes(name) && current.holdings.some((h) => accountOf(h) === name);
  // 只有粘贴进当前账户时才按代码合并；CSV 是整个账户的快照，直接替换这个账户
  const applied = preview && pending.source === 'paste' && hasReal && mode === 'add' && updatesExisting
    ? { holdings: mergeHoldings(current.holdings, pending.holdings.map((h) => ({ ...h, account: name }))), cash: preview.cash }
    : preview;

  return (
    <div className="card import-dialog" role="dialog" aria-label={t('dlg.aria')}>
      <h2>{t('dlg.found', { n: pending.holdings.length, cash: pending.cash != null ? t('dlg.cash', { v: usd(pending.cash) }) : '' })}</h2>
      {wasSample ? <span className="label">{t('dlg.sampleGone')}</span> : null}

      <label className="field">
        <span>{t('dlg.whichAcct')}</span>
        <input className="input" list="acct-list" value={account} placeholder={t('dlg.acctPh')} onChange={(e) => setAccount(e.target.value)} />
        <datalist id="acct-list">
          {existing.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
        {pending.broker && pending.broker === name ? <span className="label">{t('dlg.detected', { b: pending.broker })}</span> : null}
      </label>

      {hasReal ? (
        <fieldset className="choice">
          <legend>{t('dlg.existing', { n: current.holdings.length, list: joinList(existing.map((a) => accountName(a, getLang())), getLang()) })}</legend>
          <label>
            <input type="radio" name="mode" checked={mode === 'add'} onChange={() => setMode('add')} />
            <span>
              {t('dlg.add')}
              {updatesExisting ? (
                <em>{t(pending.source === 'csv' ? 'dlg.updCsv' : 'dlg.updPaste', { a: accountName(name, getLang()) })}</em>
              ) : (
                <em>{t('dlg.newAcct', { a: name || '…' })}</em>
              )}
            </span>
          </label>
          <label>
            <input type="radio" name="mode" checked={mode === 'replace'} onChange={() => setMode('replace')} />
            <span>
              {t('dlg.replace')}
            </span>
          </label>
        </fieldset>
      ) : null}

      <div className="row">
        <button className="btn primary" disabled={!applied} onClick={() => applied && onConfirm(applied, name, undefined)}>
          {t('dlg.confirm')}
        </button>
        <button className="btn" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </div>
  );
}
