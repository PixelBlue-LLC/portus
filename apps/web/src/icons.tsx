/** 线条图标（来自布局稿），currentColor 描边 */
const PATHS = {
  eye: '<path d="M2 12Q12 -4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  closed: '<path d="M3 3L21 21M5 6Q3 8 2 12Q9 23 17 18M9 4Q16 2 22 12L20 15M10 10L14 14"/>',
  settings: '<path d="M3 7H6M10 7H21M3 17H14M18 17H21"/><circle cx="8" cy="7" r="2.6"/><circle cx="16" cy="17" r="2.6"/>',
  down: '<path d="M6 9L12 15L18 9"/>',
  close: '<path d="M5 5L19 19M19 5L5 19"/>',
  sort: '<path d="M6 9L12 3L18 9M6 15L12 21L18 15"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 19 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: PATHS[name] }}
    />
  );
}

/** Portus 标志：两面帆 + 水面 */
export function Logo() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <path style={{ fill: 'var(--logo1)' }} d="M20 2C16 13 11 20 3 26h17Z" />
      <path style={{ fill: 'var(--logo2)' }} d="M23 7c3 8 8 14 14 19H23z" />
      <path style={{ fill: 'var(--logo3)' }} d="M1 29h38l-5 6c-8-2-17 5-28 0z" />
    </svg>
  );
}
