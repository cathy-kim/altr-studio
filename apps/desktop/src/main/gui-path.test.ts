import { describe, expect, test, vi } from 'vitest';
import { guiPath, loginShellPath, mergePath } from './gui-path.ts';

describe('guiPath', () => {
  test('adds the usual CLI folders a Finder-launched app does not get', () => {
    expect(guiPath('/usr/bin:/bin:/usr/sbin:/sbin', '/Users/me')).toBe(
      '/usr/bin:/bin:/usr/sbin:/sbin:/Users/me/.local/bin:/Users/me/.claude/local:/opt/homebrew/bin:/usr/local/bin',
    );
  });

  test('keeps the existing order and does not repeat folders', () => {
    expect(guiPath('/opt/homebrew/bin:/usr/bin', '/Users/me')).toBe('/opt/homebrew/bin:/usr/bin:/Users/me/.local/bin:/Users/me/.claude/local:/usr/local/bin');
  });

  test('an empty PATH still gets the folders', () => {
    expect(guiPath(undefined, '/h')).toBe('/h/.local/bin:/h/.claude/local:/opt/homebrew/bin:/usr/local/bin');
  });
});

describe('loginShellPath', () => {
  test('reads only the PATH between the markers, ignoring what the shell config prints', async () => {
    const exec = vi.fn(async () => 'welcome!\n__OC_LOGIN_PATH__/Users/me/.nvm/versions/node/v22/bin:/usr/bin__OC_LOGIN_PATH__');
    expect(await loginShellPath('/bin/zsh', exec)).toBe('/Users/me/.nvm/versions/node/v22/bin:/usr/bin');
    expect(exec).toHaveBeenCalledWith('/bin/zsh', ['-ilc', expect.stringContaining('"$PATH"')], 3000);
    expect(mergePath('/usr/bin:/bin', '/Users/me/.nvm/versions/node/v22/bin:/usr/bin')).toBe('/usr/bin:/bin:/Users/me/.nvm/versions/node/v22/bin');
  });

  test('no shell, a relative shell, a failure or a timeout leave the PATH alone', async () => {
    const fail = vi.fn(async () => { throw new Error('timeout'); });
    expect(await loginShellPath(undefined, fail)).toBeUndefined();
    expect(await loginShellPath('zsh', fail)).toBeUndefined();
    expect(fail).not.toHaveBeenCalled();
    expect(await loginShellPath('/bin/zsh', fail)).toBeUndefined();
    expect(await loginShellPath('/bin/zsh', async () => 'no markers')).toBeUndefined();
  });
});
