import { t } from '../i18n/index.ts';
import type { PluginApi } from '@opencharacter/core/studio';
import { useState } from 'react';
import { errorText } from '../labels.ts';
import { Button } from './Button.tsx';

interface Props {
  productId: string;
  save: NonNullable<PluginApi['reviewWork']>;
}

export function WorkReview({ productId, save }: Props) {
  const [stars, setStars] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  async function submit() {
    setSaving(true);
    try { await save(productId, Number(stars)); setNotice(t('screenShell.reviewSaved')); }
    catch (error) { setNotice(errorText(error)); }
    finally { setSaving(false); }
  }
  return <fieldset disabled={saving} className="flex flex-wrap items-end gap-2">
    <label className="grid gap-1 text-sm font-semibold">{t('screenShell.myRating')}<select className="rounded-md border border-line bg-bg p-2" value={stars}
        onChange={event => { setStars(event.target.value); setNotice(''); }}>
        <option value="">{t('screenShell.choose')}</option>{[5, 4, 3, 2, 1].map(n => <option key={n} value={n}>{t('screenShell.stars', { n })}</option>)}
      </select>
    </label>
    <Button disabled={!stars} onClick={() => void submit()}>{t('screenShell.saveRating')}</Button>
    {notice && <p role="status" className="w-full text-sm">{notice}</p>}
  </fieldset>;
}
