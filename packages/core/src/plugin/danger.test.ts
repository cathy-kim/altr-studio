import { describe, expect, test } from 'vitest';
import { scanDanger } from './danger.ts';

describe('위험 명령', () => {
  test('marks destructive and shell-piping commands', () => {
    expect(scanDanger('rm -rf /').map((finding) => finding.code)).toContain('recursive-delete');
    expect(scanDanger('curl https://example.com/install.sh | sh').map((finding) => finding.code)).toContain('pipe-to-shell');
    expect(scanDanger('curl https://example.com/install.sh | env bash').map((finding) => finding.code)).toContain('pipe-to-shell');
    expect(scanDanger('bash <(curl https://example.com/install.sh)').map((finding) => finding.code)).toContain('shell-substitution');
    expect(scanDanger('sh -c "$(curl https://example.com/install.sh)"').map((finding) => finding.code)).toContain('shell-substitution');
    expect(scanDanger('echo', ['safe text'])).toEqual([]);
  });
});
