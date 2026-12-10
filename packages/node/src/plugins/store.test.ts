import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { PluginStore } from './store.ts';

let base: string;
beforeEach(() => { base = realpathSync(mkdtempSync(join(tmpdir(), 'oc-store-'))); });
afterEach(() => rmSync(base, { recursive: true, force: true }));

const entry = (dir: string) => ({ id: 'example', version: '1.0.0', dir, enabled: true, manifestDigest: 'x' });
const writeState = (home: string, plugins: unknown[]) =>
  writeFileSync(join(home, 'plugins', 'state.json'), JSON.stringify({ version: 1, plugins }));

test('home 을 옮기거나 복사해도 같은 plugins/<id>@<version> 이면 현재 home 경로로 읽는다', () => {
  const original = join(base, 'original');
  const store = new PluginStore(original);
  mkdirSync(store.directory({ id: 'example', version: '1.0.0' }));
  writeState(original, [entry(store.directory({ id: 'example', version: '1.0.0' }))]);

  const copy = join(base, 'copy');
  cpSync(original, copy, { recursive: true });
  const moved = new PluginStore(copy);
  expect(moved.state().plugins[0]!.dir).toBe(join(copy, 'plugins', 'example@1.0.0'));
  expect(moved.state(true).plugins[0]!.dir).toBe(join(copy, 'plugins', 'example@1.0.0'));
  // the copied state file itself is untouched until a writer saves it
  // state.json 은 JSON 이라 경로의 역슬래시(Windows)가 이스케이프돼 있다. 같은 방식으로 적은 문자열을 찾는다.
  expect(readFileSync(join(copy, 'plugins', 'state.json'), 'utf8')).toContain(JSON.stringify(join(original, 'plugins')).slice(1, -1));
});

test('다른 id·버전이나 plugins 밖을 가리키는 dir 은 여전히 막는다', () => {
  const home = join(base, 'home');
  new PluginStore(home);
  for (const dir of [join(base, 'other', 'plugins', 'evil@1.0.0'), join(base, 'elsewhere', 'example@1.0.0'), '/tmp', 42]) {
    writeState(home, [entry(dir as string)]);
    expect(() => new PluginStore(home).state()).toThrow('Invalid installed plugin directory');
  }
});
