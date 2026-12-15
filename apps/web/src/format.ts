import { getLang } from './i18n';

const MINUS = '−';
/** 右上角「隐藏金额」打开时，所有美元金额显示成这个 */
export const MASK = '••••';
let hidden = false;
export function setHidden(v: boolean): void {
  hidden = v;
}
export function isHidden(): boolean {
  return hidden;
}

export function usd(v: number, digits = 0): string {
  if (hidden) return MASK;
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${v < 0 ? MINUS : ''}$${s}`;
}

export function signedUsd(v: number, digits = 0): string {
  if (hidden) return MASK;
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${v < 0 ? MINUS : '+'}$${s}`;
}

export function signedPct(v: number, digits = 2): string {
  return `${v < 0 ? MINUS : '+'}${Math.abs(v).toFixed(digits)}%`;
}

export function num(v: number, digits = 2): string {
  return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: digits });
}

export function timeLabel(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString(getLang() === 'zh' ? 'zh-CN' : 'en-US', { month: getLang() === 'zh' ? 'numeric' : 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function ageMinutes(iso?: string): number | null {
  if (!iso) return null;
  return (Date.now() - new Date(iso).getTime()) / 60000;
}
