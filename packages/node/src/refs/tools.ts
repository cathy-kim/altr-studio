import type { ReferenceStore } from './import.ts';

export function referenceTools(store: ReferenceStore, scope: string) {
  return {
    list_references: () => store.list(scope),
    read_reference: (args: { id: string; pages?: [number, number]; maxChars: number }) => store.read(args.id, args),
  };
}
