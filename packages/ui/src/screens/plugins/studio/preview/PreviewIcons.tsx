// lucide icons (ISC) the preview tab uses that the shared Icon part does not carry.
const PATHS = {
  crosshair: ['M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z', 'M22 12h-4', 'M6 12H2', 'M12 6V2', 'M12 22v-4'],
  bot: ['M12 8V4H8', 'M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z', 'M2 14h2', 'M20 14h2', 'M15 13v2', 'M9 13v2'],
  smartphone: ['M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z', 'M12 18h.01'],
  'rotate-cw': ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'],
  'arrow-up': ['m5 12 7-7 7 7', 'M12 19V5'],
} as const;

export type PreviewIconName = keyof typeof PATHS;

export function PreviewIcon({ name, size = 14, strokeWidth = 1.75 }: { name: PreviewIconName; size?: number; strokeWidth?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className="oc-sv5p-ico">
    {PATHS[name].map(d => <path key={d} d={d} />)}
  </svg>;
}
