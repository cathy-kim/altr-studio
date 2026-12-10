import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { checkFs, hasDeclaredFsAccess, imageInfo, PackManifestSchema, type PluginPermissions, type ProviderId } from '@opencharacter/core/studio';
import type { Prepared } from './plugin-runs.ts';

interface ImageWrite {
  directory: string;
  authorize(): Promise<PluginPermissions>;
  confirm(relativePath: string): Promise<boolean>;
  signal: AbortSignal;
}

export function withGallerySave(prepared: Prepared, home: string, projectId: string, connection: ProviderId,
  codex: boolean, authorize: ImageWrite['authorize'], confirm: ImageWrite['confirm']): Prepared {
  PackManifestSchema.shape.id.parse(projectId);
  if (!hasDeclaredFsAccess(prepared.plugin.granted, 'write', 'pack/assets')) {
    throw new Error(desktopMessages('checkPackImageWritePermissionAndReinstallThisPlugin'));
  }
  const generate = prepared.execute;
  if (!generate) throw new Error(desktopMessages('couldNotPrepareImageGeneration'));
  const tool = 'studio.save_image';
  let generated: string | undefined;
  prepared.handlers.set(tool, {
    confirmsEffectItself: true, // 저장 직전 confirm 으로 실제 파일 경로를 따로 확인받는다
    spec: { pluginId: prepared.plugin.id, name: tool, description: projectId + desktopMessages('saveImageToThePackSAssetsFolder'),
      inputSchema: { type: 'object', additionalProperties: false }, effect: 'write', cost: 'subscription' },
    resources: () => [{ kind: 'fs', scope: 'write', path: 'pack/assets' }],
    estimateMilliwon: () => 0,
    async run(_args, signal, targets) {
      const target = targets?.[0];
      if (!generated || target?.kind !== 'fs') throw new Error(desktopMessages('anApprovedPackImagePathIsRequired'));
      return { content: await saveStudioImage(home, projectId, generated, codex, { directory: target.path, signal, authorize, confirm }) };
    },
  });
  return { ...prepared, imageProjectId: projectId, proposals: [...prepared.proposals, { tool, input: {} }],
    async execute(gateway, plan, signal) {
      const result = await generate(gateway, plan, signal);
      if (result.isError || result.status !== 'ok') return result;
      generated = result.content;
      try {
        const ctx = gateway.assignStep({ runId: plan.runId, plugin: prepared.plugin, plan, connection }, tool);
        return await gateway.call(ctx, { id: ctx.idempotencyKey, name: tool, input: {} }, signal);
      } finally { generated = undefined; }
    },
  };
}

export async function saveStudioImage(home:string, id:string, content:string, codex:boolean, access: ImageWrite) {
  PackManifestSchema.shape.id.parse(id);
  const root = join(await realpath(home), 'packs', id);
  const dir = join(root, 'assets');
  async function checkedPath(relative: string, expected: string) {
    const permissions = await access.authorize();
    access.signal.throwIfAborted();
    if (realpathSync(root) !== root || access.directory !== dir) throw new Error(desktopMessages('approvedPackPathMismatch'));
    const verdict = checkFs(permissions, 'write', 'pack/' + relative, { roots: { pack: root }, realpath: realpathSync,
      lstat: path => !!lstatSync(path, { throwIfNoEntry: false }) });
    if (!verdict.ok || verdict.path !== expected) throw new Error(desktopMessages('checkPackImageWritePermission'));
  }
  await checkedPath('assets', dir);
  let bytes: Buffer;
  if (codex) {
    if ((await stat(content)).size > 16*1024*1024) throw new Error(desktopMessages('generatedImageIsTooLarge'));
    bytes = await readFile(content);
  } else {
    let data: string | undefined;
    for (const line of content.split('\n')) {
      if (!line.startsWith('{')) continue;
      let block: unknown;
      try { block = JSON.parse(line); } catch { continue; }
      if (block && typeof block === 'object' && 'type' in block && block.type === 'image' &&
          'data' in block && typeof block.data === 'string') {
        data = block.data;
        break;
      }
    }
    if (!data || data.length > 22_400_000) throw new Error(desktopMessages('checkTheMcpImageResult'));
    bytes = Buffer.from(data, 'base64');
    if (bytes.length > 16 * 1024 * 1024) throw new Error(desktopMessages('generatedImageIsTooLarge'));
  }
  const {format,width,height} = imageInfo(bytes);
  if (!width || !height || !['png','jpg','jpeg','webp'].includes(format)) throw new Error(desktopMessages('checkTheGeneratedImageFormat'));
  const name = 'generated-' + randomUUID() + '.' + format;
  const relative = 'assets/' + name;
  if (!await access.confirm(relative)) throw new Error(desktopMessages('packImageSaveCanceled'));
  await checkedPath('assets', dir);
  await mkdir(dir, { recursive:true });
  await checkedPath(relative, join(dir, name));
  await writeFile(join(dir,name),bytes,{flag:'wx',mode:0o600});
  return relative;
}
