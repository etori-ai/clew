import { entranceEditorSettings } from '@clew/contracts/entrances';
import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext } from '@clew/contracts';
import type { EntranceDocument, EntranceItem } from '@clew/contracts/entrances';
import { audiencedActorOf, inAudience } from '../../packages/connectors/src/index';
import { InputError } from '../../apps/server/src/context';
import { memoryEntranceStore } from '../../apps/server/src/modules/entrances/adapters/memory';
import type { EntranceCatalogue, EntranceReach } from '../../apps/server/src/modules/entrances/ports';
import {
  ASSISTANTS_KEPT_MS,
  EDITORS_NAMED,
  NOT_OFFERED,
  entranceUsecases,
  unpublishable,
} from '../../apps/server/src/modules/entrances/usecases';
import { compiledChecks } from '../../apps/server/src/modules/entrances/adapters/checks';

/**
 * What the review of the entrances' server side found (2026-12-02), each held here on the memory store with a catalogue
 * of the test's own: the assistants a reader is answered follow their groups and authority and never keep a source's
 * failure; an editor places only what they may use, placement by placement, and the audit row names each placement;
 * the governance is read once per answer; a stored draft that no longer fits is not published; a write that has
 * committed is answered even when a read after it fails; editors are named, never everyone; and whether a person keeps
 * an entrance is answered without reading a document.
 */
const T = '2026-12-02T08:00:00.000Z';
const persona = (
  id: string,
  unitId: string,
  more: { capabilities?: string[]; groups?: string[]; version?: string } = {},
): AuthenticatedContext => ({
  id,
  name: id,
  unitId,
  unitLabel: unitId,
  role: 'employee',
  organisationId: 'org',
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities: more.capabilities ?? [],
  ...(more.groups ? { groups: more.groups } : {}),
  authorizationVersion: more.version ?? 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: more.version ?? 'v1' }),
});
const admin = persona('mikael', 'unit-it', { capabilities: ['admin.entrances'], groups: ['ad:eneo'] });
const karin = persona('karin', 'unit-hr', { groups: ['ad:eneo'] });

function stack() {
  const store = memoryEntranceStore();
  let now = new Date(T);
  const calls = { assistants: 0, refresh: 0, views: 0 };
  const failing = { catalogue: false, names: false, reach: false };
  /** Whether a source of assistants fails on the next listing. */
  let sourceFails = false;
  const logs: unknown[][] = [];
  // The HR view is the administrator's alone; the Eneo assistant is for the group `ad:eneo` (its connector's audience).
  const catalogue: EntranceCatalogue = {
    refresh: async () => {
      calls.refresh++;
    },
    views: async p => {
      calls.views++;
      if (failing.catalogue) throw new Error('registry down');
      return [
        { capability: 'phonebook.directory', name: 'Telefonbok', connector: 'phonebook', source: 'Telefonboken' },
        ...(p.capabilities.includes('admin.entrances')
          ? [{ capability: 'hr.salaries', name: 'Löner', connector: 'hr', source: 'HR' }]
          : []),
      ];
    },
    figures: async () => [],
    figure: async () => undefined,
    actions: async () => [],
    assistants: async p => {
      calls.assistants++;
      const complete = !sourceFails;
      sourceFails = false;
      return {
        assistants:
          complete && p.groups?.includes('ad:eneo')
            ? [{ id: 'eneo:hr', name: 'HR-assistenten', connector: 'eneo', source: 'Eneo' }]
            : [],
        complete,
        // The source that failed is named only to a person who may have assistants from it.
        ...(!complete && p.groups?.includes('ad:eneo') ? { silent: [{ connector: 'eneo', source: 'Eneo' }] } : {}),
      };
    },
    inAudience: (audience, p) => inAudience(audience, audiencedActorOf(p)),
  };
  const reach: EntranceReach = {
    count: async (_audience, targets) => {
      if (failing.reach) throw new Error('directory down');
      return { of: 40, counts: targets.map(() => 0) };
    },
    anyone: async (_audience, targets) => {
      if (failing.reach) throw new Error('directory down');
      return { of: 40, anyone: targets.map(() => false) };
    },
  };
  let n = 0;
  const usecases = entranceUsecases({
    checks: compiledChecks(),
    store,
    catalogue,
    reach,
    names: {
      names: async ids => {
        if (failing.names) throw new Error('directory down');
        return { units: Object.fromEntries(ids.units.map(u => [u, `Enheten ${u}`])), groups: {} };
      },
    },
    clock: () => now,
    ids: () => `e${++n}`,
    log: (...line) => logs.push(line),
  });
  return {
    store,
    usecases,
    calls,
    failing,
    logs,
    failNextSource: () => {
      sourceFails = true;
    },
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}
const doc = (...items: EntranceItem[]): EntranceDocument => ({
  name: 'Chef',
  audience: { mode: 'all' },
  views: [{ key: 'v', name: 'V', opensFirstFor: { mode: 'all' }, sections: [{ key: 's', heading: 'S', items }] }],
});
const two = (first: EntranceItem[], second: EntranceItem[]): EntranceDocument => ({
  name: 'Chef',
  audience: { mode: 'all' },
  views: [
    { key: 'chef', name: 'Chef', opensFirstFor: { mode: 'all' }, sections: [{ key: 's', heading: 'S', items: first }] },
    {
      key: 'alla',
      name: 'Alla',
      opensFirstFor: { mode: 'all' },
      sections: [{ key: 't', heading: 'T', items: second }],
    },
  ],
});
const assistant: EntranceItem = { kind: 'assistant', key: 'a', id: 'eneo:hr' };
const salaries: EntranceItem = { kind: 'view', key: 'loner', capability: 'hr.salaries' };
/** Made by the administrator and kept by the HR unit, so Karin edits it. */
async function made(s: ReturnType<typeof stack>) {
  const created = await s.usecases.create(admin, { slug: 'chef', name: 'Chef' });
  await s.usecases.setEditors(admin, 'chef', {
    expected: entranceEditorSettings(created),
    editors: { mode: 'selected', units: ['unit-hr'] },
    publishKept: false,
  });
}
async function published(s: ReturnType<typeof stack>, document: EntranceDocument) {
  await made(s);
  const changed = await s.usecases.change(admin, 'chef', { id: 'e1', revision: 1, document });
  return s.usecases.publish(admin, 'chef', { id: changed.id, revision: changed.revision });
}

describe('the assistants kept for a reader', () => {
  test('are asked again when the reader’s groups change, or the version of their authority (review P1)', async () => {
    const s = stack();
    await published(s, doc(assistant));
    const inGroup = persona('hillevi', 'unit-skola', { groups: ['ad:eneo'] });
    expect((await s.usecases.assistants(inGroup, 'chef'))?.assistants.map(a => a.id)).toEqual(['eneo:hr']);
    const asked = s.calls.assistants;
    // Kept for the same person as they are.
    await s.usecases.assistants(inGroup, 'chef');
    expect(s.calls.assistants).toBe(asked);
    // Taken out of the group, her grant as it was: asked again, and the assistant is gone.
    const leftGroup = persona('hillevi', 'unit-skola', { groups: [] });
    expect((await s.usecases.assistants(leftGroup, 'chef'))?.assistants).toEqual([]);
    expect(s.calls.assistants).toBe(asked + 1);
    // A new version of her authority is asked again too.
    await s.usecases.assistants(persona('hillevi', 'unit-skola', { groups: ['ad:eneo'], version: 'v2' }), 'chef');
    expect(s.calls.assistants).toBe(asked + 2);
    // And the kept answer runs out.
    s.advance(ASSISTANTS_KEPT_MS + 1);
    await s.usecases.assistants(inGroup, 'chef');
    expect(s.calls.assistants).toBe(asked + 3);
  });
  test('an answer in which a source failed is used once and not kept', async () => {
    const s = stack();
    await published(s, doc(assistant));
    const reader = persona('hillevi', 'unit-skola', { groups: ['ad:eneo'] });
    s.failNextSource();
    expect((await s.usecases.assistants(reader, 'chef'))?.assistants).toEqual([]);
    const asked = s.calls.assistants;
    // Asked again at once, since the failure was not kept: the assistant is there.
    expect((await s.usecases.assistants(reader, 'chef'))?.assistants.map(a => a.id)).toEqual(['eneo:hr']);
    expect(s.calls.assistants).toBe(asked + 1);
  });
  test("an editor's check says that an assistant's system did not answer, and not that it is not for them", async () => {
    const s = stack();
    await published(s, doc(assistant));
    s.advance(ASSISTANTS_KEPT_MS + 1);
    s.failNextSource();
    expect((await s.usecases.draft(admin, 'chef')).items.a).toEqual({ resolves: false, silent: true, source: 'Eneo' });
    // Not kept: the next read asks again and the assistant is named.
    expect((await s.usecases.draft(admin, 'chef')).items.a).toEqual({
      resolves: true,
      name: 'HR-assistenten',
      source: 'Eneo',
    });
    // An editor outside the system's audience is told nothing of it, whether it answered or not.
    const outside = persona('karin', 'unit-hr', { groups: [] });
    s.advance(ASSISTANTS_KEPT_MS + 1);
    s.failNextSource();
    expect((await s.usecases.draft(outside, 'chef')).items.a).toEqual({ resolves: false });
  });
  test('an editor who has just lost an assistant may not place it from what was kept (review P1b)', async () => {
    const s = stack();
    await made(s);
    await s.usecases.offers(karin, 'chef');
    const karinOut = persona('karin', 'unit-hr', { groups: [] });
    const refused = await s.usecases
      .change(karinOut, 'chef', { id: 'e1', revision: 1, document: doc(assistant) })
      .catch(e => e);
    expect(refused).toBeInstanceOf(InputError);
    expect((refused as Error).message).toBe(NOT_OFFERED);
  });
});

describe('an editor places only what they may use, placement by placement', () => {
  test('a second placement of a thing they may not use is refused, though another editor placed it (review P2)', async () => {
    const s = stack();
    await made(s);
    const phonebook: EntranceItem = { kind: 'view', key: 'tel', capability: 'phonebook.directory' };
    const placed = await s.usecases.change(admin, 'chef', {
      id: 'e1',
      revision: 1,
      document: two([salaries], [phonebook]),
    });
    expect((await s.usecases.draft(karin, 'chef')).items.loner).toEqual({ resolves: false });
    const audited = s.store.audit.length;
    for (const copy of [
      two([salaries], [phonebook, { ...salaries, key: 'loner-2' }]),
      // A key that pointed at something else made to point at it.
      two([salaries], [{ kind: 'view', key: 'tel', capability: 'hr.salaries' }]),
    ]) {
      const refused = await s.usecases
        .change(karin, 'chef', { id: placed.id, revision: placed.revision, document: copy })
        .catch(e => e);
      expect((refused as Error).message).toBe(NOT_OFFERED);
    }
    expect(s.store.audit).toHaveLength(audited);
    // What she may use she places, and what the administrator placed stays as it is, moved or not.
    const moved = await s.usecases.change(karin, 'chef', {
      id: placed.id,
      revision: placed.revision,
      document: two([], [salaries, phonebook, { ...phonebook, key: 'tel-2' }]),
    });
    expect(moved.revision).toBe(placed.revision + 1);
  });
  test('the audit row names the reference of every placement added or removed, a second of one thing included', async () => {
    const s = stack();
    await made(s);
    const first = await s.usecases.change(admin, 'chef', { id: 'e1', revision: 1, document: two([salaries], []) });
    const second = await s.usecases.change(admin, 'chef', {
      id: first.id,
      revision: first.revision,
      document: two(
        [salaries],
        [
          { ...salaries, key: 'loner-2' },
          { ...salaries, key: 'loner-3' },
        ],
      ),
    });
    expect(s.store.audit.at(-1)!.details).toMatchObject({
      added: ['view:hr.salaries', 'view:hr.salaries'],
      removed: [],
      kinds: ['view'],
    });
    await s.usecases.change(admin, 'chef', {
      id: second.id,
      revision: second.revision,
      document: two(
        [],
        [
          { ...salaries, key: 'loner-2' },
          { kind: 'view', key: 'loner-3', capability: 'phonebook.directory' },
        ],
      ),
    });
    expect(s.store.audit.at(-1)!.details).toMatchObject({
      added: ['view:phonebook.directory'],
      removed: ['view:hr.salaries', 'view:hr.salaries'],
    });
  });
});

describe('the governance is read once per answer', () => {
  test('before the reads of a reader’s page, of the offers and of the draft’s checks', async () => {
    const s = stack();
    const doc1 = doc({ kind: 'view', key: 'tel', capability: 'phonebook.directory' });
    await published(s, doc1);
    for (const [name, run] of [
      ['reader', () => s.usecases.read(persona('hillevi', 'unit-skola'), 'chef')],
      ['offers', () => s.usecases.offers(karin, 'chef')],
      ['draft', () => s.usecases.draft(karin, 'chef')],
    ] as const) {
      const before = s.calls.refresh;
      await run();
      expect([name, s.calls.refresh - before]).toEqual([name, 1]);
    }
  });
});

describe('publishing reads the draft as it is stored', () => {
  test('a stored draft that no longer fits the contract, or breaks a rule of the document, is not published', async () => {
    for (const [broken, problem] of [
      // Two items with one key: a rule the contract cannot say.
      [
        doc(
          { kind: 'view', key: 'x', capability: 'phonebook.directory' },
          { kind: 'link', key: 'x', address: 'https://a.example', name: 'A' },
        ),
        'Två delar av ingången har samma nyckel.',
      ],
      // A field the contract does not know.
      [{ ...doc(), colour: 'röd' } as unknown as EntranceDocument, undefined],
    ] as const) {
      const s = stack();
      await made(s);
      const record = (await s.store.read('chef'))!;
      await s.store.transaction(tx => tx.write({ ...record, draft: broken, draftRevision: 2 }));
      const audited = s.store.audit.length;
      const refused = await s.usecases.publish(admin, 'chef', { id: 'e1', revision: 2 }).catch(e => e);
      expect(refused).toBeInstanceOf(InputError);
      expect((refused as Error).message).toBe(unpublishable(problem));
      expect((await s.store.read('chef'))!.published).toBeNull();
      expect(s.store.audit).toHaveLength(audited);
    }
    expect(unpublishable(undefined)).toBe(
      'Utkastet kan inte publiceras som det är sparat. Spara det igen och publicera sedan.',
    );
  });
});

describe('a write that has committed is answered', () => {
  test('a failing catalogue, reach or directory after the commit leaves out what it would add, and the log says so', async () => {
    const s = stack();
    await made(s);
    // The catalogue and the directory stop answering once the change has committed, not before its own check.
    const transaction = s.store.transaction.bind(s.store);
    s.store.transaction = (async fn => {
      const out = await transaction(fn);
      s.failing.catalogue = true;
      s.failing.names = true;
      s.store.transaction = transaction;
      return out;
    }) as typeof s.store.transaction;
    const saved = await s.usecases.change(admin, 'chef', {
      id: 'e1',
      revision: 1,
      document: {
        ...doc({ kind: 'view', key: 'tel', capability: 'phonebook.directory' }),
        audience: { mode: 'selected', units: ['unit-hr'] },
      },
    });
    // Saved, with its audit row; answered with no checks and no names.
    expect(saved.revision).toBe(2);
    expect(saved.items).toEqual({});
    expect(saved.names).toEqual({ units: {}, groups: {} });
    expect(s.store.audit.at(-1)!.action).toBe('entrance.change');
    expect(s.logs.map(line => (line[1] as { part: string }).part).sort()).toEqual(['checks', 'names']);
    expect(JSON.stringify(s.logs)).not.toContain('karin');
    // The reach alone failing leaves the checks, without saying any is for nobody.
    s.failing.catalogue = false;
    s.failing.names = false;
    s.failing.reach = true;
    const published = await s.usecases.publish(admin, 'chef', { id: 'e1', revision: 2 });
    expect(published.publishedRevision).toBe(2);
    expect(published.items).toEqual({ tel: { resolves: true, name: 'Telefonbok', source: 'Telefonboken' } });
    // A read that is no write fails as it did: there is nothing to retry against.
    s.failing.catalogue = true;
    await expect(s.usecases.draft(admin, 'chef')).rejects.toThrow('registry down');
  });
});

describe('editors are named', () => {
  test('everyone may not keep an entrance; roles, units, groups, and none, may', async () => {
    const s = stack();
    await s.usecases.create(admin, { slug: 'chef', name: 'Chef' });
    const audited = s.store.audit.length;
    const refused = await s.usecases
      .setEditors(admin, 'chef', {
        expected: entranceEditorSettings(await s.usecases.draft(admin, 'chef')),
        editors: { mode: 'all' },
        publishKept: false,
      })
      .catch(e => e);
    expect(refused).toBeInstanceOf(InputError);
    expect((refused as Error).message).toBe(EDITORS_NAMED);
    expect(s.store.audit).toHaveLength(audited);
    // What the page sends with every part taken away: selected, with nothing in it.
    const none = await s.usecases.setEditors(admin, 'chef', {
      expected: entranceEditorSettings(await s.usecases.draft(admin, 'chef')),
      editors: { mode: 'selected', roles: [], units: [], groups: [] },
      publishKept: false,
    });
    expect(none.editors).toEqual({ mode: 'selected', roles: [], units: [], groups: [] });
    const roles = await s.usecases.setEditors(admin, 'chef', {
      expected: entranceEditorSettings(await s.usecases.draft(admin, 'chef')),
      editors: { mode: 'selected', roles: ['manager'], units: ['unit-hr'], groups: ['ad:hr'] },
      publishKept: true,
    });
    expect(roles.editors).toMatchObject({ roles: ['manager'] });
  });
});

describe('whether a person keeps an entrance', () => {
  test('is answered from who keeps each, and a person who keeps none is listed none without a document read', async () => {
    const s = stack();
    await made(s);
    // Whole documents are read by `list`, the rows of Administration › Ingångar by `summaries`.
    let lists = 0;
    let summaries = 0;
    const list = s.store.list.bind(s.store);
    s.store.list = async () => {
      lists++;
      return list();
    };
    const summarised = s.store.summaries.bind(s.store);
    s.store.summaries = async () => {
      summaries++;
      return summarised();
    };
    const nobody = persona('hassan', 'unit-omsorg');
    expect(await s.usecases.keeps(nobody)).toBe(false);
    expect(await s.usecases.list(nobody)).toEqual({
      entrances: [],
      mayCreate: false,
      names: { units: {}, groups: {} },
    });
    expect(await s.usecases.keeps(karin)).toBe(true);
    expect(await s.usecases.keeps(admin)).toBe(true);
    expect([lists, summaries]).toEqual([0, 0]);
    // An editor's list reads the summaries of what is kept, never a document.
    expect((await s.usecases.list(karin)).entrances.map(e => e.slug)).toEqual(['chef']);
    expect([lists, summaries]).toEqual([0, 1]);
  });
});
