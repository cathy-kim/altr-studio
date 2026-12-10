import { setLocale } from '@opencharacter/core/locale';
import { assertNoHangul } from '@opencharacter/core/locale/testing';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { t } from '../../../../i18n/index.ts';
import { AppSlotContext, type AppSwitcherProps } from '../../../../layout/app-slot.tsx';
import { Coach } from './Coach.tsx';
import type { HomeExample } from './home-model.ts';
import { ONBOARDED_KEY, type OnboardingStorage } from './onboarding.ts';
import { StudioHome, type StudioHomeProps } from './StudioHome.tsx';
import { useOnboarding } from './useOnboarding.ts';
import type { WelcomeDemoData } from './WelcomeDemo.tsx';

beforeEach(() => { setLocale('en'); });
afterEach(() => { setLocale('ko'); vi.useRealTimers(); });

const sel = (c: HTMLElement, name: string) => c.querySelector<HTMLElement>('[data-studio="' + name + '"]');
const all = (c: HTMLElement, name: string) => [...c.querySelectorAll<HTMLElement>('[data-studio="' + name + '"]')];

function memory(seen = false): OnboardingStorage & { data: Map<string, string> } {
  const data = new Map<string, string>(seen ? [[ONBOARDED_KEY, '1']] : []);
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: k => { data.delete(k); } };
}

const EXAMPLES: HomeExample[] = [
  { id: 'ex-story', title: 'Rain Shop', kind: 'story', count: 4, recipe: 'A four episode story in a rainy shop.', image: 'story.jpg' },
  { id: 'ex-chat', title: 'Reporter', kind: 'chat', count: 6, recipe: 'A cheerful reporter with six faces.' },
  { id: 'ex-world', title: 'Market', kind: 'world', count: 12, recipe: 'Twelve places of a market town.' },
];
const DEMO: WelcomeDemoData = {
  title: 'Rain Shop', prompt: 'A rainy shop story.', cast: 'Keeper', episodes: 4, endings: 2,
  scenes: [{ title: 'Door' }, { title: 'Inside' }, { title: 'Hand over' }],
  request: 'Make the greeting warmer', edited: 'Come in from the rain.', choice: 'Any book for a rainy day?', lineBefore: 'Welcome.', lineAfter: 'Try this one.',
};

type Over = Partial<Omit<StudioHomeProps, 'onboarding'>>;
function Harness({ storage, over }: { storage: OnboardingStorage; over: Over }) {
  const onboarding = useOnboarding(storage);
  const [provider, setProvider] = useState('claude');
  return <StudioHome onboarding={onboarding} works={[{ id: 'w1', title: 'Old work', kind: 'story', status: 'draft' }]} examples={EXAMPLES} demo={DEMO}
    providers={[{ id: 'claude', name: 'Claude' }]} provider={provider} onProvider={setProvider}
    subscriptions={[{ id: 'claude', name: 'Claude', connected: true }, { id: 'chatgpt', name: 'ChatGPT', connected: false }]}
    onCreate={vi.fn()} onOpenWork={vi.fn()} {...over} />;
}
function setup(over: Over = {}, storage = memory()) {
  const view = render(<Harness storage={storage} over={over} />);
  return { ...view, storage };
}

test('a first visit opens the welcome on page one, then page two, and picking a kind fills the composer', async () => {
  const onCreate = vi.fn();
  const { container } = setup({ onCreate });
  expect(sel(container, 'welcome')).not.toBeNull();
  const on = () => all(container, 'welcome-step').find(d => d.hasAttribute('data-on'))?.dataset.step;
  expect(on()).toBe('1');
  expect(sel(container, 'welcome-demo')).not.toBeNull();
  await userEvent.click(sel(container, 'welcome-next')!);
  expect(on()).toBe('2');
  expect(sel(container, 'welcome-start')).toBeDisabled();
  await userEvent.click(container.querySelector<HTMLElement>('[data-studio="welcome-kind"][data-kind="chat"]')!);
  expect((sel(container, 'home-input') as HTMLTextAreaElement).value).toBe(EXAMPLES[1]!.recipe);
  await userEvent.click(sel(container, 'welcome-start')!);
  expect(sel(container, 'welcome')).toBeNull();
  expect(document.activeElement).toBe(sel(container, 'home-input'));
  await userEvent.click(sel(container, 'home-send')!);
  expect(onCreate).not.toHaveBeenCalled();
  await userEvent.click(sel(container, 'home-production-confirm')!);
  expect(onCreate).toHaveBeenCalledWith({ text: EXAMPLES[1]!.recipe, kind: 'chat', askFirst: false, provider: 'claude', references: [],
    production: expect.objectContaining({ format: 'character' }) });
  assertNoHangul(container.textContent ?? '', 'en');
});

test('starting without the guide marks onboarding seen, and replay clears it and shows the welcome again', async () => {
  const { container, storage } = setup();
  await userEvent.click(sel(container, 'welcome-skip')!);
  expect(sel(container, 'welcome')).toBeNull();
  expect(sel(container, 'home-tips')).toBeNull();
  expect(storage.data.get(ONBOARDED_KEY)).toBe('1');
  // 넓은 폭은 사이드바 아래 '도움말' › 처음 안내 다시 보기
  expect(sel(container, 'replay-onboarding')).toBeNull();
  await userEvent.click(sel(container, 'help')!);
  await userEvent.click(sel(container, 'replay-onboarding')!);
  expect(sel(container, 'replay-onboarding')).toBeNull();
  expect(storage.data.has(ONBOARDED_KEY)).toBe(false);
  expect(sel(container, 'welcome')).not.toBeNull();
  expect(sel(container, 'home-tips')).not.toBeNull();
});

test('a returning author sees no welcome and no tips', () => {
  const { container } = setup({}, memory(true));
  expect(sel(container, 'welcome')).toBeNull();
  expect(sel(container, 'home-tips')).toBeNull();
  expect(sel(container, 'home-input')).not.toBeNull();
});

test('following an example puts its recipe in the composer with a removable chip and sends its kind', async () => {
  const onCreate = vi.fn();
  const { container } = setup({ onCreate }, memory(true));
  expect(all(container, 'home-example')).toHaveLength(3);
  await userEvent.click(container.querySelector<HTMLElement>('[data-example="ex-story"] [data-studio="home-follow"]')!);
  expect((sel(container, 'home-input') as HTMLTextAreaElement).value).toBe(EXAMPLES[0]!.recipe);
  expect(sel(container, 'home-from')).toHaveTextContent('Rain Shop');
  expect(sel(container, 'home-kind')!.dataset.kind).toBe('story');
  await userEvent.click(sel(container, 'home-ask-first')!);
  await userEvent.type(sel(container, 'home-input')!, '{Enter}');
  // Ask before making: nothing is made until the questions (length, tone; the kind is the example's) are answered.
  expect(onCreate).not.toHaveBeenCalled();
  await userEvent.click(sel(container, 'home-ask-skip')!);
  await userEvent.click(sel(container, 'home-ask-skip')!);
  await userEvent.click(sel(container, 'home-production-confirm')!);
  expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ kind: 'story', exampleId: 'ex-story', askFirst: true }));
  await userEvent.click(sel(container, 'home-from')!);
  expect(sel(container, 'home-from')).toBeNull();
});

test('kind chips filter the grid', async () => {
  const { container } = setup({}, memory(true));
  await userEvent.click(container.querySelector<HTMLElement>('[data-studio="home-cat"][data-kind="chat"]')!);
  expect(all(container, 'home-example').map(e => e.dataset.example)).toEqual(['ex-chat']);
  expect(container.querySelector('[data-studio="home-cat"][data-kind="chat"]')).toHaveAttribute('data-on');
});

test('kind and model pickers: the model menu lists only connected subscriptions and one can be chosen', async () => {
  const onProvider = vi.fn();
  const { container } = setup({ onProvider, providers: [{ id: 'claude', name: 'Claude' }, { id: 'codex', name: 'ChatGPT' }] }, memory(true));
  await userEvent.click(sel(container, 'home-kind')!);
  await userEvent.click(container.querySelector<HTMLElement>('[data-studio="home-kind-pop"] [data-kind="vn"]')!);
  expect(sel(container, 'home-kind')!.dataset.kind).toBe('vn');
  await userEvent.click(sel(container, 'home-model')!);
  expect(all(container, 'home-model-row').map(r => r.dataset.provider)).toEqual(['claude', 'codex']);
  await userEvent.click(container.querySelector<HTMLElement>('[data-studio="home-model-row"][data-provider="codex"]')!);
  expect(onProvider).toHaveBeenCalledWith('codex');
  expect(sel(container, 'home-model-pop')).toBeNull();
});

test('send is off while empty or while a create runs, and a base work and references travel with the request', async () => {
  let finish = () => {};
  const onCreate = vi.fn(() => new Promise<void>(r => { finish = r; }));
  const onReference = vi.fn(async () => [{ id: 'r1', label: 'notes.md' }]);
  const { container } = setup({ onCreate, onReference }, memory(true));
  expect(sel(container, 'home-send')).toBeDisabled();
  await userEvent.click(sel(container, 'home-reference')!);
  expect(sel(container, 'home-ref')).toHaveTextContent('notes.md');
  await userEvent.click(sel(container, 'home-base-work')!);
  await userEvent.click(container.querySelector<HTMLElement>('[data-studio="home-base-pop"] [data-work="w1"]')!);
  expect(sel(container, 'home-base-work')).toHaveTextContent('Old work');
  await userEvent.type(sel(container, 'home-input')!, 'a quiet tea house');
  await userEvent.click(sel(container, 'home-send')!);
  await userEvent.click(sel(container, 'home-production-confirm')!);
  expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ text: 'a quiet tea house', baseWorkId: 'w1', references: [{ id: 'r1', label: 'notes.md' }] }));
  expect(sel(container, 'home-send')).toBeDisabled();
  await act(async () => { finish(); });
  expect(sel(container, 'home-send')).not.toBeDisabled();
});

test('sidebar shows recent works and the account cell slot, and routes its sections', async () => {
  const onOpenWork = vi.fn();
  const onNav = vi.fn();
  const { container } = setup({ onOpenWork, onNav, account: <p data-testid="account">account</p> }, memory(true));
  expect(screen.getByTestId('account').closest('.oc-sv5h-side__end')).not.toBeNull();
  // Credits and connections live in the account cell now: no separate sidebar rows with the old names.
  expect(sel(container, 'home-credits')).toBeNull();
  expect(sel(container, 'home-connections')).toBeNull();
  await userEvent.click(sel(container, 'home-work')!);
  expect(onOpenWork).toHaveBeenCalledWith('w1');
  await userEvent.click(container.querySelector<HTMLElement>('[data-nav="sales"]')!);
  expect(onNav).toHaveBeenCalledWith('sales');
});

test('welcome subscriptions call Connect and the demo steps through its three tabs', async () => {
  const onSubscription = vi.fn();
  const { container } = setup({ onSubscription });
  await userEvent.click(container.querySelector<HTMLElement>('[data-studio="welcome-provider"][data-provider="chatgpt"] button')!);
  expect(onSubscription).toHaveBeenCalledWith('chatgpt', true);
  const tabs = screen.getAllByRole('tab');
  expect(tabs).toHaveLength(3);
  await userEvent.click(tabs[1]!);
  await userEvent.click(container.querySelector<HTMLElement>('.oc-sv5h-demo__edit button')!);
  expect(sel(container, 'welcome-demo')).toHaveTextContent(DEMO.edited);
  await userEvent.click(tabs[2]!);
  await userEvent.click(screen.getByRole('button', { name: DEMO.choice }));
  expect(sel(container, 'welcome-demo')).toHaveTextContent(DEMO.lineAfter);
});

function TourHarness({ storage }: { storage: OnboardingStorage }) {
  const onboarding = useOnboarding(storage);
  return <div data-testid="body">
    <div data-tour="chat" /><div data-tour="node" /><div data-tour="ask" /><div data-tour="play" />
    <button type="button" onClick={() => onboarding.dispatch({ type: 'tour-start' })}>open work</button>
    {onboarding.tour === null ? null : <Coach step={onboarding.tour} onNext={() => onboarding.dispatch({ type: 'tour-next' })} onSkip={() => onboarding.dispatch({ type: 'tour-end' })} />}
  </div>;
}

test('the coach walks steps 1 to 4 over their data-tour targets, and the last step marks onboarding seen', async () => {
  const storage = memory();
  const { container } = render(<TourHarness storage={storage} />);
  fireEvent.click(screen.getByText('open work'));
  for (const [i, key] of ['chat', 'node', 'ask', 'play'].entries()) {
    const coach = sel(container, 'coach')!;
    expect(coach.dataset.step).toBe(String(i + 1));
    expect(coach.dataset.target).toBe(key);
    fireEvent.click(sel(container, 'coach-next')!);
  }
  expect(sel(container, 'coach')).toBeNull();
  expect(storage.data.get(ONBOARDED_KEY)).toBe('1');
});

test('skipping the coach ends the tour and marks onboarding seen', async () => {
  const storage = memory();
  const { container } = render(<TourHarness storage={storage} />);
  fireEvent.click(screen.getByText('open work'));
  fireEvent.click(sel(container, 'coach-skip')!);
  expect(sel(container, 'coach')).toBeNull();
  expect(storage.data.get(ONBOARDED_KEY)).toBe('1');
});

test('the coach rings its target once measured', async () => {
  vi.useFakeTimers();
  const { container } = render(<div><div data-tour="chat" /><Coach step={0} onNext={vi.fn()} onSkip={vi.fn()} /></div>);
  expect(container.querySelector('.oc-sv5h-coach__ring')).toBeNull();
  act(() => { vi.advanceTimersByTime(100); });
  expect(container.querySelector('.oc-sv5h-coach__ring')).not.toBeNull();
});

test('art styles from the example packs open as a menu, the picked style shows on the button and travels with the request', async () => {
  const onCreate = vi.fn();
  const { container } = setup({ onCreate, artStyles: ['watercolor', 'ink'] }, memory(true));
  await userEvent.click(sel(container, 'home-art-style')!);
  expect(all(container, 'home-art-style-row').map(r => r.textContent)).toEqual(['watercolor', 'ink']);
  await userEvent.click(all(container, 'home-art-style-row')[1]!);
  expect(sel(container, 'home-art-style')).toHaveTextContent('ink');
  await userEvent.type(sel(container, 'home-input')!, 'a quiet tea house');
  await userEvent.click(sel(container, 'home-send')!);
  await userEvent.click(sel(container, 'home-production-confirm')!);
  expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ artStyle: 'ink' }));
});

test('without art styles the art style button is off', () => {
  const { container } = setup({}, memory(true));
  expect(sel(container, 'home-art-style')).toBeDisabled();
});

test('ask before making holds the request, asks its questions one by one, and creates with the answers', async () => {
  const onCreate = vi.fn();
  const { container } = setup({ onCreate }, memory(true));
  await userEvent.type(sel(container, 'home-input')!, 'A lighthouse keeper');
  await userEvent.click(sel(container, 'home-ask-first')!);
  await userEvent.click(sel(container, 'home-send')!);
  expect(onCreate).not.toHaveBeenCalled();
  expect(sel(container, 'home-ask')?.dataset.question).toBe('kind');
  await userEvent.click(all(container, 'home-ask-opt')[1]!);
  expect(sel(container, 'home-ask')?.dataset.question).toBe('length');
  await userEvent.click(all(container, 'home-ask-opt')[1]!);
  expect(sel(container, 'home-ask')?.dataset.question).toBe('tone');
  expect(onCreate).not.toHaveBeenCalled();
  await userEvent.click(sel(container, 'home-ask-skip')!);
  expect(sel(container, 'home-ask')).toBeNull();
  // The answers lead to the production card; nothing is made until it is confirmed.
  expect(onCreate).not.toHaveBeenCalled();
  expect(sel(container, 'home-production')?.dataset.format).toBe('story');
  await userEvent.click(sel(container, 'home-production-confirm')!);
  expect(onCreate).toHaveBeenCalledWith({
    text: 'A lighthouse keeper', kind: 'story', askFirst: true, provider: 'claude', references: [],
    production: expect.objectContaining({ format: 'story' }),
    answers: [{ question: t('plugins-studio.v5AskLength'), answer: t('plugins-studio.v5AskLengthLong') }, { question: t('plugins-studio.v5AskTone'), answer: t('plugins-studio.v5AskToneCalm') }],
  });
});

test('ask before making skips the kind question for a picked kind, and cancel makes nothing', async () => {
  const onCreate = vi.fn();
  const { container } = setup({ onCreate }, memory(true));
  await userEvent.click(sel(container, 'home-kind')!);
  await userEvent.click(container.querySelector<HTMLElement>('[data-studio="home-kind-pop"] [data-kind="vn"]')!);
  await userEvent.type(sel(container, 'home-input')!, 'A photo studio');
  await userEvent.click(sel(container, 'home-ask-first')!);
  await userEvent.click(sel(container, 'home-send')!);
  expect(sel(container, 'home-ask')?.dataset.question).toBe('length');
  await userEvent.click(sel(container, 'home-ask-cancel')!);
  expect(sel(container, 'home-ask')).toBeNull();
  expect(onCreate).not.toHaveBeenCalled();
});

test('picking a world says it is made as a story with lore, and another kind hides the note', async () => {
  const { container } = setup({}, memory(true));
  expect(sel(container, 'home-world-note')).toBeNull();
  const pick = async (kind: string) => {
    await userEvent.click(sel(container, 'home-kind')!);
    await userEvent.click(container.querySelector<HTMLElement>('[data-studio="home-kind-pop"] [data-kind="' + kind + '"]')!);
  };
  await pick('world');
  expect(sel(container, 'home-world-note')?.textContent).toBe(t('plugins-studio.v5WorldNote'));
  await pick('story');
  expect(sel(container, 'home-world-note')).toBeNull();
});

test('kind tips without an example of that kind put the kind sample sentence in the composer', async () => {
  const { container } = setup({ examples: [EXAMPLES[0]!] });
  await userEvent.click(sel(container, 'welcome-next')!);
  await userEvent.click(container.querySelector<HTMLElement>('[data-studio="welcome-kind"][data-kind="vn"]')!);
  expect((sel(container, 'home-input') as HTMLTextAreaElement).value).toBe(t('plugins-studio.v5KindSeedVn'));
});

test('the welcome shows three example pictures on its second page only and lists Claude, ChatGPT with the rest behind More', async () => {
  const examples: HomeExample[] = EXAMPLES.map((e, i) => ({ ...e, image: 'pic-' + i + '.jpg' }));
  const { container } = setup({
    examples, provider: 'grok', providers: [{ id: 'grok', name: 'Grok' }],
    subscriptions: [{ id: 'openai-compatible', name: 'API', connected: false }, { id: 'grok', name: 'Grok', connected: true }, { id: 'chatgpt', name: 'ChatGPT', connected: false }, { id: 'claude', name: 'Claude', connected: false }],
  });
  const art = () => [...(sel(container, 'welcome-art')?.querySelectorAll('img') ?? [])].map(img => img.getAttribute('src'));
  // 목업대로 첫 쪽에는 그림 띠가 없다.
  expect(sel(container, 'welcome-art')).toBeNull();
  const rows = () => all(container, 'welcome-provider').map(r => r.dataset.provider);
  expect(rows()).toEqual(['claude', 'chatgpt', 'grok']);
  expect(all(container, 'welcome-provider').filter(r => r.hasAttribute('data-on')).map(r => r.dataset.provider)).toEqual(['grok']);
  await userEvent.click(sel(container, 'welcome-more')!);
  expect(rows()).toEqual(['claude', 'chatgpt', 'grok', 'openai-compatible']);
  await userEvent.click(sel(container, 'welcome-next')!);
  expect(art()).toEqual(['pic-0.jpg', 'pic-1.jpg', 'pic-2.jpg']);
});

test('the welcome title speaks of the connected subscription, and of connecting one when none is', () => {
  const title = (container: HTMLElement) => sel(container, 'welcome-title')?.textContent;
  const connected = setup({ subscriptions: [{ id: 'chatgpt', name: 'ChatGPT', connected: true }] });
  expect(title(connected.container)).toBe(t('plugins-studio.v5WelcomeTitleConnected') + t('plugins-studio.v5WelcomeTitleConnectedMore'));
  connected.unmount();
  const none = setup({ subscriptions: [{ id: 'chatgpt', name: 'ChatGPT', connected: false }] });
  expect(title(none.container)).toBe(t('plugins-studio.v5WelcomeTitleConnect') + t('plugins-studio.v5WelcomeTitleConnectMore'));
});

test('the sidebar names each work status and its switcher slot leaves for another app', async () => {
  const onApp = vi.fn();
  // 전환기는 본 앱이 끼운다(app-slot). 여기서는 받은 값을 보이고 첫 앱을 고르는 가짜 전환기를 끼운다.
  const Switcher = ({ current, apps, onPick }: AppSwitcherProps) =>
    <button type="button" data-current={current} data-world={String(apps.world)} onClick={() => onPick('library')}>switch</button>;
  const slot = { apps: { studio: true, world: true }, Switcher, open: vi.fn() };
  const view = render(<AppSlotContext.Provider value={slot}><Harness storage={memory(true)} over={{ onApp, apps: { studio: true, world: false },
    works: [{ id: 'w1', title: 'Draft one', kind: 'story', status: 'draft' }, { id: 'w2', title: 'Sold one', kind: 'chat', status: 'selling' }, { id: 'w3', title: 'Free one', kind: 'vn', status: 'published' }] }} /></AppSlotContext.Provider>);
  const { container } = view;
  const status = (id: string) => container.querySelector<HTMLElement>('[data-work="' + id + '"] small')?.dataset.status;
  expect([status('w1'), status('w2'), status('w3')]).toEqual(['draft', 'selling', 'published']);
  expect(container.querySelector('[data-work="w2"] small')?.textContent).toContain(t('plugins-studio.statusOnSale'));
  const switcher = sel(container, 'home-switcher')!.querySelector('button')!;
  // 사이드바는 Studio 를 지금 앱으로, 받은 앱 목록을 그대로 넘긴다.
  expect(switcher.dataset.current).toBe('studio');
  expect(switcher.dataset.world).toBe('false');
  await userEvent.click(switcher);
  expect(onApp).toHaveBeenCalledWith('library');
  view.unmount();
  // 전환기를 끼우지 않은 빌드(Studio 하나)는 버튼 없이 앱 이름만 둔다.
  const solo = setup({}, memory(true));
  expect(sel(solo.container, 'home-switcher')!.querySelector('button')).toBeNull();
  expect(sel(solo.container, 'home-switcher')).toHaveTextContent(t('screenShell.appStudio'));
});

test('the production card follows the sent sentence with format defaults and genre suggestions, and its edits travel with the request', async () => {
  const onCreate = vi.fn();
  const { container } = setup({ onCreate }, memory(true));
  await userEvent.type(sel(container, 'home-input')!, 'A tsundere rival visual novel');
  await userEvent.click(sel(container, 'home-send')!);
  expect(onCreate).not.toHaveBeenCalled();
  const card = sel(container, 'home-production')!;
  expect(card.dataset.format).toBe('vn');
  expect(sel(container, 'home-production-said')).toHaveTextContent('A tsundere rival visual novel');
  expect((sel(container, 'home-production-genre') as HTMLSelectElement).value).toBe('romance');
  const count = (key: string) => container.querySelector<HTMLInputElement>('[data-studio="home-production-count"][data-key="' + key + '"]')!;
  expect(count('choicesPerUnit').value).toBe('3');
  expect(count('endings').value).toBe('2');
  expect(count('bgm').value).toBe('2');
  expect((sel(container, 'home-production-voice') as HTMLInputElement).checked).toBe(true);
  expect(sel(container, 'home-production-suggest')).toHaveTextContent('enemies to lovers');
  assertNoHangul(card.textContent ?? '', 'en');
  await userEvent.clear(count('units'));
  await userEvent.type(count('units'), '5');
  await userEvent.click(container.querySelector<HTMLElement>('[data-studio="home-production-source"][data-value="upload"]')!);
  await userEvent.selectOptions(sel(container, 'home-production-genre')!, 'fantasy');
  expect(sel(container, 'home-production-reason')).toHaveTextContent('status window');
  await userEvent.click(sel(container, 'home-production-confirm')!);
  expect(sel(container, 'home-production')).toBeNull();
  expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ kind: 'vn',
    production: expect.objectContaining({ format: 'vn', genre: 'fantasy', imageSource: 'upload', counts: expect.objectContaining({ units: 5 }) }) }));
});

test('changing the format on the card resets the counts to that format and sets the kind; cancel makes nothing', async () => {
  const onCreate = vi.fn();
  const { container } = setup({ onCreate }, memory(true));
  await userEvent.type(sel(container, 'home-input')!, 'A lighthouse keeper');
  await userEvent.click(sel(container, 'home-send')!);
  expect(sel(container, 'home-production')?.dataset.format).toBe('character');
  await userEvent.click(container.querySelector<HTMLElement>('[data-studio="home-production-format"][data-value="story"]')!);
  expect(sel(container, 'home-production')?.dataset.format).toBe('story');
  expect(container.querySelector('[data-studio="home-production-count"][data-key="places"]')).not.toBeNull();
  await userEvent.click(sel(container, 'home-production-cancel')!);
  expect(sel(container, 'home-production')).toBeNull();
  expect(onCreate).not.toHaveBeenCalled();
  await userEvent.click(sel(container, 'home-send')!);
  await userEvent.click(container.querySelector<HTMLElement>('[data-studio="home-production-format"][data-value="story"]')!);
  await userEvent.click(sel(container, 'home-production-confirm')!);
  expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ kind: 'story', production: expect.objectContaining({ format: 'story' }) }));
});

test('on the wide desktop, make goes to the work screen at once; the questions and the production card wait there', async () => {
  const onCreate = vi.fn();
  const { container } = setup({ onCreate, instant: true }, memory(true));
  await userEvent.click(container.querySelector<HTMLElement>('[data-example="ex-story"] [data-studio="home-follow"]')!);
  await userEvent.click(sel(container, 'home-ask-first')!);
  await userEvent.type(sel(container, 'home-input')!, '{Enter}');
  expect(onCreate).toHaveBeenCalledTimes(1);
  expect(onCreate.mock.calls[0]![0]).toMatchObject({ text: EXAMPLES[0]!.recipe, kind: 'story', askFirst: true });
  expect(onCreate.mock.calls[0]![0].production).toBeUndefined();
  expect(sel(container, 'home-ask')).toBeNull();
  expect(sel(container, 'home-production')).toBeNull();
});
