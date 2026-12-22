/** Two candles, one closed up and one down. */
export function Mark({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M7.5 1.5V6M7.5 18v4.5M16.5 3v4.5M16.5 16v5" />
      <rect x="4" y="6" width="7" height="12" rx="1.5" />
      <rect x="13" y="7.5" width="7" height="8.5" rx="1.5" fill="currentColor" />
    </svg>
  )
}
