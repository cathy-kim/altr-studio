import type { PluginApi } from '@opencharacter/core/studio';
import { useEffect, useRef, useState } from 'react';
import { errorText } from '../../labels.ts';
import { readSession, writeSession } from './project-runs.ts';

export function useProjectTools(projectId: string, api: PluginApi['projectTools']) {
  const [settings, setSettings] = useState<{id:string; disabled:string[]}>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);
  useEffect(() => {
    const request = ++generation.current;
    setSettings(undefined); setError(''); setBusy(false);
    if (projectId && api) {
      void api.disabled(projectId, readSession(projectId).disabled).then(disabled => {
        if (generation.current === request) setSettings({id:projectId, disabled});
      }).catch(e => { if (generation.current === request) setError(errorText(e)); });
    }
    return () => { ++generation.current; };
  }, [api, projectId]);
  const stored = settings?.id === projectId ? settings.disabled : undefined;
  const disabled = stored ?? readSession(projectId).disabled;
  const ready = !projectId || !api || !!stored;
  async function toggle(command: string, enabled: boolean) {
    if (!projectId || !ready || busy) return;
    const request = generation.current;
    setBusy(true); setError('');
    try {
      const list = api ? await api.setEnabled(projectId, command, enabled)
        : enabled ? disabled.filter(c => c !== command) : [...disabled, command];
      if (!api) writeSession(projectId, {...readSession(projectId), disabled:list});
      if (generation.current === request) setSettings({id:projectId, disabled:list});
    } catch (e) { if (generation.current === request) setError(errorText(e)); }
    finally { if (generation.current === request) setBusy(false); }
  }
  return {disabled, ready:ready && !busy, toggle, error};
}
