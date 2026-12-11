import { ChoiceField, Group, Repeat, TextField, ToggleField, WordsField, WorldGameScope, m, useHasValue, useWorldValue, type WorldEditorProps } from './fields.tsx';

function PersonaFields({ path }: { readonly path: string }) {
  const kind = useWorldValue(`${path}.kind`);
  const visibility = useWorldValue(`${path}.visibility`);
  const hasValues = useHasValue(`${path}.values`);
  const hasNpcs = useHasValue(`${path}.npcs`);
  return <>
    <TextField path={`${path}.id`} label={m('id')} />
    <TextField path={`${path}.label`} label={m('label')} />
    <ChoiceField path={`${path}.kind`} label={m('kind')} group="personaKind" optional={false}
      drops={next => next === 'enum' ? [] : [`${path}.values`]} />
    {(kind === 'enum' || hasValues) && <WordsField path={`${path}.values`} label={m('values')} />}
    <ChoiceField path={`${path}.visibility`} label={m('personaVisibility')} group="visibility" optional={false}
      drops={next => next === 'npcs' ? [] : [`${path}.npcs`]} />
    {(visibility === 'npcs' || hasNpcs) && <WordsField path={`${path}.npcs`} label={m('personaNpcs')} />}
    <TextField path={`${path}.ask`} label={m('personaAsk')} optional />
    <ToggleField path={`${path}.required`} label={m('personaRequired')} />
  </>;
}

/** 에피소드마다 시작할 때 물을 플레이어 칸 id(episodes[].ask, persona[].id 를 가리킨다). 에피소드 자체는 흐름 칸에서 만든다. */
function EpisodeAsks() {
  const episodes = useWorldValue('episodes');
  const list = Array.isArray(episodes) ? episodes as { name?: unknown }[] : [];
  if (list.length === 0) return null;
  return <section className="wg-repeat" aria-label={m('episodeAsk')}>
    <header className="wg-group__head"><b>{m('episodeAsk')}</b></header>
    {list.map((episode, index) => {
      const name = typeof episode.name === 'string' && episode.name.trim() ? episode.name : m('episode', { n: index + 1 });
      return <Group key={index} path={`episodes[${index}]`} title={name}>
        <WordsField path={`episodes[${index}].ask`} label={m('episodeAsk')} />
      </Group>;
    })}
  </section>;
}

/** 플레이어 칸: 제작자가 정한 플레이어 역할·시작(고를 역할·시작 역할)·플레이어 칸(persona)·에피소드별 물어볼 말. */
export function WorldPlayEditor({ state, onChange }: WorldEditorProps) {
  return <WorldGameScope state={state} onChange={onChange}>
    <div className="wg-editor" aria-label={m('sectionPlay')} role="group">
      <Repeat path="roles" title={m('roles')} itemTitle={i => `${m('roles')} ${i + 1}`} make={() => ({ id: '', name: '', persona: '' })}>
        {role => <>
          <TextField path={`${role}.id`} label={m('id')} />
          <TextField path={`${role}.name`} label={m('label')} />
          <TextField path={`${role}.persona`} label={m('persona')} multiline />
          <TextField path={`${role}.speech`} label={m('speech')} optional multiline />
          <TextField path={`${role}.intro`} label={m('roleIntro')} optional multiline />
        </>}
      </Repeat>

      <Group path="play" title={m('play')}>
        <WordsField path="play.pick" label={m('playPick')} />
        <TextField path="play.start" label={m('playStart')} optional />
      </Group>

      <Repeat path="persona" title={m('personaFields')} itemTitle={i => m('personaField', { n: i + 1 })}
        make={() => ({ id: '', label: '', kind: 'text', visibility: 'all' })}>
        {field => <PersonaFields path={field} />}
      </Repeat>

      <EpisodeAsks />
    </div>
  </WorldGameScope>;
}
