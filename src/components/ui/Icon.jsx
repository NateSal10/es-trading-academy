export function Mark({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 1v5M7 17v4M17 3v4M17 18v5" stroke="currentColor" strokeWidth="1.6" />
      <rect x="2.5" y="6" width="9" height="11" fill="var(--blue)" />
      <rect x="12.5" y="7" width="9" height="11" fill="var(--red)" />
    </svg>
  )
}
