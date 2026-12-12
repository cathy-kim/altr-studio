import { ACT_KINDS } from '@brnd-corp/altr-world-format';
import { ChoiceField, Group, NumberField, Repeat, RequiresField, TextField, WordsField, WorldGameScope, m, type WorldEditorProps } from './fields.tsx';

function NpcFields({ path }: { readonly path: string }) {
  return <>
    <TextField path={`${path}.id`} label={m('id')} />
    <TextField path={`${path}.name`} label={m('label')} />
    <NumberField path={`${path}.age`} label={m('age')} optional={false} />
    <TextField path={`${path}.persona`} label={m('persona')} multiline />
    <TextField path={`${path}.speech`} label={m('speech')} multiline />
    <TextField path={`${path}.role`} label={m('role')} optional />
    <TextField path={`${path}.greeting`} label={m('greeting')} optional multiline />
    <WordsField path={`${path}.suggest`} label={m('suggest')} by="line" />
    <Group path={`${path}.goal`} title={m('goal')}>
      <TextField path={`${path}.goal.t`} label={m('goalText')} optional />
      <NumberField path={`${path}.goal.at`} label={m('goalAt')} />
    </Group>
    <Group path={`${path}.leave`} title={m('leave')}>
      <ChoiceField path={`${path}.leave.temper`} label={m('leaveTemper')} group="temper" />
      <WordsField path={`${path}.leave.hurt`} label={m('leaveHurt')} by="line" />
      <NumberField path={`${path}.leave.block`} label={m('leaveBlock')} />
    </Group>
    <Repeat path={`${path}.arc`} title={m('arc')} itemTitle={i => `${m('arc')} ${i + 1}`} make={() => ({ ending: '', t: '' })}>
      {arc => <>
        <TextField path={`${arc}.ending`} label={m('arcEnding')} />
        <TextField path={`${arc}.t`} label={m('text')} />
      </>}
    </Repeat>
    <Repeat path={`${path}.stages`} title={m('stages')} itemTitle={i => `${m('stages')} ${i + 1}`} make={() => ({ state: '', at: 0, name: '', speech: '' })}>
      {stage => <>
        <TextField path={`${stage}.state`} label={m('stageState')} />
        <NumberField path={`${stage}.at`} label={m('stageAt')} optional={false} />
        <TextField path={`${stage}.name`} label={m('label')} />
        <TextField path={`${stage}.speech`} label={m('speech')} multiline />
      </>}
    </Repeat>
    <Repeat path={`${path}.memories`} title={m('memories')} itemTitle={i => `${m('memories')} ${i + 1}`} make={() => ({ id: '', t: '' })}>
      {memory => <>
        <TextField path={`${memory}.id`} label={m('id')} />
        <TextField path={`${memory}.t`} label={m('text')} />
        <RequiresField path={`${memory}.when`} label={m('memoryWhen')} />
      </>}
    </Repeat>
    <RequiresField path={`${path}.requires`} label={m('requires')} />
  </>;
}

/** 인물 칸: 인물(떠나기·결말별 변화·관계 단계·기억·선행 조건)·행동·하늘. */
export function WorldCastEditor({ state, onChange }: WorldEditorProps) {
  return <WorldGameScope state={state} onChange={onChange}>
    <div className="wg-editor" aria-label={m('sectionCast')} role="group">
      <Repeat path="npcs" title={m('npcs')} itemTitle={i => m('npc', { n: i + 1 })} optional={false}
        make={() => ({ id: '', name: '', age: 20, persona: '', speech: '' })}>
        {npc => <NpcFields path={npc} />}
      </Repeat>

      <Repeat path="acts" title={m('acts')} itemTitle={i => m('act', { n: i + 1 })} make={() => ({ kind: ACT_KINDS[0], label: '', desc: '' })}>
        {act => <>
          <ChoiceField path={`${act}.kind`} label={m('kind')} group="actKind" optional={false} />
          <TextField path={`${act}.label`} label={m('label')} />
          <TextField path={`${act}.desc`} label={m('actDesc')} />
        </>}
      </Repeat>

      <Group path="sky" title={m('sky')}>
        <ChoiceField path="sky.time" label={m('skyTime')} group="skyTime" />
        <NumberField path="sky.dayMinutes" label={m('skyDayMinutes')} />
        <TextField path="sky.at" label={m('skyAt')} optional />
        <ChoiceField path="sky.season" label={m('skySeason')} group="season" />
        <ChoiceField path="sky.seasonAt" label={m('skySeasonAt')} group="seasonAt" />
        <NumberField path="sky.seasonTurns" label={m('skySeasonTurns')} />
        <ChoiceField path="sky.weather" label={m('skyWeather')} group="weather" />
      </Group>
    </div>
  </WorldGameScope>;
}
