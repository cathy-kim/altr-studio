const PATHS = {
  left: ['m15 18-6-6 6-6'],
  right: ['m9 18 6-6-6-6'],
  refresh: ['M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8', 'M21 3v5h-5', 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16', 'M8 16H3v5'],
  up: ['m5 12 7-7 7 7', 'M12 19V5'],
} as const;

/** lucide icons (ISC), only the paths the node forms use. */
export function FormIcon({ name, size = 12, strokeWidth = 2 }: { name: keyof typeof PATHS; size?: number; strokeWidth?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {PATHS[name].map(d => <path key={d} d={d} />)}
  </svg>;
}
