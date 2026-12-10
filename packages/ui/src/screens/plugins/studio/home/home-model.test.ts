import { setLocale } from '@opencharacter/core/locale';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { t } from '../../../../i18n/index.ts';
import { EMPTY_DRAFT, askQuestions, createRequest, welcomeRows, withAnswers, draftKind, exampleMeta, filterExamples, kindSeed, walletCredits, workMeta, type HomeExample } from './home-model.ts';

beforeEach(() => { setLocale('en'); });
afterEach(() => { setLocale('ko'); });

const story: HomeExample = { id: 'a', title: 'Rain Shop', kind: 'story', count: 4, recipe: 'A four episode story in a rainy shop.' };
const chat: HomeExample = { id: 'b', title: 'Reporter', kind: 'chat', count: 6, recipe: 'A cheerful reporter with six faces.' };
const world: HomeExample = { id: 'c', title: 'Market', kind: 'world', count: 12, recipe: 'Twelve places of a market town.' };

test('example meta names the kind and the count unit that kind uses', () => {
  expect(exampleMeta(story)).toMatch(/4/);
  expect(exampleMeta(chat)).toMatch(/6/);
  expect(exampleMeta(world)).toMatch(/12/);
  expect(exampleMeta({ ...story, count: undefined })).not.toMatch(/\d/);
});

test('filters examples by kind and seeds a kind from its first example', () => {
  expect(filterExamples([story, chat, world], 'all')).toHaveLength(3);
  expect(filterExamples([story, chat, world], 'chat')).toEqual([chat]);
  expect(kindSeed([story, chat], 'chat')).toBe(chat.recipe);
  // A kind without an example pack still seeds its own sample sentence (mockup KINDS), never an empty composer.
  expect(kindSeed([story], 'vn')).toBe(t('plugins-studio.v5KindSeedVn'));
  expect(kindSeed([], 'world')).toBe(t('plugins-studio.v5KindSeedWorld'));
  expect(kindSeed([story], 'world')).not.toBe(kindSeed([story], 'vn'));
});

test('a followed example decides the kind, otherwise the picked kind', () => {
  expect(draftKind(EMPTY_DRAFT)).toBe('auto');
  expect(draftKind({ ...EMPTY_DRAFT, kind: 'vn' })).toBe('vn');
  expect(draftKind({ ...EMPTY_DRAFT, kind: 'vn', from: chat })).toBe('chat');
});

test('create request trims the text, needs text, and carries the example and base work', () => {
  expect(createRequest({ ...EMPTY_DRAFT, text: '   ' }, 'claude')).toBeNull();
  expect(createRequest({ ...EMPTY_DRAFT, text: ' hello ', kind: 'story' }, 'claude')).toEqual({ text: 'hello', kind: 'story', askFirst: false, provider: 'claude', references: [] });
  const followed = createRequest({ ...EMPTY_DRAFT, text: chat.recipe, from: chat, askFirst: true, baseWorkId: 'w1' }, 'codex');
  expect(followed).toMatchObject({ kind: 'chat', exampleId: 'b', baseWorkId: 'w1', askFirst: true, provider: 'codex' });
});

test('work meta reads the status label', () => {
  expect(workMeta({ id: 'w', title: 'T', kind: 'story', status: 'draft' })).toMatch(/Story/i);
});

test('sidebar credits read the wallet balance, and an unreachable wallet server reads as offline (null)', () => {
  expect(walletCredits({ balance: 1500 })).toBe(1500);
  expect(walletCredits({ balance: 0 })).toBe(0);
  expect(walletCredits({ balance: 0, remoteUnavailable: true })).toBeNull();
});

test('ask before making asks the kind only while it is automatic, and the answers set the kind and travel as notes', () => {
  const auto = createRequest({ ...EMPTY_DRAFT, text: 'A keeper', askFirst: true }, 'claude')!;
  const questions = askQuestions(auto);
  expect(questions.map(q => q.key)).toEqual(['kind', 'length', 'tone']);
  expect(askQuestions({ ...auto, kind: 'chat' }).map(q => q.key)).toEqual(['length', 'tone']);
  const answered = withAnswers(auto, questions, [0, 1, 0]);
  expect(answered.kind).toBe('chat');
  expect(answered.answers).toEqual([
    { question: t('plugins-studio.v5AskLength'), answer: t('plugins-studio.v5AskLengthLong') },
    { question: t('plugins-studio.v5AskTone'), answer: t('plugins-studio.v5AskToneCalm') },
  ]);
  // A skipped (missing) pick takes the recommended first option.
  expect(withAnswers(auto, questions, []).kind).toBe('chat');
});

test('welcome rows follow the mockup order and keep the picked subscription in view', () => {
  const subs = [{ id: 'grok' }, { id: 'chatgpt' }, { id: 'openai-compatible' }, { id: 'claude' }];
  expect(welcomeRows(subs, 'claude')).toEqual({ main: [{ id: 'claude' }, { id: 'chatgpt' }], more: [{ id: 'grok' }, { id: 'openai-compatible' }] });
  expect(welcomeRows(subs, 'grok').main.map(s => s.id)).toEqual(['claude', 'chatgpt', 'grok']);
});
