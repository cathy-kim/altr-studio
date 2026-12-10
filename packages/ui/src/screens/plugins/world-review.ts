import { t } from '../../i18n/index.ts';
import type { Pack, Story } from '@opencharacter/core/studio';

export function reviewWorld(pack: Pack, story: Story) {
  const empty: string[] = [], conflicts: string[] = [];
  let checks = 0;
  function check(value: unknown, label: string) {
    checks++;
    if (!value) empty.push(label);
  }
  const scenes = story.scenes ?? [], places = story.places ?? [];
  const sceneIds = new Set(scenes.map(s=>s.id)), people = new Set(pack.characters.map(c=>c.id));
  check(pack.lore.length, t('plugins-editor.overviewRulesAndLore'));
  check(places.length, t('plugins-editor.place'));
  check(story.factions?.length, t('plugins-editor.factionworldreview'));
  check(story.timeline?.length, t('plugins-editor.timelineAndEvents'));
  check(scenes.length, t('plugins-editor.sceneWorldGraph'));
  for (const e of story.episodes) {
    check(e.sceneId, e.title+t('plugins-editor.openingSceneworldreview'));
    if (e.sceneId && !sceneIds.has(e.sceneId)) conflicts.push(e.title+t('plugins-editor.linkedSceneMissing'));
  }
  for (const s of scenes) {
    for (const [value, label] of [[s.background,t('plugins-editor.backgroundImageWorldWorkspace')],[s.mood,t('plugins-editor.mood')],[s.weather,t('plugins-editor.timeAndWeather')]]) check(value,s.title+' · '+label);
    if (s.placeId && !places.some(p=>p.id===s.placeId)) conflicts.push(s.title+t('plugins-editor.linkedPlaceMissing'));
    for (const id of s.cast) if (!people.has(id)) conflicts.push(s.title+t('plugins-editor.missingCastMember')+id);
    for (const id of s.next ?? []) if (!sceneIds.has(id)) conflicts.push(s.title+t('plugins-editor.missingNextScene')+id);
  }
  for (const v of story.variables) if (v.min>v.max || v.initial<v.min || v.initial>v.max) conflicts.push(v.label+t('plugins-editor.initialValueIsOutsideTheStateRange'));
  return { empty, conflicts, percent: Math.round(100*(checks-empty.length)/(checks+conflicts.length)) };
}
