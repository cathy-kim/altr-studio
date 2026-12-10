import type { Pack } from '@opencharacter/core/studio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../../../i18n/index.ts';
import { useStudio } from '../../../../studio-context.ts';
import { publishChecks, publishWork, readPublishState, saveGenres, saveRating, UNPUBLISHED, type PublishState } from '../publish.ts';
import { EMPTY_PUBLISH, type PublishValue } from '../state/publish-input.ts';
import { PublishModal, type PublishOutcome } from './PublishModal.tsx';

export interface WorkPublish extends PublishState {
  /** Records a finished publish so the top bar shows "published" and the update button. */
  readonly done: (value: PublishValue, outcome: PublishOutcome) => void;
}

/** The work's market state: read once when the work opens (the author's works list), then kept after each publish. */
export function useWorkPublish(pack: Pack): WorkPublish {
  const { pluginApi, authorTools } = useStudio();
  const [state, setState] = useState<PublishState>(UNPUBLISHED);
  const id = pack.manifest.id;
  // Read once per work, not on every save; later publishes update the state directly.
  const packRef = useRef(pack);
  packRef.current = pack;
  useEffect(() => {
    let live = true;
    if (!pluginApi) return;
    void readPublishState(pluginApi, authorTools, packRef.current, new Date().toISOString().slice(0, 7)).then(next => { if (live) setState(next); }, () => undefined);
    return () => { live = false; };
  }, [pluginApi, authorTools, id]);
  const done = useCallback((value: PublishValue, outcome: PublishOutcome) => {
    setState({ live: true, visibility: value.listing.visibility, ...(outcome.link ? { link: outcome.link } : {}) });
  }, []);
  return { ...state, done };
}

interface WorkPublishModalProps {
  readonly pack: Pack;
  readonly publish: WorkPublish;
  readonly cover?: string;
  /** The preview tab was played through. */
  readonly previewed: boolean;
  readonly onOpenPreview: () => void;
  readonly onCopyLink: (link: string) => void | Promise<void>;
  readonly onInvite: () => void;
  readonly onClose: () => void;
  /**
   * The pack with the genres and rating just saved to disk. The work screen keeps it, so the next publish from the
   * same screen (an update) starts from the saved values and saves against them, not against the pack it opened with.
   */
  readonly onPackSaved?: (pack: Pack) => void;
}

/** The publish modal of one work: the pack's title, tagline, age rating and genres as the start values, its checklist, and the real publish path. */
export function WorkPublishModal({ pack, publish, cover, previewed, onOpenPreview, onCopyLink, onInvite, onClose, onPackSaved }: WorkPublishModalProps) {
  const { pluginApi, authorTools } = useStudio();
  // The rating saved so far: a retry after seller step-up must not save the same change twice (the second save would conflict).
  const savedRating = useRef(pack.manifest.rating);
  // The same for the genres: a work that already has genres starts with them picked.
  const savedGenres = useRef(pack.manifest.genres ?? []);
  const initial = { ...EMPTY_PUBLISH, title: pack.manifest.name, tagline: pack.manifest.tagline ?? '', rating: pack.manifest.rating, genres: pack.manifest.genres ?? [], ...(publish.visibility ? { visibility: publish.visibility } : {}) };
  return <PublishModal initial={initial} live={publish.live} {...(cover ? { cover } : {})} checks={publishChecks(pack, previewed)}
    onPublish={async value => {
      if (!pluginApi || !authorTools) throw new Error(t('plugins-studio.v5RemoteDeniedTitle'));
      const current = { ...pack, manifest: { ...pack.manifest, rating: savedRating.current, genres: savedGenres.current } };
      const saved = (manifest: Partial<Pack['manifest']>) => onPackSaved?.({ ...pack, manifest: { ...pack.manifest, ...manifest } });
      await saveGenres(pluginApi, current, value.genres);
      savedGenres.current = value.genres;
      saved({ rating: savedRating.current, genres: value.genres });
      await saveRating(pluginApi, current, value.rating);
      savedRating.current = value.rating;
      saved({ rating: value.rating, genres: value.genres });
      const outcome = await publishWork(pluginApi, authorTools, { ...current, manifest: { ...current.manifest, rating: value.rating, genres: value.genres } }, value);
      publish.done(value, outcome);
      return outcome;
    }}
    onCopyLink={onCopyLink} onOpenPreview={onOpenPreview} onInvite={onInvite} onClose={onClose} />;
}
