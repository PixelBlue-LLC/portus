/**
 * 总资产每日快照：Portus 不存历史持仓，只在浏览器里每天记一次总资产，
 * 攒够几天后画走势。同一天多次刷新只留最后一次。
 */
export interface Snapshot {
  /** YYYY-MM-DD（用户本地日期） */
  date: string;
  total: number;
  /** 各账户的总资产（含该账户现金） */
  accounts?: Record<string, number>;
}

/** 最多留多少天（约三年） */
export const SNAPSHOT_KEEP = 1100;

export function recordSnapshot(list: Snapshot[], snap: Snapshot, keep = SNAPSHOT_KEEP): Snapshot[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(snap.date) || !Number.isFinite(snap.total) || snap.total <= 0) return list;
  const rest = list.filter((s) => s.date !== snap.date);
  const round = (v: number) => Math.round(v * 100) / 100;
  const clean: Snapshot = {
    date: snap.date,
    total: round(snap.total),
    ...(snap.accounts ? { accounts: Object.fromEntries(Object.entries(snap.accounts).map(([k, v]) => [k, round(v)])) } : {}),
  };
  return [...rest, clean].sort((a, b) => a.date.localeCompare(b.date)).slice(-keep);
}

const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * 某个范围内的点：days = 0 表示全部。account 给了就取这个账户的值（没记到的那天跳过）。
 */
export function snapshotSeries(list: Snapshot[], today: string, days: number, account?: string): Array<{ date: string; value: number }> {
  const from = days > 0 ? addDays(today, -days) : '';
  const out: Array<{ date: string; value: number }> = [];
  for (const s of list) {
    if (s.date < from || s.date > today) continue;
    const v = account ? s.accounts?.[account] : s.total;
    if (v != null && v > 0) out.push({ date: s.date, value: v });
  }
  return out;
}
