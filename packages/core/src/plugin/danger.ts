import type { Locale } from '../locale/settings.ts';
import { engineMessages } from '../locale/messages/engineMessages.ts';
import type { DangerFinding } from '@brnd-corp/altr-plugin-api';

const RULES: readonly { code: string; severity: DangerFinding['severity']; message: (locale?: Locale) => string; pattern: RegExp }[] = [
  { code: 'recursive-delete', severity: 'high', message: locale => engineMessages('recursivelyDeletesFilesByForce', {}, locale), pattern: /\brm\s+-[^\n]*r[^\n]*f|\brm\s+-[^\n]*f[^\n]*r/i },
  { code: 'pipe-to-shell', severity: 'high', message: locale => engineMessages('runsRemoteContentDirectlyInAShell', {}, locale), pattern: /\|\s*(?:env\s+)?(?:\/bin\/)?(?:ba|z|fi)?sh\b|\|\s*pwsh\b/i },
  { code: 'shell-substitution', severity: 'high', message: locale => engineMessages('runsRemoteContentUsingShellProcessSubstitution', {}, locale), pattern: /\b(?:ba|z|fi)?sh\s+<\(\s*(?:curl|wget)\b|\b(?:ba|z|fi)?sh\s+-c\s+["']?\$?\(\s*(?:curl|wget)\b/i },
  { code: 'privilege-escalation', severity: 'high', message: locale => engineMessages('runsWithAdministratorPrivileges', {}, locale), pattern: /\bsudo\b|\brunas\b/i },
  { code: 'world-writable', severity: 'medium', message: locale => engineMessages('grantsWriteAccessToEveryone', {}, locale), pattern: /\bchmod\s+(?:-[^\s]+\s+)?(?:0?777|a\+rwx)\b/i },
  { code: 'disk-operation', severity: 'high', message: locale => engineMessages('mayFormatOrOverwriteADisk', {}, locale), pattern: /\bmkfs(?:\.[\w-]+)?\b|\bdd\s+[^\n]*\bif=/i },
  { code: 'force-push', severity: 'high', message: locale => engineMessages('mayForceOverwriteRemoteHistory', {}, locale), pattern: /\bgit\s+push\b[^\n]*(?:--force|-f)\b/i },
];

export function scanDanger(command: string, args: readonly string[] = [], locale?: Locale): DangerFinding[] {
  const text = [command, ...args].join(' ');
  return RULES.filter((rule) => rule.pattern.test(text)).map(({ code, severity, message }) => ({ code, severity, message: message(locale) }));
}
