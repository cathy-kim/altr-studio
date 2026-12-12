import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t, useI18n } from '../../../../i18n/index.ts';
import type { WorldSection } from '../world/game/game-model.ts';
import { errorText } from '../../../../labels.ts';
import { useDismiss } from '../chat/useDismiss.ts';
import { TopIcon } from './TopIcons.tsx';
import './top.css';

export type ExportKind = 'pack' | 'docx' | 'zip';

export interface Participant {
  readonly id: string;
  readonly name: string;
  readonly avatar?: string;
}

const EXPORTS: readonly { kind: ExportKind; label: string; ext: string }[] = [
  { kind: 'pack', label: 'plugins-studio.v5ExportPack', ext: '.ocpack' },
  { kind: 'docx', label: 'plugins-studio.v5ExportDocx', ext: '.docx' },
  { kind: 'zip', label: 'plugins-studio.v5ExportImages', ext: '.zip' },
];
const TOAST_MS = 2200;
const MAX_FACES = 3;

interface StudioTopProps {
  readonly title: string;
  /** Kind of work (story, character chat) shown next to the title. */
  readonly kind?: string;
  readonly published: boolean;
  /** Owner first, then people with access. */
  readonly people?: readonly Participant[];
  /** Set only for a work published as unlisted or public; otherwise the link row opens the publish modal. */
  readonly previewLink?: string;
  readonly onInvite: () => void;
  readonly onPublish: () => void;
  /** Writes the file and resolves its name, or undefined when the save dialog was cancelled. */
  readonly onExport: (kind: ExportKind) => Promise<string | undefined>;
  readonly onCopyLink: (link: string) => void | Promise<void>;
  /** The last save failed: the save state reads "not saved" in the warning color (the work screen shows why). */
  readonly saveFailed?: boolean;
  /** Set for a shared work opened by someone other than the owner: publish is off with this reason. */
  readonly publishLocked?: string;
  /**
   * 넓은 폭: 왼쪽이 "작품 › 제목 ⌄" 경로가 된다. "작품" 은 Studio › 작품, ⌄ 는 최근 작품으로 바꾸는 메뉴.
   * 없으면(900 미만) 예전처럼 제목만.
   */
  readonly works?: WorkSwitch;
  /** 저장 상태 옆 "기록"(버전 기록). 스냅샷 기능이 있을 때만 넘긴다. */
  readonly history?: ReactNode;
  /**
   * 내보내기 메뉴의 "ALTR World 게임(world.json)". 파일을 바로 쓰지 않고 World 게임 편집기를 연다:
   * 등급 고르기와 검사가 거기 있어 그 칸의 내보내기 버튼이 world.json 을 쓴다. 없으면(고칠 수 없는 작품) 줄을 그리지 않는다.
   */
  readonly onWorldGame?: (section?: WorldSection) => void;
}

/** 위쪽 줄 작품 경로의 최근 작품 메뉴. 지금 작품은 고를 수 없게 표시만 한다. */
export interface WorkSwitch {
  readonly current: string;
  readonly recent: readonly { readonly id: string; readonly title: string }[];
  readonly onOpen: (id: string) => void;
  readonly onAll: () => void;
}

/** 최근 작품 메뉴에 보이는 수(사이드바 최근 작품과 같다). */
const RECENT_LIMIT = 5;

/** The work screen top bar: title and save state, participants, invite, export menu and publish (no play button). */
export function StudioTop({ title, kind, published, people = [], previewLink, onInvite, onPublish, onExport, onCopyLink, saveFailed = false, publishLocked, works, history, onWorldGame }: StudioTopProps) {
  useI18n();
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState<string>();
  const menuRef = useRef<HTMLDivElement>(null);
  useDismiss(menuRef, menu, () => setMenu(false));
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const exportAs = async (item: (typeof EXPORTS)[number]) => {
    setMenu(false);
    try {
      const file = await onExport(item.kind);
      if (file) setToast(t('plugins-studio.v5ExportedAs', { file }));
    } catch (error) {
      setToast(errorText(error));
    }
  };
  const copyPreview = async () => {
    setMenu(false);
    if (!previewLink) { onPublish(); return; }
    try {
      await onCopyLink(previewLink);
      setToast(t('plugins-studio.v5PreviewLinkCopied'));
    } catch (error) {
      setToast(errorText(error));
    }
  };

  return <header className="oc-sv5t" data-studio="top">
    <span className="oc-sv5t__lead">
      {works ? <WorkPath title={title} works={works} /> : <span className="oc-sv5t__title">{title}</span>}
      {kind ? <span className="oc-sv5t__kind">{kind}</span> : null}
      <span className="oc-sv5t__saved" data-studio="save-state" data-failed={saveFailed || undefined}>
        {saveFailed ? t('plugins-studio.v5NotSaved') : published ? t('plugins-studio.v5Published') : t('plugins-studio.v5Saved')}
      </span>
      {history}
    </span>
    <span className="oc-sv5t__tools">
      {people.length ? <span className="oc-sv5t__faces" data-studio="participants" role="list" aria-label={t('plugins-studio.v5Participants')}>
        {people.slice(0, MAX_FACES).map(person => <span key={person.id} role="listitem" title={person.name}>
          {person.avatar ? <img src={person.avatar} alt={person.name} /> : <i aria-label={person.name}>{person.name.slice(0, 1)}</i>}
        </span>)}
      </span> : null}
      <button type="button" className="oc-sv5t__btn" data-studio="invite" onClick={onInvite}>
        <TopIcon name="userPlus" />{t('plugins-studio.v5Invite')}
      </button>
      <div className="oc-sv5t__menu" ref={menuRef}>
        <button type="button" className="oc-sv5t__btn" data-studio="export" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(m => !m)}>
          <TopIcon name="download" />{t('plugins-studio.v5Export')}
        </button>
        {menu ? <div className="oc-sv5t__pop" role="menu" aria-label={t('plugins-studio.v5Export')}>
          {EXPORTS.map(item => <button key={item.kind} type="button" role="menuitem" className="oc-sv5t__row" data-studio="export-item" data-kind={item.kind}
            onClick={() => { void exportAs(item); }}>
            <span>{t(item.label)}</span><small>{item.ext}</small>
          </button>)}
          {onWorldGame ? <button type="button" role="menuitem" className="oc-sv5t__row" data-studio="export-world"
            onClick={() => { setMenu(false); onWorldGame('check'); }}>
            <span>{t('plugins-studio.v5ExportWorld')}</span><small>world.json</small>
          </button> : null}
          <span className="oc-sv5t__rule" role="separator" />
          <button type="button" role="menuitem" className="oc-sv5t__row" data-studio="export-link" data-off={previewLink ? undefined : true}
            onClick={() => { void copyPreview(); }}>
            <span>{t('plugins-studio.v5CopyPreviewLink')}</span>{previewLink ? null : <small>{t('plugins-studio.v5Publish')}</small>}
          </button>
        </div> : null}
      </div>
      <button type="button" className="oc-sv5t__go" data-studio="publish" onClick={onPublish} disabled={publishLocked !== undefined}
        data-off={publishLocked !== undefined || undefined} title={publishLocked}>
        {published ? t('plugins-studio.v5Update') : t('plugins-studio.v5Publish')}
      </button>
    </span>
    {toast ? <div className="oc-sv5t__toast" data-studio="toast" role="status"><TopIcon name="check" strokeWidth={2.2} />{toast}</div> : null}
  </header>;
}

/** "작품 › 제목 ⌄": 작품(Studio › 작품)과 지금 작품 제목, ⌄ 로 최근 작품 바꾸기. */
function WorkPath({ title, works }: { readonly title: string; readonly works: WorkSwitch }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useDismiss(box, open, () => setOpen(false));
  const recent = works.recent.slice(0, RECENT_LIMIT);
  return <span className="oc-sv5t__path" data-studio="work-path" ref={box}>
    <button type="button" className="oc-sv5t__crumb" data-studio="work-path-works" onClick={works.onAll}>{t('plugins-studio.v5NavWorks')}</button>
    <TopIcon name="chevronRight" size={14} />
    <button type="button" className="oc-sv5t__title oc-sv5t__switch" data-studio="work-switch" aria-haspopup="menu" aria-expanded={open}
      aria-label={t('plugins-studio.v5SwitchWork', { title })} onClick={() => setOpen(value => !value)}>
      <span>{title}</span><TopIcon name="chevronDown" size={14} />
    </button>
    {open ? <div className="oc-sv5t__pop oc-sv5t__pop--left" role="menu" aria-label={t('plugins-studio.v5RecentWorks')} data-studio="work-switch-menu">
      <p className="oc-sv5t__hint">{t('plugins-studio.v5RecentWorks')}</p>
      {recent.map(work => <button key={work.id} type="button" role="menuitem" className="oc-sv5t__row" data-studio="work-switch-item" data-work={work.id}
        aria-current={work.id === works.current ? 'page' : undefined} onClick={() => { setOpen(false); if (work.id !== works.current) works.onOpen(work.id); }}>
        <span>{work.title}</span>{work.id === works.current ? <TopIcon name="check" size={14} /> : null}
      </button>)}
      <span className="oc-sv5t__rule" role="separator" />
      <button type="button" role="menuitem" className="oc-sv5t__row" data-studio="work-switch-all" onClick={() => { setOpen(false); works.onAll(); }}>
        <span>{t('plugins-studio.v5AllWorks')}</span>
      </button>
    </div> : null}
  </span>;
}
