import { describe, expect, test } from 'vitest';
import { parseSkillMd } from './skill-md.ts';

describe('SKILL.md frontmatter', () => {
  test('parses Claude Code and Codex-compatible name, description, extra, and body', () => {
    const result = parseSkillMd('---\nname: clean-copy\ndescription: Make copy concise\nmetadata:\n  author: oc\n---\n# Instructions\n\nBe concise.\n');

    expect(result).toEqual({
      ok: true,
      skill: {
        name: 'clean-copy',
        description: 'Make copy concise',
        extra: { metadata: { author: 'oc' } },
        body: '# Instructions\n\nBe concise.\n',
      },
    });
  });

  test('rejects BOM and alias expansion errors without throwing', () => {
    expect(parseSkillMd('\uFEFF---\nname: clean\ndescription: safe\n---\nbody').ok).toBe(false);
    expect(parseSkillMd('---\nname: &name clean\ndescription: *name\n---\nbody').ok).toBe(false);
  });
});
