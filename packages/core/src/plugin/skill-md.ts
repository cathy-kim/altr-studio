import { engineMessages } from '../locale/messages/engineMessages.ts';
import { parseDocument } from 'yaml';

export interface SkillDoc {
  name: string;
  description: string;
  body: string;
  extra: Record<string, unknown>;
}

export interface SkillIssue {
  path: string;
  message: string;
}

export type SkillParseResult = { ok: true; skill: SkillDoc } | { ok: false; issues: SkillIssue[] };

function issue(path: string, message: string): SkillParseResult {
  return { ok: false, issues: [{ path, message }] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseSkillMd(text: string): SkillParseResult {
  if (text.startsWith('\uFEFF')) return issue('', engineMessages('skillMdMustNotContainABom'));
  const match = /^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)\r?\n?([\s\S]*)$/u.exec(text);
  if (!match) return issue('', engineMessages('encloseTheSkillMdFrontmatterBetweenLinesAtThe'));

  const frontmatter = match[1] ?? '';
  const body = match[2] ?? '';
  let raw: unknown;
  try {
    const document = parseDocument(frontmatter, { prettyErrors: false });
    if (document.errors.length > 0) {
      return issue('', engineMessages('frontmatterYamlError', { value1: document.errors[0]?.message ?? engineMessages('unknownError') }));
    }
    raw = document.toJS({ maxAliasCount: 0 }) as unknown;
  } catch (error) {
    return issue('', engineMessages('frontmatterYamlError', { value1: error instanceof Error ? error.message : String(error) }));
  }
  if (!isRecord(raw)) return issue('', engineMessages('frontmatterMustBeAnObject'));

  const name = raw.name;
  const description = raw.description;
  if (typeof name !== 'string' || name.trim().length === 0) return issue('name', engineMessages('nameMustBeANonemptyString'));
  if (typeof description !== 'string' || description.trim().length === 0) return issue('description', engineMessages('descriptionMustBeANonemptyString'));

  const extra: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const [key, value] of Object.entries(raw)) {
    if (key !== 'name' && key !== 'description') extra[key] = value;
  }
  return { ok: true, skill: { name, description, body, extra } };
}
