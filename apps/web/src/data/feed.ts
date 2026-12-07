/**
 * 从用户自己填的地址读取 Portus 数据接口格式的持仓（格式见 docs/DATA-FEED.md）。
 * 地址通常是用户自己电脑上的适配器，比如 http://localhost:8787/portus.json。
 * Portus 不认识任何券商，只读这一种格式；请求从浏览器直接发到这个地址。
 */
import { t } from '../i18n';

export class FeedError extends Error {}

export async function fetchFeedText(url: string, timeoutMs = 10000): Promise<string> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new FeedError(t('feed.err.url'));
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new FeedError(t('feed.err.url'));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(u.toString(), { cache: 'no-store', signal: ctl.signal, credentials: 'omit' });
  } catch (e) {
    // 连不上、没开跨域许可、浏览器拦了本机地址，都会落到这里，浏览器不告诉网页具体原因
    throw new FeedError(ctl.signal.aborted ? t('feed.err.timeout') : t('feed.err.network'));
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new FeedError(t('feed.err.status', { n: res.status }));
  return res.text();
}
