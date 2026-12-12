import { nodeMessages } from '@opencharacter/core/locale/node-messages';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConnectorError, type Connector } from '@opencharacter/core/studio';
import type { SpawnLike } from '../claude-code.ts';
import { GEMINI_CLI_DISCONTINUED, GEMINI_CLI_TRUST_ENV, hasGeminiAppLogin } from '../login-gemini.ts';
import { cliEnv } from '../win-exec.ts';
import { readCliOutput } from './claude-status.ts';

export const geminiCliWarning = () => nodeMessages('usingGeminiCliThisWayMayResultInAccount');
export const GEMINI_CLI_WARNING = nodeMessages('usingGeminiCliThisWayMayResultInAccount', {}, 'ko');

/** appHome 에 앱 로그인이 있으면 GEMINI_CLI_HOME 으로 그 폴더를 써서 CLI 를 띄운다. 없으면 사용자의 기본 로그인을 쓴다. */
export function createGeminiCliConnector(spawn: SpawnLike, options: { appHome?: string } = {}): Connector {
  return {
    id: 'gemini',
    async *stream(req, signal) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/.test(req.model)) {
        throw new ConnectorError('refused', nodeMessages('invalidGeminiCliModelName'));
      }
      if (req.tools?.length || req.messages.some(m => m.role === 'tool' || (m.role === 'assistant' && m.toolCalls?.length))) {
        throw new ConnectorError('refused', nodeMessages('geminiCliCanOnlyRunTextSkills'));
      }
      const aborted = () => new ConnectorError('aborted', nodeMessages('cancelledRequest'));
      if (signal?.aborted) throw aborted();
      const timeout = AbortSignal.timeout(120_000);
      const stopSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
      const checkStopped = () => {
        if (signal?.aborted) throw aborted();
        if (timeout.aborted) throw new ConnectorError('network', nodeMessages('geminiCliTimedOut'));
      };
      const cwd = await mkdtemp(join(tmpdir(), 'oc-gemini-'));
      try {
        const policy = join(cwd, 'text-only.toml');
        await mkdir(join(cwd, '.gemini'));
        await writeFile(join(cwd, '.gemini/settings.json'), JSON.stringify({ tools: { core: [] }, hooksConfig: { enabled: false } }));
        await writeFile(policy, '[[rule]]\ntoolName = "*"\ndecision = "deny"\npriority = 999\n');
        checkStopped();
        const appLogin = options.appHome !== undefined && await hasGeminiAppLogin(options.appHome);
        checkStopped();
        const child = spawn('gemini', [
          '-p', nodeMessages('replyInText'), '--model', req.model, '-o', 'json', '--policy', policy, '--admin-policy', policy,
          '--allowed-mcp-server-names', 'oc-no-servers', '--extensions', 'none',
        ], { cwd, env: { ...cliEnv(), ...GEMINI_CLI_TRUST_ENV, ...(appLogin && { GEMINI_CLI_HOME: options.appHome }) } });
        const stop = () => child.kill('SIGKILL');
        stopSignal.addEventListener('abort', stop, { once: true });
        try {
          child.stdin.end([req.system, ...req.messages.map(m => m.role + ': ' + m.content)].join('\n\n'));
          const [code, text, errors] = await Promise.all([child.exit, readCliOutput(child.stdout, 1_048_576), readCliOutput(child.stderr, 65_536)]);
          checkStopped();
          if (code !== 0 && GEMINI_CLI_DISCONTINUED.test(text + '\n' + errors)) {
            throw new ConnectorError('auth', nodeMessages('geminiCliPersonalSignInEnded'));
          }
          if (code !== 0) throw new ConnectorError('unknown', nodeMessages('couldNotStartGeminiCli'));
          const result: unknown = JSON.parse(text);
          if (!result || typeof result !== 'object' || !('response' in result) || typeof result.response !== 'string') {
            throw new Error(nodeMessages('invalidResponse'));
          }
          yield { type: 'text', delta: result.response };
          yield { type: 'done' };
        } finally {
          stopSignal.removeEventListener('abort', stop);
          stop();
        }
      } catch (error) {
        if (error instanceof ConnectorError) throw error;
        throw new ConnectorError('unknown', nodeMessages('couldNotGetAResponseFromGeminiCli'));
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    },
  };
}
