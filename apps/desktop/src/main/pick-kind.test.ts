import { describe, expect, test } from 'vitest';
import { IMPORT_EXTENSIONS, importExtensions, importKindOf } from './pick-kind.ts';

describe('importKindOf', () => {
  test('a folder is a pack folder', () => {
    expect(importKindOf('/x/mail', true)).toBe('folder');
  });

  test('.ocpack files are ocpack, in any case', () => {
    expect(importKindOf('/x/mail-0.1.0.ocpack', false)).toBe('ocpack');
    expect(importKindOf('/x/MAIL.OCPACK', false)).toBe('ocpack');
  });

  test('other files are character cards', () => {
    expect(importKindOf('/x/a.png', false)).toBe('card');
    expect(importKindOf('/x/a.json', false)).toBe('card');
  });

  test('the dialog offers .ocpack too', () => {
    expect(IMPORT_EXTENSIONS).toEqual(['ocpack', 'json', 'png']);
  });

  test('a build that cannot convert character cards offers only .ocpack', () => {
    expect(importExtensions(false)).toEqual(['ocpack']);
    expect(importExtensions(true)).toEqual(['ocpack', 'json', 'png']);
  });
});
