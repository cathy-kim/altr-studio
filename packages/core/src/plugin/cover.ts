import { z } from 'zod';
import { getLocale, t } from '../locale/runtime.ts';
import '../locale/messages/builtin.ts';

export const COVER_SLOTS = ['IDENTITY', 'SUBJECT', 'HAIR', 'WARDROBE', 'MOMENT', 'FRAME', 'GROUND', 'LIGHT', 'TITLE', 'ART', 'GUARD'] as const;
export type CoverSlot = typeof COVER_SLOTS[number];
export type CoverSlots = Record<CoverSlot, string>;
const formats = ['webtoon', 'serial', 'thumbnail'] as const;
export type CoverFormat = typeof formats[number];
const slotSchema = z.object(Object.fromEntries(COVER_SLOTS.map(slot => [slot, z.string().max(slot === 'SUBJECT' ? 64_000 : 4096)])) as Record<CoverSlot, z.ZodString>).strict();
const optionsSchema = z.object({
  route: z.enum(['subscription', 'credit']).optional(),
  format: z.enum(formats).optional(),
  previous: slotSchema.optional(),
  overrides: slotSchema.partial().optional(),
}).strict();
export type CoverOptions = z.infer<typeof optionsSchema>;
export const coverTool = (options?: CoverOptions) => options?.route === 'credit' ? 'webtoon_cover_credit' : 'webtoon_cover';

export function coverPrompt(text: string, options: CoverOptions = {}, locale = getLocale()) {
  const copy = (key: string) => t('builtin.cover.' + key, {}, locale);
  const { format, previous, overrides } = optionsSchema.parse(options);
  const brief = text.trim().replace(/^\/webtoon-cover(?:\s+|$)/u, '');
  const command = /^(연재표지|회차썸네일|serial|thumbnail|連載表紙|各話サムネイル)(?:\s+|$)/u.exec(brief);
  const subject = brief.slice(command?.[0].length ?? 0).trim();
  const kind = format ?? (command ? ['회차썸네일', 'thumbnail', '各話サムネイル'].includes(command[1]!) ? 'thumbnail' : 'serial' : 'webtoon');
  const base: CoverSlots = previous ?? {
    IDENTITY: copy('IDENTITY'),
    SUBJECT: subject || copy('SUBJECT'),
    HAIR: copy('HAIR'),
    WARDROBE: copy('WARDROBE'),
    MOMENT: copy('MOMENT'),
    FRAME: copy(kind),
    GROUND: copy('GROUND'),
    LIGHT: copy('LIGHT'),
    TITLE: copy('TITLE'),
    ART: copy('ART'),
    GUARD: copy('GUARD'),
  };
  const slots = { ...base };
  for (const slot of COVER_SLOTS) {
    const override = overrides?.[slot];
    if (override !== undefined) slots[slot] = override;
  }
  const changed = COVER_SLOTS.filter(slot => previous && previous[slot] !== slots[slot]);
  return { slots, changed, format: kind, summary: t('builtin.cover.summary',
    { slots: previous ? changed.join(', ') || copy('none') : copy('first') }, locale),
    prompt: COVER_SLOTS.map(slot => slot + ': ' + slots[slot]).join('\n') };
}
