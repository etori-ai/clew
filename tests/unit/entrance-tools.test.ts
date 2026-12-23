import { entranceEditorSettings } from '@clew/contracts/entrances';
import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext } from '@clew/contracts';
import {
  EntranceAdminViewSchema,
  EntranceOffersSchema,
  EntranceReadingSchema,
  EntranceToolsSchema,
  entranceDocumentSchema,
  entranceItemRef,
  type EntranceDocument,
  type EntranceItem,
  type EntranceReadAssistant,
  type EntranceReading,
  type EntranceReadTool,
} from '@clew/contracts/entrances';
import { checkContract } from '@clew/contracts';
import { audiencedActorOf, inAudience, openGovernance } from '../../packages/connectors/src/index';
import { parseManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import type { ConnectorManifest } from '../../packages/connectors/src/protocol';
import { InputError } from '../../apps/server/src/context';
import { registryEntranceTools } from '../../apps/server/src/connectors/tools';
import { manifestLosses } from '../../apps/server/src/connectors/manifests';
import { memoryEntranceStore } from '../../apps/server/src/modules/entrances/adapters/memory';
import { compiledChecks } from '../../apps/server/src/modules/entrances/adapters/checks';
import { brokenPlacements, shownOfReading } from '../../apps/server/src/modules/entrances/domain';
import type { CatalogueTool, EntranceCatalogue } from '../../apps/server/src/modules/entrances/ports';
import { NOT_OFFERED, TOOLS_KEPT_MS, entranceUsecases } from '../../apps/server/src/modules/entrances/usecases';
import { createConnector, manifest } from '../../connectors/communication/connector.mjs';
import { memoryState } from '../../connectors/communication/state.mjs';
import { assertionFor, testJwks } from '../connector-authority';
import { FIXTURE_SECRET, fixtureConnectors } from '../fixture-connectors';
import { Registry } from '../registry';

/**
 * A tool as an item of an audience entrance (D178 item 2, D175 item 5, D179 item 2), on the memory store and a
 * catalogue of the test's own: offered to an editor from the sources' listing for them, with "Avgörs i Eneo" and no
 * count; placed only by an editor who may run it; resolved for a reader by its declaration, asked as the reader, and
 * not drawn for one who may not run it; kept a while per reader as the assistants are, and never from an answer in
 * which a source failed. Then the catalogue's tool reads over the registry and the communication fixture, and what a
 * connector's changed manifest breaks.
 */
const T = '2026-12-03T08:00:00.000Z';
const mailing: CatalogueTool = {
  id: 'communication:mailing',
  connector: 'communication',
  tool: 'mailing',
  name: 'Utskick',
  description: 'Ett brev till hushållen.',
  model: false,
  kept: false,
  source: 'Kommunikation',
};
const summary: CatalogueTool = {
  id: 'communication:summary',
  connector: 'communication',
  tool: 'summary',
  name: 'Sammanfatta en text',
  model: true,
  kept: true,
  source: 'Kommunikation',
};
/** Who may run each tool, by person id. */
const runs: Record<string, readonly string[]> = {
  'communication:mailing': ['mikael', 'karin', 'hillevi'],
  'communication:summary': ['mikael'],
};

function stack(sources?: ReturnType<typeof registered>) {
  const store = memoryEntranceStore();
  let now = new Date(T);
  let n = 0;
  const calls = { listed: 0, placed: [] as string[][] };
  let complete = true;
  const catalogue: EntranceCatalogue = {
    views: async () => [],
    figures: async () => [],
    figure: async () => undefined,
    actions: async () => [],
    assistants: async () => ({ assistants: [], complete: true }),
    tools: async p => {
      calls.listed++;
      return {
        tools: [mailing, summary]
          .filter(t => runs[t.id]!.includes(p.id))
          .map(t => ({ ...t, personal: t.id === 'communication:summary' })),
        complete: true,
      };
    },
    placedTools: async (p, ids) => {
      calls.placed.push([...ids]);
      const known = [mailing, summary].filter(t => ids.includes(t.id) && runs[t.id]!.includes(p.id));
      // A source that fails answers nothing, and says which of the tools asked it left unanswered.
      return complete
        ? { tools: known, complete }
        : { tools: [], complete, silent: ids.map(id => ({ id, source: 'Kommunikation' })) };
    },
    ...sources?.tools,
    refresh: async () => sources?.registry.refreshGovernance(),
    inAudience: (audience, p) => inAudience(audience, audiencedActorOf(p)),
  };
  const usecases = entranceUsecases({
    checks: compiledChecks(),
    store,
    catalogue,
    // A count says nothing of a tool, whatever the directory holds.
    reach: {
      count: async (_audience, targets) => ({ of: 40, counts: targets.map(() => 40) }),
      anyone: async (_audience, targets) => ({ of: 40, anyone: targets.map(() => true) }),
    },
    clock: () => now,
    ids: () => `e${++n}`,
  });
  const persona = (id: string, unitId: string, capabilities: string[] = []): AuthenticatedContext => ({
    id,
    name: id,
    unitId,
    unitLabel: unitId,
    role: 'employee',
    organisationId: 'org',
    principal: { id: 'person:' + id, kind: 'person' },
    capabilities,
    authorizationVersion: 'v1',
    sessionBinding: 'test',
    expiresAt: '2099-01-01T00:00:00.000Z',
    authorize: async () => ({ version: 'v1' }),
  });
  const people = {
    mikael: persona('mikael', 'unit-it', ['admin.entrances']),
    karin: persona('karin', 'unit-kommunikation'),
    hillevi: persona('hillevi', 'unit-skola'),
    hassan: persona('hassan', 'unit-omsorg'),
  };
  return {
    store,
    usecases,
    calls,
    people,
    incomplete: () => {
      complete = false;
    },
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}
type Stack = ReturnType<typeof stack>;
const utskick: EntranceItem = { kind: 'tool', key: 'utskick', id: 'communication:mailing', line: 'Gör ett brev.' };
const sammanfatta: EntranceItem = { kind: 'tool', key: 'sammanfatta', id: 'communication:summary' };
const link: EntranceItem = { kind: 'link', key: 'guide', address: 'https://example.se/guide', name: 'Guiden' };
const document = (items: EntranceItem[]): EntranceDocument => ({
  name: 'Kommunikation',
  audience: { mode: 'all' },
  views: [
    {
      key: 'medarbetare',
      name: 'Medarbetare',
      opensFirstFor: { mode: 'all' },
      sections: [
        { key: 'lankar', heading: 'Länkar', items: [link] },
        { key: 'verktyg', heading: 'Verktyg', items },
      ],
    },
  ],
});
async function made(s: Stack) {
  await s.usecases.create(s.people.mikael, { slug: 'kommunikation', name: 'Kommunikation' });
  return s.usecases.setEditors(s.people.mikael, 'kommunikation', {
    expected: entranceEditorSettings(await s.usecases.draft(s.people.mikael, 'kommunikation')),
    editors: { mode: 'selected', units: ['unit-kommunikation'] },
    publishKept: false,
  });
}
async function published(s: Stack, items: EntranceItem[]) {
  const view = await made(s);
  const changed = await s.usecases.change(s.people.mikael, 'kommunikation', {
    id: view.id,
    revision: view.revision,
    document: document(items),
  });
  return s.usecases.publish(s.people.mikael, 'kommunikation', { id: changed.id, revision: changed.revision });
}

describe('a tool in the entrance document', () => {
  test('is `<connector>:<ref>`, kept as written, and its reference is `tool:<connector>:<ref>`', () => {
    const checks = compiledChecks();
    expect(checks.fits(document([utskick, sammanfatta]))).toBe(true);
    expect(checks.fits(document([{ kind: 'tool', key: 'x', id: 'communication' } as EntranceItem]))).toBe(false);
    expect(checks.fits(document([{ kind: 'tool', key: 'x', id: 'Comm:mailing' } as EntranceItem]))).toBe(false);
    expect(checks.fits(document([{ kind: 'tool', key: 'x', id: 'communication:flow:7.2' } as EntranceItem]))).toBe(
      true,
    );
    expect(entranceItemRef(utskick as Extract<EntranceItem, { kind: 'tool' }>)).toBe('tool:communication:mailing');
    // The published JSON Schema has the kind among the items.
    expect(JSON.stringify(entranceDocumentSchema())).toContain('`<connector>:<ref>`');
  });
});

describe('an editor and a tool', () => {
  test('is offered the tools the sources list for them, each as its source decides, never counted', async () => {
    const s = stack();
    await made(s);
    const offers = await s.usecases.offers(s.people.karin, 'kommunikation');
    expect(checkContract(EntranceOffersSchema, offers)).toBe(true);
    expect(offers.offers).toEqual([
      {
        kind: 'tool',
        ref: 'tool:communication:mailing',
        id: 'communication:mailing',
        tool: 'mailing',
        name: 'Utskick',
        description: 'Ett brev till hushållen.',
        connector: 'communication',
        source: 'Kommunikation',
        model: false,
        kept: false,
        personal: false,
        offered: 'source-decides',
      },
    ]);
    const all = (await s.usecases.offers(s.people.mikael, 'kommunikation')).offers;
    expect(all.map(o => o.ref)).toEqual(['tool:communication:mailing', 'tool:communication:summary']);
    expect(all[1]).toMatchObject({ personal: true, model: true, kept: true, offered: 'source-decides' });
  });

  test('places only a tool they may run, asked of its source afresh, and the audit row names it by reference', async () => {
    const s = stack();
    const view = await made(s);
    await expect(
      s.usecases.change(s.people.karin, 'kommunikation', {
        id: view.id,
        revision: view.revision,
        document: document([sammanfatta]),
      }),
    ).rejects.toThrow(new InputError(NOT_OFFERED));
    expect(s.store.audit.map(r => r.action)).toEqual(['entrance.create', 'entrance.editors']);
    const saved = await s.usecases.change(s.people.karin, 'kommunikation', {
      id: view.id,
      revision: view.revision,
      document: document([utskick]),
    });
    expect(checkContract(EntranceAdminViewSchema, saved)).toBe(true);
    expect(s.store.audit.at(-1)).toMatchObject({
      action: 'entrance.change',
      details: { kinds: ['link', 'tool'], added: ['link:https://example.se', 'tool:communication:mailing'] },
    });
    expect(JSON.stringify(s.store.audit)).not.toContain('Gör ett brev');
    // Each placement was asked of the source as the editor, not from what was kept.
    expect(s.calls.placed.slice(0, 2)).toEqual([['communication:summary'], ['communication:mailing']]);
    // The draft says the tool resolves for the editor, with its source's name, and is never "offered to nobody".
    expect(saved.items.utskick).toEqual({ resolves: true, name: 'Utskick', source: 'Kommunikation' });
    // One placed by someone else that the editor may not run stays, marked as not resolving for them.
    const withSummary = await s.usecases.change(s.people.mikael, 'kommunikation', {
      id: saved.id,
      revision: saved.revision,
      document: document([utskick, sammanfatta]),
    });
    expect(withSummary.items.sammanfatta).toEqual({
      resolves: true,
      name: 'Sammanfatta en text',
      source: 'Kommunikation',
    });
    const karins = await s.usecases.draft(s.people.karin, 'kommunikation');
    expect(karins.items.sammanfatta).toEqual({ resolves: false });
    expect(karins.items.utskick).toEqual({ resolves: true, name: 'Utskick', source: 'Kommunikation' });
    // The list of Administration › Ingångar counts the kind.
    const row = (await s.usecases.list(s.people.mikael)).entrances[0]!;
    expect(row.counts).toMatchObject({ tool: 2, link: 1 });
  });
});

describe('a reader and a tool', () => {
  test('is drawn, where it is placed, for a reader the source lets run it, and for nobody else', async () => {
    const s = stack();
    await published(s, [utskick, sammanfatta]);
    const reading = await s.usecases.read(s.people.hillevi, 'kommunikation');
    expect(checkContract(EntranceReadingSchema, reading)).toBe(true);
    // The page's first answer has the section, kept for its tools, with nothing in it yet: tools are their own read.
    expect(reading!.views[0]!.sections.map(x => ({ key: x.key, items: x.items.length }))).toEqual([
      { key: 'lankar', items: 1 },
      { key: 'verktyg', items: 0 },
    ]);
    const hillevis = await s.usecases.tools(s.people.hillevi, 'kommunikation');
    expect(checkContract(EntranceToolsSchema, hillevis)).toBe(true);
    expect(hillevis).toEqual({
      tools: [
        {
          kind: 'tool',
          key: 'utskick',
          ref: 'tool:communication:mailing',
          view: 'medarbetare',
          section: 'verktyg',
          order: 0,
          id: 'communication:mailing',
          connector: 'communication',
          tool: 'mailing',
          name: 'Utskick',
          description: 'Ett brev till hushållen.',
          model: false,
          kept: false,
          source: 'Kommunikation',
          line: 'Gör ett brev.',
        },
      ],
    });
    expect(await s.usecases.tools(s.people.hassan, 'kommunikation')).toEqual({ tools: [] });
    expect((await s.usecases.tools(s.people.mikael, 'kommunikation'))!.tools.map(t => t.key)).toEqual([
      'utskick',
      'sammanfatta',
    ]);
    // Nobody outside the audience, and no name nobody made, is told anything.
    expect(await s.usecases.tools(s.people.hillevi, 'finns-inte')).toBeUndefined();
  });

  test('is asked of the sources once a while per reader, and an answer in which a source failed is not kept', async () => {
    const s = stack();
    await published(s, [utskick, sammanfatta]);
    s.calls.placed.length = 0;
    await s.usecases.tools(s.people.hillevi, 'kommunikation');
    await s.usecases.tools(s.people.hillevi, 'kommunikation');
    expect(s.calls.placed).toEqual([['communication:mailing', 'communication:summary']]);
    s.advance(TOOLS_KEPT_MS + 1);
    await s.usecases.tools(s.people.hillevi, 'kommunikation');
    expect(s.calls.placed).toHaveLength(2);
    // Another reader is asked for themself.
    await s.usecases.tools(s.people.hassan, 'kommunikation');
    expect(s.calls.placed).toHaveLength(3);
    // A source that fails answers nothing, and the next read asks again.
    const t = stack();
    await published(t, [utskick]);
    t.calls.placed.length = 0;
    t.incomplete();
    expect(await t.usecases.tools(t.people.hillevi, 'kommunikation')).toEqual({ tools: [] });
    await t.usecases.tools(t.people.hillevi, 'kommunikation');
    expect(t.calls.placed).toHaveLength(2);
  });

  test('a change in access takes effect on a cached tool and a star, including when access is restored', async () => {
    const sources = registered();
    const s = stack(sources);
    await published(s, [utskick]);
    const person = s.people.hillevi;
    await s.usecases.setFavourite(person, {
      entrance: 'kommunikation',
      ref: 'tool:communication:mailing',
      starred: true,
    });
    const read = async () => (await s.usecases.tools(person, 'kommunikation'))!.tools;
    expect(await read()).toHaveLength(1);
    expect((await s.usecases.favourites(person)).items[0]).toMatchObject({ name: 'Utskick' });

    let enabled = false;
    sources.registry.setRefresh(async () => {
      sources.registry.govern('communication', {
        ...openGovernance(),
        capabilities: enabled ? {} : { 'communication.tool': { enabled: false } },
      });
    });
    expect((await s.usecases.favourites(person)).items[0]).toMatchObject({ pending: true });
    expect(await s.usecases.favouriteSources(person)).toEqual({ items: [] });
    expect(await read()).toEqual([]);
    expect((await s.usecases.favourites(person)).items).toEqual([]);

    enabled = true;
    expect(await read()).toHaveLength(1);
    expect((await s.usecases.favourites(person)).items[0]).toMatchObject({ name: 'Utskick' });
  });

  test("an editor's check says that a tool's system did not answer, and not that the tool is not for them", async () => {
    const s = stack();
    await published(s, [utskick]);
    s.advance(TOOLS_KEPT_MS + 1);
    s.incomplete();
    const silent = await s.usecases.draft(s.people.mikael, 'kommunikation');
    expect(silent.items.utskick).toEqual({ resolves: false, silent: true, source: 'Kommunikation' });
    // A tool the source answered that the editor may not run is still only "not for them", with nothing named.
    const t = stack();
    await published(t, [utskick, sammanfatta]);
    expect((await t.usecases.draft(t.people.karin, 'kommunikation')).items.sammanfatta).toEqual({ resolves: false });
    expect((await t.usecases.draft(t.people.mikael, 'kommunikation')).items.utskick).toEqual({
      resolves: true,
      name: 'Utskick',
      source: 'Kommunikation',
    });
  });

  test('an entrance with no tool asks no source', async () => {
    const s = stack();
    await published(s, []);
    s.calls.placed.length = 0;
    expect(await s.usecases.tools(s.people.hillevi, 'kommunikation')).toEqual({ tools: [] });
    expect(s.calls.placed).toEqual([]);
  });
});

describe('what the assistant beside an entrance is told of its tools (D176 item 2)', () => {
  test('`shown` names the tools the reader may run where the view draws them, by name, system and description, never the editor’s line; one they may not run is not named', async () => {
    const s = stack();
    await published(s, [utskick, sammanfatta]);
    const link = { kind: 'link' as const, name: 'Guiden', address: 'https://example.se/guide' };
    expect(await s.usecases.shown(s.people.hillevi, 'kommunikation', undefined)).toEqual({
      name: 'Kommunikation',
      part: 'Medarbetare',
      things: [
        link,
        {
          kind: 'tool',
          name: 'Utskick',
          source: 'Kommunikation',
          connector: 'communication',
          // The source's key for it, by which the assistant may prepare its start for her (D176 item 3).
          ref: 'mailing',
          description: 'Ett brev till hushållen.',
        },
      ],
    });
    expect((await s.usecases.shown(s.people.mikael, 'kommunikation', undefined))!.things).toEqual([
      link,
      expect.objectContaining({ kind: 'tool', name: 'Utskick' }),
      {
        kind: 'tool',
        name: 'Sammanfatta en text',
        source: 'Kommunikation',
        connector: 'communication',
        ref: 'summary',
      },
    ]);
    expect((await s.usecases.shown(s.people.hassan, 'kommunikation', undefined))!.things).toEqual([link]);
    expect(JSON.stringify(await s.usecases.shown(s.people.mikael, 'kommunikation', undefined))).not.toContain(
      'Gör ett brev.',
    );
  });

  test('a source that fails tells of no tool, and the rest of the view is told', async () => {
    const s = stack();
    await published(s, [utskick]);
    s.incomplete();
    expect((await s.usecases.shown(s.people.hillevi, 'kommunikation', undefined))!.things).toEqual([
      { kind: 'link' as const, name: 'Guiden', address: 'https://example.se/guide' },
    ]);
  });

  test('`shownOfReading` puts each tool and assistant at its place in its section, by order, and only those of the view shown', () => {
    const reading: EntranceReading = {
      slug: 'kommunikation',
      name: 'Kommunikation',
      opensFirst: 'a',
      keeps: false,
      starred: [],
      views: [
        {
          key: 'a',
          name: 'A',
          sections: [
            {
              key: 's1',
              heading: 'Ett',
              items: [
                {
                  kind: 'view',
                  key: 'v',
                  ref: 'view:x.list',
                  order: 0,
                  capability: 'x.list',
                  name: 'Listan',
                  connector: 'x',
                  source: 'X',
                  path: '/tools/x.list',
                },
                {
                  kind: 'link',
                  key: 'l',
                  ref: 'link:l',
                  order: 3,
                  address: 'https://example.se',
                  name: 'Länken',
                },
              ],
            },
            { key: 's2', heading: 'Två', items: [] },
          ],
        },
        { key: 'b', name: 'B', sections: [{ key: 's1', heading: 'Ett', items: [] }] },
      ],
    };
    const tool = (key: string, view: string, section: string, order: number): EntranceReadTool => ({
      kind: 'tool',
      key,
      ref: `tool:communication:${key}`,
      view,
      section,
      order,
      id: `communication:${key}`,
      connector: 'communication',
      tool: key,
      name: `Verktyget ${key}`,
      model: false,
      kept: false,
      source: 'Kommunikation',
    });
    const assistant = (key: string, view: string, section: string, order: number): EntranceReadAssistant => ({
      kind: 'assistant',
      key,
      ref: `assistant:communication:${key}`,
      view,
      section,
      order,
      id: `communication:${key}`,
      name: `Assistenten ${key}`,
      connector: 'communication',
      source: 'Kommunikation',
    });
    const shown = shownOfReading(reading, 'a', {
      tools: [tool('t2', 'a', 's1', 2), tool('t9', 'a', 's2', 0), tool('tb', 'b', 's1', 0)],
      assistants: [assistant('a1', 'a', 's1', 1)],
    });
    expect(shown.things.map(t => t.name)).toEqual([
      'Listan',
      'Assistenten a1',
      'Verktyget t2',
      'Länken',
      'Verktyget t9',
    ]);
    // Nothing asked of the sources: the view's items alone, as before.
    expect(shownOfReading(reading, 'a').things.map(t => t.name)).toEqual(['Listan', 'Länken']);
  });
});

/** The communication fixture behind the protocol, its describe read refused with a 503 while `down` is set. */
function registered() {
  const registry = new Registry();
  const service = createConnector({ jwks: testJwks, secret: FIXTURE_SECRET, state: memoryState(), summaryMs: 50 });
  let down = false;
  const fetch: FetchLike = async (input, init) => {
    const request = new Request(input, init);
    if (down && new URL(request.url).pathname === '/clew/capabilities/communication.tool')
      return Response.json({ error: { code: 'unavailable', message: 'Nere.' } }, { status: 503 });
    return service.handle(request);
  };
  registry.register(
    remoteConnector(parseManifest(manifest, 'communication'), {
      url: 'http://communication',
      key: FIXTURE_SECRET,
      assert: assertionFor('communication', FIXTURE_SECRET),
      fetch,
    }),
  );
  for (const c of fixtureConnectors({ only: ['hr'] }).connectors) registry.register(c);
  return {
    registry,
    tools: registryEntranceTools(registry),
    fail: () => {
      down = true;
    },
  };
}
const reader = (
  authorize: () => Promise<{ version: string }> = async () => ({ version: 'v' }),
): AuthenticatedContext => ({
  id: 'hillevi',
  name: 'Hillevi Berg',
  unitId: 'unit-skola',
  unitLabel: 'Skönsmons skola',
  role: 'manager',
  organisationId: 'org',
  principal: { id: 'person:hillevi', kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize,
});

describe("the catalogue's tools over the registry (D179 item 2)", () => {
  test('the listing is what the sources list for the person, as an offer needs it', async () => {
    const r = registered();
    const listed = await r.tools.tools(reader());
    expect(listed.complete).toBe(true);
    expect(listed.tools).toEqual([
      expect.objectContaining({ id: 'communication:mailing', tool: 'mailing', personal: false, kept: false }),
      expect.objectContaining({ id: 'communication:summary', tool: 'summary', personal: true, model: true }),
    ]);
  });

  test('a placed tool is checked by its declaration: one nobody made, or of a connector with no tools, is left out', async () => {
    const r = registered();
    const placed = await r.tools.placedTools(reader(), [
      'communication:mailing',
      'communication:nothing',
      'hr:mailing',
      'nobody:mailing',
    ]);
    expect(placed).toEqual({
      tools: [
        {
          id: 'communication:mailing',
          connector: 'communication',
          tool: 'mailing',
          name: 'Utskick',
          description: expect.any(String),
          model: false,
          kept: false,
          source: 'Kommunikation',
        },
      ],
      complete: true,
    });
  });

  test("a source that fails makes the answer incomplete, and a failed live authority check is the caller's", async () => {
    const r = registered();
    r.fail();
    // The tool is said to be silent, by its system's label, since the reader may have tools from that system; a tool of
    // a connector that gives them none, or that nobody registered, is refused and never named.
    expect(await r.tools.placedTools(reader(), ['communication:mailing', 'hr:mailing', 'nobody:mailing'])).toEqual({
      tools: [],
      complete: false,
      silent: [{ id: 'communication:mailing', source: 'Kommunikation' }],
    });
    const expired = reader(async () => {
      throw new Error('session expired');
    });
    await expect(r.tools.placedTools(expired, ['communication:mailing'])).rejects.toThrow('session expired');
  });
});

describe('what a changed manifest breaks', () => {
  test('a manifest that drops its tools takes every placed tool of the connector with it', () => {
    const approved = parseManifest(manifest, 'communication');
    const { tools: _tools, ...rest } = approved as ConnectorManifest & { tools?: unknown };
    const offered = rest as ConnectorManifest;
    const losses = manifestLosses(approved, offered);
    expect(losses).toContainEqual({ kind: 'tool', reason: 'removed' });
    expect(manifestLosses(approved, approved)).toEqual([]);
    const breaks = brokenPlacements(
      [{ slug: 'kommunikation', draft: document([utskick]), published: document([utskick, sammanfatta]) }],
      'communication',
      losses,
    );
    expect(breaks).toEqual([
      {
        entrance: { slug: 'kommunikation', name: 'Kommunikation' },
        placed: ['draft', 'published'],
        kind: 'tool',
        ref: 'tool:communication:mailing',
        reason: 'removed',
      },
      {
        entrance: { slug: 'kommunikation', name: 'Kommunikation' },
        placed: ['published'],
        kind: 'tool',
        ref: 'tool:communication:summary',
        reason: 'removed',
      },
    ]);
    expect(brokenPlacements([{ slug: 'k', draft: document([utskick]), published: null }], 'hr', losses)).toEqual([]);
  });

  test('a manifest that keeps its tools and stops serving documents may break every placed tool of it, and says so', () => {
    const approved = parseManifest(manifest, 'communication');
    const { documents: _documents, ...rest } = approved as ConnectorManifest & { documents?: boolean };
    const losses = manifestLosses(approved, rest as ConnectorManifest);
    expect(losses).toEqual([{ kind: 'tool', reason: 'no-documents' }]);
    expect(manifestLosses(approved, { ...approved, documents: false } as ConnectorManifest)).toEqual(losses);
    expect(
      brokenPlacements(
        [{ slug: 'kommunikation', draft: document([utskick]), published: null }],
        'communication',
        losses,
      ),
    ).toEqual([
      {
        entrance: { slug: 'kommunikation', name: 'Kommunikation' },
        placed: ['draft'],
        kind: 'tool',
        ref: 'tool:communication:mailing',
        reason: 'no-documents',
      },
    ]);
    // Without its tools as well, the tools are removed, said once.
    const { tools: _tools, ...bare } = rest as ConnectorManifest & { tools?: unknown };
    expect(manifestLosses(approved, bare as ConnectorManifest)).toEqual([{ kind: 'tool', reason: 'removed' }]);
  });
});
