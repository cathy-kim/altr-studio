import type { PackFs } from './load.ts';
import type { PackManifest } from '@brnd-corp/altr-pack';

/**
 * 작품 상세 HTML(manifest.detailHtml 이 가리키는 detail.html). 상세 화면 머리 아래 내용 구역을 작가가 쓴 HTML 로 채운다.
 * 작가 HTML 은 믿지 않는 입력이다. 화면과 마켓 서버가 모두 sanitizeDetailHtml 를 거친 결과만 쓴다.
 */
export const DETAIL_HTML_FILE = 'detail.html';

/** 상세 HTML 상한 128 KiB. 그림은 팩 자산 경로로 넣으므로 글과 꾸밈만으로는 넉넉하다. */
export const MAX_DETAIL_HTML_BYTES = 128 * 1024;

/** manifest.detailHtml 이 가리키는 상세 HTML 을 읽는다. 칸이 없거나 파일이 없거나 상한을 넘으면 null. */
export async function readPackDetailHtml(fs: PackFs, dir: string, manifest: Pick<PackManifest, 'detailHtml'>): Promise<string | null> {
  if (manifest.detailHtml === undefined) return null;
  const text = await fs.readText(dir.replace(/\/+$/, '') + '/' + manifest.detailHtml);
  if (text === null || new TextEncoder().encode(text).byteLength > MAX_DETAIL_HTML_BYTES) return null;
  return text;
}

export interface SanitizeDetailHtmlOptions {
  /**
   * 팩 안 그림 경로(assets/그림.png)를 그릴 주소로 바꾼다. null 을 돌려주면 그 그림을 뺀다.
   * 주지 않으면 경로를 상대 경로 그대로 둔다(서버가 저장할 때).
   */
  assetUrl?: (path: string) => string | null;
}

/** 지우되 안의 글은 남기지 않는 요소. 스크립트·다른 문서·폼·SVG/MathML(파서 전환으로 정화를 우회하는 길)이다. */
const DROP_WITH_CONTENT = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'noscript', 'noembed', 'noframes',
  'template', 'svg', 'math', 'form', 'select', 'textarea', 'button', 'title', 'xmp', 'plaintext',
  'audio', 'video', 'canvas', 'map', 'portal', 'dialog',
]);
/** 끝 태그까지를 글자로만 읽는 요소(안의 '<' 가 태그가 아니다). */
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext']);
/** 그대로 두는 요소. 나머지(모르는 요소·link·meta·base·input 등)는 태그만 지우고 안의 글은 남긴다. */
const ALLOWED = new Set([
  'div', 'p', 'span', 'section', 'article', 'header', 'footer', 'aside', 'main', 'nav',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'b', 'em', 'i', 'u', 's', 'small', 'big', 'mark', 'sub', 'sup', 'code', 'pre', 'kbd',
  'br', 'hr', 'wbr', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'q', 'cite', 'figure', 'figcaption', 'img', 'a',
  'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'colgroup', 'col', 'details', 'summary', 'ruby', 'rt', 'rp', 'center', 'font',
]);
const VOID = new Set(['br', 'hr', 'wbr', 'img', 'col']);
const GLOBAL_ATTRS = new Set(['class', 'title', 'lang', 'dir', 'style', 'align']);
const TAG_ATTRS: Record<string, readonly string[]> = {
  a: ['href'], img: ['src', 'alt', 'width', 'height'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'],
  ol: ['start', 'reversed'], details: ['open'], section: ['data-section', 'data-label'], col: ['span', 'width'], colgroup: ['span'], font: ['color', 'size'],
};

/** 팩 안 그림 경로 규칙(packages/ui MarkdownText 의 packImagePath 와 같다). assets/ 바로 아래 png·jpg·jpeg·webp 한 파일. */
export function detailImagePath(raw: string): string | null {
  const path = raw.startsWith('./') ? raw.slice(2) : raw;
  return /^assets\/[^./\\%?#\0"'()<>\s][^/\\%?#\0"'()<>\s]*\.(?:png|jpg|jpeg|webp)$/i.test(path) ? path : null;
}

const DATA_IMAGE = /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i;

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', colon: ':', tab: '\t', newline: '\n', sol: '/', lpar: '(', rpar: ')' };

/** 속성 값의 문자 참조를 푼다(&#58; 로 쓴 javascript: 같은 우회를 검사 전에 드러낸다). */
function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);?/gi, (whole, ref: string) => {
    if (ref[0] === '#') {
      const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return NAMED[ref.toLowerCase()] ?? whole;
  });
}

const escapeAttr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeText = (value: string) => value.replace(/</g, '&lt;').replace(/>/g, '&gt;');
// 제어 문자와 공백은 주소 검사 전에 지운다(java\tscript: 같은 우회).
const squash = (value: string) => value.replace(/[\u0000-\u0020\u007f-\u009f​-‏\u2028\u2029﻿]/g, '');

/** 그림 주소: 팩 안 그림만(assetUrl 로 바꾼다) 또는 data: 그림. 그 밖(http·//·file·javascript)은 뺀다. */
function imageSource(raw: string, options: SanitizeDetailHtmlOptions): string | null {
  const value = squash(decodeEntities(raw));
  if (DATA_IMAGE.test(value)) return value;
  const path = detailImagePath(value);
  if (!path) return null;
  return options.assetUrl ? options.assetUrl(path) : path;
}

/** 링크 주소: https 만. 바깥 브라우저로 연다. */
function linkTarget(raw: string): string | null {
  const value = decodeEntities(raw).trim();
  if (/[\u0000-\u0020\u007f-\u009f]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * CSS 정화. 바깥 요청을 만드는 것(@import, 팩 밖 url(), image-set 의 글자 주소 등)과 옛 스크립트 실행 문법을 끊는다.
 * 역슬래시 이스케이프는 먼저 지운다(u\\72l( 로 url( 을 숨기는 우회). :host 는 그림자 경계 밖 꾸밈이라 끊는다.
 */
export function sanitizeDetailCss(css: string, options: SanitizeDetailHtmlOptions = {}): string {
  const kept: string[] = [];
  let out = squashControls(css).replace(/\\/g, '').replace(/\/\*[\s\S]*?(?:\*\/|$)/g, ' ').replace(/[<>]/g, ' ');
  out = replaceUrls(out, inner => {
    const value = inner.trim().replace(/^(['"])([\s\S]*)\1$/, '$2');
    const src = imageSource(value, options);
    if (src === null) return 'none';
    kept.push('url("' + src.replace(/["\\\n\r]/g, encodeURIComponent) + '")');
    return '\u0001' + (kept.length - 1) + '\u0001';
  });
  out = out
    .replace(/@(?:import|charset|namespace)\b/gi, '@invalid')
    .replace(/\b(?:url|(?:-[a-z]+-)?image-set|image|cross-fade|element|expression|paint|src)\s*\(/gi, 'invalid(')
    .replace(/(?:-moz-binding|behavior|javascript|vbscript)/gi, 'invalid')
    .replace(/:(?:host(?:-context)?|root)\b/gi, ':invalid')
    .replace(/::?slotted\b|::part\b/gi, ':invalid')
    // 팩 밖 주소 글자(https://…, //…)는 어디에 남아도 지운다(image-set 의 글자 주소, 숨긴 url( 우회의 잔여).
    .replace(/(?:[a-z][a-z0-9+.-]{0,31}:)?\/\/[^\s)'";]*/gi, '');
  return out.replace(/\u0001(\d+)\u0001/g, (_whole, index: string) => kept[Number(index)] ?? 'none');
}

/** url( … ) 마다 fn 의 결과로 바꾼다. 정규식 대신 한 번 훑어 ')' 없는 url( 반복에도 길이에 비례한 시간만 쓴다. */
function replaceUrls(css: string, fn: (inner: string) => string): string {
  const lower = asciiLower(css);
  let out = '';
  let i = 0;
  for (;;) {
    const at = lower.indexOf('url(', i);
    const close = at < 0 ? -1 : css.indexOf(')', at + 4);
    if (close < 0) break;
    out += css.slice(i, at) + fn(css.slice(at + 4, close));
    i = close + 1;
  }
  return out + css.slice(i);
}

/** 길이가 바뀌지 않는 소문자화(A-Z 만). 소문자 사본의 위치를 원문에 그대로 쓴다. */
const asciiLower = (value: string) => value.replace(/[A-Z]+/g, s => s.toLowerCase());

const squashControls = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/g, '');

function cleanAttr(tag: string, name: string, raw: string, options: SanitizeDetailHtmlOptions): string | null {
  const value = raw;
  switch (name) {
    case 'href': return linkTarget(value);
    case 'src': return imageSource(value, options);
    case 'style': return sanitizeDetailCss(decodeEntities(value), options).replace(/[{}]/g, ' ');
    case 'class': { const v = decodeEntities(value).replace(/[^\w\s-]/g, '').trim(); return v || null; }
    case 'width': case 'height': case 'colspan': case 'rowspan': case 'start': case 'span': case 'size':
      return /^\d{1,5}%?$/.test(value.trim()) ? value.trim() : null;
    case 'reversed': case 'open': return '';
    case 'dir': return /^(?:ltr|rtl|auto)$/i.test(value.trim()) ? value.trim() : null;
    case 'align': return /^(?:left|right|center|justify)$/i.test(value.trim()) ? value.trim() : null;
    case 'color': return /^(?:#[0-9a-f]{3,8}|[a-z]{3,20})$/i.test(value.trim()) ? value.trim() : null;
    case 'lang': return /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(value.trim()) ? value.trim() : null;
    case 'data-section': return SECTION_ID.test(value.trim()) ? value.trim().toLowerCase() : null;
    case 'data-label': { const v = decodeEntities(value).replace(/\s+/g, ' ').trim().slice(0, 60); return v || null; }
    default: {
      const v = decodeEntities(value);
      return tag === 'img' || name === 'title' || name === 'alt' ? v.slice(0, 500) : v;
    }
  }
}

const ATTR_RE = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

/**
 * 작가 HTML 을 허용 목록으로 다시 쓴다. 입력을 토막으로 읽고, 허용한 요소·속성만 새로 만들어 붙인다(입력을 고쳐 쓰지 않는다).
 * 빼는 것: script·style·iframe·object·form·svg/math 같은 요소(안의 글까지), on* 와 허용 밖 속성, https 가 아닌 링크,
 * 팩 밖 그림(http·//·file), 주석·선언. 링크는 새 창(바깥 브라우저)으로 연다. 닫히지 않은 요소는 끝에서 닫는다.
 */
export function sanitizeDetailHtml(html: string, options: SanitizeDetailHtmlOptions = {}): string {
  const input = squashControls(html);
  const out: string[] = [];
  const open: string[] = [];
  let i = 0;
  let skip: { tag: string; depth: number } | null = null;
  let lower: string | undefined;
  const emitText = (text: string) => { if (!skip && text) out.push(escapeText(text)); };

  while (i < input.length) {
    const lt = input.indexOf('<', i);
    if (lt < 0) { emitText(input.slice(i)); break; }
    emitText(input.slice(i, lt));
    i = lt;
    if (input.startsWith('<!--', i)) {
      const end = input.indexOf('-->', i + 4);
      i = end < 0 ? input.length : end + 3;
      continue;
    }
    if (input[i + 1] === '!' || input[i + 1] === '?') {
      const end = input.indexOf('>', i + 2);
      i = end < 0 ? input.length : end + 1;
      continue;
    }
    const tagMatch = /^<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)/.exec(input.slice(i, i + 64));
    if (!tagMatch) { emitText('<'); i += 1; continue; }
    const closing = tagMatch[1] === '/';
    const tag = tagMatch[2]!.toLowerCase();
    // 태그 끝('>')을 따옴표 안의 '>' 를 건너뛰며 찾는다.
    let j = i + tagMatch[0].length;
    let quote: string | null = null;
    for (; j < input.length; j++) {
      const c = input[j]!;
      if (quote) { if (c === quote) quote = null; } else if (c === '"' || c === "'") quote = c; else if (c === '>') break;
    }
    const attrText = input.slice(i + tagMatch[0].length, j);
    i = j < input.length ? j + 1 : input.length;

    if (skip) {
      if (tag === skip.tag) skip.depth += closing ? -1 : (VOID.has(tag) || attrText.trimEnd().endsWith('/') ? 0 : 1);
      if (skip.depth <= 0) skip = null;
      continue;
    }
    if (!closing && RAW_TEXT.has(tag)) {
      const end = (lower ??= asciiLower(input)).indexOf('</' + tag, i);
      const body = end < 0 ? input.slice(i) : input.slice(i, end);
      if (end < 0) i = input.length;
      else { const close = input.indexOf('>', end); i = close < 0 ? input.length : close + 1; }
      if (tag === 'style') {
        const css = sanitizeDetailCss(body, options).trim();
        if (css) out.push('<style>' + css + '</style>');
      }
      continue;
    }
    if (DROP_WITH_CONTENT.has(tag)) {
      if (!closing && !attrText.trimEnd().endsWith('/')) skip = { tag, depth: 1 };
      continue;
    }
    if (!ALLOWED.has(tag)) continue;
    if (closing) {
      const at = open.lastIndexOf(tag);
      if (at < 0) continue;
      while (open.length > at) out.push('</' + open.pop()! + '>');
      continue;
    }
    const allowed = new Set([...GLOBAL_ATTRS, ...(TAG_ATTRS[tag] ?? [])]);
    const attrs: string[] = [];
    const seen = new Set<string>();
    let dropped = false;
    for (const m of attrText.matchAll(ATTR_RE)) {
      const name = m[1]!.toLowerCase();
      if (!allowed.has(name) || seen.has(name)) continue;
      seen.add(name);
      const value = cleanAttr(tag, name, m[2] ?? m[3] ?? m[4] ?? '', options);
      if (value === null) { if (tag === 'img' && name === 'src') dropped = true; continue; }
      attrs.push(value === '' && (name === 'open' || name === 'reversed') ? name : name + '="' + escapeAttr(value) + '"');
    }
    if (tag === 'img' && (dropped || !seen.has('src'))) continue;
    if (tag === 'a' && seen.has('href') && attrs.some(a => a.startsWith('href='))) attrs.push('target="_blank"', 'rel="noopener noreferrer"');
    if (tag === 'img') attrs.push('loading="lazy"');
    out.push('<' + tag + (attrs.length ? ' ' + attrs.join(' ') : '') + '>');
    if (!VOID.has(tag)) open.push(tag);
  }
  while (open.length) out.push('</' + open.pop()! + '>');
  return out.join('');
}

/** 구역 id 규칙(section 의 data-section). Studio 가 '구역 짚기'로 고를 단위다. */
const SECTION_ID = /^[a-z0-9][a-z0-9-]{0,39}$/i;

/** 상세 HTML 의 구역 하나: section[data-section] 의 id 와 이름(data-label, 없으면 id). */
export interface DetailSection { readonly id: string; readonly label: string }

const unescapeAttr = (value: string) => value.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/**
 * 정화한 HTML(sanitizeDetailHtml 결과)에서 바깥쪽 구역(section[data-section])의 자리를 찾는다. 정화 결과는 글 속 '<' 와 속성 속 '>' 가
 * 모두 이스케이프돼 있어 태그만 세면 된다. 같은 id 가 두 번 나오면 앞의 것만 쓴다.
 */
function sectionSpans(safeHtml: string): (DetailSection & { start: number; end: number })[] {
  const out: (DetailSection & { start: number; end: number })[] = [];
  const stack: { start: number; id: string | null; label: string | null }[] = [];
  for (const m of safeHtml.matchAll(/<(\/?)section\b([^>]*)>/g)) {
    if (!m[1]) {
      const id = /\sdata-section="([^"]*)"/.exec(m[2]!)?.[1] ?? null;
      const label = /\sdata-label="([^"]*)"/.exec(m[2]!)?.[1] ?? null;
      stack.push({ start: m.index, id, label });
      continue;
    }
    const open = stack.pop();
    if (!open?.id || stack.some(s => s.id) || out.some(s => s.id === open.id)) continue;
    out.push({ id: open.id, label: open.label ? unescapeAttr(open.label) : open.id, start: open.start, end: m.index + m[0].length });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** 상세 HTML 의 구역 목록(순서대로). 정화한 뒤 찾으므로 원문을 그대로 넘겨도 된다. */
export function detailSections(html: string): DetailSection[] {
  return sectionSpans(sanitizeDetailHtml(html)).map(({ id, label }) => ({ id, label }));
}

/**
 * 구역 하나만 바꾼 상세 HTML. next 는 그 구역만 쓴 HTML 이어도, 전체를 다시 쓴 HTML 이어도 된다(그 안의 같은 id 구역만 가져온다).
 * 둘 다 정화한 뒤 다룬다. 바꿀 구역이 html 이나 next 에 없으면 null(쓰지 않는다).
 */
export function replaceDetailSection(html: string, id: string, next: string): string | null {
  const safe = sanitizeDetailHtml(html), incoming = sanitizeDetailHtml(next);
  const at = sectionSpans(safe).find(s => s.id === id);
  const from = sectionSpans(incoming).find(s => s.id === id);
  if (!at || !from) return null;
  return safe.slice(0, at.start) + incoming.slice(from.start, from.end) + safe.slice(at.end);
}

/** 구역 칩 이름. 같은 이름의 구역이 둘 이상이면 id 를 붙여 어느 구역인지 가린다(채팅이 칩 이름으로 구역을 찾는다). */
export function sectionChipLabel(section: DetailSection, duplicated: boolean): string {
  return duplicated ? section.label + ' (' + section.id + ')' : section.label;
}
