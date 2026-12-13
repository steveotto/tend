export function RhythmSnoozeMoon({ filled = false }: { filled?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill={filled ? 'currentColor' : 'none'}
    >
      <path
        d="M17.8 15.7A7.8 7.8 0 0 1 8.3 6.2a7.8 7.8 0 1 0 9.5 9.5Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        transform="translate(0 -2)"
      />
    </svg>
  );
}
