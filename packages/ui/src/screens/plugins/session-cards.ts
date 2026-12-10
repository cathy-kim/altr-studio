import { replyStatus } from './project-runs.ts';
import { t } from '../../i18n/index.ts';
import { STOP_LABELS } from '../../labels.ts';
import type { StudioReply, ReplyIntent } from './project-runs.ts';

/**
 * 작업 대화의 결과물 카드. 카드는 실행 기록(StudioReply)에서 그때그때 만들어 지므로 따로 저장하지 않는다 —
 * 문서는 실행 결과 글, 이미지는 실행이 팩 assets 에 저장한 파일이다.
 */
export interface SessionCard {
  id: string;
  kind: 'doc' | 'image';
  title: string;
  sub: string;
  runId: string;
  /** 문서: 실행 결과 글(첫 판). */
  text?: string;
  /** 이미지: 팩 assets 안 파일 이름과 화면에 쓸 주소. */
  file?: string;
  src?: string;
  /** 이미지: 이 그림을 만든 요청. 고칠 때 요청 문장에 같이 보낸다. */
  prompt?: string;
}

export interface ImageRegion { x: number; y: number; w: number; h: number }

export interface SessionPointer {
  id: string;
  cardId: string;
  kind: 'doc' | 'image';
  title: string;
  /** 문서: 가리킨 문단(없으면 문서 전체) 글. */
  text?: string;
  blockIds?: string[];
  prompt?: string;
  region?: ImageRegion;
}

export function summaryOf(text: string): string {
  const clean = text.trim();
  if (clean.length <= 280) return clean;
  const first = clean.split(/\n{2,}/u)[0] ?? clean;
  return (first.length > 240 ? first.slice(0, 240) : first).trimEnd() + '…';
}

function docTitle(goal: string): string {
  const line = goal.replace(/^\/\S+\s*/u, '').split('\n')[0]?.trim() || goal.trim();
  return line.length > 22 ? line.slice(0, 22) + '…' : line || t('plugins-runs.textResult');
}

export function paragraphCount(text: string): number {
  return text.split(/\n{2,}/u).filter(part => part.trim()).length;
}

export interface CardSources {
  /** 상태 표식을 걷어 낸 결과 글. */
  text: string;
  projectId: string;
  packAsset?: ((packId: string, relativePath: string) => string) | undefined;
}

const EDITED_SUFFIX = / · (?:(?:고친|다시 그린) 판|Edited version|Redrawn version|修正版|描き直し版)$/u;
function baseTitle(title: string): string {
  return title.replace(EDITED_SUFFIX, '');
}
/** 고쳐 그리는 요청의 앞머리에 들어 있던 '원래 요청'을 꺼낸다. 다시 고쳐도 앞머리가 겹겹이 쌓이지 않는다. */
function baseRequest(goal: string): string {
  const match = /원래 요청: ([\s\S]*?)\. (?:바꿀 곳:|고칠 곳:|그 밖에는)/u.exec(goal);
  const localized = /Original request: ([\s\S]*?)\. (?:Area to change:|Keep the rest)/u.exec(goal) ?? /元の依頼：([\s\S]*?)。 (?:変更箇所：|他の部分は)/u.exec(goal);
  return (match ?? localized)?.[1]?.trim() || goal;
}

const FILE_TOOLS = new Set(['cover', 'webtoon-cover', 'bgm', 'voice']);

export function cardsFromReply(reply: StudioReply, { text, projectId, packAsset }: CardSources): SessionCard[] {
  if (replyStatus(reply) !== STOP_LABELS.completed) return [];
  if (reply.image) {
    const src = projectId && packAsset ? packAsset(projectId, reply.image) : '';
    return [{ id: 'img:' + reply.id, kind: 'image', runId: reply.id, file: reply.image, src,
      title: reply.about ? baseTitle(reply.about) + t('plugins-runs.redrawnVersion') : docTitle(reply.goal),
      sub: reply.about ? t('plugins-runs.imageOriginalPreserved') : t('plugins-runs.images'), prompt: baseRequest(reply.goal).slice(0, 400) }];
  }
  // 표지·음악·음성 실행의 글은 만든 파일의 경로 요약이라 문서로 고칠 글이 아니다(결과는 실행 패널에 남는다).
  if (reply.tools?.some(tool => FILE_TOOLS.has(tool.replace(/^builtin_/u, '')))) return [];
  const clean = text.trim();
  if (!clean) return [];
  const count = paragraphCount(clean);
  if (reply.intent?.kind === 'edit-doc') {
    // 문단에 제안으로 붙었거나 붙일 곳이 없으면 카드가 없다. 문서 전체 답이 문단에 안 맞았을 때만 새 판이고, 이는 답이 도착한 때 정해져 있다.
    if (reply.outcome !== 'card') return [];
    return [{ id: 'doc:' + reply.id, kind: 'doc', runId: reply.id, text: clean, title: baseTitle(reply.about ?? docTitle(reply.goal)) + t('plugins-runs.editedVersion'),
      sub: t('plugins-runs.documentParagraphsOriginalPreserved', { count }) }];
  }
  return [{ id: 'doc:' + reply.id, kind: 'doc', runId: reply.id, text: clean, title: docTitle(reply.goal) + t('plugins-runs.resultsessioncards'), sub: t('plugins-runs.documentParagraphs', { count }) }];
}

export function regionWords(region: ImageRegion): string {
  const cx = region.x + region.w / 2, cy = region.y + region.h / 2;
  const horizontal = cx < 0.34 ? t('plugins-runs.left') : cx > 0.66 ? t('plugins-runs.right') : t('plugins-runs.center');
  const vertical = cy < 0.34 ? t('plugins-runs.top') : cy > 0.66 ? t('plugins-runs.bottom') : t('plugins-runs.center');
  const place = horizontal === t('plugins-runs.center') && vertical === t('plugins-runs.center') ? t('plugins-runs.center') : [horizontal === t('plugins-runs.center') ? '' : horizontal, vertical === t('plugins-runs.center') ? '' : vertical].filter(Boolean).join(' ');
  return t('plugins-runs.imageRegion', { place, size: region.w * region.h > 0.5 ? t('plugins-runs.broadArea') : '' });
}

export interface PointerRequest { lead: string; intent?: ReplyIntent; about?: string }

/** 가리킨 결과물을 요청 문장 앞머리와 실행 기록의 의도로 바꾼다. 가리킨 것이 없으면 아무것도 붙이지 않는다. */
export function pointerRequest(pointers: SessionPointer[]): PointerRequest {
  const first = pointers[0];
  if (!first) return { lead: '' };
  if (first.kind === 'image') {
    const lead = [t('plugins-runs.redrawUsingTheSameDescription', { title: first.title }), first.prompt ? t('plugins-runs.originalRequest', { prompt: first.prompt }) : '',
      first.region ? t('plugins-runs.areaToChange', { value: regionWords(first.region) }) : '', t('plugins-runs.keepTheRestAsDescribedAndApplyOnly')].filter(Boolean).join(' ');
    return { lead, intent: { kind: 'edit-image', card: first.cardId }, about: first.title };
  }
  const blockIds = pointers.flatMap(pointer => pointer.blockIds ?? []);
  const whole = blockIds.length === 0;
  const body = pointers.map(pointer => pointer.text ?? '').filter(Boolean).join('\n\n');
  const lead = whole
    ? t('plugins-runs.editSeparateParagraphsWithBlankLinesPreserveThe', { title: first.title, body })
    : t('plugins-runs.editTheFollowingParagraphInReturnOnlyThe', { title: first.title, body });
  return { lead, intent: { kind: 'edit-doc', card: first.cardId, blocks: blockIds }, about: first.title };
}
