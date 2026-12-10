import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { readRunHistory } from './run-history.ts';

test('새 설치 기록과 예전 실행을 시간순으로 읽고 손상 파일과 링크를 건너뛴다', async () => {
  const home = await mkdtemp(join(tmpdir(), 'oc-run-history-'));
  try {
    expect(await readRunHistory(home)).toEqual([]);
    const runs = join(home, 'plugins', 'runs');
    await mkdir(runs, { recursive: true });
    const first = { runId: 'first', stop: 'completed', steps: [{ tool: 'write' }], budgetAfter: { milliwon: 900 } };
    await writeFile(join(runs, 'first.json'), JSON.stringify(first));
    const at = Date.now() + 10000;
    await writeFile(join(runs, 'second.json'), JSON.stringify({ ...first, at, runId: 'second', pluginId: 'voice' }));
    await writeFile(join(runs, 'broken.json'), '{');
    await symlink(join(runs, 'first.json'), join(runs, 'link.json'));
    expect(await readRunHistory(home)).toEqual([
      { at, pluginId: 'voice', runId: 'second', stop: 'completed', steps: 1, milliwon: 900, tools: ['write'] },
      { at: expect.any(Number), runId: 'first', stop: 'completed', steps: 1, milliwon: 900, tools: ['write'] },
    ]);
  } finally { await rm(home, { recursive: true, force: true }); }
});
