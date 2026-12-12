import { useId, useState } from 'react';
import type { WorkVisibility } from '@opencharacter/core/studio';
import { t } from '../../../../i18n/index.ts';
import { errorText } from '../../../../labels.ts';
import { ShareLinkSection, type LinkShare } from './ShareLinkSection.tsx';

/** 팀 작품의 공개 범위(비공개·팀). 바꾸기는 소유자·팀 관리자만(canManage), 서버가 다시 본다. */
export interface VisibilityShare {
  readonly value: WorkVisibility;
  readonly teamName: string;
  readonly canManage: boolean;
  /** 보기 전용 링크가 켜져 있는지(팀 작품 행의 link). 링크를 다루지 못하는 사람에게도 켜짐 표시를 맞춘다. */
  readonly link: boolean;
  onChange(next: WorkVisibility): Promise<void>;
}

interface VisibilityPickerProps {
  readonly visibility: VisibilityShare;
  /** 서버가 보기 전용 링크를 알리는지. 꺼져 있으면 링크 칸을 두지 않는다. */
  readonly linkOn: boolean;
  /** 소유자의 보기 전용 링크. 있으면 링크 칸에서 켜고 끈다. */
  readonly link?: LinkShare;
  readonly onCopyLink: (link: string) => void | Promise<void>;
}

/**
 * 팀 작품의 공개 범위 사다리: 비공개 → 팀 전체 → 링크가 있는 사람. 칸마다 누가 무엇을 보는지 한 줄을 늘 보인다(hover 없이).
 * 링크는 로그인한 사람만, 보기만, 회차 본문은 빠진다. 마켓 공개는 여기서 하지 않고 올리기에서 심사를 거쳐 따로 정한다.
 * 고르면 바로 그 칸을 켜 보이고(서버 응답 전에 먼저 반영한다), 실패하면 되돌리고 이유를 보인다.
 */
export function VisibilityPicker({ visibility, linkOn, link, onCopyLink }: VisibilityPickerProps) {
  const titleId = useId();
  const groupName = useId();
  const [shown, setShown] = useState<WorkVisibility>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const value = shown ?? visibility.value;
  const pick = async (next: WorkVisibility) => {
    if (next === value || busy) return;
    setBusy(true);
    setError(undefined);
    setShown(next);
    try { await visibility.onChange(next); } catch (failure) { setShown(undefined); setError(errorText(failure)); } finally { setBusy(false); }
  };
  const rows: { id: WorkVisibility; label: string; hint: string }[] = [
    { id: 'members', label: t('studio-team.scope_members'), hint: t('studio-team.scopeMembersHint') },
    { id: 'workspace', label: visibility.teamName, hint: t('studio-team.scopeTeamHint', { team: visibility.teamName }) },
  ];
  const locked = !visibility.canManage;
  const linkLive = link ? Boolean(link.state.link) : visibility.link;
  return <section className="oc-sv5m__scope" data-studio="visibility" aria-labelledby={titleId}>
    <div className="oc-sv5h-sec" id={titleId}>{t('studio-team.colVisibility')}</div>
    <div role="radiogroup" aria-labelledby={titleId} className="oc-sv5m__ladder">
      {rows.map(row => <label key={row.id} className="oc-sv5m__step" data-studio="visibility-option" data-value={row.id} data-on={value === row.id || undefined}>
        <input type="radio" name={groupName} value={row.id} checked={value === row.id} disabled={locked || busy}
          onChange={() => { void pick(row.id); }} />
        <span><b>{row.label}</b><small>{row.hint}</small></span>
      </label>)}
    </div>
    {linkOn ? <>
      <div className="oc-sv5m__step" data-studio="visibility-link" data-on={linkLive ? '' : undefined}>
        <span><b>{t('studio-team.scope_link')}</b><small>{t('studio-team.scopeLinkHint')}</small></span>
      </div>
      {link ? <ShareLinkSection link={link} onCopyLink={onCopyLink} /> : <p className="oc-sv5m__soon" data-studio="visibility-link-owner">{t('studio-team.scopeLinkOwnerOnly')}</p>}
    </> : null}
    {locked ? <p className="oc-sv5m__soon" data-studio="visibility-readonly">{t('studio-team.scopeAdminOnly')}</p> : null}
    <p className="oc-sv5m__soon" data-studio="visibility-market">{t('studio-team.scopeMarket')}</p>
    {error ? <p className="oc-sv5m__note" role="alert">{error}</p> : null}
  </section>;
}
