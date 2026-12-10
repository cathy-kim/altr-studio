import { desktopMessages } from './locale/messages/desktopMessages.ts';
export function draftPreviewUrl(publicOrigin?: string): string | null {
  if (!publicOrigin) return null;
  const url = new URL(publicOrigin);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(desktopMessages('checkThePublicHttpsPreviewUrl'));
  }
  return new URL('/plugin-preview', url).href;
}
