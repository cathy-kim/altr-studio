import type { Locale } from '../locale/settings.ts';
import type { PluginManifest } from '@brnd-corp/altr-plugin-api';

export function localizedSkillPath(path: string, locale: Locale) {
  return path.replace(/\.md$/iu, '') + '.' + locale + '.md';
}

export function pluginEdition(manifest: PluginManifest, locale: Locale) {
  const original = manifest.language ?? 'ko';
  const primary = locale === original;
  const copy = primary ? { name: manifest.name, description: manifest.listing?.description,
    demo: manifest.demo, releaseNote: manifest.releaseNote } : manifest.locales?.[locale];
  if (!copy) return undefined;
  const skills = primary ? manifest.contains.skills : manifest.contains.skills.map(path => localizedSkillPath(path, locale));
  if (!(primary && original === 'ko') && (!copy.name.trim() || !copy.description?.trim() || !skills.length ||
      !skills.every(path => manifest.files && Object.hasOwn(manifest.files, path)))) return undefined;
  return { name: copy.name, description: copy.description, demo: copy.demo, releaseNote: copy.releaseNote, skills };
}
