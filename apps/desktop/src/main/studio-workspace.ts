import { MAX_STUDIO_IMAGE_VERSIONS, studioDrawTargetKey, type Pack, type StudioDrawTarget, type StudioEdit, type StudioEditor, type StudioLayout, type StudioSnapshotInfo } from '@opencharacter/core/studio';
import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { createStudioExport } from './studio-export.ts';
import { createStudioLayout } from './studio-layout.ts';
import type { StudioSnapshot, StudioSnapshots } from './studio-snapshots.ts';

export interface StudioWorkspaceOptions {
  home: string;
  /** 작가 권한 검사(studio-pack-access). */
  check(packId: string, operation: 'preview' | 'edit'): Promise<void>;
  readPack(packId: string): Promise<Pack | null | undefined>;
  snapshots: StudioSnapshots;
}

/** 되돌리기 전에 그 저장을 막을 사유가 있으면 던지는 검사(원격: 등급·삭제 거절). */
export type StudioRestoreGuard = (edit: StudioEdit) => void;

export interface StudioWorkspaceEditor extends StudioEditor {
  layout(id: string): Promise<StudioLayout | null>;
  saveLayout(id: string, layout: StudioLayout): Promise<void>;
  exportFile: NonNullable<StudioEditor['exportFile']>;
  worldDraft: NonNullable<StudioEditor['worldDraft']>;
  saveWorldDraft: NonNullable<StudioEditor['saveWorldDraft']>;
  snapshots(id: string): Promise<StudioSnapshotInfo[]>;
  restoreSnapshot(id: string, snapshotId: string, guard?: StudioRestoreGuard): Promise<void>;
  /** 그린 그림을 그 대상의 버전 목록 끝에 쌓고 고른 버전으로 둔다. 이전 버전은 남는다. */
  recordImage(id: string, target: StudioDrawTarget, path: string): Promise<void>;
}

/** 스냅샷의 절에 해당하는 팩의 지금 값. */
function currentValue(pack: Pack, section: StudioEdit['section']): unknown {
  switch (section) {
    case 'characters': return pack.characters;
    case 'lore': return pack.lore;
    case 'story': return pack.story;
    case 'rating': return pack.manifest.rating;
    case 'genres': return pack.manifest.genres ?? [];
    case 'cover': return pack.manifest.cover ?? '';
    case 'about': return pack.aboutText ?? '';
    case 'detailHtml': return pack.detailHtml ?? '';
  }
}

/** 스냅샷 값으로 되돌리는 저장. previous 는 팩의 지금 값이라 그 사이 다른 저장이 끼면 편집기가 충돌로 거절한다. */
export function snapshotRestoreEdit(pack: Pack, snapshot: StudioSnapshot): StudioEdit {
  const previous = currentValue(pack, snapshot.section);
  if (previous === undefined) throw new Error(desktopMessages('reopenTheWork'));
  return { section: snapshot.section, previous, value: snapshot.value } as StudioEdit;
}

/**
 * 창과 원격이 같이 쓰는 Studio 작업 기능: 작업 상태·내보내기·버전 되돌리기를 편집기에 붙인다.
 * 내보내기·되돌리기 목록·되돌리기는 작가 권한(edit)을 먼저 본다. 작업 상태는 팩 밖 파일이라 같은 작품은 하나씩 쓴다.
 */
export function withStudioWorkspace(editor: StudioEditor, options: StudioWorkspaceOptions): StudioWorkspaceEditor {
  const store = createStudioLayout(options.home);
  const exporter = createStudioExport(options.home, id => editor.bundle(id));
  const queues = new Map<string, Promise<unknown>>();
  function serial<T>(id: string, run: () => Promise<T>): Promise<T> {
    const next = (queues.get(id) ?? Promise.resolve()).catch(() => undefined).then(run);
    queues.set(id, next);
    void next.catch(() => undefined).then(() => { if (queues.get(id) === next) queues.delete(id); });
    return next;
  }
  return {
    ...editor,
    // 작업 상태도 작품 권한을 먼저 본다: 읽기는 미리보기 권한, 쓰기는 작가 권한.
    async layout(id) {
      await options.check(id, 'preview');
      return store.get(id);
    },
    // 화면의 작업 상태에는 그림 버전이 없을 수 있다: 보낸 대상의 버전만 바꾸고 나머지는 남긴다.
    saveLayout: async (id, layout) => { await options.check(id, 'edit'); return serial(id, async () => {
      const saved = (await store.get(id))?.images;
      const images = saved || layout.images ? { ...saved, ...layout.images } : undefined;
      await store.set(id, { ...layout, ...(images ? { images } : {}) });
    }); },
    recordImage: (id, target, path) => serial(id, async () => {
      const saved = await store.get(id) ?? { nodes: {}, canvas: {}, tabs: [] };
      const key = studioDrawTargetKey(target);
      const versions = [...(saved.images?.[key]?.versions ?? []).filter(item => item !== path), path].slice(-MAX_STUDIO_IMAGE_VERSIONS);
      await store.set(id, { ...saved, images: { ...saved.images, [key]: { versions, chosen: path } } });
    }),
    async exportFile(id, format, world) {
      await options.check(id, 'edit');
      return exporter.exportFile(id, format, world);
    },
    // World 게임 초안은 팩 안 파일이라 고칠 수 있는 작가만 읽고 쓴다. 같은 작품의 저장은 하나씩 한다.
    async worldDraft(id) {
      await options.check(id, 'edit');
      return exporter.worldDraft(id);
    },
    saveWorldDraft: async (id, world) => { await options.check(id, 'edit'); return serial(id, () => exporter.saveWorldDraft(id, world)); },
    async snapshots(id) {
      await options.check(id, 'edit');
      return (await options.snapshots.list(id)).map(({ id: snapshotId, at, section }) => ({ id: snapshotId, at, section }));
    },
    async restoreSnapshot(id, snapshotId, guard) {
      await options.check(id, 'edit');
      const snapshot = await options.snapshots.get(id, snapshotId);
      if (!snapshot) throw new Error(desktopMessages('reopenTheWork'));
      const pack = await options.readPack(id);
      if (!pack) throw new Error(desktopMessages('reopenTheWork'));
      const edit = snapshotRestoreEdit(pack, snapshot);
      guard?.(edit);
      // 되돌리기 직전 값도 남겨 되돌리기를 다시 되돌릴 수 있게 한다. 저장이 실패하면 그 기록을 지운다.
      const undo = await options.snapshots.record(id, edit);
      try {
        await editor.save(id, edit);
      } catch (error) {
        await options.snapshots.discard(id, undo).catch(() => undefined);
        throw error;
      }
    },
  };
}
