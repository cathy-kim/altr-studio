import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { MarkdownText, packImagePath } from './MarkdownText.tsx';

test('제목·목록·굵게·기울임을 서식으로 보여 주고 마크다운 기호를 남기지 않는다', () => {
  const { container } = render(<MarkdownText text={'## 세계관\n**서하**는 _조용한_ 검사다.\n\n- 첫째\n- 둘째\n\n1. 하나\n2. 둘'}/>);
  expect(screen.getByRole('heading', { name: '세계관' })).toBeInTheDocument();
  expect(container.querySelector('strong')?.textContent).toBe('서하');
  expect(container.querySelector('em')?.textContent).toBe('조용한');
  expect(container.querySelectorAll('ul li')).toHaveLength(2);
  expect(container.querySelectorAll('ol li')).toHaveLength(2);
  expect(container.textContent).not.toMatch(/##|\*\*|^- /);
});

test('HTML 은 해석하지 않고 글자로 둔다', () => {
  const { container } = render(<MarkdownText text={'<img src=x onerror=alert(1)> 안녕'}/>);
  expect(container.querySelector('img')).toBeNull();
  expect(container.textContent).toContain('<img');
});

const asset = (path: string) => 'oc-asset://pack/demo/' + path;

test('팩 안 그림 줄은 assetUrl 로 바꾼 그림으로 그린다', () => {
  render(<MarkdownText assetUrl={asset} text={'비 오는 책방.\n\n![책방 앞](assets/door.webp)\n\n끝.'}/>);
  const img = screen.getByRole('img', { name: '책방 앞' });
  expect(img).toHaveAttribute('src', 'oc-asset://pack/demo/assets/door.webp');
  expect(screen.getByText('비 오는 책방.')).toBeInTheDocument();
  expect(screen.getByText('끝.')).toBeInTheDocument();
});

test('assetUrl 이 없으면 그림 줄도 글자로 둔다', () => {
  const { container } = render(<MarkdownText text={'![책방](assets/door.png)'}/>);
  expect(container.querySelector('img')).toBeNull();
  expect(container.textContent).toBe('![책방](assets/door.png)');
});

test('팩 밖·주소·경로 탈출 그림은 그리지 않고 글자로 남긴다', () => {
  const bad = [
    'https://evil.example/a.png', 'http://x/a.png', 'data:image/png;base64,AAAA', 'file:///etc/a.png',
    '/abs/assets/a.png', '../assets/a.png', 'assets/../secret.png', 'assets/sub/a.png', 'assets/.hidden.png',
    'assets/a.svg', 'assets/a.gif', 'assets/%2e%2e%2fa.png', 'assets/a.png?x=1', 'assets\\a.png', 'a.png', '//cdn/a.png',
  ];
  for (const path of bad) {
    const { container, unmount } = render(<MarkdownText assetUrl={asset} text={'![x](' + path + ')'}/>);
    expect(container.querySelector('img'), path).toBeNull();
    expect(container.textContent, path).toContain(path);
    unmount();
  }
});

test('그림 경로 검사: 팩 스키마의 그림 규칙만 통과한다', () => {
  expect(packImagePath('assets/cover.png')).toBe('assets/cover.png');
  expect(packImagePath('./assets/cg-1.jpeg')).toBe('assets/cg-1.jpeg');
  expect(packImagePath('assets/한옥 책방.webp')).toBe('assets/한옥 책방.webp');
  for (const path of ['assets/', 'assets/.png', 'assets/..png', 'javascript:alert(1)', 'ASSETS/a.png', 'assets/a.PNG.exe', 'assets/a\0.png']) {
    expect(packImagePath(path), path).toBeNull();
  }
});

test('줄 가운데 섞인 그림 문법과 HTML 은 해석하지 않는다', () => {
  const { container } = render(<MarkdownText assetUrl={asset} text={'앞 ![x](assets/a.png) 뒤\n<img src="assets/a.png">'}/>);
  expect(container.querySelector('img')).toBeNull();
  expect(container.textContent).toContain('<img src="assets/a.png">');
});
