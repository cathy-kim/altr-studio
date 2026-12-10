import { desktopMessages } from './locale/messages/desktopMessages.ts';
import type { PluginApi, PluginPrice } from '@opencharacter/core/studio';

interface StudioListing { pluginId: string; price: PluginPrice; owned: boolean }
type ListedPack = (packId: string) => Promise<StudioListing | null>;

export function studioAccessCheck(api: PluginApi, knownListing: ListedPack) {
  return async function check(packId: string, operation: 'preview' | 'edit') {
    const listing = await knownListing(packId);
    if (!listing || (operation === 'preview' && (listing.owned || listing.price.mode === 'free'))) return;
    const summary = await api.authorSummary?.(new Date().toISOString().slice(0, 7));
    if (summary?.works.some(work => work.id === listing.pluginId)) return;
    throw new Error(operation === 'edit' ? desktopMessages('onlyTheAuthorCanEditOrUploadThisWork') : desktopMessages('purchaseTheWorkToUseChatPreview'));
  };
}

/** 작가 확인에 실패한 작품을 열 때 보이는 안내. 확인 실패 사유(서버 미연결·권한 확인 불가·작가 아님)를 묻지 않고 하나로 알린다. */
export const STUDIO_READ_ONLY = desktopMessages('studioReadOnly', {}, 'ko');

export function protectStudioPacks(api: PluginApi, knownListing: ListedPack): PluginApi {
  const check = studioAccessCheck(api, knownListing);
  const { audio, preview, author } = api;
  let pending: { id: string; cancelled: boolean } | undefined;
  return {
    ...api,
    ...(api.startStoryPreview && { async startStoryPreview(id, target, provider) {
      await check(id,'edit');
      return api.startStoryPreview!(id,target,provider);
    } }),
    async plan(input) {
      if (input.projectId) await check(input.projectId,'edit');
      return api.plan(input);
    },
    ...(api.editor && { editor: { ...api.editor,
      async access(id) {
        try { await check(id, 'edit'); return { editable: true }; }
        catch { return { editable: false, reason: desktopMessages('studioReadOnly') }; }
      },
      ...(api.editor.revise && {async revise(id,characterId,provider,messages) {await check(id,'edit'); return api.editor!.revise!(id,characterId,provider,messages);}}),
      ...(api.editor.fill && { async fill(id: string, input: Parameters<NonNullable<NonNullable<PluginApi['editor']>['fill']>>[1]) { await check(id, 'edit'); return api.editor!.fill!(id, input); } }),
      async save(id, edit) { await check(id, 'edit'); return api.editor!.save(id, edit); },
      async assets(id) { await check(id, 'edit'); return api.editor!.assets(id); },
      ...(api.editor.importImage && { async importImage(id: string, dataUrl: string) { await check(id, 'edit'); return api.editor!.importImage!(id, dataUrl); } }),
      async bundle(id) { await check(id, 'edit'); return api.editor!.bundle(id); },
    } }),
    ...(preview && { preview: {
      async run(input) {
        if (pending) throw new Error(desktopMessages('aPreviewCheckIsAlreadyRunning'));
        pending = { id: input.runId, cancelled: false };
        try {
          await check(input.packId, 'preview');
          if (pending.cancelled) throw new Error(desktopMessages('checkCanceled'));
          return await preview.run(input);
        } finally { pending = undefined; }
      },
      async cancel(id) {
        if (pending?.id === id) pending.cancelled = true;
        await preview.cancel(id);
      },
    } }),
    ...(audio && { audio: { ...audio,
      ...(audio.readBytes && { async readBytes(id: string, track: string) { await check(id, 'preview'); return audio.readBytes!(id, track); } }),
      async update(id, track, placement) { await check(id, 'edit'); return audio.update(id, track, placement); },
      async upload(id, kind) { await check(id, 'edit'); return audio.upload(id, kind); },
      ...(audio.saveGenerated && { async saveGenerated(id:string,title:string,data:string,placement:import('@opencharacter/core/studio').AudioPlacement) {
        await check(id,'edit'); return audio.saveGenerated!(id,title,data,placement);
      } }),
    } }),
    author: { ...author, async register(input) {
      if (input.localPackId !== undefined) await check(input.localPackId, 'edit');
      return author.register(input);
    } },
  };
}
