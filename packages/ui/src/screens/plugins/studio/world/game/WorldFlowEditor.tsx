import { ITEM_SOURCE_FIELDS, ITEM_USE_FIELDS, withEngineKeys } from '@brnd-corp/altr-world-format';
import {
  BranchErrors, ChoiceField, Group, LooseField, NumberField, Repeat, RequiresField, SuggestField, SuggestWordsField, TextField, ToggleField, WordsField, WorldGameScope,
  m, useHasValue, useNpcOptions, useEpisodeOptions, useStateOptions, useWorldEndingOptions, useStateKind, useWorldValue, useEditWorld, type WorldEditorProps,
} from './fields.tsx';
import { fieldId, setAt } from './game-model.ts';

/** 아이템 출처·쓰임의 칸 이름 → 그 칸. 종류(kind)마다 ITEM_*_FIELDS 가 정한 칸만 보인다. */
const REF_LABEL: Record<string, string> = { ep: 'refEp', npc: 'refNpc', ending: 'refEnding', state: 'refState', t: 'text', n: 'refN', add: 'refAdd' };
const REF_FIELDS = Object.keys(REF_LABEL);

type RefFields = Readonly<Record<string, readonly string[]>>;

function ItemRefs({ path, title, fields, group }: { readonly path: string; readonly title: string; readonly fields: RefFields; readonly group: 'source' | 'use' }) {
  return <Repeat path={path} title={title} itemTitle={i => `${title} ${i + 1}`} make={() => ({ kind: Object.keys(fields)[0] })} optional={false}>
    {item => <ItemRef path={item} fields={fields} group={group} />}
  </Repeat>;
}

function RefField({ path, field, label }: { readonly path: string; readonly field: string; readonly label: string }) {
  const npcOpts = useNpcOptions();
  const epOpts = useEpisodeOptions();
  const stateOpts = useStateOptions();
  // 아이템 쓰임의 ending 은 세계 엔딩을 가리킨다(에피소드 결말이 아니다).
  const endingOpts = useWorldEndingOptions();
  const opts =
    field === 'npc' ? npcOpts :
    field === 'ep' ? epOpts :
    field === 'state' ? stateOpts :
    field === 'ending' ? endingOpts :
    null;
  if (opts !== null) return <SuggestField path={path} label={label} optional options={opts} />;
  return <TextField path={path} label={label} optional />;
}

function ItemRef({ path, fields, group }: { readonly path: string; readonly fields: RefFields; readonly group: 'source' | 'use' }) {
  const kind = useWorldValue(`${path}.kind`);
  const ref = useWorldValue(path);
  const wanted = typeof kind === 'string' ? fields[kind] ?? [] : [];
  // 종류가 쓰지 않는 칸이라도 값이 들어 있으면(가져온 문서) 보여서 비울 수 있게 한다.
  const present = REF_FIELDS.filter(field => typeof ref === 'object' && ref !== null && field in ref);
  const shown = REF_FIELDS.filter(field => wanted.includes(field) || present.includes(field));
  return <>
    <ChoiceField path={`${path}.kind`} label={m('refKind')} group={group} optional={false}
      drops={next => REF_FIELDS.filter(field => !(fields[next] ?? []).includes(field)).map(field => `${path}.${field}`)} />
    {shown.map(field => field === 'n' || field === 'add'
      ? <NumberField key={field} path={`${path}.${field}`} label={m(REF_LABEL[field]!)} />
      : <RefField key={field} path={`${path}.${field}`} field={field} label={m(REF_LABEL[field]!)} />)}
  </>;
}

function EpisodeCastField({ ep }: { readonly ep: string }) {
  const options = useNpcOptions();
  return <SuggestWordsField path={`${ep}.cast`} label={m('cast')} optional={false} options={options} />;
}

function EffectRefFields({ effect }: { readonly effect: string }) {
  const stateOpts = useStateOptions();
  const npcOpts = useNpcOptions();
  return <>
    <SuggestField path={`${effect}.state`} label={m('effectState')} options={stateOpts} />
    <SuggestField path={`${effect}.npc`} label={m('effectNpc')} optional options={npcOpts} />
  </>;
}

function StateFields({ path }: { readonly path: string }) {
  const kind = useWorldValue(`${path}.kind`);
  const hasValues = useHasValue(`${path}.values`);
  const hasRange = useHasValue(`${path}.min`) || useHasValue(`${path}.max`);
  return <>
    <TextField path={`${path}.id`} label={m('id')} />
    <TextField path={`${path}.name`} label={m('label')} />
    <ChoiceField path={`${path}.target`} label={m('stateTarget')} group="stateTarget" optional={false} />
    <ChoiceField path={`${path}.kind`} label={m('stateKind')} group="stateKind" optional={false}
      drops={next => [...(next === 'enum' ? [] : [`${path}.values`]), ...(next === 'number' ? [] : [`${path}.min`, `${path}.max`])]} />
    {(kind === 'enum' || hasValues) && <WordsField path={`${path}.values`} label={m('values')} />}
    {(kind === 'number' || hasRange) && <>
      <NumberField path={`${path}.min`} label={m('stateMin')} />
      <NumberField path={`${path}.max`} label={m('stateMax')} />
    </>}
    <LooseField path={`${path}.init`} label={m('stateInit')} kind={typeof kind === 'string' ? kind : undefined} />
    <TextField path={`${path}.rule`} label={m('stateRule')} optional multiline />
    <ToggleField path={`${path}.main`} label={m('main')} />
    <ToggleField path={`${path}.show`} label={m('stateShow')} />
  </>;
}

/** 엔진 키 표. 저장하면 이 키로 플레이 기록이 묶이므로 고칠 수 없게 보이기만 한다. 키 오류는 이 아래에 보인다. */
function EngineKeys({ state }: Pick<WorldEditorProps, 'state'>) {
  const keys = withEngineKeys(state.doc, state.prev).flow?.keys;
  const rows = [...Object.entries(keys?.ep ?? {}), ...Object.entries(keys?.npc ?? {})];
  return <div id={fieldId('flow.keys')} tabIndex={-1} className="wg-field wg-focus">
    <span className="wg-field__label">{m('flowKeys')}</span>
    {rows.length === 0
      ? <p className="wg-empty">{m('flowKeysEmpty')}</p>
      : <ul className="wg-keys">{rows.map(([id, key]) => <li key={`${id}-${key}`}>{`${id} → ${key}`}</li>)}</ul>}
    <BranchErrors path="flow.keys" />
  </div>;
}

/** 그래프 위치(flow.pos). 좌표는 캔버스가 정하므로 여기서는 개수를 보이고 통째로 지울 수만 있다(위치 오류를 풀 길). */
function FlowPositions() {
  const pos = useWorldValue('flow.pos');
  const edit = useEditWorld();
  const count = typeof pos === 'object' && pos !== null ? Object.keys(pos).length : 0;
  return <div id={fieldId('flow.pos')} tabIndex={-1} className="wg-field wg-focus">
    <span className="wg-field__label">{m('flowPos', { n: count })}</span>
    {pos !== undefined && <button type="button" className="studio-mini wg-start" onClick={() => edit(draft => setAt(draft, 'flow.pos', undefined, { optional: true }))}>{m('flowPosClear')}</button>}
    <BranchErrors path="flow.pos" />
  </div>;
}

/** 결말 효과의 '바꾸기' 값. 가리키는 상태의 종류에 맞춰 읽는다. */
function EffectSet({ path }: { readonly path: string }) {
  return <LooseField path={`${path}.set`} label={m('effectSet')} optional kind={useStateKind(`${path}.state`)} />;
}

/** 흐름 칸: 에피소드(결말·선행 조건·본편)·상태·세계 엔딩·진행 방향·아이템·흐름 그래프. */
export function WorldFlowEditor({ state, onChange }: WorldEditorProps) {
  return <WorldGameScope state={state} onChange={onChange}>
    <div className="wg-editor" aria-label={m('sectionFlow')} role="group">
      <Repeat path="episodes" title={m('episodes')} itemTitle={i => m('episode', { n: i + 1 })} optional={false}
        make={() => ({ id: '', name: '', cast: [], premise: '', opening: '' })}>
        {ep => <>
          <TextField path={`${ep}.id`} label={m('id')} />
          <TextField path={`${ep}.name`} label={m('epName')} />
          <EpisodeCastField ep={ep} />
          <TextField path={`${ep}.premise`} label={m('premise')} multiline />
          <TextField path={`${ep}.opening`} label={m('opening')} multiline />
          <ChoiceField path={`${ep}.kind`} label={m('epKind')} group="epKind" />
          <TextField path={`${ep}.beats`} label={m('beats')} optional multiline />
          <Group path={`${ep}.goal`} title={m('goal')}>
            <TextField path={`${ep}.goal.t`} label={m('goalText')} optional />
            <NumberField path={`${ep}.goal.turns`} label={m('goalTurns')} />
            <WordsField path={`${ep}.goal.steps`} label={m('goalSteps')} by="line" />
          </Group>
          <ToggleField path={`${ep}.main`} label={m('main')} />
          <Repeat path={`${ep}.endings`} title={m('endings')} itemTitle={i => m('ending', { n: i + 1 })} make={() => ({ id: '', name: '', t: '' })}>
            {end => <>
              <TextField path={`${end}.id`} label={m('id')} />
              <TextField path={`${end}.name`} label={m('label')} />
              <TextField path={`${end}.t`} label={m('endingText')} />
              <Repeat path={`${end}.effects`} title={m('effects')} itemTitle={i => m('effect', { n: i + 1 })} make={() => ({ state: '' })}>
                {effect => <>
                  <EffectRefFields effect={effect} />
                  <NumberField path={`${effect}.add`} label={m('effectAdd')} />
                  <EffectSet path={effect} />
                </>}
              </Repeat>
            </>}
          </Repeat>
          <RequiresField path={`${ep}.requires`} label={m('requires')} />
        </>}
      </Repeat>

      <Repeat path="states" title={m('states')} itemTitle={i => m('state', { n: i + 1 })}
        make={() => ({ id: '', name: '', target: 'player', kind: 'number', init: 0 })}>
        {item => <StateFields path={item} />}
      </Repeat>

      <Repeat path="endings" title={m('worldEndings')} itemTitle={i => m('worldEnding', { n: i + 1 })}
        make={() => ({ id: '', name: '', t: '', when: {}, scene: '' })}>
        {end => <>
          <TextField path={`${end}.id`} label={m('id')} />
          <TextField path={`${end}.name`} label={m('label')} />
          <TextField path={`${end}.t`} label={m('endingText')} />
          <RequiresField path={`${end}.when`} label={m('requires')} optional={false} />
          <TextField path={`${end}.scene`} label={m('worldEndingScene')} multiline />
        </>}
      </Repeat>

      <Group path="direction" title={m('direction')}>
        <TextField path="direction.target" label={m('directionTarget')} optional />
        <ChoiceField path="direction.strength" label={m('directionStrength')} group="strength" />
        <NumberField path="direction.pace" label={m('directionPace')} />
      </Group>

      <Repeat path="items" title={m('items')} itemTitle={i => m('item', { n: i + 1 })}
        make={() => ({ id: '', name: '', t: '', sources: [], uses: [] })}>
        {item => <>
          <TextField path={`${item}.id`} label={m('id')} />
          <TextField path={`${item}.name`} label={m('label')} />
          <TextField path={`${item}.t`} label={m('text')} />
          <NumberField path={`${item}.rarity`} label={m('itemRarity')} />
          <TextField path={`${item}.icon`} label={m('itemIcon')} optional />
          <ItemRefs path={`${item}.sources`} title={m('itemSources')} fields={ITEM_SOURCE_FIELDS} group="source" />
          <ItemRefs path={`${item}.uses`} title={m('itemUses')} fields={ITEM_USE_FIELDS} group="use" />
        </>}
      </Repeat>

      <Group path="flow" title={m('flow')}>
        <ToggleField path="flow.strict" label={m('flowStrict')} />
        <FlowPositions />
        <EngineKeys state={state} />
      </Group>
    </div>
  </WorldGameScope>;
}
