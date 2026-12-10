import { t } from '../../i18n/index.ts';
import type { MediaOrder, PluginApi } from '@opencharacter/core/studio';

interface Job {
  order: MediaOrder;
  pending: boolean;
  audio?: string;
  error?: string;
}
const sessions = new WeakMap<PluginApi, ReturnType<typeof createJobs>>();

function createJobs() {
  const jobs = new Map<string, Job>();
  const listeners = new Set<() => void>();
  function publish(scope: string, job: Job) {
    jobs.set(scope, job);
    for (const listener of listeners) listener();
  }
  return {
    get: (scope: string) => jobs.get(scope),
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async submit(scope: string, order: MediaOrder, generate: NonNullable<PluginApi['mediaGenerate']>) {
      if (jobs.get(scope)?.pending) return;
      if (!jobs.has(scope) && jobs.size >= 16) {
        const oldest = [...jobs].find(([, job]) => !job.pending);
        if (oldest) jobs.delete(oldest[0]);
      }
      publish(scope, { order, pending: true });
      try {
        const { audio } = await generate(order);
        publish(scope, { order, pending: false, audio });
      } catch (cause) {
        publish(scope, { order, pending: false, error: cause instanceof Error ? cause.message : t('plugins-studio.checkTheHostedRequest') });
      }
    },
  };
}

export function mediaJobs(api: PluginApi) {
  let session = sessions.get(api);
  if (!session) { session = createJobs(); sessions.set(api, session); }
  return session;
}
