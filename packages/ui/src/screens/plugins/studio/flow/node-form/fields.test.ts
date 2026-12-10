import { expect, test } from 'vitest';
import { askPlaceholderKey, fieldLabelKey, fieldsFor, shownFields } from './fields.ts';

test('an episode and an ending carry every field in form order', () => {
  expect(fieldsFor('episode')).toEqual(['prompt', 'summary', 'script', 'cond', 'choice']);
  expect(fieldsFor('ending')).toEqual(['prompt', 'summary', 'script', 'cond', 'choice']);
});

test('only the fields the kind carries and the owner gave a value for are shown; an empty string still shows', () => {
  expect(shownFields('episode', { summary: '', cond: 'c' })).toEqual(['summary', 'cond']);
  expect(shownFields('greeting', { summary: 's', script: 'hi' })).toEqual(['script']);
  expect(shownFields('variable', { prompt: 'p' })).toEqual([]);
});

test('the script field reads as voice on a person, opening line on a greeting and stage voice on a stage', () => {
  expect(fieldLabelKey('cast', 'script')).toBe('plugins-studio.v5FieldSpeech');
  expect(fieldLabelKey('greeting', 'script')).toBe('plugins-studio.v5FieldGreeting');
  expect(fieldLabelKey('stage', 'script')).toBe('plugins-studio.v5FieldStageSpeech');
  expect(fieldLabelKey('episode', 'script')).toBe('plugins-studio.v5FieldScript');
  expect(fieldLabelKey('ending', 'cond')).toBe('plugins-studio.v5FieldAdvance');
  expect(fieldLabelKey('episode', 'choice')).toBe('plugins-studio.v5FieldChoice');
});

test('only an episode asks about this episode', () => {
  expect(askPlaceholderKey('episode')).toBe('plugins-studio.v5AskEpisode');
  expect(askPlaceholderKey('ending')).toBe('plugins-studio.v5AskItem');
  expect(askPlaceholderKey('stage')).toBe('plugins-studio.v5AskItem');
});
