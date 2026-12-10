import { describe, expect, test } from 'vitest';
import { appPermissions, appScreenUrl, denyPermission, guardSender, isHttpsUrl, navigationGuards, trustedSender } from './guards.ts';

function fakeEvent(): { preventDefault: () => void; prevented: boolean } {
  const event = { prevented: false, preventDefault: () => { event.prevented = true; } };
  return event;
}

describe('window guards', () => {
  test('every permission request is denied', () => {
    const answers: boolean[] = [];
    for (const permission of ['media', 'geolocation', 'notifications', 'clipboard-read']) {
      denyPermission(undefined, permission, (granted) => answers.push(granted));
    }
    expect(answers).toEqual([false, false, false, false]);
  });

  test('in-window navigation is blocked and https links go to the browser', () => {
    const opened: string[] = [];
    const guards = navigationGuards((url) => opened.push(url));
    const event = fakeEvent();
    guards.willNavigate(event, 'https://example.com/a');
    expect(event.prevented).toBe(true);
    expect(opened).toEqual(['https://example.com/a']);
  });

  test('redirects are blocked without opening anything', () => {
    const opened: string[] = [];
    const guards = navigationGuards((url) => opened.push(url));
    const event = fakeEvent();
    guards.willRedirect(event);
    expect(event.prevented).toBe(true);
    expect(opened).toEqual([]);
  });
});

describe('app permissions', () => {
  const appWindow = { id: 'main' };
  const screen = 'file:///Applications/ALTR%20Studio.app/Contents/Resources/app/out/renderer/index.html';
  const handler = appPermissions(contents => contents === appWindow, appScreenUrl([screen]));
  const ask = (contents: unknown, permission: string, details?: { requestingUrl?: string; isMainFrame?: boolean }) => {
    let answer: boolean | undefined;
    handler(contents, permission, granted => { answer = granted; }, details);
    return answer;
  };
  const main = { requestingUrl: screen + '?locale=ko#/studio', isMainFrame: true };

  test('clipboard-sanitized-write from the app main window screen is allowed', () => {
    expect(ask(appWindow, 'clipboard-sanitized-write', main)).toBe(true);
  });

  test('clipboard read and every other permission stay denied for the app window', () => {
    for (const permission of ['clipboard-read', 'media', 'geolocation', 'notifications', 'openExternal']) {
      expect(ask(appWindow, permission, main)).toBe(false);
    }
  });

  test('clipboard write is denied from another window, a subframe, another page or without details', () => {
    expect(ask({ id: 'world' }, 'clipboard-sanitized-write', main)).toBe(false);
    expect(ask(appWindow, 'clipboard-sanitized-write', { ...main, isMainFrame: false })).toBe(false);
    expect(ask(appWindow, 'clipboard-sanitized-write', { requestingUrl: 'https://evil.example/', isMainFrame: true })).toBe(false);
    expect(ask(appWindow, 'clipboard-sanitized-write', { requestingUrl: 'file:///tmp/other.html', isMainFrame: true })).toBe(false);
    expect(ask(appWindow, 'clipboard-sanitized-write')).toBe(false);
  });

  test('a dev server screen matches by origin only', () => {
    const dev = appScreenUrl(['http://localhost:5173/?locale=ko']);
    expect(dev('http://localhost:5173/studio')).toBe(true);
    expect(dev('http://localhost:5174/')).toBe(false);
    expect(dev('not a url')).toBe(false);
  });
});

describe('isHttpsUrl', () => {
  test('only https passes', () => {
    expect(isHttpsUrl('https://auth.example.com/authorize?x=1')).toBe(true);
    for (const url of ['http://auth.example.com', 'file:///etc/passwd', 'javascript:alert(1)', 'ms-msdt:/x', 'not a url', '']) {
      expect(isHttpsUrl(url)).toBe(false);
    }
  });
});

describe('sender guard', () => {
  const frame = {};
  const trusted = trustedSender(() => frame);
  test('trusts only the main frame', () => {
    expect(trusted({ senderFrame: frame })).toBe(true);
    expect(trusted({ senderFrame: {} })).toBe(false);
    expect(trusted({})).toBe(false);
    expect(trusted(null)).toBe(false);
  });
  test('guardSender does not call the handler for an untrusted sender', () => {
    let calls = 0;
    const handler = guardSender(trusted, 'Invalid sender', (_event: unknown, n: number) => { calls += 1; return n * 2; });
    expect(() => handler({ senderFrame: {} }, 1)).toThrow('Invalid sender');
    expect(calls).toBe(0);
    expect(handler({ senderFrame: frame }, 2)).toBe(4);
  });
});
