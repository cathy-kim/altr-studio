import { useState, type KeyboardEvent } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import type { Expression, PreviewScript } from './preview-model.ts';
import { PreviewIcon } from './PreviewIcons.tsx';
import type { PreviewPick, PreviewState } from './usePreview.ts';
import { AssetImg } from '../../../../parts/AssetImg.tsx';
import './preview.css';

const FACE_LABEL: Record<Expression, string> = {
  calm: 'plugins-studio.v5ExprCalm', smile: 'plugins-studio.v5ExprSmile', surprise: 'plugins-studio.v5ExprSurprise',
  shy: 'plugins-studio.v5ExprShy', sad: 'plugins-studio.v5ExprSad', angry: 'plugins-studio.v5ExprAngry',
};

interface PreviewPanelProps {
  readonly preview: PreviewState;
  /** Turns a pack-relative asset path into a URL the screen can load. */
  readonly assetUrl?: (path: string) => string;
}

/** While picking, an element acts as a button that sends itself to the chat as a context chip. */
function pickable(preview: PreviewState, pick: PreviewPick) {
  if (!preview.picking) return {};
  return {
    role: 'button', tabIndex: 0, 'data-pickable': true, 'aria-label': pick.label,
    onClick: () => preview.pick(pick),
    onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); preview.pick(pick); } },
  };
}

/** The preview tab body: a visual novel for story packs, a character chat for character packs. */
export function PreviewPanel({ preview, assetUrl = p => p }: PreviewPanelProps) {
  useI18n();
  const { script } = preview;
  const empty = !script || (script.kind === 'story' && !script.scenes.length);
  if (empty) return <p className="oc-sv5p-empty" data-studio="preview-empty">{t('plugins-studio.v5NoPreviewYet')}</p>;
  return <div className="oc-sv5p" data-studio="preview" data-picking={preview.picking || undefined}>
    {script.kind === 'story' ? <StoryPreview preview={preview} script={script} assetUrl={assetUrl} /> : <ChatPreview preview={preview} script={script} assetUrl={assetUrl} />}
    {preview.error ? <p className="oc-sv5p-error" role="alert">{preview.error}</p> : null}
  </div>;
}

type StoryScript = Extract<PreviewScript, { kind: 'story' }>;
type ChatScript = Extract<PreviewScript, { kind: 'chat' }>;

function StoryPreview({ preview, script, assetUrl }: { preview: PreviewState; script: StoryScript; assetUrl: (path: string) => string }) {
  const scene = script.scenes[preview.index] ?? script.scenes[0];
  if (!scene) return null;
  const episode = { type: 'episode', id: scene.episodeId } as const;
  // An ending has no episode number (the flow tab names it apart): its tag and pick labels say "ending" and its title.
  const number = scene.number;
  const tag = number !== undefined ? t('plugins-studio.v5NodeEpisode', { n: number }) : t('plugins-studio.v5NodeEnding');
  const endingLabel = tag + ' · ' + scene.title;
  return <div className="oc-sv5p-vn" data-studio="vn" data-phone={preview.phone || undefined} data-episode={scene.episodeId}>
    {scene.image ? <AssetImg className="oc-sv5p-vn__img" src={assetUrl(scene.image)} alt=""
      {...pickable(preview, { label: number !== undefined ? t('plugins-studio.v5PickSceneImage', { episode: number }) : endingLabel, target: episode })} /> : <span className="oc-sv5p-vn__img" />}
    {preview.playing ? <span className="oc-sv5p-vn__auto" data-studio="ai-playing" role="status"><i className="oc-sv5p-spin" aria-hidden="true" />{t('plugins-studio.v5AiPlaying')}</span> : null}
    <span className="oc-sv5p-vn__shade" aria-hidden="true" />
    <span className="oc-sv5p-vn__top">{tag}<span>{scene.title}</span></span>
    <div className="oc-sv5p-vn__box">
      {scene.who ? <span className="oc-sv5p-vn__name">{scene.who}</span> : null}
      <p className="oc-sv5p-vn__line" {...pickable(preview, { label: number !== undefined ? t('plugins-studio.v5PickEpisodeLine', { episode: number, name: scene.who }) : endingLabel, target: episode })}>{scene.line}</p>
      <div className="oc-sv5p-vn__choices">
        {scene.choices.map((c, i) => <button key={c.label + i} type="button" className="oc-sv5p-vn__choice" data-studio="vn-choice" disabled={preview.playing}
          onClick={() => preview.choose(c)}>{c.to === null ? t('plugins-studio.v5Restart') : c.label}</button>)}
      </div>
    </div>
  </div>;
}

function ChatPreview({ preview, script, assetUrl }: { preview: PreviewState; script: ChatScript; assetUrl: (path: string) => string }) {
  const [draft, setDraft] = useState('');
  const character = { type: 'character', id: script.characterId } as const;
  const faceSrc = script.faces[preview.face] ?? script.portrait;
  const send = () => { if (!draft.trim() || !preview.canTalk || preview.talking) return; void preview.say(draft); setDraft(''); };
  const ready = Boolean(draft.trim()) && preview.canTalk && !preview.talking;
  return <div className="oc-sv5p-cc" data-studio="cc">
    <div className="oc-sv5p-cc__face" data-studio="expr" data-expr={preview.face}>
      {faceSrc ? <AssetImg src={assetUrl(faceSrc)} alt="" /> : <span className="oc-sv5p-cc__blank" aria-hidden="true">{script.name.slice(0, 1)}</span>}
      <span className="oc-sv5p-tag">{t(FACE_LABEL[preview.face])}</span>
    </div>
    <div className="oc-sv5p-cc__side">
      <div className="oc-sv5p-cc__log" aria-live="polite">
        <p className="oc-sv5p-cc__them" {...pickable(preview, { label: t('plugins-studio.v5PickGreeting', { name: script.name }), target: character })}>{script.greeting}</p>
        {preview.lines.map(line => line.from === 'me'
          ? <p key={line.id} className="oc-sv5p-cc__me">{line.text}</p>
          : <p key={line.id} className="oc-sv5p-cc__them" {...pickable(preview, { label: t('plugins-studio.v5PickLine', { name: script.name }), target: character })}>{line.text}</p>)}
        {preview.talking ? <i className="oc-sv5p-spin oc-sv5p-cc__wait" aria-hidden="true" /> : null}
      </div>
      <form className="oc-sv5p-cc__in" onSubmit={e => { e.preventDefault(); send(); }}>
        <input value={draft} onChange={e => setDraft(e.target.value)} disabled={!preview.canTalk} data-studio="preview-say"
          placeholder={t('plugins-studio.v5TalkTo', { name: script.name })} aria-label={t('plugins-studio.v5TalkTo', { name: script.name })} />
        <button type="submit" className="oc-sv5p-send" data-ready={ready || undefined} disabled={!ready} aria-label={t('plugins-studio.v5TalkTo', { name: script.name })}>
          <PreviewIcon name="arrow-up" strokeWidth={2.2} />
        </button>
      </form>
    </div>
  </div>;
}
