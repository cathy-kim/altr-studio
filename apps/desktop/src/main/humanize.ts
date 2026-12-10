import { desktopMessages } from './locale/messages/desktopMessages.ts';
import { lstatSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getLocale, t, type Pack } from '@opencharacter/core/studio';

export function packPassages(pack: Pack) {
  return [
    ...pack.characters.flatMap(c => [c.greeting, ...(c.alternateGreetings ?? []).map(g => g.text), c.persona, c.speech]),
    ...(pack.story?.scenes ?? []).map(scene => scene.header),
    ...pack.lore.map(lore => lore.content),
  ].filter(Boolean).join('\n').slice(0, 32_000);
}

export function publicationNotes(text: string, locale = getLocale()) {
  const patterns = [
    ...(/\p{Script=Hangul}/u.test(text) ? ['에 대해', '것이다', '것처럼 보였다', '마치'] : []),
    ...(/[a-z]/iu.test(text) ? ['delve', 'tapestry', 'testament'] : []),
    ...(/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? ['と言えるでしょう', 'ではないでしょうか'] : []),
  ];
  const findings = patterns.flatMap(phrase => {
    const count = text.toLowerCase().split(phrase).length - 1;
    return count ? [t('builtin.check.item', { phrase, count }, locale)] : [];
  });
  return findings.length ? t('builtin.check.found', { findings: findings.join(locale === 'ja' ? '、' : ', ') }, locale)
    : t('builtin.check.clear', {}, locale);
}

export function saveWritingProposal(root: string, runId: string, packId: string | undefined, text: string) {
  let dir = root;
  for (const segment of ['data', 'humanize', 'proposals']) {
    dir = join(dir, segment);
    mkdirSync(dir, { mode: 0o700, recursive: true });
    if (!lstatSync(dir).isDirectory()) throw new Error(desktopMessages('checkTheSuggestionsFolder'));
  }
  const path = join(dir, runId + '.json');
  writeFileSync(path, JSON.stringify({ packId, text }), { flag: 'wx', mode: 0o600 });
  return path;
}
