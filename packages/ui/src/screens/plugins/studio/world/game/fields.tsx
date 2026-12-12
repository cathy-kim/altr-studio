/**
 * 세계 게임 편집기의 칸 부품. 칸마다 검사기 오류와 같은 모양의 경로(path)를 받아 그 경로로 값을 읽고 쓰고,
 * 그 경로에 붙은 오류를 칸 바로 아래에 보인다. 요소 id 는 fieldId(path) 라 오류 목록에서 눌러 옮겨 올 수 있다.
 * 기본 select·checkbox·details 대신 Studio 부품(StudioSelect·StudioToggle)을 쓴다.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { WorldError } from '@brnd-corp/altr-world-format';
import { t, useI18n } from '../../../../../i18n/index.ts';
import { StudioSelect } from '../../../StudioSelect.tsx';
import { StudioToggle } from '../../../StudioToggle.tsx';
import { OPTION_GROUPS, editWorld, errorKey, fieldId, getAt, optionKey, parseAs, setAt, type WorldDraft, type WorldGameState } from './game-model.ts';
import './game.css';

/** studio-world 영역 문구. */
export const m = (key: string, params?: Parameters<typeof t>[1]): string => t(`studio-world.${key}`, params);

interface Scope {
  readonly doc: WorldDraft;
  readonly errors: readonly WorldError[];
  readonly edit: (recipe: (draft: WorldDraft) => void) => void;
}

const ScopeContext = createContext<Scope | null>(null);

export interface WorldEditorProps {
  readonly state: WorldGameState;
  /** 고친 뒤의 새 상태(다시 검사한 결과 포함). */
  readonly onChange: (next: WorldGameState) => void;
}

/** 아래 칸들이 이 상태를 읽고 고치게 한다. */
export function WorldGameScope({ state, onChange, children }: WorldEditorProps & { readonly children: ReactNode }) {
  const scope: Scope = { doc: state.doc, errors: state.errors, edit: recipe => onChange(editWorld(state, recipe)) };
  return <ScopeContext.Provider value={scope}>{children}</ScopeContext.Provider>;
}

function useScope(): Scope {
  const scope = useContext(ScopeContext);
  if (!scope) throw new Error('WorldGameScope is missing');
  return scope;
}

/** 오류 문구. 한국어는 검사기 문장(세부 값 포함)을, 다른 언어는 코드별 번역 문구를 쓴다. */
export function errorText(error: WorldError, locale: string): string {
  if (locale === 'ko' && error.message) return error.message;
  if (error.code === 'too_long') {
    const m = /최대 (\d+)자/.exec(error.message ?? '');
    // 상한 값을 못 읽으면 인자가 필요한 문구 대신 값 없는 문구를 쓴다(빠진 인자는 t() 가 던진다).
    return m ? t(errorKey(error.code), { max: Number(m[1]) }) : t('studio-world.tooLongPlain');
  }
  return t(errorKey(error.code));
}

/** 아래 칸들이 쓰는 편집 함수(칸 부품 밖에서 버튼으로 고칠 때). */
export function useEditWorld(): Scope['edit'] {
  return useScope().edit;
}

/** 칸 경로의 지금 값(종류에 따라 다른 칸을 보일 때). */
export function useWorldValue(path: string): unknown {
  return getAt(useScope().doc, path);
}

/** 그 칸의 오류. withItems 면 목록 항목('ask[1]')에 붙은 오류도 함께(항목마다 따로 칸이 없는 글 목록). */
function useFieldErrors(path: string, withItems = false): WorldError[] {
  return useScope().errors.filter(error => error.path === path || (withItems && error.path.startsWith(`${path}[`)));
}

/** 경로 아래 어디든(그 칸·하위 칸·목록 항목) 붙은 오류. 따로 칸을 그리지 않는 묶음(그래프 위치·엔진 키)에 쓴다. */
function useErrorsUnder(path: string): WorldError[] {
  return useScope().errors.filter(error => error.path === path || error.path.startsWith(`${path}.`) || error.path.startsWith(`${path}[`));
}

/** 경로 아래 오류를 한 곳에 보이는 줄. */
export function BranchErrors({ path }: { readonly path: string }) {
  return <FieldErrors path={path} errors={useErrorsUnder(path)} />;
}

/** 칸에 값이 들어 있는지. 종류에 맞지 않아 숨길 칸이라도 값이 있으면 보여서 고치거나 비울 수 있게 한다. */
export function useHasValue(path: string): boolean {
  return getAt(useScope().doc, path) !== undefined;
}

/** 상태 id 를 가리키는 칸(조건·효과)의 그 상태 값 종류. 못 찾으면 undefined. */
export function useStateKind(idPath: string): string | undefined {
  const { doc } = useScope();
  const id = getAt(doc, idPath);
  const found = Array.isArray(doc.states) ? doc.states.find(state => state?.id === id) : undefined;
  return typeof found?.kind === 'string' ? found.kind : undefined;
}

function FieldErrors({ path, errors }: { readonly path: string; readonly errors: readonly WorldError[] }) {
  const { locale } = useI18n();
  if (errors.length === 0) return null;
  return <small id={`${fieldId(path)}-error`} className="wg-field__error">{errors.map(error => errorText(error, locale)).join(' ')}</small>;
}

interface FieldProps {
  readonly path: string;
  readonly label: string;
  /** 비우면 키를 지우는 선택 칸. 필수 칸은 빈 값을 그대로 둬 검사기가 required 로 알린다. */
  readonly optional?: boolean;
}

/** 칸 이름·입력·오류를 한 줄로 묶는 틀. */
function Row({ path, label, errors, children, inputId }: { readonly path: string; readonly label: string; readonly errors: readonly WorldError[]; readonly children: ReactNode; readonly inputId?: string }) {
  return <div className="wg-field" data-invalid={errors.length > 0 || undefined}>
    {inputId ? <label htmlFor={inputId}>{label}</label> : <span className="wg-field__label">{label}</span>}
    {children}
    <FieldErrors path={path} errors={errors} />
  </div>;
}

const invalidProps = (path: string, errors: readonly WorldError[]) => errors.length > 0
  ? { 'aria-invalid': true as const, 'aria-describedby': `${fieldId(path)}-error` }
  : {};

/** 글 칸. multiline 이면 여러 줄. */
export function TextField({ path, label, optional = false, multiline = false }: FieldProps & { readonly multiline?: boolean }) {
  const { doc, edit } = useScope();
  const errors = useFieldErrors(path);
  const raw = getAt(doc, path);
  const value = typeof raw === 'string' ? raw : raw === undefined ? '' : String(raw);
  const id = fieldId(path);
  const change = (next: string) => edit(draft => setAt(draft, path, next, { optional }));
  return <Row path={path} label={label} errors={errors} inputId={id}>
    {multiline
      ? <textarea id={id} className="wg-input wg-input--multi" rows={3} value={value} onChange={event => change(event.target.value)} {...invalidProps(path, errors)} />
      : <input id={id} className="wg-input" value={value} onChange={event => change(event.target.value)} {...invalidProps(path, errors)} />}
  </Row>;
}

/** 정수·수 칸. 비우면 선택 칸이면 지우고, 필수 칸이면 빈 값(undefined)을 남겨 검사기가 알린다. */
export function NumberField({ path, label, optional = true }: FieldProps) {
  const { doc, edit } = useScope();
  const errors = useFieldErrors(path);
  const raw = getAt(doc, path);
  const id = fieldId(path);
  return <Row path={path} label={label} errors={errors} inputId={id}>
    <input id={id} className="wg-input wg-input--num" type="number" value={typeof raw === 'number' ? raw : ''}
      onChange={event => { const text = event.target.value; edit(draft => setAt(draft, path, text === '' ? undefined : Number(text), { optional })); }}
      {...invalidProps(path, errors)} />
  </Row>;
}

/** 값(수·참거짓·글)을 글로 받는 칸. 상태 처음 값·조건 값처럼 상태 종류(kind)에 따라 읽는 법이 다른 칸. */
export function LooseField({ path, label, optional = false, kind }: FieldProps & { readonly kind?: string | undefined }) {
  const { doc, edit } = useScope();
  const errors = useFieldErrors(path);
  const raw = getAt(doc, path);
  const id = fieldId(path);
  return <Row path={path} label={label} errors={errors} inputId={id}>
    <input id={id} className="wg-input" value={raw === undefined || raw === null ? '' : String(raw)}
      onChange={event => { const next = parseAs(event.target.value, kind); edit(draft => setAt(draft, path, next, { optional })); }}
      {...invalidProps(path, errors)} />
  </Row>;
}

/**
 * 고르기 칸. 값은 OPTION_GROUPS[group] 의 형식 값이고 화면에는 번역 라벨을 보인다. 선택 칸이면 맨 앞에 '없음' 을 둔다.
 * drops 는 그 값을 고를 때 함께 지울 칸 경로(새 종류가 쓰지 않는 형제 칸)를 돌려준다. 숨은 칸에 옛 값이 남아 고칠 수 없는 오류가 생기지 않게 한다.
 */
export function ChoiceField({ path, label, group, optional = true, drops }: FieldProps & {
  readonly group: string;
  readonly drops?: (next: string) => readonly string[];
}) {
  const { doc, edit } = useScope();
  const errors = useFieldErrors(path);
  const raw = getAt(doc, path);
  const list = (OPTION_GROUPS[group] ?? []).map(value => ({ value, label: m(optionKey(group, value)) }));
  const all = optional ? [{ value: '', label: t('studio-world.none') }, ...list] : list;
  // 고르기 버튼이 이름과 고른 값을 함께 보이므로(`이름 값`) 위에 이름을 따로 달지 않는다.
  return <div className="wg-field" data-invalid={errors.length > 0 || undefined}>
    <div id={fieldId(path)} tabIndex={-1} className="wg-focus">
      <StudioSelect label={label} value={typeof raw === 'string' ? raw : ''} options={all}
        onChange={next => edit(draft => {
          setAt(draft, path, next, { optional });
          for (const dropped of drops?.(next) ?? []) setAt(draft, dropped, undefined, { optional: true });
        })} />
    </div>
    <FieldErrors path={path} errors={errors} />
  </div>;
}

/** 켜고 끄는 칸(선택 칸). 끄면 키를 지운다. */
export function ToggleField({ path, label }: Omit<FieldProps, 'optional'>) {
  const { doc, edit } = useScope();
  const errors = useFieldErrors(path);
  return <div className="wg-field" data-invalid={errors.length > 0 || undefined}>
    <div id={fieldId(path)} tabIndex={-1} className="wg-focus">
      <StudioToggle checked={getAt(doc, path) === true} label={label} onChange={on => edit(draft => setAt(draft, path, on ? true : undefined, { optional: true }))} />
    </div>
    <FieldErrors path={path} errors={errors} />
  </div>;
}

const splitWords = (text: string, by: 'comma' | 'line'): string[] => text.split(by === 'comma' ? ',' : '\n').map(word => word.trim()).filter(Boolean);
const joinWords = (words: readonly string[], by: 'comma' | 'line'): string => words.join(by === 'comma' ? ', ' : '\n');

/** 글 목록 칸. id 목록은 쉼표로, 문장 목록은 줄마다 나눈다. 쓰는 동안의 글은 칸이 따로 들고 있다(쉼표를 지우지 않게). */
export function WordsField({ path, label, by = 'comma', optional = true }: FieldProps & { readonly by?: 'comma' | 'line' }) {
  const { doc, edit } = useScope();
  const errors = useFieldErrors(path, true);
  const raw = getAt(doc, path);
  const words = Array.isArray(raw) ? raw.map(String) : [];
  const [text, setText] = useState(() => joinWords(words, by));
  const joined = joinWords(words, by);
  useEffect(() => {
    setText(current => joinWords(splitWords(current, by), by) === joined ? current : joined);
  }, [joined, by]);
  const id = fieldId(path);
  const change = (next: string) => {
    setText(next);
    const parsed = splitWords(next, by);
    edit(draft => setAt(draft, path, parsed, { optional }));
  };
  const hint = by === 'comma' ? t('studio-world.commaHint') : undefined;
  return <Row path={path} label={label} errors={errors} inputId={id}>
    {by === 'comma'
      ? <input id={id} className="wg-input" value={text} placeholder={hint} onChange={event => change(event.target.value)} {...invalidProps(path, errors)} />
      : <textarea id={id} className="wg-input wg-input--multi" rows={3} value={text} onChange={event => change(event.target.value)} {...invalidProps(path, errors)} />}
  </Row>;
}

/** 개체 배열에서 { value: id, label: "이름 (id)" } 목록을 만든다. */
function entityOptions(arr: readonly unknown[]): readonly { value: string; label: string }[] {
  const result: { value: string; label: string }[] = [];
  for (const item of arr) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec['id'] === 'string' ? rec['id'] : '';
    const name = typeof rec['name'] === 'string' ? rec['name'] : '';
    if (id && !result.some(o => o.value === id)) result.push({ value: id, label: name ? `${name} (${id})` : id });
  }
  return result;
}

/** doc.npcs 의 id 선택 목록. */
export function useNpcOptions(): readonly { value: string; label: string }[] {
  const { doc } = useScope();
  return entityOptions(Array.isArray(doc.npcs) ? doc.npcs as unknown[] : []);
}

/** doc.episodes 의 id 선택 목록. */
export function useEpisodeOptions(): readonly { value: string; label: string }[] {
  const { doc } = useScope();
  return entityOptions(Array.isArray(doc.episodes) ? doc.episodes as unknown[] : []);
}

/** doc.states 의 id 선택 목록. */
export function useStateOptions(): readonly { value: string; label: string }[] {
  const { doc } = useScope();
  return entityOptions(Array.isArray(doc.states) ? doc.states as unknown[] : []);
}

/** 세계 엔딩(doc.endings)의 id 선택 목록. 아이템 쓰임의 ending 칸이 가리킨다. */
export function useWorldEndingOptions(): readonly { value: string; label: string }[] {
  const { doc } = useScope();
  const endings = (doc as { endings?: unknown }).endings;
  return entityOptions(Array.isArray(endings) ? endings as unknown[] : []);
}

/** 한 에피소드의 결말 id 선택 목록(선행 조건의 '끝낸 결말'). */
export function useEpisodeEndingOptions(epId: unknown): readonly { value: string; label: string }[] {
  const { doc } = useScope();
  const eps = Array.isArray(doc.episodes) ? doc.episodes as unknown[] : [];
  const ep = eps.find(e => typeof e === 'object' && e !== null && (e as Record<string, unknown>)['id'] === epId) as Record<string, unknown> | undefined;
  return entityOptions(Array.isArray(ep?.['endings']) ? ep['endings'] as unknown[] : []);
}

/** id 를 가리키는 글 칸에 datalist 제안 목록을 더한 칸. */
export function SuggestField({ path, label, optional = false, options }: FieldProps & {
  readonly options: readonly { value: string; label: string }[];
}) {
  const { doc, edit } = useScope();
  const errors = useFieldErrors(path);
  const raw = getAt(doc, path);
  const value = typeof raw === 'string' ? raw : raw === undefined ? '' : String(raw);
  const id = fieldId(path);
  const listId = `${id}-list`;
  const change = (next: string) => edit(draft => setAt(draft, path, next, { optional }));
  return <Row path={path} label={label} errors={errors} inputId={id}>
    <input id={id} className="wg-input" value={value} list={listId}
      onChange={event => change(event.target.value)} {...invalidProps(path, errors)} />
    <datalist id={listId}>{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</datalist>
  </Row>;
}

/** id 목록 칸에 datalist 제안 목록을 더한 칸(쉼표 구분). */
export function SuggestWordsField({ path, label, optional = true, options }: FieldProps & {
  readonly options: readonly { value: string; label: string }[];
}) {
  const { doc, edit } = useScope();
  const errors = useFieldErrors(path, true);
  const raw = getAt(doc, path);
  const words = Array.isArray(raw) ? raw.map(String) : [];
  const [text, setText] = useState(() => joinWords(words, 'comma'));
  const joined = joinWords(words, 'comma');
  useEffect(() => {
    setText(current => joinWords(splitWords(current, 'comma'), 'comma') === joined ? current : joined);
  }, [joined]);
  const id = fieldId(path);
  const hintId = `${id}-hint`;
  const change = (next: string) => {
    setText(next);
    const parsed = splitWords(next, 'comma');
    edit(draft => setAt(draft, path, parsed, { optional }));
  };
  // 쉼표 목록 칸에 datalist 를 붙이면 브라우저가 칸 전체 값으로 거르고 고르면 칸 전체를 바꾼다. 고를 수 있는 id 는 칸 아래 글로 보인다.
  return <Row path={path} label={label} errors={errors} inputId={id}>
    <input id={id} className="wg-input" value={text} placeholder={t('studio-world.commaHint')} aria-describedby={options.length ? hintId : undefined}
      onChange={event => change(event.target.value)} {...invalidProps(path, errors)} />
    {options.length ? <small id={hintId} className="wg-hint" data-studio="world-id-hint">{t('studio-world.idChoices', { ids: options.map(o => o.label).join(', ') })}</small> : null}
  </Row>;
}

/** 칸 묶음(인물 하나, 하늘 같은). 오류 목록에서 옮겨 올 수 있게 id 를 단다. */
export function Group({ path, title, children, action }: { readonly path: string; readonly title: string; readonly children: ReactNode; readonly action?: ReactNode }) {
  const errors = useFieldErrors(path);
  return <section id={fieldId(path)} tabIndex={-1} className="wg-group" aria-label={title} data-invalid={errors.length > 0 || undefined}>
    <header className="wg-group__head"><b>{title}</b>{action}</header>
    <FieldErrors path={path} errors={errors} />
    <div className="wg-group__body">{children}</div>
  </section>;
}

/**
 * 같은 모양 항목의 목록(인물들, 결말들). 추가·삭제를 하고, 항목마다 children(그 항목 경로, 번호)을 그린다.
 * optional 이면 마지막 항목을 지울 때 목록 키도 지운다.
 */
export function Repeat({ path, title, itemTitle, make, children, optional = true }: {
  readonly path: string;
  readonly title: string;
  readonly itemTitle: (index: number) => string;
  readonly make: () => unknown;
  readonly children: (itemPath: string, index: number) => ReactNode;
  readonly optional?: boolean;
}) {
  const { doc, edit } = useScope();
  const errors = useFieldErrors(path);
  const raw = getAt(doc, path);
  const items = Array.isArray(raw) ? raw : [];
  const add = () => edit(draft => setAt(draft, path, [...items, make()]));
  const remove = (index: number) => edit(draft => setAt(draft, path, items.filter((_, i) => i !== index), { optional }));
  return <section id={fieldId(path)} tabIndex={-1} className="wg-repeat" aria-label={title} data-invalid={errors.length > 0 || undefined}>
    <header className="wg-group__head">
      <b>{title}</b>
      <button type="button" className="studio-mini" onClick={add} aria-label={`${t('studio-world.add')}: ${title}`}>{t('studio-world.add')}</button>
    </header>
    <FieldErrors path={path} errors={errors} />
    {items.length === 0 && <p className="wg-empty">{t('studio-world.empty')}</p>}
    {items.map((_, index) => {
      const itemPath = `${path}[${index}]`;
      const name = itemTitle(index);
      return <Group key={index} path={itemPath} title={name}
        action={<button type="button" className="studio-mini" onClick={() => remove(index)} aria-label={`${t('studio-world.remove')}: ${name}`}>{t('studio-world.remove')}</button>}>
        {children(itemPath, index)}
      </Group>;
    })}
  </section>;
}

/** 상태 조건의 값. 가리키는 상태의 종류에 맞춰 읽는다. */
function RequiresValue({ path }: { readonly path: string }) {
  return <LooseField path={`${path}.value`} label={t('studio-world.value')} kind={useStateKind(`${path}.id`)} />;
}

function RequiresAllItem({ item }: { readonly item: string }) {
  const epOpts = useEpisodeOptions();
  // 끝낸 결말은 고른 에피소드 안의 결말만 가리킬 수 있다.
  const endingOpts = useEpisodeEndingOptions(useWorldValue(`${item}.ep`));
  return <>
    <SuggestField path={`${item}.ep`} label={t('studio-world.requiresEp')} options={epOpts} />
    <SuggestWordsField path={`${item}.ends`} label={t('studio-world.requiresEnds')} options={endingOpts} />
  </>;
}

function RequiresStateItem({ item }: { readonly item: string }) {
  const stateOpts = useStateOptions();
  const npcOpts = useNpcOptions();
  return <>
    <SuggestField path={`${item}.id`} label={t('studio-world.effectState')} options={stateOpts} />
    <SuggestField path={`${item}.npc`} label={t('studio-world.effectNpc')} optional options={npcOpts} />
  </>;
}

/** 선행 조건(먼저 끝낼 에피소드·상태 조건·가진 아이템). */
export function RequiresField({ path, label, optional = true }: { readonly path: string; readonly label: string; readonly optional?: boolean }) {
  return <Group path={path} title={label}>
    <Repeat path={`${path}.all`} title={t('studio-world.requiresAll')} itemTitle={i => `${t('studio-world.requiresEp')} ${i + 1}`} make={() => ({ ep: '' })} optional={optional}>
      {item => <RequiresAllItem item={item} />}
    </Repeat>
    <Repeat path={`${path}.state`} title={t('studio-world.requiresState')} itemTitle={i => `${t('studio-world.requiresState')} ${i + 1}`} make={() => ({ id: '', value: 0 })} optional={optional}>
      {item => <>
        <RequiresStateItem item={item} />
        <ChoiceField path={`${item}.op`} label={t('studio-world.requiresOp')} group="op" />
        <RequiresValue path={item} />
      </>}
    </Repeat>
    <WordsField path={`${path}.item`} label={t('studio-world.requiresItem')} optional={optional} />
  </Group>;
}
