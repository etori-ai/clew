import { afterAll, describe, expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { asc, eq, like } from 'drizzle-orm';
import type { AuthenticatedContext } from '@clew/contracts';
import { FAVOURITES_MAX, type EntranceDocument } from '@clew/contracts/entrances';
import { audiencedActorOf, inAudience } from '../../packages/connectors/src/index';
import { closeDatabase, database, schema } from '../../packages/db/src/index';
import { postgresEntranceStore } from '../../apps/server/src/modules/entrances/adapters/postgres';
import { compiledChecks } from '../../apps/server/src/modules/entrances/adapters/checks';
import type { EntranceStore } from '../../apps/server/src/modules/entrances/ports';
import { UnknownEntranceError, entranceUsecases } from '../../apps/server/src/modules/entrances/usecases';
import { entranceStoreContract } from '../entrance-store-contract';

/**
 * The entrance store contract against Postgres (D25, D165). `bun run test:db` inside the devcontainer. Every id and
 * address name this run writes carries a prefix of its own, and so does every person it makes for a star, so an entrance
 * or a person a developer has made is never touched.
 */
if (!process.env.DATABASE_URL)
  throw new Error('DATABASE_URL is not set. Run `bun run test:db` inside the devcontainer.');
const prefix = `test-${Math.random().toString(36).slice(2, 8)}-`;
afterAll(async () => {
  await database()
    .delete(schema.audit)
    .where(like(schema.audit.subject, `entrance:${prefix}%`));
  await database()
    .delete(schema.audit)
    .where(like(schema.audit.subject, `person:${prefix}%`));
  // A person's stars go with the person, and an entrance's with the entrance.
  await database()
    .delete(schema.people)
    .where(like(schema.people.id, `${prefix}%`));
  await database()
    .delete(schema.personChanges)
    .where(like(schema.personChanges.personId, `${prefix}%`));
  await database()
    .delete(schema.entrances)
    .where(like(schema.entrances.id, `${prefix}%`));
  await closeDatabase();
});
/** A person of the installation, as the directory pushes one, whose id a star may name. */
async function person(id: string, enabled = true) {
  await database().insert(schema.people).values({ id, organisationId: 'test-org', name: 'Testperson', enabled });
  return id;
}
let n = 0;
entranceStoreContract('postgres', async () => {
  const run = `${prefix}${++n}-`;
  return {
    store: postgresEntranceStore(),
    own: name => run + name,
    person: name => person(run + 'person-' + name),
    deactivate: async id => {
      await database().update(schema.people).set({ enabled: false }).where(eq(schema.people.id, id));
    },
    audit: async subject =>
      (
        await database()
          .select()
          .from(schema.audit)
          .where(eq(schema.audit.subject, subject))
          .orderBy(asc(schema.audit.id))
      ).map(a => ({ actor: a.actor, action: a.action, subject: a.subject, details: a.details })),
  };
});

describe('postgres entrance stars', () => {
  test("a person removed from the installation takes their stars with them, and a star moves the person's revision", async () => {
    const store = postgresEntranceStore();
    const run = `${prefix}gone-`;
    const [hillevi, otto] = [await person(run + 'hillevi'), await person(run + 'otto')];
    const T = '2026-12-02T08:00:00.000Z';
    const counter = async (id: string) =>
      (await database().select().from(schema.personChanges).where(eq(schema.personChanges.personId, id)))[0]?.content ??
      0;
    const before = await counter(hillevi);
    await store.transaction(async tx => {
      await tx.insert({
        id: run + 'entrance',
        slug: run + 'entrance',
        draft: { name: 'Chef', audience: { mode: 'all' }, views: [] },
        draftRevision: 1,
        published: null,
        publishedRevision: null,
        editors: { mode: 'selected' },
        publishKept: false,
        createdAt: T,
        updatedAt: T,
        publishedAt: null,
      });
      await tx.star({ person: hillevi, entrance: run + 'entrance', ref: 'view:phonebook.search', starredAt: T });
      await tx.star({ person: otto, entrance: run + 'entrance', ref: 'view:phonebook.search', starredAt: T });
    });
    // The change signal (D46): her Start and the entrance's stars are drawn again.
    expect(await counter(hillevi)).toBeGreaterThan(before);
    await database().delete(schema.people).where(eq(schema.people.id, hillevi));
    expect(await store.stars(hillevi, FAVOURITES_MAX)).toEqual([]);
    expect((await store.stars(otto, FAVOURITES_MAX)).map(s => s.ref)).toEqual(['view:phonebook.search']);
  });
});

describe('postgres entrance stars through the use cases', () => {
  const T = '2026-12-04T08:00:00.000Z';
  const doc: EntranceDocument = {
    name: 'Chef',
    audience: { mode: 'all' },
    views: [
      {
        key: 'chef',
        name: 'Chef',
        opensFirstFor: { mode: 'all' },
        sections: [
          {
            key: 'lankar',
            heading: 'Länkar',
            items: [
              { kind: 'link', key: 'media', address: 'https://kompetens.example.se/media', name: 'Media' },
              { kind: 'link', key: 'kurs', address: 'https://kompetens.example.se/kurs', name: 'Kurs' },
            ],
          },
        ],
      },
    ],
  };
  /** A published entrance of the run's own, written as the store keeps one. */
  const published = (store: EntranceStore, id: string) =>
    store.transaction(tx =>
      tx.insert({
        id,
        slug: id,
        draft: doc,
        draftRevision: 1,
        published: doc,
        publishedRevision: 1,
        editors: { mode: 'selected' },
        publishKept: false,
        createdAt: T,
        updatedAt: T,
        publishedAt: T,
      }),
    );
  const usecasesOn = (store: EntranceStore) =>
    entranceUsecases({
      store,
      checks: compiledChecks(),
      catalogue: {
        views: async () => [],
        figures: async () => [],
        figure: async () => undefined,
        actions: async () => [],
        assistants: async () => ({ assistants: [], complete: true }),
        inAudience: (audience, p) => inAudience(audience, audiencedActorOf(p)),
      },
      clock: () => new Date(T),
      ids: () => 'unused',
    });
  const persona = (id: string): AuthenticatedContext => ({
    id,
    name: id,
    unitId: 'unit',
    unitLabel: 'unit',
    role: 'employee',
    organisationId: 'test-org',
    principal: { id: 'person:' + id, kind: 'person' },
    capabilities: [],
    authorizationVersion: 'v1',
    sessionBinding: 'test',
    expiresAt: '2099-01-01T00:00:00.000Z',
    authorize: async () => ({ version: 'v1' }),
  });
  const auditOf = async (subject: string) =>
    (
      await database()
        .select({ actor: schema.audit.actor, action: schema.audit.action, details: schema.audit.details })
        .from(schema.audit)
        .where(eq(schema.audit.subject, subject))
        .orderBy(asc(schema.audit.id))
    ).map(a => [a.actor, a.action, a.details]);

  test('an entrance removed between the check and the star answers as an address nobody made, writing nothing', async () => {
    const run = `${prefix}race-`;
    const hillevi = await person(run + 'hillevi');
    const store = postgresEntranceStore();
    await published(store, run + 'chef');
    // The removal commits after the entrance was read for the star and before the star's transaction begins.
    const racing: EntranceStore = {
      ...store,
      transaction: async fn => {
        await store.transaction(tx => tx.remove(run + 'chef'));
        return store.transaction(fn);
      },
    };
    await expect(
      usecasesOn(racing).setFavourite(persona(hillevi), {
        entrance: run + 'chef',
        ref: 'link:https://kompetens.example.se/media',
        starred: true,
      }),
    ).rejects.toThrow(UnknownEntranceError);
    expect(await store.stars(hillevi, FAVOURITES_MAX)).toEqual([]);
    expect(await auditOf('entrance:' + run + 'chef')).toEqual([]);
  });

  test("an operator's script erases a deactivated person's stars, keeps the person's row and writes one row of counts", async () => {
    const run = `${prefix}erase-`;
    const hillevi = await person(run + 'hillevi');
    const active = await person(run + 'active');
    const store = postgresEntranceStore();
    const usecases = usecasesOn(store);
    await published(store, run + 'chef');
    for (const ref of ['link:https://kompetens.example.se/media', 'link:https://kompetens.example.se/kurs'])
      await usecases.setFavourite(persona(hillevi), { entrance: run + 'chef', ref, starred: true });
    await usecases.setFavourite(persona(active), {
      entrance: run + 'chef',
      ref: 'link:https://kompetens.example.se/media',
      starred: true,
    });
    const script = (id: string, ...more: string[]) => {
      const result = Bun.spawnSync(
        [process.execPath, join(import.meta.dir, '../../scripts/entrances-erase.ts'), '--person', id, ...more],
        {
          env: { ...process.env, MASTER_KEY: process.env.MASTER_KEY ?? randomBytes(32).toString('base64') },
          stdout: 'pipe',
          stderr: 'pipe',
        },
      );
      return { code: result.exitCode, out: result.stdout.toString().trim(), err: result.stderr.toString().trim() };
    };
    // Still active: refused, nothing written and nothing audited.
    expect(script(hillevi, '--confirm')).toMatchObject({ code: 1 });
    expect(await auditOf('person:' + hillevi)).toEqual([]);
    expect(await store.stars(hillevi, FAVOURITES_MAX)).toHaveLength(2);
    // Without --confirm nothing is asked.
    expect(script(hillevi).code).toBe(2);
    // The directory deactivates her; the operator erases.
    await database().update(schema.people).set({ enabled: false }).where(eq(schema.people.id, hillevi));
    const erased = script(hillevi, '--confirm');
    expect(erased).toEqual({
      code: 0,
      out: `Erased person "${hillevi}" from the entrances: 2 stars removed. Audited as person:${hillevi}.`,
      err: '',
    });
    expect(await store.stars(hillevi, FAVOURITES_MAX)).toEqual([]);
    expect(await store.stars(active, FAVOURITES_MAX)).toHaveLength(1);
    expect(await auditOf('person:' + hillevi)).toEqual([['operator:cli', 'entrances.person_erased', { stars: 2 }]]);
    // The person's row stays, for every record that points at the id.
    expect(
      await database().select({ id: schema.people.id }).from(schema.people).where(eq(schema.people.id, hillevi)),
    ).toEqual([{ id: hillevi }]);
    // Run again, it finds nothing and still writes its row.
    expect(script(hillevi, '--confirm').out).toBe(
      `Person "${hillevi}" has no star on an entrance: nothing was changed. Audited as person:${hillevi}.`,
    );
    expect((await auditOf('person:' + hillevi)).map(row => row[2])).toEqual([{ stars: 2 }, { stars: 0 }]);
  }, 120_000);
});
