/** 改版前（2026-12 之前）的地址：收藏的链接和旧页面里的链接照样能用 */
const LEGACY: Array<[string, string]> = [
  ['/holdings/edit', '/holdings/edit'],
  ['/holdings', '/'],
  ['/today', '/'],
  ['/risk', '/analysis/lookthrough'],
  ['/market', '/analysis/market'],
  ['/options', '/analysis/options'],
  ['/calendar', '/activity/calendar'],
  ['/plans', '/activity/alerts'],
];

export function normalizeRoute(raw: string): string {
  const r = raw || '/';
  for (const [from, to] of LEGACY) {
    if (r === from || r.startsWith(from + '/')) return from === to ? r : to + r.slice(from.length);
  }
  return r;
}
