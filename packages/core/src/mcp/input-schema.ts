import { EngineMessageError } from '../locale/messages/engineMessages.ts';
import { canonicalJson } from '../archive/zip.ts';
import { isRecord } from '../auth/oauth.ts';

type Check = (value: unknown) => boolean;
const types: Record<string, Check> = {
  object: isRecord, array: Array.isArray, string: v => typeof v === 'string',
  number: Number.isFinite, integer: Number.isInteger, boolean: v => typeof v === 'boolean', null: v => v === null,
};
const keywords = new Set(['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const',
  'description', 'title', 'default', 'examples', 'minLength', 'maxLength', 'minItems', 'maxItems', 'minimum', 'maximum']);
const BOUNDS = ['minLength', 'maxLength', 'minItems', 'maxItems', 'minimum', 'maximum'] as const;

export function compileInputSchema(schema: unknown): Check {
  const invalid = (): never => { throw new EngineMessageError('unsupportedMcpToolInputSchema'); };
  if (typeof schema === 'boolean') return () => schema;
  if (!isRecord(schema) || Object.keys(schema).some(key => !keywords.has(key))) return invalid();
  const declaredTypes = schema.type === undefined ? [] : Array.isArray(schema.type) ? schema.type : [schema.type];
  if (schema.type !== undefined && !declaredTypes.length) return invalid();
  const checks = declaredTypes.map(type => {
    if (typeof type !== 'string' || !Object.hasOwn(types, type)) return invalid();
    return types[type]!;
  });
  const required = schema.required === undefined ? [] : schema.required;
  if (!Array.isArray(required) || !required.every(key => typeof key === 'string')) return invalid();
  const properties = schema.properties === undefined ? {} : schema.properties;
  if (!isRecord(properties)) return invalid();
  const fields = new Map(Object.entries(properties).map(([key, child]) => [key, compileInputSchema(child)]));
  const additional = compileInputSchema(schema.additionalProperties === undefined ? true : schema.additionalProperties);
  const items = schema.items === undefined ? undefined : compileInputSchema(schema.items);
  if (schema.enum !== undefined && !Array.isArray(schema.enum)) return invalid();
  const choices = schema.enum && new Set(schema.enum.map(canonicalJson));
  const constant = Object.hasOwn(schema, 'const') ? canonicalJson(schema.const) : undefined;
  if (BOUNDS.some(key => schema[key] !== undefined && (typeof schema[key] !== 'number' || !Number.isFinite(schema[key])))) return invalid();
  const bound = (key: (typeof BOUNDS)[number]) => schema[key] as number | undefined;
  const within = (n: number, min: number | undefined, max: number | undefined) => (min === undefined || n >= min) && (max === undefined || n <= max);
  return value => {
    if (typeof value === 'string' && !within([...value].length, bound('minLength'), bound('maxLength'))) return false;
    if (Array.isArray(value) && !within(value.length, bound('minItems'), bound('maxItems'))) return false;
    if (typeof value === 'number' && !within(value, bound('minimum'), bound('maximum'))) return false;
    if (checks.length && !checks.some(check => check(value))) return false;
    if (choices && !choices.has(canonicalJson(value))) return false;
    if (constant !== undefined && canonicalJson(value) !== constant) return false;
    if (Array.isArray(value) && items) return value.every(items);
    if (!isRecord(value)) return true;
    return required.every(key => Object.hasOwn(value, key))
      && Object.entries(value).every(([key, item]) => (fields.get(key) ?? additional)(item));
  };
}
