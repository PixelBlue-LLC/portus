/** 线条图标（来自布局稿），currentColor 描边 */
const PATHS = {
  eye: '<path d="M2 12Q12 -4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  closed: '<path d="M3 3L21 21M5 6Q3 8 2 12Q9 23 17 18M9 4Q16 2 22 12L20 15M10 10L14 14"/>',
  settings: '<path d="M3 7H6M10 7H21M3 17H14M18 17H21"/><circle cx="8" cy="7" r="2.6"/><circle cx="16" cy="17" r="2.6"/>',
  down: '<path d="M6 9L12 15L18 9"/>',
  close: '<path d="M5 5L19 19M19 5L5 19"/>',
  sort: '<path d="M6 9L12 3L18 9M6 15L12 21L18 15"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  rise: '<path d="M5 19 19 5M6 5h13v13"/>',
  fall: '<path d="M5 5 19 19M6 19h13V6"/>',
  add: '<path d="M12 4v16M4 12h16"/>',
  upload: '<path d="M4 15v5h16v-5M12 16V3M7 8l5-5 5 5"/>',
  layers: '<path d="m3 7 9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5"/>',
  wave: '<path d="M2 12h5l4-9 3 18 4-9h4"/>',
  search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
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
