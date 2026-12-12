import { describe, expect, test } from 'vitest';
import { loadPack, type PackFs } from './load.ts';
import { DETAIL_HTML_FILE, detailSections, MAX_DETAIL_HTML_BYTES, readPackDetailHtml, replaceDetailSection, sanitizeDetailCss, sanitizeDetailHtml } from './detail-html.ts';
import { PACK_INCLUDE } from './ocpack.ts';
import { PackManifestSchema } from '@brnd-corp/altr-pack';

const asset = (path: string) => 'oc-asset://pack/p/' + path;

/** 실행되거나 바깥으로 요청을 보내면 안 되는 작가 HTML. 정화 결과에 위험한 조각이 하나도 남지 않아야 한다. */
const XSS: string[] = [
  '<script>alert(1)</script>',
  '<SCRIPT SRC=https://evil.example/x.js></SCRIPT>',
  '<scr<script>ipt>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  '<img src="assets/a.png" onerror="alert(1)">',
  '<img src="https://evil.example/track.png">',
  '<img src="//evil.example/track.png">',
  '<img src="javascript:alert(1)">',
  '<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=">',
  '<img src="file:///etc/passwd">',
  '<svg onload=alert(1)><circle/></svg>',
  '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
  '<a href="javascript:alert(1)">x</a>',
  '<a href="JaVaScRiPt:alert(1)">x</a>',
  '<a href="java&#x09;script:alert(1)">x</a>',
  '<a href="&#106;avascript:alert(1)">x</a>',
  '<a href="javascript&colon;alert(1)">x</a>',
  '<a href="data:text/html,<script>alert(1)</script>">x</a>',
  '<a href="vbscript:msgbox(1)">x</a>',
  '<iframe src="https://evil.example"></iframe>',
  '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
  '<object data="https://evil.example/x.swf"></object>',
  '<embed src="https://evil.example/x.swf">',
  '<form action="https://evil.example"><input name=a><button>go</button></form>',
  '<body onload=alert(1)>',
  '<details open ontoggle=alert(1)>x</details>',
  '<div onclick="alert(1)" onmouseover=alert(1)>x</div>',
  '<div style="background:url(https://evil.example/x.png)">x</div>',
  '<div style="background:url(&quot;https://evil.example/x.png&quot;)">x</div>',
  '<div style="background:u\\72l(https://evil.example/x.png)">x</div>',
  '<div style="background-image:image-set(\'https://evil.example/x.png\' 1x)">x</div>',
  '<div style="width:expression(alert(1))">x</div>',
  '<div style="-moz-binding:url(https://evil.example/x.xml#x)">x</div>',
  '<style>@import "https://evil.example/x.css";</style>',
  '<style>@import url(https://evil.example/x.css);</style>',
  '<style>@font-face{font-family:x;src:url(https://evil.example/f.woff)}</style>',
  '<style>body{background:url(//evil.example/x.png)}</style>',
  '<style></style><script>alert(1)</script>',
  '<style>a{}</style ><img src=x onerror=alert(1)>',
  '<style>x{color:red}</style><style>:host{position:fixed;inset:0}</style>',
  '<link rel=stylesheet href="https://evil.example/x.css">',
  '<meta http-equiv="refresh" content="0;url=https://evil.example">',
  '<base href="https://evil.example/">',
  '<video src="https://evil.example/v.mp4" poster="https://evil.example/p.png"></video>',
  '<audio src="https://evil.example/a.mp3"></audio>',
  '<template><script>alert(1)</script></template>',
  '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
  '<!--<script>alert(1)</script>-->',
  '<!-- --!><img src=x onerror=alert(1)> -->',
  '<![CDATA[<script>alert(1)</script>]]>',
  '<p title="a" title="b" onclick=alert(1)>x</p>',
  '<p title=\'"><script>alert(1)</script>\'>x</p>',
  '<a href="https://ok.example" onclick="alert(1)" target="_self">x</a>',
  '<div/onclick=alert(1)>x</div>',
  '<img/src="x"/onerror=alert(1)>',
  '<object><param name=x value=y></object>',
];

/** 정화 결과에 남으면 안 되는 것(대소문자 무시). */
const FORBIDDEN = [/<script/i, /<iframe/i, /<object/i, /<embed/i, /<svg/i, /<math/i, /<form/i, /<input/i, /<link/i, /<meta/i, /<base/i,
  /<video/i, /<audio/i, /<template/i, /<noscript/i, /\son[a-z]+\s*=/i, /javascript:/i, /vbscript:/i, /evil\.example/i, /expression\(/i,
  /@import/i, /-moz-binding/i, /image-set\(/i, /:host/i, /data:text/i, /data:image\/svg/i, /file:/i];

describe('sanitizeDetailHtml: XSS payloads', () => {
  test.each(XSS)('%s', (payload) => {
    for (const out of [sanitizeDetailHtml(payload), sanitizeDetailHtml(payload, { assetUrl: asset })]) {
      for (const bad of FORBIDDEN) expect(out, String(bad)).not.toMatch(bad);
    }
    // 두 번 정화해도 같다(서버가 정화한 값을 화면이 다시 정화한다).
    const server = sanitizeDetailHtml(payload);
    expect(sanitizeDetailHtml(server)).toBe(server);
  });
});

describe('sanitizeDetailHtml: kept markup', () => {
  test('ordinary formatting, tables and lists stay', () => {
    const html = '<section class="intro"><h2>제목</h2><p>글 <strong>굵게</strong> <em>기울임</em><br>줄</p><ul><li>하나</li></ul>'
      + '<table><tr><td colspan="2">칸</td></tr></table><details open><summary>더 보기</summary>안</details></section>';
    expect(sanitizeDetailHtml(html)).toBe(html);
  });

  test('pack images become asset URLs; without assetUrl they stay relative; data: raster images stay', () => {
    expect(sanitizeDetailHtml('<img src="assets/hero.png" alt="그림">', { assetUrl: asset }))
      .toBe('<img src="oc-asset://pack/p/assets/hero.png" alt="그림" loading="lazy">');
    expect(sanitizeDetailHtml('<img src="./assets/hero.webp">')).toBe('<img src="assets/hero.webp" loading="lazy">');
    expect(sanitizeDetailHtml('<img src="assets/hero.png">', { assetUrl: () => null })).toBe('');
    expect(sanitizeDetailHtml('<img src="assets/../pack.json">')).toBe('');
    expect(sanitizeDetailHtml('<img src="assets/sub/a.png">')).toBe('');
    expect(sanitizeDetailHtml('<img src="data:image/png;base64,iVBORw0KGgo=">')).toBe('<img src="data:image/png;base64,iVBORw0KGgo=" loading="lazy">');
  });

  test('https links open outside; other links lose their address', () => {
    expect(sanitizeDetailHtml('<a href="https://example.com/x">x</a>')).toBe('<a href="https://example.com/x" target="_blank" rel="noopener noreferrer">x</a>');
    expect(sanitizeDetailHtml('<a href="http://example.com">x</a>')).toBe('<a>x</a>');
    expect(sanitizeDetailHtml('<a href="#top">x</a>')).toBe('<a>x</a>');
  });

  test('styles keep their look; pack images in CSS become asset URLs and outside ones become none', () => {
    expect(sanitizeDetailHtml('<style>.a{color:#c33;background:url(assets/bg.jpg)}</style><div class="a" style="padding:8px">x</div>', { assetUrl: asset }))
      .toBe('<style>.a{color:#c33;background:url("oc-asset://pack/p/assets/bg.jpg")}</style><div class="a" style="padding:8px">x</div>');
    expect(sanitizeDetailCss('a{background:url("https://evil.example/x.png")}')).toBe('a{background:none}');
  });

  test('url( 이 닫히지 않은 채 반복되거나 긴 글자가 있어도 정화가 길이에 비례한 시간에 끝난다', () => {
    const n = 32 * 1024;
    const inputs = ['<style>' + 'url('.repeat(n) + '</style>', '<p style="' + 'url('.repeat(n) + '">x</p>', '<style>.a{b:' + 'a'.repeat(4 * n) + '}</style>', '<style></style>'.repeat(n / 4)];
    const started = performance.now();
    for (const html of inputs) sanitizeDetailHtml(html);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  test('text is escaped, unknown tags are unwrapped, and open elements are closed', () => {
    expect(sanitizeDetailHtml('a < b > c')).toBe('a &lt; b &gt; c');
    expect(sanitizeDetailHtml('<custom-el><p>안</custom-el>')).toBe('<p>안</p>');
    expect(sanitizeDetailHtml('<div><p>열린 채')).toBe('<div><p>열린 채</p></div>');
    expect(sanitizeDetailHtml('<p></div>x</p>')).toBe('<p>x</p>');
  });
});

describe('manifest.detailHtml', () => {
  const files = (manifest: object, extra: Record<string, string> = {}): PackFs => {
    const all: Record<string, string> = {
      'p/pack.json': JSON.stringify({ id: 'pk', version: '1.0.0', name: 'P', kind: 'character', creator: 'c', rating: 'all', price: 0, license: 'CC-BY-4.0', ...manifest }),
      'p/character.yaml': 'id: a\nname: A\npersona: 사람\nspeech: 말투\ngreeting: 안녕\n',
      ...extra,
    };
    return { readText: async (path) => all[path] ?? null, list: async () => [] };
  };

  test('only detail.html is accepted and it is packed', () => {
    expect(PackManifestSchema.shape.detailHtml.safeParse(DETAIL_HTML_FILE).success).toBe(true);
    expect(PackManifestSchema.shape.detailHtml.safeParse('../x.html').success).toBe(false);
    expect(PackManifestSchema.shape.detailHtml.safeParse('assets/x.html').success).toBe(false);
    expect(PACK_INCLUDE.test('detail.html')).toBe(true);
  });

  test('the loader checks the file and readPackDetailHtml returns it', async () => {
    const fs = files({ detailHtml: 'detail.html' }, { 'p/detail.html': '<p>안녕</p>' });
    const loaded = await loadPack(fs, 'p');
    expect(loaded.ok).toBe(true);
    expect(await readPackDetailHtml(fs, 'p', { detailHtml: 'detail.html' })).toBe('<p>안녕</p>');
    expect(await readPackDetailHtml(fs, 'p', {})).toBeNull();
  });

  test('a missing or oversized file is an issue', async () => {
    const missing = await loadPack(files({ detailHtml: 'detail.html' }), 'p');
    expect(missing.ok).toBe(false);
    const big = files({ detailHtml: 'detail.html' }, { 'p/detail.html': 'a'.repeat(MAX_DETAIL_HTML_BYTES + 1) });
    const loaded = await loadPack(big, 'p');
    expect(loaded.ok).toBe(false);
    expect(await readPackDetailHtml(big, 'p', { detailHtml: 'detail.html' })).toBeNull();
  });
});

describe('상세 HTML 구역', () => {
  const html = '<section data-section="title" data-label="타이틀 카드"><h1>비 오는 날</h1><section data-section="inner"><p>안</p></section></section>'
    + '<section data-section="profile" data-label="인물 &quot;프로필&quot;" onclick="alert(1)"><p>서하</p></section><section><p>이름 없음</p></section>';

  test('section 의 data-section·data-label 만 남기고 id 규칙 밖의 값은 뺀다', () => {
    expect(sanitizeDetailHtml('<section data-section="Ok-1" data-label=" 이름 " data-x="1">a</section>')).toBe('<section data-section="ok-1" data-label="이름">a</section>');
    expect(sanitizeDetailHtml('<section data-section="a b" data-label="">a</section>')).toBe('<section>a</section>');
    expect(sanitizeDetailHtml('<div data-section="x">a</div>')).toBe('<div>a</div>');
    expect(sanitizeDetailHtml('<section data-label="<img src=x onerror=alert(1)>">a</section>')).not.toMatch(/<img/);
  });

  test('바깥쪽 구역만 순서대로 찾고 이름이 없으면 id 로 부른다', () => {
    expect(detailSections(html)).toEqual([{ id: 'title', label: '타이틀 카드' }, { id: 'profile', label: '인물 "프로필"' }]);
    expect(detailSections('<p>구역 없음</p>')).toEqual([]);
  });

  test('구역 하나만 바꾸고 나머지는 그대로 둔다. 전체를 다시 쓴 답에서도 그 구역만 가져온다', () => {
    const next = replaceDetailSection(html, 'profile', '<section data-section="profile" data-label="인물"><p>서하 · 26세</p><script>alert(1)</script></section>');
    expect(next).toContain('<section data-section="profile" data-label="인물"><p>서하 · 26세</p></section>');
    expect(next).toContain('<h1>비 오는 날</h1>');
    expect(next).not.toContain('<script');
    const whole = '<section data-section="title"><h1>바뀐 제목</h1></section><section data-section="profile"><p>새 프로필</p></section>';
    const one = replaceDetailSection(html, 'profile', whole)!;
    expect(one).toContain('<h1>비 오는 날</h1>');
    expect(one).toContain('<p>새 프로필</p>');
    expect(one).not.toContain('바뀐 제목');
    expect(replaceDetailSection(html, 'missing', whole)).toBeNull();
    expect(replaceDetailSection(html, 'profile', '<p>구역 없는 답</p>')).toBeNull();
  });
});
