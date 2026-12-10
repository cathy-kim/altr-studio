import { useMemo } from 'react';
import type { Pack, StudioLinkOpenResponse } from '@opencharacter/core/studio';
import { t, useI18n } from '../../../../i18n/index.ts';
import { WorldPanel } from '../world/WorldPanel.tsx';
import './shared-view.css';

export interface SharedWorldViewProps {
  readonly data: StudioLinkOpenResponse;
}

type Snapshot = StudioLinkOpenResponse['snapshot'];

/**
 * The snapshot as a pack the world tab can draw: faction and place members group the graph, tags drive the series filter.
 * It is never saved, so the fields a snapshot does not carry stay empty (no portraits: faces are the name's first letter).
 */
export function snapshotPack(snapshot: Snapshot): Pack {
  return {
    manifest: { id: snapshot.packId, version: '1.0.0', name: snapshot.title, kind: 'story', creator: '-', rating: 'all', price: 0, license: 'private', recommendedProviders: [], tags: [],
      ...(snapshot.tagline ? { tagline: snapshot.tagline } : {}) },
    characters: snapshot.characters.map(c => ({ id: c.id, name: c.name, persona: c.persona, speech: '', greeting: '', examples: [],
      ...(c.anchors ? { anchors: c.anchors } : {}), ...(c.tags ? { tags: c.tags } : {}) })),
    lore: snapshot.lore.map(l => ({ id: l.id, keys: l.keys.length ? l.keys : [l.id], content: l.content })),
    story: {
      variables: [], episodes: [{ id: 'shared', title: snapshot.title, goal: '-', advanceWhen: '-' }],
      bonds: snapshot.bonds, factions: snapshot.factions, places: snapshot.places, timeline: snapshot.timeline,
    },
  };
}

/**
 * Read-only view of a work shared by link: the 세계관 tab in view-only mode (relationships, lore, timeline, factions,
 * places) with no edit controls and no episode text (the server never receives it). Rendered in a dialog on the
 * desktop and as a full page on the web app.
 */
export function SharedWorldView({ data }: SharedWorldViewProps) {
  useI18n();
  const { snapshot } = data;
  const pack = useMemo(() => snapshotPack(snapshot), [snapshot]);
  return <section className="oc-svw" data-studio="shared-view" data-pack={snapshot.packId}>
    <header className="oc-svw__head">
      <h2>{snapshot.title}</h2>
      {snapshot.tagline ? <p>{snapshot.tagline}</p> : null}
      <small data-studio="shared-readonly">{t('plugins-studio.v5LinkRevision', { revision: data.revision })}</small>
    </header>
    <div className="oc-svw__world">
      <WorldPanel pack={pack} assetUrl={() => undefined} viewOnlyNote />
    </div>
  </section>;
}
