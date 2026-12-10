import type { ConnectionStatus } from '@opencharacter/core/studio';
import { useEffect, useId, useRef, useState } from 'react';
import { formatNumber, t, useI18n } from '../i18n/index.ts';
import { useStudio, useHostEvents } from '../studio-context.ts';
import { connectedProviderLabel } from '../labels.ts';
import type { PluginsRoute, StudioRoute } from '../studio-store.ts';
import { canLeaveApp } from './app-slot.tsx';
import './app-slot.css';

/** 계정 칸이 읽는 값. undefined 는 읽는 중, null 은 읽지 못함(오프라인·로그아웃). */
export interface AccountSummary {
  readonly name?: string | undefined;
  /** 연결된 AI 구독 이름. */
  readonly providers: readonly string[] | null | undefined;
  /** 크레딧 잔액. 지갑이 없는 앱이면 undefined 로 두고 크레딧 줄을 숨긴다. */
  readonly credits: number | null | undefined;
  readonly wallet: boolean;
  /** 이 기기: 데스크톱(PC 헬퍼 실행 중) 또는 웹. 옛 사이드바의 기기 요약 줄을 계정 칸에 살린다. */
  readonly device?: 'desktop' | 'web';
}

const mac = (): boolean => /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '');

/** 요약 줄: 'AI 연결 · Claude · 크레딧 1,240'. 연결이 없으면 'AI 연결 필요' 를 앞에 둔다. */
export function accountSummaryLine(summary: AccountSummary): { text: string; warn: boolean } {
  const providers = summary.providers;
  const warn = Array.isArray(providers) && providers.length === 0;
  const ai = !providers ? t('screenShell.aiConnections') : providers.length ? t('screenShell.accountAiOn', { providers: providers.join(', ') }) : t('screenShell.accountAiNeeded');
  const credits = !summary.wallet || summary.credits === undefined ? null
    : t('screenShell.accountCredits', { credits: summary.credits === null ? t('screenShell.unavailable') : formatNumber(summary.credits) });
  return { text: credits ? ai + ' · ' + credits : ai, warn };
}

/** 계정 칸의 값을 읽는다: 로그인 이름, 연결된 AI, 크레딧. 창에 돌아오거나 로그인·작업 끝 알림이 오면 다시 읽는다. */
export function useAccountSummary(): AccountSummary {
  const { engine, pluginApi } = useStudio();
  const [revision, setRevision] = useState(0);
  // 이름은 그릴 때 붙인다(언어를 바꾸면 바로 따라가게).
  const [connected, setConnected] = useState<readonly ConnectionStatus[] | null>();
  const [credits, setCredits] = useState<number | null>();
  const [name, setName] = useState<string>();
  useHostEvents(event => { if (event.type === 'login') setRevision(n => n + 1); });
  useEffect(() => {
    const refresh = (): void => setRevision(n => n + 1);
    window.addEventListener('focus', refresh);
    const off = pluginApi?.onEvent?.(event => { if (event.type === 'done') refresh(); });
    return () => { off?.(); window.removeEventListener('focus', refresh); };
  }, [pluginApi]);
  useEffect(() => {
    let live = true;
    // 화면이 먼저 하는 연결 확인(첫 실행 안내·대화)을 앞지르지 않게 한 박자 뒤에 읽는다.
    const timer = setTimeout(() => { if (live) read(); }, 0);
    const read = (): void => { void engine.connections().then((rows: ConnectionStatus[]) => {
      if (live) setConnected(rows.filter(row => row.connected));
    }).catch(() => { if (live) setConnected(null); });
    void pluginApi?.wallet?.().then(wallet => { if (live) setCredits(wallet.remoteUnavailable || !Number.isFinite(wallet.balance) ? null : wallet.balance); }, () => { if (live) setCredits(null); });
    void pluginApi?.hostedAuth?.status().then(auth => { if (live) setName(auth.signedIn ? auth.email?.split('@')[0]?.trim() || undefined : undefined); }, () => undefined);
    };
    return () => { live = false; clearTimeout(timer); };
  }, [engine, pluginApi, revision]);
  return { name, providers: connected && connected.map(connectedProviderLabel), credits, wallet: !!pluginApi?.wallet, ...(pluginApi ? { device: pluginApi.host === 'desktop' ? 'desktop' as const : 'web' as const } : {}) };
}

export interface AccountCellProps {
  /** 접힌 레일(폭 56)에서는 얼굴만, 메뉴는 오른쪽으로 연다. */
  compact?: boolean;
  /** 지갑에서 돌아올 곳(Studio 화면일 때). */
  returnTo?: PluginsRoute['returnTo'];
  /** 화면을 옮긴다. 없으면 앱 상태의 navigate 를 쓴다. */
  go?: (route: StudioRoute) => void;
}

/**
 * 계정 칸: Story·Studio 같은 자리(사이드바 왼쪽 아래) 하나. 이름과 요약 줄(AI 연결 · 크레딧)을 보이고,
 * 누르면 AI 연결 · 크레딧 · 설정(⌘,) 으로 들어간다. 옛 사이드바의 '연결'·'지갑'·'설정' 단추를 대신한다.
 */
export function AccountCell({ compact = false, returnTo, go }: AccountCellProps) {
  useI18n();
  const { store } = useStudio();
  const summary = useAccountSummary();
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const line = accountSummaryLine(summary);
  const device = summary.device ? t('screenShell.device', { device: t(summary.device === 'desktop' ? 'screenShell.desktop' : 'screenShell.web') }) : '';
  const name = summary.name || t('screenShell.accountName');
  useEffect(() => {
    if (!open) return undefined;
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onPointer = (event: PointerEvent): void => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus(); return; }
      if (event.key === 'Tab') { setOpen(false); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const items = [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
      const at = items.indexOf(document.activeElement as HTMLElement);
      items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey, true); };
  }, [open]);
  // 열린 편집기가 있으면 저장을 기다린 뒤(앱 전환과 같은 확인) 옮긴다.
  const move = (route: StudioRoute): void => {
    setOpen(false);
    void canLeaveApp().then(ok => { if (ok) (go ?? store.getState().navigate)(route); });
  };
  const providers = summary.providers;
  const aiMeta = !providers ? '' : providers.length ? providers.join(', ') : t('screenShell.accountAiNeededShort');
  const credits = summary.credits === undefined ? '' : summary.credits === null ? t('screenShell.unavailable') : formatNumber(summary.credits);
  return <div ref={root} className="oc-account" data-account="" data-compact={compact || undefined} data-open={open || undefined}>
    <button ref={button} type="button" className="oc-account__button" data-account="cell" aria-haspopup="menu" aria-expanded={open} aria-controls={id}
      aria-label={t('screenShell.accountButton', { name, summary: line.text })} title={compact ? name + ' · ' + line.text : undefined} onClick={() => setOpen(value => !value)}>
      <span className="oc-account__avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
      {compact ? null : <span className="oc-account__text"><b>{name}</b><small data-account="summary" data-warn={line.warn || undefined} title={device ? line.text + ' · ' + device : undefined}>{line.text}</small></span>}
    </button>
    {open && <div id={id} role="menu" aria-label={t('screenShell.accountMenu')} className="oc-account__menu">
      {device && <p role="presentation" className="oc-account__device" data-account="device">{device}</p>}
      <button type="button" role="menuitem" className="oc-account__row" data-account="connections" onClick={() => move({ name: 'connect' })}>
        <span>{t('screenShell.aiConnections')}</span><small data-warn={line.warn || undefined}>{aiMeta}</small>
      </button>
      {summary.wallet && <button type="button" role="menuitem" className="oc-account__row" data-account="credits"
        onClick={() => move({ name: 'plugins', view: 'wallet', ...(returnTo ? { returnTo } : {}) })}>
        <span>{t('screenShell.accountCreditsLabel')}</span><small>{credits}</small>
      </button>}
      <button type="button" role="menuitem" className="oc-account__row" data-account="settings" onClick={() => move({ name: 'settings' })}>
        <span>{t('screenShell.settings')}</span><kbd>{mac() ? '⌘,' : 'Ctrl ,'}</kbd>
      </button>
    </div>}
  </div>;
}
