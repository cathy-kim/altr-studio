import { useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import { sanitizeDetailHtml } from '@opencharacter/core/studio';

/** 작가 꾸밈 앞에 까는 기본 꾸밈. 글꼴·색은 앱을 따르고, 그림·표가 칸을 넘지 않게 한다. */
const BASE_CSS = ':host{display:block;color:inherit;font:inherit;font-size:14px;line-height:1.7;overflow-wrap:anywhere}'
  + 'img{max-width:100%;height:auto}table{border-collapse:collapse;max-width:100%}a{color:inherit;text-decoration:underline}';

/** Studio 미리보기의 구역 짚기 꾸밈: 구역에 마우스를 올리면 점선, 고른 구역은 실선과 이름 탭. */
const PICK_CSS = 'section[data-section]{cursor:pointer}section[data-section]:hover{outline:2px dashed var(--oc-studio-accent);outline-offset:4px}'
  + 'section[data-oc-picked]{position:relative;outline:2px solid var(--oc-studio-accent);outline-offset:4px}'
  + 'section[data-oc-picked]::before{content:attr(data-label);position:absolute;top:-28px;left:-4px;background:var(--oc-studio-accent);color:var(--oc-studio-text);'
  + 'font-family:system-ui,sans-serif;font-size:var(--oc-studio-type-caption);font-weight:var(--oc-weight-semibold);line-height:1;padding:5px 8px}';

export interface SafeHtmlProps {
  /** 작가가 쓴 상세 HTML 원문. 여기서 sanitizeDetailHtml 로 정화한 결과만 그린다. */
  html: string;
  /** 팩 안 그림 경로를 그림 주소로. 없으면 팩 그림은 빠진다. */
  assetUrl?: ((path: string) => string) | undefined;
  label: string;
  /** Studio 미리보기: 구역(section[data-section])을 누르면 그 구역을 알린다. 없으면 짚을 수 없다. */
  onPickSection?: ((section: { id: string; label: string }) => void) | undefined;
  /** 지금 고른 구역 id(실선 테두리). */
  picked?: string | null | undefined;
  /** 그림 주소를 화면에 그릴 주소로(원격 앱은 받아 온 뒤 다시 그린다). 없으면 assetUrl 그대로. */
  resolveAsset?: ((src: string) => string | undefined | Promise<string | undefined>) | undefined;
}

/**
 * 작가 상세 HTML(서재 상세·Studio 상세 미리보기가 같이 쓴다). 정화(허용 목록)한 결과를 그림자 DOM 에 넣어 앱 꾸밈과 섞이지 않게 한다. 스크립트·이벤트 속성은 정화에서 빠지고
 * 앱 CSP(script-src 'self')가 한 번 더 막는다. 바깥을 덮는 꾸밈(position: fixed 등)은 바깥 틀의 contain 으로 이 구역 안에 가둔다.
 * 높이는 내용대로 늘어난다. 링크(https 만)는 새 창으로 열리고 데스크톱은 그것을 바깥 브라우저로 넘긴다.
 */
export function SafeHtml({ html, assetUrl, label, onPickSection, picked, resolveAsset: resolve }: SafeHtmlProps) {
  const [tick, rerender] = useReducer((n: number) => n + 1, 0);
  const { safe, pending } = useMemo(() => {
    const waiting: Promise<unknown>[] = [];
    const safe = sanitizeDetailHtml(html, {
      assetUrl: path => {
        if (!assetUrl) return null;
        const src = assetUrl(path);
        const resolved = resolve ? resolve(src) : src;
        if (resolved instanceof Promise) { waiting.push(resolved); return null; }
        return resolved ?? null;
      },
    });
    return { safe, pending: waiting };
    // tick: 원격 그림을 받은 뒤 다시 정화해 받은 주소를 넣는다.
  }, [html, assetUrl, resolve, tick]);
  useEffect(() => {
    if (!pending.length) return;
    let live = true;
    void Promise.allSettled(pending).then(() => { if (live) rerender(); });
    return () => { live = false; };
  }, [pending]);
  const host = useRef<HTMLDivElement>(null);
  const pick = useRef(onPickSection);
  pick.current = onPickSection;
  const pickable = onPickSection !== undefined;
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>' + BASE_CSS + (pickable ? PICK_CSS : '') + '</style>' + safe;
    if (picked) root.querySelectorAll('section[data-section]').forEach(s => { if (s.getAttribute('data-section') === picked) s.setAttribute('data-oc-picked', ''); });
  }, [safe, pickable, picked]);
  useEffect(() => {
    const root = host.current?.shadowRoot;
    if (!root || !pickable) return;
    // 링크는 그대로 열고, 그 밖의 누름은 가장 가까운 구역을 고른다.
    const click = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target || target.closest('a[href]')) return;
      const section = target.closest('section[data-section]');
      const id = section?.getAttribute('data-section');
      if (!section || !id) return;
      event.preventDefault();
      pick.current?.({ id, label: section.getAttribute('data-label') ?? id });
    };
    root.addEventListener('click', click);
    return () => root.removeEventListener('click', click);
  }, [pickable]);
  return (
    <section aria-label={label} data-detail-html="" className="relative min-w-0 overflow-hidden border-t border-line pt-5 [contain:layout_paint]">
      {/* 짚기 표시(윗선 6px·이름 탭 28px)가 바깥 틀(overflow-hidden)에 잘리지 않게 짚을 수 있을 때만 위를 띄운다. */}
      <div ref={host} className={pickable ? 'pt-8' : undefined} />
    </section>
  );
}
