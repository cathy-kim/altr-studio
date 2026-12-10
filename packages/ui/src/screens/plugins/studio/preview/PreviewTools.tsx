import { t, useI18n } from '../../../../i18n/index.ts';
import { stageAt } from './preview-model.ts';
import { PreviewIcon } from './PreviewIcons.tsx';
import type { PreviewState } from './usePreview.ts';
import './preview.css';

/** The preview tab's tools on the tab strip: element pick, AI play, phone size, where the reader is, the meter and start over. */
export function PreviewTools({ preview }: { preview: PreviewState }) {
  useI18n();
  const { script } = preview;
  if (!script) return null;
  const story = script.kind === 'story';
  const scene = story ? script.scenes[preview.index] : undefined;
  const where = story ? (scene ? (scene.number !== undefined ? t('plugins-studio.v5NodeEpisode', { n: scene.number }) : t('plugins-studio.v5NodeEnding')) : '') : stageAt(script.stages, preview.value)?.text ?? '';
  return <span className="oc-sv5p-tools">
    <button type="button" className="oc-sv5p-tool" data-studio="pick" aria-pressed={preview.picking} title={t('plugins-studio.v5PickElementTitle')} onClick={preview.togglePick}>
      <PreviewIcon name="crosshair" />{t('plugins-studio.v5PickElement')}
    </button>
    {story ? <button type="button" className="oc-sv5p-tool" data-studio="ai-play" aria-pressed={preview.playing} disabled={!preview.canPlay}
      title={t('plugins-studio.v5AiPlayTitle')} onClick={preview.toggleAiPlay}>
      <PreviewIcon name="bot" />{t('plugins-studio.v5AiPlay')}
    </button> : null}
    {story ? <button type="button" className="oc-sv5-iconbtn" data-studio="phone-size" aria-pressed={preview.phone}
      aria-label={t('plugins-studio.v5PhoneSize')} title={t('plugins-studio.v5PhoneSize')} onClick={preview.togglePhone}>
      <PreviewIcon name="smartphone" size={16} />
    </button> : null}
    {where ? <span className="oc-sv5p-tool oc-sv5p-tool--text" data-studio="preview-where">{where}</span> : null}
    {script.meter ? <span className="oc-sv5p-tool oc-sv5p-tool--text oc-sv5p-meter" data-studio="meter">{t('plugins-studio.v5Meter', { name: script.meter.label, value: preview.value })}</span> : null}
    <button type="button" className="oc-sv5-iconbtn" data-studio="restart" aria-label={t('plugins-studio.v5Restart')} title={t('plugins-studio.v5Restart')} onClick={preview.restart}>
      <PreviewIcon name="rotate-cw" size={16} />
    </button>
  </span>;
}
