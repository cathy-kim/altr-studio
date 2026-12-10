import { afterEach, describe, expect, test, vi } from 'vitest';
import type { StudioEdit, StudioEditor } from '@opencharacter/core/studio';
import { announcePackWrites, forwardPackChanges } from './pack-changes.ts';

afterEach(() => { vi.useRealTimers(); });

describe('forwardPackChanges', () => {
  test('잇단 바뀜은 한 번으로 보내고, 끊으면 남은 알림도 버린다', () => {
    vi.useFakeTimers();
    let listener: (() => void) | undefined;
    const unsubscribe = vi.fn();
    const send = vi.fn();
    const off = forwardPackChanges(next => { listener = next; return unsubscribe; }, send, 100);
    listener!();
    listener!();
    listener!();
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(send).toHaveBeenCalledTimes(1);
    listener!();
    vi.advanceTimersByTime(100);
    expect(send).toHaveBeenCalledTimes(2);
    listener!();
    off();
    vi.advanceTimersByTime(1000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe('announcePackWrites', () => {
  function editor() {
    const base: StudioEditor & { written: string[] } = {
      written: [],
      async create() { return 'pack-new'; },
      async assets() { return ['assets/a.png']; },
      // 실제 편집기처럼 표지 저장은 this.assets 를 부른다.
      async save(id, edit) {
        if (edit.section === 'cover' && !(await this.assets(id)).includes(edit.value)) throw new Error('not in pack');
        this.written.push(id);
      },
      async importImage(id) { return `assets/${id}.png`; },
      async bundle() { return new Uint8Array(); },
    };
    return base;
  }
  const cover = (value: string): StudioEdit => ({ section: 'cover', previous: '', value });

  test('만들기·저장·그림 넣기 뒤 그 팩 id 로 알리고, 결과와 this 는 그대로다', async () => {
    const changed = vi.fn();
    const raw = editor();
    const wrapped = announcePackWrites(raw, changed);
    expect(await wrapped.create({ kind: 'character', name: 'n', persona: 'p', role: 'r', genre: 'g', lore: '' })).toBe('pack-new');
    await wrapped.save('pack-a', cover('assets/a.png'));
    expect(raw.written).toEqual(['pack-a']);
    expect(await wrapped.importImage!('pack-b', 'data:')).toBe('assets/pack-b.png');
    expect(changed.mock.calls).toEqual([['pack-new'], ['pack-a'], ['pack-b']]);
    expect(await wrapped.assets('pack-a')).toEqual(['assets/a.png']);
  });

  test('저장이 실패해도 알린다(일부를 썼을 수 있다)', async () => {
    const changed = vi.fn();
    const wrapped = announcePackWrites(editor(), changed);
    await expect(wrapped.save('pack-a', cover('assets/none.png'))).rejects.toThrow('not in pack');
    expect(changed).toHaveBeenCalledWith('pack-a');
  });

  test('만들기가 실패하면 알리지 않고, 그림 넣기가 없는 편집기에는 더하지 않는다', async () => {
    const changed = vi.fn();
    const { importImage: _none, ...rest } = editor();
    const bare: StudioEditor = { ...rest, async create() { throw new Error('draft failed'); } };
    const wrapped = announcePackWrites(bare, changed);
    await expect(wrapped.create({ kind: 'character', name: 'n', persona: 'p', role: 'r', genre: 'g', lore: '' })).rejects.toThrow('draft failed');
    expect(changed).not.toHaveBeenCalled();
    expect(wrapped.importImage).toBeUndefined();
  });
});
