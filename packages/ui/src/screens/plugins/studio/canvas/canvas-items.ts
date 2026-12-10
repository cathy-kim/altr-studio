import type { Pack, PackAudioTrack } from '@opencharacter/core/studio';
import { t } from '../../../../i18n/index.ts';
import { isVnPack } from '../../../../parts/pack-format.ts';
import { EXPRESSION_ORDER, type Expression } from '../flow/charchat/charchat.ts';
import { episodeNumbers } from '../state/flow-graph.ts';
import { episodeVersions } from '../state/node-fields.ts';
import type { CanvasItem } from './CanvasBoard.tsx';

const PAD = 14;
const GAP = 28;
const TOP = 44;
const ROW_WIDTH = 820;
const MAIN = { w: 156, h: 254 } as const;
const FACE = { w: 84, h: 120 } as const;
const SCENE = { w: 155, h: 118 } as const;
const COVER = { w: 122, h: 186 } as const;
const AUDIO = { w: 146, h: 54 } as const;
const FACE_COLS = 3;
const SCENE_COLS = 2;

const EXPR_KEY: Record<Expression, string> = {
  calm: 'plugins-studio.v5ExprCalm', smile: 'plugins-studio.v5ExprSmile', sad: 'plugins-studio.v5ExprSad',
  angry: 'plugins-studio.v5ExprAngry', shy: 'plugins-studio.v5ExprShy', surprise: 'plugins-studio.v5ExprSurprise',
};

/** What a canvas tile shows the prompt form about: the pack place it stands for. */
export type CanvasTarget =
  /** number is the main-line episode number; an ending has none. */
  | { readonly type: 'episode'; readonly id: string; readonly number?: number }
  | { readonly type: 'character'; readonly id: string; readonly expression?: Expression }
  | { readonly type: 'cover' }
  /** A scene's background picture (id is the scene id). */
  | { readonly type: 'background'; readonly id: string };

export interface CanvasModel {
  readonly items: CanvasItem[];
  readonly targets: ReadonlyMap<string, CanvasTarget>;
}

/**
 * slots: also lay out empty tiles for what has no picture yet (a person with no faces, an episode with no scene, a missing
 * cover), so a work made to be filled by hand (the production card's "upload" or "later") has tiles to upload into.
 */
export interface CanvasOptions { readonly slots?: boolean }

interface Frame { readonly w: number; readonly h: number; readonly place: (x: number, y: number) => CanvasItem[] }

/**
 * The canvas board of a work: a frame per person (portrait and expressions), the scenes (one picture per episode),
 * the cover and the music. Frames flow left to right and wrap. Tile ids keep their saved offsets across opens.
 */
export function canvasModel(pack: Pack, url: (path: string) => string, tracks: readonly PackAudioTrack[] = [], { slots = false }: CanvasOptions = {}): CanvasModel {
  const targets = new Map<string, CanvasTarget>();
  const frames: Frame[] = [];

  for (const character of pack.characters) {
    // Every expression has a slot (six faces); one not drawn yet is an empty tile the prompt form can draw.
    const own: Partial<Record<Expression, string>> = character.expressions ?? {};
    const faces = EXPRESSION_ORDER.map(expr => ({ expr, path: own[expr] }));
    const drawn = faces.filter(face => face.path).length;
    const main = character.portrait ?? faces.find(face => face.path)?.path;
    if (!main && !drawn && !slots) continue;
    const rows = Math.max(1, Math.ceil(faces.length / FACE_COLS));
    const w = PAD + (main ? MAIN.w + PAD : 0) + Math.min(FACE_COLS, faces.length) * (FACE.w + PAD);
    const h = PAD + Math.max(main ? MAIN.h : 0, rows * (FACE.h + PAD) - PAD) + PAD;
    frames.push({ w, h, place: (x, y) => {
      const out: CanvasItem[] = [{ id: 'frame:cast:' + character.id, kind: 'frame', label: t('plugins-studio.v5FrameCast', { name: character.name }),
        meta: t('plugins-studio.v5FrameCastMeta', { main: main ? 1 : 0, count: drawn }), x, y, w, h }];
      const left = x + PAD + (main ? MAIN.w + PAD : 0);
      if (main) {
        const id = 'tile:cast:' + character.id;
        targets.set(id, { type: 'character', id: character.id });
        out.push({ id, kind: 'tile', label: t('plugins-studio.v5TileMain'), src: url(main), x: x + PAD, y: y + PAD, w: MAIN.w, h: MAIN.h });
      }
      faces.forEach((face, i) => {
        const id = 'tile:face:' + character.id + ':' + face.expr;
        targets.set(id, { type: 'character', id: character.id, expression: face.expr });
        out.push({ id, kind: 'tile', label: t(EXPR_KEY[face.expr]), ...(face.path ? { src: url(face.path) } : { empty: true }),
          x: left + (i % FACE_COLS) * (FACE.w + PAD), y: y + PAD + Math.floor(i / FACE_COLS) * (FACE.h + PAD), w: FACE.w, h: FACE.h });
      });
      return out;
    } });
  }

  const numbers = pack.story ? episodeNumbers(pack.story) : new Map<string, number>();
  const scenes = (pack.story?.episodes ?? []).flatMap(episode => {
    const versions = episodeVersions(pack, episode.id);
    const src = versions[versions.length - 1];
    return src || slots ? [{ episode, number: numbers.get(episode.id), src }] : [];
  });
  if (scenes.length) {
    const rows = Math.ceil(scenes.length / SCENE_COLS);
    const w = PAD + Math.min(SCENE_COLS, scenes.length) * (SCENE.w + PAD);
    const h = PAD + rows * (SCENE.h + PAD);
    frames.push({ w, h, place: (x, y) => [
      { id: 'frame:scenes', kind: 'frame', label: t('plugins-studio.v5FrameScenes'), meta: t('plugins-studio.v5CountImages', { count: scenes.filter(scene => scene.src).length }), x, y, w, h },
      ...scenes.map(({ episode, number, src }, i): CanvasItem => {
        const id = 'tile:' + episode.id;
        targets.set(id, { type: 'episode', id: episode.id, ...(number !== undefined ? { number } : {}) });
        // An ending tile reads as its title, as on the phone canvas; it is not one more numbered episode.
        const label = number !== undefined ? t('plugins-studio.v5NodeEpisode', { n: number }) : episode.title;
        return { id, kind: 'tile', label, ...(src ? { src: url(src) } : { empty: true }),
          x: x + PAD + (i % SCENE_COLS) * (SCENE.w + PAD), y: y + PAD + Math.floor(i / SCENE_COLS) * (SCENE.h + PAD), w: SCENE.w, h: SCENE.h };
      }),
    ] });
  }

  const cover = pack.manifest.cover;
  if (cover || slots) {
    const w = PAD * 2 + COVER.w;
    const h = PAD * 2 + COVER.h;
    targets.set('tile:cover', { type: 'cover' });
    frames.push({ w, h, place: (x, y) => [
      { id: 'frame:cover', kind: 'frame', label: t('plugins-studio.v5FrameCover'), x, y, w, h },
      { id: 'tile:cover', kind: 'tile', label: t('plugins-studio.v5FrameCover'), ...(cover ? { src: url(cover) } : { empty: true }), x: x + PAD, y: y + PAD, w: COVER.w, h: COVER.h },
    ] });
  }

  if (!tracks.length) {
    // No music yet: the frame still shows, with one empty track row (the empty state).
    const w = PAD * 2 + AUDIO.w;
    const h = PAD * 2 + AUDIO.h;
    frames.push({ w, h, place: (x, y) => [
      { id: 'frame:music', kind: 'frame', label: t('plugins-studio.v5FrameMusic'), meta: t('plugins-studio.v5CountTracks', { count: 0 }), x, y, w, h },
      { id: 'audio:none', kind: 'audio', label: t('plugins-studio.v5NoMusicYet'), empty: true, x: x + PAD, y: y + PAD, w: AUDIO.w, h: AUDIO.h },
    ] });
  } else {
    const w = PAD * 2 + AUDIO.w;
    const h = PAD + tracks.length * (AUDIO.h + PAD);
    const sceneTitle = (id: string | null) => pack.story?.scenes?.find(s => s.id === id)?.title;
    frames.push({ w, h, place: (x, y) => [
      { id: 'frame:music', kind: 'frame', label: t('plugins-studio.v5FrameMusic'), meta: t('plugins-studio.v5CountTracks', { count: tracks.length }), x, y, w, h },
      ...tracks.map((track, i): CanvasItem => {
        const where = sceneTitle(track.sceneId);
        return { id: 'audio:' + track.id, kind: 'audio', label: track.title, audio: track.url, ...(where ? { meta: where } : {}),
          x: x + PAD, y: y + PAD + i * (AUDIO.h + PAD), w: AUDIO.w, h: AUDIO.h };
      }),
    ] });
  }

  // Backgrounds come last so the frames before them keep their places in works opened before. One per scene, for a visual novel (its backgrounds sit behind the standing sprites) or a work filled by hand.
  const backgrounds = isVnPack(pack) || slots ? (pack.story?.scenes ?? []).filter(scene => scene.background || slots) : [];
  if (backgrounds.length) {
    const rows = Math.ceil(backgrounds.length / SCENE_COLS);
    const w = PAD + Math.min(SCENE_COLS, backgrounds.length) * (SCENE.w + PAD);
    const h = PAD + rows * (SCENE.h + PAD);
    frames.push({ w, h, place: (x, y) => [
      { id: 'frame:backgrounds', kind: 'frame', label: t('plugins-studio.v5FrameBackgrounds'),
        meta: t('plugins-studio.v5CountImages', { count: backgrounds.filter(scene => scene.background).length }), x, y, w, h },
      ...backgrounds.map((scene, i): CanvasItem => {
        const id = 'tile:bg:' + scene.id;
        targets.set(id, { type: 'background', id: scene.id });
        return { id, kind: 'tile', label: scene.title, ...(scene.background ? { src: url(scene.background) } : { empty: true }),
          x: x + PAD + (i % SCENE_COLS) * (SCENE.w + PAD), y: y + PAD + Math.floor(i / SCENE_COLS) * (SCENE.h + PAD), w: SCENE.w, h: SCENE.h };
      }),
    ] });
  }

  const items: CanvasItem[] = [];
  let x = GAP;
  let y = TOP;
  let rowHeight = 0;
  for (const frame of frames) {
    if (x > GAP && x + frame.w > ROW_WIDTH) { x = GAP; y += rowHeight + TOP; rowHeight = 0; }
    items.push(...frame.place(x, y));
    x += frame.w + GAP;
    rowHeight = Math.max(rowHeight, frame.h);
  }
  return { items, targets };
}
