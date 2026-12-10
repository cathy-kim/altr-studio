import { z } from 'zod';

export const AudioKindSchema = z.enum(['bgm', 'ambience']);
export const AudioPlacementSchema = z.object({ sceneId: z.string().min(1).nullable(), loop: z.boolean() });
export const AudioIndexSchema = z.array(AudioPlacementSchema.extend({
  id: z.string().regex(/^[a-z0-9-]{1,64}$/),
  file: z.string().regex(/^[a-zA-Z0-9_-]+\.(?:mp3|wav|ogg|m4a)$/),
  title: z.string().min(1).max(256),
  kind: AudioKindSchema,
})).max(512);
export type AudioPlacement = z.infer<typeof AudioPlacementSchema>;
export type AudioKind = z.infer<typeof AudioKindSchema>;
export type AudioEntry = z.infer<typeof AudioIndexSchema>[number];
export type PackAudioTrack = Omit<AudioEntry, 'file'> & { url: string };
export interface PackAudioApi {
  list(packId: string): Promise<PackAudioTrack[]>;
  readBytes?(packId: string, trackId: string): Promise<ArrayBuffer>;
  upload(packId: string, kind: AudioKind): Promise<PackAudioTrack[]>;
  saveGenerated?(packId: string, title: string, audio: string, placement: AudioPlacement): Promise<PackAudioTrack[]>;
  update(packId: string, id: string, placement: AudioPlacement): Promise<PackAudioTrack[]>;
}
