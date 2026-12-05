import type {
  EntranceAuditEntry,
  EntranceRecord,
  EntranceStar,
  EntranceStarRead,
  EntranceStore,
  PublishedOutline,
} from '../ports';

/**
 * The entrance store in memory (D25, D165): the unit tests' adapter, held to Postgres by
 * `tests/entrance-store-contract.ts`. Transactions run one at a time, as the row lock gives in Postgres, and a throw
 * rolls the records, the stars and their audit rows back. The people of the installation are the test's own
 * (`person`), as the people table is in Postgres, for an erasure to find.
 */
export interface MemoryEntranceStore extends EntranceStore {
  audit: EntranceAuditEntry[];
  /** A person of the installation, active or deactivated, as the directory has pushed them. */
  person(id: string, enabled: boolean): void;
}
/** A record's published outline, or undefined while nothing of it is published. */
const outlineOf = (r: EntranceRecord): PublishedOutline | undefined =>
  r.published && r.publishedRevision !== null
    ? {
        id: r.id,
        slug: r.slug,
        revision: r.publishedRevision,
        name: r.published.name,
        audience: structuredClone(r.published.audience),
        editors: structuredClone(r.editors),
        views: structuredClone(r.published.views),
        pages: (r.published.pages ?? []).map(page => ({ key: page.key, slug: page.slug, title: page.title })),
      }
    : undefined;
export function memoryEntranceStore(): MemoryEntranceStore {
  const people = new Map<string, boolean>();
  let records = new Map<string, EntranceRecord>();
  // The stars in the order they were added, as the position Postgres gives each new one.
  let stars: EntranceStar[] = [];
  let queue: Promise<unknown> = Promise.resolve();
  const bySlug = (slug: string) => [...records.values()].find(r => r.slug === slug);
  const starsOf = (person: string): EntranceStarRead[] =>
    stars.flatMap(star => {
      const entrance = star.person === person ? records.get(star.entrance) : undefined;
      return entrance ? [{ ...star, slug: entrance.slug }] : [];
    });
  const outlinesOf = (ids: readonly string[]) =>
    [...new Set(ids)].flatMap(id => {
      const record = records.get(id);
      const outline = record && outlineOf(record);
      return outline ? [outline] : [];
    });
  const self: MemoryEntranceStore = {
    audit: [],
    person(id, enabled) {
      people.set(id, enabled);
    },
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
          editors: structuredClone(r.editors),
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
            editors: structuredClone(found.editors),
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
    async stars(person, limit) {
      return starsOf(person).slice(0, Math.max(0, limit));
    },
    async outlines(ids) {
      return outlinesOf(ids);
    },
    async outline(slug) {
      const found = bySlug(slug);
      return found && outlineOf(found);
    },
    transaction(fn) {
      const run = queue.then(async () => {
        const before = { records: new Map(records), stars: [...stars], audit: self.audit.length };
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
              stars = stars.filter(star => star.entrance !== id);
            },
            stars: async person => starsOf(person),
            outlines: async ids => outlinesOf(ids),
            hold: async entrance => records.has(entrance),
            star: async star => {
              if (!records.has(star.entrance)) throw new Error('No entrance has this id.');
              const there = stars.some(
                s => s.person === star.person && s.entrance === star.entrance && s.ref === star.ref,
              );
              if (there) return false;
              stars = [...stars, { ...star }];
              return true;
            },
            unstar: async (person, entrance, ref) => {
              const kept = stars.filter(s => !(s.person === person && s.entrance === entrance && s.ref === ref));
              const removed = kept.length !== stars.length;
              stars = kept;
              return removed;
            },
            lockPersonForErasure: async person => people.get(person),
            eraseStars: async person => {
              const kept = stars.filter(s => s.person !== person);
              const erased = stars.length - kept.length;
              stars = kept;
              return erased;
            },
            audit: async entry => {
              self.audit.push(structuredClone(entry));
            },
          });
        } catch (error) {
          records = before.records;
          stars = before.stars;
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
