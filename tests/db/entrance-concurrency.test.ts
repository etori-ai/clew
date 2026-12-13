import { entranceEditorSettings } from '@clew/contracts/entrances';
import { afterAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import type { AuthenticatedContext } from '../../packages/contracts/src/index';
import type { EntranceDocument } from '../../packages/contracts/src/entrances';
import { audiencedActorOf, inAudience } from '../../packages/connectors/src/index';
import { database, schema } from '../../packages/db/src/index';
import { postgresEntranceStore } from '../../apps/server/src/modules/entrances/adapters/postgres';
import { EntranceConflictError, entranceUsecases } from '../../apps/server/src/modules/entrances/usecases';
import { compiledChecks } from '../../apps/server/src/modules/entrances/adapters/checks';

/**
 * Two editors at once on PostgreSQL, through the use cases (D165): changes and a publish made against one revision of
 * the draft run one after the other under the row's lock, so exactly one of them is written with its audit row and
 * every other is refused as made against a draft saved since; nothing is half written and no revision is reused.
 */
const run = randomUUID().slice(0, 8);
const slugs: string[] = [];
let n = 0;
const entrances = entranceUsecases({
  checks: compiledChecks(),
  store: postgresEntranceStore(),
  catalogue: {
    views: async () => [
      { capability: 'phonebook.directory', name: 'Telefonbok', connector: 'phonebook', source: 'Telefonboken' },
    ],
    figures: async () => [],
    figure: async () => undefined,
    actions: async () => [],
    assistants: async () => ({ assistants: [], complete: true }),
    inAudience: (audience, p) => inAudience(audience, audiencedActorOf(p)),
  },
  clock: () => new Date(),
  ids: () => `concurrency-${run}-${++n}`,
});
const persona = (id: string, capabilities: string[] = []): AuthenticatedContext => ({
  id,
  name: id,
  unitId: 'unit-hr',
  unitLabel: 'HR',
  role: 'employee',
  organisationId: 'test',
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities,
  authorizationVersion: 'v',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v' }),
});
const admin = persona('mikael', ['admin.entrances']);
const karin = persona('karin');
const anna = persona('anna');
const document = (name: string): EntranceDocument => ({
  name,
  audience: { mode: 'all' },
  views: [
    {
      key: 'v',
      name: 'V',
      opensFirstFor: { mode: 'all' },
      sections: [{ key: 's', heading: 'S', items: [{ kind: 'view', key: 'tel', capability: 'phonebook.directory' }] }],
    },
  ],
});
async function made() {
  const slug = `samtidigt-${run}-${slugs.length}`;
  slugs.push(slug);
  const created = await entrances.create(admin, { slug, name: 'Start' });
  await entrances.setEditors(admin, slug, {
    expected: entranceEditorSettings(created),
    editors: { mode: 'selected', units: ['unit-hr'] },
    publishKept: false,
  });
  return created;
}
const auditOf = async (slug: string) => {
  const [row] = await database()
    .select({ id: schema.entrances.id })
    .from(schema.entrances)
    .where(eq(schema.entrances.slug, slug));
  return database()
    .select()
    .from(schema.audit)
    .where(eq(schema.audit.subject, 'entrance:' + row!.id));
};
afterAll(async () => {
  const rows = await database()
    .select({ id: schema.entrances.id })
    .from(schema.entrances)
    .where(inArray(schema.entrances.slug, slugs));
  if (rows.length)
    await database()
      .delete(schema.audit)
      .where(
        inArray(
          schema.audit.subject,
          rows.map(r => 'entrance:' + r.id),
        ),
      );
  await database().delete(schema.entrances).where(inArray(schema.entrances.slug, slugs));
});

describe('changes and a publish against one revision at once', () => {
  test('only one administrator can replace the editor settings they both read', async () => {
    const { slug } = await made();
    const first = await entrances.draft(admin, slug);
    const expected = entranceEditorSettings(first);
    const secondAdmin = persona('second-admin', ['admin.entrances']);
    const proposed = [
      { editors: first.editors, publishKept: true },
      { editors: { mode: 'selected' as const, groups: ['hr'] }, publishKept: false },
    ];
    const results = await Promise.allSettled(
      proposed.map((settings, index) =>
        entrances.setEditors(index === 0 ? admin : secondAdmin, slug, { expected, ...settings }),
      ),
    );
    const winner = results.findIndex(r => r.status === 'fulfilled');
    expect(winner).toBeGreaterThanOrEqual(0);
    expect(results[1 - winner]).toMatchObject({ status: 'rejected', reason: expect.any(EntranceConflictError) });
    expect(await entrances.draft(admin, slug)).toMatchObject(proposed[winner]!);
    expect((await auditOf(slug)).filter(row => row.action === 'entrance.editors')).toHaveLength(2);
  });
  test('of three changes against one revision exactly one is written; the others are told the draft was saved since', async () => {
    const { slug, id } = await made();
    const results = await Promise.allSettled(
      ['Ett', 'Två', 'Tre'].map((name, i) =>
        entrances.change([karin, anna, admin][i]!, slug, { id: id, revision: 1, document: document(name) }),
      ),
    );
    const written = results.filter(r => r.status === 'fulfilled');
    expect(written).toHaveLength(1);
    for (const r of results.filter(r => r.status === 'rejected'))
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(EntranceConflictError);
    const draft = await entrances.draft(admin, slug);
    expect(draft.revision).toBe(2);
    expect(draft.draft.name).toBe((written[0] as PromiseFulfilledResult<{ draft: EntranceDocument }>).value.draft.name);
    expect((await auditOf(slug)).filter(a => a.action === 'entrance.change')).toHaveLength(1);
  });
  test('a change and a publish against one revision: the change is written, and what is published is the revision that was the draft', async () => {
    const { slug, id } = await made();
    const first = await entrances.change(karin, slug, { id: id, revision: 1, document: document('Första') });
    const [changed, published] = await Promise.allSettled([
      entrances.change(anna, slug, { id: first.id, revision: first.revision, document: document('Andra') }),
      entrances.publish(karin, slug, { id: first.id, revision: first.revision }),
    ]);
    // Publishing leaves the draft's revision as it is, so the change is written in either order.
    expect(changed.status).toBe('fulfilled');
    const now = await entrances.draft(admin, slug);
    expect(now).toMatchObject({ revision: first.revision + 1, changed: true });
    expect(now.draft.name).toBe('Andra');
    const record = (await postgresEntranceStore().read(slug))!;
    if (published.status === 'fulfilled') {
      // Published first: what readers have is the revision that was published, never the change after it.
      expect(record).toMatchObject({ publishedRevision: first.revision });
      expect(record.published?.name).toBe('Första');
    } else {
      // Changed first: the publish was made against a draft saved since, and nothing is published.
      expect((published as PromiseRejectedResult).reason).toBeInstanceOf(EntranceConflictError);
      expect(record).toMatchObject({ publishedRevision: null, published: null });
    }
    const actions = (await auditOf(slug)).map(a => a.action).sort();
    expect(actions).toEqual(
      [
        'entrance.create',
        'entrance.editors',
        'entrance.change',
        'entrance.change',
        ...(published.status === 'fulfilled' ? ['entrance.publish'] : []),
      ].sort(),
    );
  });
});
