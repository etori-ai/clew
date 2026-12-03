import type { EntranceAuditEntry, EntranceRecord, EntranceStore } from '../ports';

/**
 * The entrance store in memory (D25, D165): the unit tests' adapter, held to Postgres by
 * `tests/entrance-store-contract.ts`. Transactions run one at a time, as the row lock gives in Postgres, and a throw
 * rolls the records and their audit rows back.
 */
export interface MemoryEntranceStore extends EntranceStore {
  audit: EntranceAuditEntry[];
}
export function memoryEntranceStore(): MemoryEntranceStore {
  let records = new Map<string, EntranceRecord>();
  let queue: Promise<unknown> = Promise.resolve();
  const bySlug = (slug: string) => [...records.values()].find(r => r.slug === slug);
  const self: MemoryEntranceStore = {
    audit: [],
    async list() {
      return [...records.values()].sort((a, b) => (a.slug < b.slug ? -1 : 1)).map(r => structuredClone(r));
    },
    async editors() {
      return [...records.values()]
        .sort((a, b) => (a.slug < b.slug ? -1 : 1))
        .map(r => ({ id: r.id, slug: r.slug, editors: structuredClone(r.editors) }));
    },
    async listing() {
      return [...records.values()]
        .sort((a, b) => (a.slug < b.slug ? -1 : 1))
        .map(r => ({
          id: r.id,
          slug: r.slug,
          published:
            r.published && r.publishedRevision !== null
              ? {
                  name: r.published.name,
                  ...(r.published.line !== undefined ? { line: r.published.line } : {}),
                  audience: structuredClone(r.published.audience),
                  revision: r.publishedRevision,
                }
              : null,
        }));
    },
    async published(slug) {
      const found = bySlug(slug);
      return found?.published && found.publishedRevision !== null
        ? {
            id: found.id,
            slug: found.slug,
            revision: found.publishedRevision,
            document: structuredClone(found.published),
            publishedAt: found.publishedAt,
          }
        : undefined;
    },
    async summaries() {
      return [...records.values()]
        .sort((a, b) => (a.slug < b.slug ? -1 : 1))
        .map(r => ({
          id: r.id,
          slug: r.slug,
          editors: structuredClone(r.editors),
          publishKept: r.publishKept,
          draftRevision: r.draftRevision,
          publishedRevision: r.publishedRevision,
          updatedAt: r.updatedAt,
          publishedAt: r.publishedAt,
          name: r.draft.name,
          ...(r.draft.line !== undefined ? { line: r.draft.line } : {}),
          audience: structuredClone(r.draft.audience),
          views: r.draft.views.map(v => ({ name: v.name, opensFirstFor: structuredClone(v.opensFirstFor) })),
          kinds: r.draft.views.flatMap(v => v.sections.flatMap(s => s.items.map(i => i.kind))),
        }));
    },
    async read(slug) {
      const found = bySlug(slug);
      return found && structuredClone(found);
    },
    transaction(fn) {
      const run = queue.then(async () => {
        const before = { records: new Map(records), audit: self.audit.length };
        try {
          return await fn({
            read: async slug => {
              const found = bySlug(slug);
              return found && structuredClone(found);
            },
            insert: async record => {
              if (bySlug(record.slug) || records.has(record.id)) return false;
              records.set(record.id, structuredClone(record));
              return true;
            },
            write: async record => {
              if (records.has(record.id)) records.set(record.id, structuredClone(record));
            },
            remove: async id => {
              records.delete(id);
            },
            audit: async entry => {
              self.audit.push(structuredClone(entry));
            },
          });
        } catch (error) {
          records = before.records;
          self.audit.length = before.audit;
          throw error;
        }
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
  return self;
}
