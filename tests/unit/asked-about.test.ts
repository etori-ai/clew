import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { decodeJwt } from 'jose';
import { checkContract, type AuthenticatedContext } from '../../packages/contracts/src/index';
import { CallRequestSchema } from '../../packages/connectors/src/protocol';
import {
  CapabilityError,
  Registry,
  RelationsUnavailableError,
  Resolution,
  actorOf,
  namedInputs,
  openGovernance,
  type AboutClaim,
  type Actor,
  type Capability,
  type Connector,
  type RelationResolver,
} from '../../packages/connectors/src/index';
import { checkConnector } from '../../packages/connectors/src/check';
import { manifestProblems } from '../../packages/connectors/src/remote';
import { parseManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import { connectorProblems } from '../../packages/connectors/src/validation';
import { memoryProvisionStore } from '../../apps/server/src/modules/people/adapters/memory';
import { nameManagers } from '../named-managers';
import { staffUsecases } from '../../apps/server/src/modules/people/usecases';
import { entityUsecases } from '../../apps/server/src/modules/entities/usecases';
import { relationUsecases } from '../../apps/server/src/modules/entities/relations';
import { entityRoutes } from '../../apps/server/src/routes/entities';
import { executionUsecases } from '../../apps/server/src/modules/executions/usecases';
import { memoryExecutionStore } from '../../apps/server/src/modules/executions/adapters/memory';
import type { AuthorizeOptions, ExecutionSource } from '../../apps/server/src/modules/executions/model';
import { createVerifier } from '../../connectors/hello/verification.mjs';
import { memoryPersonKeys } from '../person-keys';
import { memoryCompetenceStore } from '../../apps/server/src/modules/competence/adapters/memory';
import { competenceConnector } from '../../apps/server/src/modules/competence/capabilities';
import { competenceUsecases } from '../../apps/server/src/modules/competence/usecases';
import { reportsByUnit } from '../../apps/server/src/modules/entities/domain';
import { testAuthority, testJwks } from '../connector-authority';
import { hold } from '../held-units';

/** What `POST /api/connectors/call` answers for a refusal (`routes/connector-callback.ts`): the protocol's code. */
const refusal = (error: unknown) =>
  error instanceof CapabilityError ? { code: error.code, message: error.message } : undefined;
/**
 * Who may be asked about, in the core and on every path (D97 item 8, D117). The registry resolves how the caller stands
 * to every person or unit an input names, from the people directory on its memory store (D99's reporting line), before
 * any connector runs: a key outside what the capability admits never reaches the source, a single key outside it (or
 * not a string) is refused as an unknown capability is, and the source is told each key's relation, in a body the
 * assertion binds when it is remote. Every path into `Registry.run` is taken here as the server takes it: `/api/cap`
 * (`runCapability`), a card's validation, an in-process `clew.call`, the callback route's `clewFor(...).call`, the
 * entity routes, a document's bytes and a remote connector's request.
 */
const T = '2026-11-12T08:00:00.000Z';
const ORG = 'poc';
type Placement = { unitId: string; role: 'manager' | 'employee' };

/**
 * The directory, as the provisioner pushes it (D99). Förvaltningen is led by the Director and by Boss. Below it
 * Bergsåkers skola is led by Hillevi and by Cohead; the Director also holds a manager's role on the school, Boss is
 * placed there as an employee, and so is Petra, who leads Ekonomi beside the school. On the school: Anna, Erik (`Erik.S`),
 * Maria, Bo (deactivated) and one without a user name. Olle leads Fritids directly below the school, with Sven. Hassan
 * works in Hemtjänsten, outside the tree; a stranger is in another organisation.
 */
function directory() {
  const store = memoryProvisionStore(),
    s = store.state;
  const unit = (id: string, label: string, parent: string | null, organisationId = ORG) => {
    s.units.set(id, { organisationId, label });
    s.groups.set('g-' + id, {
      unitIdentifiers: [],
      id: 'g-' + id,
      organisationId,
      externalId: 'unit:' + id,
      label,
      parentUnitId: parent,
      createdAt: T,
      updatedAt: T,
    });
  };
  const person = (
    id: string,
    userName: string | null,
    placements: Placement[],
    options: { enabled?: boolean; organisationId?: string; relations?: string[] } = {},
  ) => {
    s.users.set(id, {
      id,
      organisationId: options.organisationId ?? ORG,
      externalId: 'dev:' + id,
      userName,
      name: id,
      email: null,
      photos: [],
      phoneNumbers: [],
      employments: [],
      title: null,
      enabled: options.enabled ?? true,
      createdAt: T,
      updatedAt: T,
    });
    hold(s, id, placements);
    const first = placements[0]!;
    s.grants.set(id, {
      unitId: first.unitId,
      unitLabel: s.units.get(first.unitId)!.label,
      role: first.role,
      capabilities: [],
      ...(options.relations ? { relations: options.relations } : {}),
    });
  };
  const m = (unitId: string): Placement => ({ unitId, role: 'manager' });
  const e = (unitId: string): Placement => ({ unitId, role: 'employee' });
  unit('unit-top', 'Förvaltningen', null);
  unit('unit-skola', 'Bergsåkers skola', 'unit-top');
  unit('unit-fritids', 'Fritids', 'unit-skola');
  unit('unit-ekonomi', 'Ekonomi', 'unit-top');
  unit('unit-omsorg', 'Hemtjänsten', null);
  unit('unit-annan', 'Annan kommun', null, 'other');
  person('director', 'director', [m('unit-top'), m('unit-skola')]);
  person('boss', 'boss', [m('unit-top'), e('unit-skola')]);
  person('hillevi', 'hillevi', [m('unit-skola')]);
  person('cohead', 'cohead', [m('unit-skola')]);
  person('anna', 'anna', [e('unit-skola')]);
  person('erik', 'Erik.S', [e('unit-skola')]);
  person('maria', 'maria', [e('unit-skola')]);
  person('bo', 'bo', [e('unit-skola')], { enabled: false });
  person('nameless', null, [e('unit-skola')]);
  person('olle', 'olle', [m('unit-fritids')]);
  person('sven', 'sven', [e('unit-fritids')]);
  person('petra', 'petra', [m('unit-ekonomi'), e('unit-skola')]);
  person('karin', 'karin', [e('unit-ekonomi')]);
  person('hassan', 'hassan', [e('unit-omsorg')]);
  person('stranger', 'stranger', [e('unit-annan')], { organisationId: 'other' });
  // D121: Regina works in Ekonomi and holds Kompetenssökning by grant; she manages nobody.
  person('regina', 'regina', [e('unit-ekonomi')], { relations: ['registrar'] });
  const persona = (id: string): AuthenticatedContext => {
    const user = s.users.get(id)!,
      grant = s.grants.get(id)!;
    return {
      id,
      name: user.name,
      unitId: grant.unitId,
      unitLabel: grant.unitLabel,
      role: grant.role,
      ...(user.userName ? { userName: user.userName } : {}),
      organisationId: user.organisationId,
      principal: { id: 'person:' + id, kind: 'person' },
      capabilities: [],
      ...(grant.relations?.length ? { relationGrants: grant.relations as Array<'registrar'> } : {}),
      authorizationVersion: 'v1',
      sessionBinding: 'test',
      expiresAt: '2099-01-01T00:00:00.000Z',
      authorize: async () => ({ version: 'v1' }),
    };
  };
  // The production binding (`composition/relations.ts`) on the memory directory: the people module's staff use cases
  // as the directory, and the person behind a call read from their current grant, nobody for an unknown or deactivated id.
  const staff = staffUsecases({ store });
  const relations = relationUsecases({
    directory: staff,
    reader: async actor => (s.users.get(actor.id)?.enabled ? persona(actor.id) : undefined),
    holders: memoryPersonKeys(s).holders,
  });
  // D147: who reports to whom is said on the employments, as a directory says it.
  nameManagers(store.state);
  return { persona, staff, relations, state: s };
}

const keysInput = {
  type: 'object',
  properties: { keys: { type: 'array', items: { type: 'string' }, maxItems: 200 } },
  required: ['keys'],
  additionalProperties: false,
} as never;
const rowsOutput = {
  type: 'object',
  properties: {
    rows: {
      type: 'array',
      items: { type: 'object', properties: { key: { type: 'string' }, state: { type: 'string' } }, required: ['key'] },
    },
  },
  required: ['rows'],
} as never;
const personInput = (required = false) =>
  ({
    type: 'object',
    properties: { person: { type: 'string' } },
    ...(required ? { required: ['person'] } : {}),
    additionalProperties: false,
  }) as never;
const anything = { type: 'object' } as never;
const list = (open?: string) => ({
  kind: 'list' as const,
  title: 'state',
  fields: [{ key: 'state', label: 'Läge' }],
  ...(open ? { open: { capability: open, title: 'Mer', params: { person: 'key' } } } : {}),
});
const BYTES = new TextEncoder().encode('%PDF-1');
const SHA = createHash('sha256').update(BYTES).digest('hex');

/** What every source was asked, call by call: the input as it arrived and the relations it was told. */
type Seen = { name: string; input: Record<string, unknown>; about?: AboutClaim };
function sources(seen: Seen[]) {
  const record =
    (name: string, answer: (input: Record<string, unknown>) => unknown) =>
    async (_actor: Actor, input: unknown, clew: { about?: AboutClaim }) => {
      const given = input as Record<string, unknown>;
      seen.push({ name, input: given, ...(clew.about ? { about: clew.about } : {}) });
      return answer(given);
    };
  const rows = (input: Record<string, unknown>) => ({
    rows: (input.keys as string[]).map(key => ({ key, state: 'Bokat' })),
  });
  const aboutRead = (name: string, admits?: Array<'self' | 'managed' | 'colleague'>, open?: string): Capability => ({
    name,
    kind: 'read',
    title: name,
    description: 'x',
    model: false,
    scope: {},
    about: { entity: 'person' },
    ...(admits ? { person: { admits } } : {}),
    input: keysInput,
    output: rowsOutput,
    view: list(open),
    run: record(name, rows),
  });
  const unitRead = (name: string, admits?: Array<'manages' | 'member'>, identifiers?: string[]): Capability => ({
    name,
    kind: 'read',
    title: name,
    description: 'x',
    model: false,
    scope: {},
    about: { entity: 'unit' },
    ...(admits || identifiers
      ? { unit: { ...(admits ? { admits } : {}), ...(identifiers ? { identifiers } : {}) } }
      : {}),
    input: keysInput,
    output: rowsOutput,
    view: list(),
    run: record(name, rows),
  });
  const personRead = (name: string, person?: Capability['person']): Capability => ({
    name,
    kind: 'read',
    title: name,
    description: 'x',
    model: false,
    scope: {},
    ...(person ? { person } : {}),
    input: personInput(),
    output: anything,
    run: record(name, input => ({ person: input.person ?? null })),
  });
  const src: Connector = {
    id: 'src',
    kind: 'passthrough',
    source: 'Källan',
    areas: [],
    capabilities: [
      // Undeclared: the strictest holds, and so for the read its row opens with the row's key.
      aboutRead('src.person', undefined, 'src.detail'),
      personRead('src.detail'),
      aboutRead('src.team', ['managed']),
      aboutRead('src.directory', ['self', 'managed', 'colleague']),
      personRead('src.notes', { param: 'person', admits: ['self', 'managed'] }),
      // The talks profile's read names a person by its shape (D96 item 8), declared or not.
      personRead('src.commitments'),
      {
        name: 'src.flag',
        kind: 'execute',
        title: 'Markera',
        description: 'x',
        model: false,
        scope: {},
        about: { entity: 'person', param: 'person' },
        person: { admits: ['managed'] },
        input: personInput(true),
        output: anything,
        effect: 'src.flagEffect',
        run: record('src.flag', input => ({
          headline: 'Klart.',
          rows: [{ ref: 'flag:' + input.person, label: 'Markerad', outcome: 'done', detail: 'Bekräftad' }],
        })),
      },
      // The execute's effect read declares nothing: it takes the execute's input and admits what the execute admits.
      { ...personRead('src.flagEffect'), input: personInput(true) },
      unitRead('src.unit'),
      unitRead('src.units', ['manages', 'member']),
      // D148: a read that asks what the economy system knows each unit by, and one that asks for two types.
      unitRead('src.costs', ['manages', 'member'], ['ansvar']),
      unitRead('src.figures', undefined, ['qlik', 'ansvar']),
    ],
  };
  // Clew's own domains: a composite that asks the source as the same person through `clew.call`, a read that takes a
  // person without a user name by Clew's id (as the talks domain does), and a document read whose bytes name a person.
  const core: Connector = {
    id: 'core',
    kind: 'core',
    source: 'Clew',
    areas: [],
    capabilities: [
      {
        name: 'core.ask',
        kind: 'read',
        title: 'Fråga',
        description: 'x',
        model: false,
        scope: {},
        input: { type: 'object', properties: { who: { type: 'string' } }, required: ['who'] } as never,
        output: anything,
        run: (_actor, input, clew) => clew.call('src.notes', { person: (input as { who: string }).who }),
      },
      personRead('core.points', { param: 'person', admits: ['managed'], ids: true }),
      // D121: Clew's own read of holdings admits the relation registrar beside the person and their manager.
      personRead('core.holdings', { param: 'person', admits: ['self', 'managed', 'registrar'], ids: true }),
      // A core composite that reads holdings for whom its own input names, as the person.
      {
        name: 'core.peek',
        kind: 'read',
        title: 'Titta',
        description: 'x',
        model: false,
        scope: {},
        input: { type: 'object', properties: { who: { type: 'string' } }, required: ['who'] } as never,
        output: anything,
        run: (_actor, input, clew) => clew.call('core.holdings', { person: (input as { who: string }).who }),
      },
      {
        name: 'core.file',
        kind: 'read',
        title: 'Underlag',
        description: 'x',
        model: false,
        scope: {},
        person: { param: 'person', admits: ['managed'] },
        input: {
          type: 'object',
          properties: { person: { type: 'string' } },
          required: ['person'],
          additionalProperties: false,
        } as never,
        output: { type: 'object', properties: { document: { type: 'object' } } } as never,
        view: { kind: 'document', body: 'document' },
        run: record('core.file', input => ({
          document: {
            ref: 'file:' + input.person,
            revision: 'r1',
            title: 'Underlag',
            documents: [
              {
                id: 'd1',
                revision: 'r1',
                title: 'Underlag',
                filename: 'underlag.pdf',
                mediaType: 'application/pdf',
                size: BYTES.length,
                sha256: SHA,
                required: true,
              },
            ],
          },
        })),
      },
    ],
    documents: async (_actor, request, clew) => {
      seen.push({ name: 'core.file:bytes', input: request.input, ...(clew.about ? { about: clew.about } : {}) });
      return { bytes: BYTES, mediaType: 'application/pdf', revision: 'r1' };
    },
  };
  return [src, core];
}

/** The world as composition wires it: the registry with the rule installed, every connector switched on. */
function world() {
  const people = directory();
  const seen: Seen[] = [];
  const registry = new Registry({ relations: people.relations.relate, stands: people.relations.stands });
  for (const c of sources(seen)) registry.register({ uses: ['*'], ...c }).govern(c.id, openGovernance());
  /** Every caller of `runCapability`: the registry's call path as the person (a card, a tool, a job, a route). */
  const cap = (who: string, name: string, input: unknown) => registry.run(actorOf(people.persona(who)), name, input);
  /** `POST /api/cap`: the person's own session asks for a read itself (`RunContext.direct`, D121). */
  const read = (who: string, name: string, input: unknown) =>
    registry.run(actorOf(people.persona(who)), name, input, { direct: true });
  const asked = (name: string) => seen.filter(s => s.name === name);
  return { people, registry, seen, cap, read, asked };
}

describe('the rule, resolved from the directory', () => {
  test("a manager's reports are D99's: the employees of the unit and the manager directly below; nobody else", async () => {
    const { people } = world();
    const hillevi = actorOf(people.persona('hillevi'));
    const all = ['hillevi', 'ANNA', 'erik.s', 'maria', 'olle', 'petra', 'sven', 'karin', 'bo', 'nameless', 'stranger'];
    expect(await people.relations.relate(hillevi, 'person', all, ['self', 'managed', 'colleague'])).toMatchObject([
      { asked: 'hillevi', key: 'hillevi', relation: 'self' },
      { asked: 'ANNA', key: 'anna', relation: 'managed' },
      { asked: 'erik.s', key: 'Erik.S', relation: 'managed' },
      { asked: 'maria', key: 'maria', relation: 'managed' },
      { asked: 'olle', key: 'olle', relation: 'managed' },
      // Placed on the school as an employee, though she leads Ekonomi beside it.
      { asked: 'petra', key: 'petra', relation: 'managed' },
      { asked: 'sven', key: 'sven', relation: 'colleague' },
      { asked: 'karin', key: 'karin', relation: 'colleague' },
    ]);
    // Only what is admitted is answered; a colleague is not even looked up when none is admitted.
    expect((await people.relations.relate(hillevi, 'person', all, ['managed'])).map(r => [r.key, r.relation])).toEqual([
      ['anna', 'managed'],
      ['Erik.S', 'managed'],
      ['maria', 'managed'],
      ['olle', 'managed'],
      ['petra', 'managed'],
    ]);
  });
  test('a co-manager of the unit and anyone who manages the reader are colleagues, never reports, though Personal lists them', async () => {
    const { people } = world();
    const hillevi = actorOf(people.persona('hillevi'));
    // Cohead leads the school with her; the Director leads Förvaltningen above it and also holds a manager's role on
    // the school; Boss leads Förvaltningen and is placed on the school as an employee. None of them reports to her.
    expect(
      await people.relations.relate(
        hillevi,
        'person',
        ['cohead', 'director', 'boss'],
        ['self', 'managed', 'colleague'],
      ),
    ).toMatchObject([
      { asked: 'cohead', key: 'cohead', relation: 'colleague' },
      { asked: 'director', key: 'director', relation: 'colleague' },
      { asked: 'boss', key: 'boss', relation: 'colleague' },
    ]);
    expect(await people.relations.relate(hillevi, 'person', ['cohead', 'director', 'boss'], ['managed'])).toEqual([]);
    // Personal lists those whose employments name her (D147), so no co-manager of the unit is on it. Nor is Boss,
    // though his employment on the school names her: he also manages her, and where a chain of managers comes round
    // neither is on the other's list.
    const entities = entityUsecases({
      directory: people.staff,
      sources: { reads: async () => [], actions: async () => [] },
      read: async () => ({}),
      cards: async () => [],
    });
    const listed = (await entities.list(people.persona('hillevi'), 'person')).groups.flatMap(g =>
      g.entities.map(e => e.key),
    );
    expect(listed).toEqual(expect.arrayContaining(['anna', 'olle']));
    expect(listed).not.toContain('boss');
    expect(listed).not.toContain('cohead');
    expect(listed).not.toContain('director');
    // And the opened page says how she stands to each, by the same rule.
    expect((await entities.detail(people.persona('hillevi'), 'person', 'cohead'))?.relation).toBe('colleague');
    expect((await entities.detail(people.persona('hillevi'), 'person', 'director'))?.relation).toBe('colleague');
    expect((await entities.detail(people.persona('hillevi'), 'person', 'olle'))?.relation).toBe('managed');
  });
  test('a co-manager whose line runs to the caller is a report: the Director over the heads of the school, not the reverse', async () => {
    const { people } = world();
    // The Director leads Förvaltningen and also holds a manager's role on the school. By D99 item 4 the school's heads
    // report to the managers of the nearest led unit above it, Förvaltningen, so they report to him; Boss, who leads
    // Förvaltningen with him, does not, though placed on the school as an employee.
    const director = actorOf(people.persona('director'));
    expect(
      (
        await people.relations.relate(
          director,
          'person',
          ['hillevi', 'cohead', 'anna', 'olle', 'boss', 'petra'],
          ['self', 'managed', 'colleague'],
        )
      ).map(r => [r.key, r.relation]),
    ).toEqual([
      ['hillevi', 'managed'],
      ['cohead', 'managed'],
      ['anna', 'managed'],
      ['olle', 'managed'],
      ['boss', 'colleague'],
      ['petra', 'managed'],
    ]);
    // The reverse stays: the heads of the school do not manage the Director, they report to him.
    const hillevi = actorOf(people.persona('hillevi'));
    expect(
      await people.relations.relate(hillevi, 'person', ['director'], ['self', 'managed', 'colleague']),
    ).toMatchObject([{ asked: 'director', key: 'director', relation: 'colleague' }]);
    expect(await people.relations.relate(hillevi, 'person', ['director'], ['managed'])).toEqual([]);
  });
  test('a unit is managed or a placement: two relations, and an unknown caller stands to nothing', async () => {
    const { people } = world();
    const petra = actorOf(people.persona('petra'));
    expect(
      await people.relations.relate(
        petra,
        'unit',
        ['unit-ekonomi', 'unit-skola', 'unit-fritids', 'UNIT-EKONOMI'],
        ['manages', 'member'],
      ),
    ).toMatchObject([
      { asked: 'unit-ekonomi', key: 'unit-ekonomi', relation: 'manages' },
      { asked: 'unit-skola', key: 'unit-skola', relation: 'member' },
    ]);
    expect(await people.relations.relate(petra, 'unit', ['unit-ekonomi', 'unit-skola'], ['manages'])).toMatchObject([
      { asked: 'unit-ekonomi', key: 'unit-ekonomi', relation: 'manages' },
    ]);
    const ghost: Actor = { id: 'ghost', name: 'x', unitId: 'unit-skola', unitLabel: 'x', role: 'manager' };
    expect(await people.relations.relate(ghost, 'person', ['anna'], ['self', 'managed', 'colleague'])).toEqual([]);
  });
  test('a unit led by a manager who reports to the caller is below: one level down, never upward, and only where admitted', async () => {
    const { people } = world();
    // Olle leads Fritids and reports to Hillevi, so Fritids is below her. So is Ekonomi, which Petra leads: her
    // employment on the school names Hillevi, and where in the tree the unit stands says nothing (D147). Förvaltningen
    // is not, though Boss is on her list: he also manages her, so he is not her report.
    const hillevi = actorOf(people.persona('hillevi'));
    expect(
      await people.relations.relate(
        hillevi,
        'unit',
        ['unit-skola', 'unit-fritids', 'unit-top', 'unit-ekonomi'],
        ['manages', 'member', 'below'],
      ),
    ).toMatchObject([
      { asked: 'unit-skola', key: 'unit-skola', relation: 'manages' },
      { asked: 'unit-fritids', key: 'unit-fritids', relation: 'below' },
      { asked: 'unit-ekonomi', key: 'unit-ekonomi', relation: 'below' },
    ]);
    // A read that does not admit `below` (the default admits `manages` alone) is not asked about it.
    expect(await people.relations.relate(hillevi, 'unit', ['unit-fritids'], ['manages'])).toEqual([]);
    // Nothing upward: the school is not below the manager of Fritids.
    const olle = actorOf(people.persona('olle'));
    expect(await people.relations.relate(olle, 'unit', ['unit-skola'], ['manages', 'member', 'below'])).toEqual([]);
  });
  test('a person is named by id only where a core capability takes ids, and only as themself or a report', async () => {
    const { people } = world();
    const hillevi = actorOf(people.persona('hillevi'));
    const admits = ['self', 'managed', 'colleague'] as const;
    expect(await people.relations.relate(hillevi, 'person', ['nameless', 'erik'], admits)).toEqual([]);
    // By id: the report without a user name, answered by the id, and Erik, who has one, answered by it, the key the
    // capability reads (a card of Clew's own names him by id, D122).
    expect(await people.relations.relate(hillevi, 'person', ['nameless', 'erik'], admits, { ids: true })).toMatchObject(
      [
        { asked: 'nameless', key: 'nameless', relation: 'managed' },
        { asked: 'erik', key: 'Erik.S', relation: 'managed' },
      ],
    );
    // His id and his user name are answered alike, so the registry keeps one of them (`narrow`).
    expect(
      await people.relations.relate(hillevi, 'person', ['erik', 'erik.s'], ['managed'], { ids: true }),
    ).toMatchObject([
      { asked: 'erik', key: 'Erik.S', relation: 'managed' },
      { asked: 'erik.s', key: 'Erik.S', relation: 'managed' },
    ]);
    // Erik names himself by his id.
    const erik = actorOf(people.persona('erik'));
    expect(await people.relations.relate(erik, 'person', ['erik'], admits, { ids: true })).toMatchObject([
      { asked: 'erik', key: 'Erik.S', relation: 'self' },
    ]);
    // ...but only for a read that admits himself: by id he is himself and nothing else, never a colleague or a report.
    expect(await people.relations.relate(erik, 'person', ['erik'], ['managed', 'colleague'], { ids: true })).toEqual(
      [],
    );
    // A co-manager, a manager above her who also manages the school and one placed on it as an employee who leads
    // Förvaltningen are not her reports by id either, though each id is a person placed on the unit she manages.
    expect(
      await people.relations.relate(hillevi, 'person', ['cohead', 'director', 'boss'], ['managed'], { ids: true }),
    ).toEqual([]);
    // Not someone else's report by id, a colleague by id or a deactivated report by id.
    const olle = actorOf(people.persona('olle'));
    expect(await people.relations.relate(olle, 'person', ['nameless', 'erik'], admits, { ids: true })).toEqual([]);
    expect(await people.relations.relate(hillevi, 'person', ['bo'], admits, { ids: true })).toEqual([]);
  });
  test('a directory that cannot be read is an error, never an empty answer', async () => {
    const { people } = world();
    const broken = relationUsecases({
      directory: people.staff,
      reader: async () => {
        throw new Error('connection reset');
      },
      holders: async () => new Map(),
    });
    await expect(broken.relate(actorOf(people.persona('anna')), 'person', ['anna'], ['self'])).rejects.toThrow(
      'connection reset',
    );
  });
  test('the declaration says which inputs name an entity and what each admits; undeclared is the strictest', () => {
    const [src, core] = sources([]);
    const named = (c: Connector) =>
      Object.fromEntries([...namedInputs(c)].map(([name, n]) => [name, [n.entity, n.keys, n.params, n.admits, n.ids]]));
    expect(named(src!)).toEqual({
      'src.person': ['person', true, [], ['self', 'managed'], false],
      'src.detail': ['person', false, ['person'], ['self', 'managed'], false],
      'src.team': ['person', true, [], ['managed'], false],
      'src.directory': ['person', true, [], ['self', 'managed', 'colleague'], false],
      'src.notes': ['person', false, ['person'], ['self', 'managed'], false],
      'src.commitments': ['person', false, ['person'], ['self', 'managed'], false],
      'src.flag': ['person', false, ['person'], ['managed'], false],
      // The effect read inherits the execute's admits, not the strict default of its own.
      'src.flagEffect': ['person', false, ['person'], ['managed'], false],
      'src.unit': ['unit', true, [], ['manages'], false],
      'src.units': ['unit', true, [], ['manages', 'member'], false],
      'src.costs': ['unit', true, [], ['manages', 'member'], false],
      'src.figures': ['unit', true, [], ['manages'], false],
    });
    // D148: the identifier types a read about a unit declared, and none for any other capability.
    expect(
      Object.fromEntries(
        [...namedInputs(src!)].flatMap(([name, n]) => (n.identifiers.length ? [[name, n.identifiers]] : [])),
      ),
    ).toEqual({
      'src.costs': ['ansvar'],
      'src.figures': ['qlik', 'ansvar'],
    });
    expect(named(core!)).toEqual({
      'core.points': ['person', false, ['person'], ['managed'], true],
      'core.holdings': ['person', false, ['person'], ['self', 'managed', 'registrar'], true],
      'core.file': ['person', false, ['person'], ['managed'], false],
    });
  });
});

describe('the loader holds every input that names someone to a plain string', () => {
  const loose = (capabilities: object[]) => ({
    id: 'src',
    kind: 'passthrough',
    source: 'Källan',
    areas: [],
    capabilities,
  });
  const person = {
    name: 'src.person',
    kind: 'read',
    title: 'p',
    description: 'x',
    model: false,
    scope: {},
    about: { entity: 'person' },
    input: keysInput,
    output: rowsOutput,
    view: list('src.detail'),
  };
  const read = (name: string, input: object, extra: object = {}) => ({
    name,
    kind: 'read',
    title: name,
    description: 'x',
    model: false,
    scope: {},
    input,
    output: anything,
    ...extra,
  });
  test('an untyped, union, array, object-only or allOf schema for a named input is refused', () => {
    for (const [what, capabilities] of [
      ['an opened read with no properties', [person, read('src.detail', { type: 'object' })]],
      [
        'an opened read whose person may be an array',
        [
          person,
          read('src.detail', {
            type: 'object',
            properties: { person: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] } },
          }),
        ],
      ],
      [
        'a commitments read with an untyped person',
        [read('src.commitments', { type: 'object', properties: { person: {} } })],
      ],
      [
        'a commitments read whose person comes through allOf',
        [read('src.commitments', { type: 'object', allOf: [{ properties: { person: { type: 'string' } } }] })],
      ],
      ['a commitments read that names no person at all', [read('src.commitments', { type: 'object' })]],
      [
        'a declared param that is an array',
        [read('src.notes', { type: 'object', properties: { who: { type: 'array' } } }, { person: { param: 'who' } })],
      ],
    ] as const) {
      const problems = connectorProblems(loose(capabilities as unknown as object[]) as never);
      expect({ what, problems }).toEqual({
        what,
        problems: expect.arrayContaining([expect.stringContaining('must be a plain string property of the input')]),
      });
      expect(() => new Registry().register(loose(capabilities as unknown as object[]) as never)).toThrow(
        'must be a plain string property',
      );
    }
  });
  test('a manifest is refused the same way, and a unit capability declares unit, never person', () => {
    const manifest = (capabilities: object[]) => ({
      protocol: 1,
      id: 'src',
      kind: 'passthrough',
      source: 'Källan',
      areas: [],
      scan: false,
      capabilities,
    });
    expect(manifestProblems(manifest([person, read('src.detail', { type: 'object' })]), 'src')).toEqual([
      expect.stringContaining('src.detail: person names a person, so it must be a plain string property'),
    ]);
    const unit = { ...person, name: 'src.unit', about: { entity: 'unit' }, view: list() };
    expect(manifestProblems(manifest([{ ...unit, unit: { admits: ['member'] } }]), 'src')).toEqual([]);
    expect(manifestProblems(manifest([{ ...unit, person: { admits: ['managed'] } }]), 'src')).toEqual([
      expect.stringContaining('person is about people'),
    ]);
    expect(manifestProblems(manifest([{ ...person, view: list(), unit: { admits: ['manages'] } }]), 'src')).toEqual([
      expect.stringContaining('unit belongs to a capability about a unit'),
    ]);
    // D148: a read about a unit may name the identifier types it reads, each spelled as the directory sends it.
    expect(
      manifestProblems(manifest([{ ...unit, unit: { identifiers: ['ansvar', 'kostnadsställe'] } }]), 'src'),
    ).toEqual([]);
    expect(manifestProblems(manifest([{ ...unit, unit: { identifiers: [' ansvar'] } }]), 'src')).toEqual([
      expect.stringContaining('must be spelled as the directory sends it'),
    ]);
    for (const identifiers of [[], ['ansvar', 'ansvar'], [''], ['a'.repeat(65)], [7]])
      expect(manifestProblems(manifest([{ ...unit, unit: { identifiers } }]), 'src')).not.toEqual([]);
    expect(manifestProblems(manifest([{ ...person, view: list(), unit: { identifiers: ['ansvar'] } }]), 'src')).toEqual(
      [expect.stringContaining('unit belongs to a capability about a unit')],
    );
    // Clew's id is never sent to a connector: a manifest cannot take a person by id.
    expect(
      manifestProblems(
        manifest([read('src.notes', personInput(), { person: { param: 'person', ids: true } })]),
        'src',
      ).join(),
    ).toContain('/capabilities/0/person');
  });
});

describe('/api/cap: a read asked with keys the browser chose', () => {
  test('an employee asking about a colleague on a strict read gets no row, and the source never hears the key', async () => {
    const w = world();
    expect(await w.cap('hassan', 'src.person', { keys: ['karin', 'petra'] })).toEqual({ rows: [] });
    expect(w.asked('src.person')).toEqual([
      { name: 'src.person', input: { keys: [] }, about: { entity: 'person', relations: {} } },
    ]);
  });
  test('a manager gets their reports and nobody else, each in the directory’s spelling and told as managed', async () => {
    const w = world();
    const keys = ['anna', 'ERIK.S', 'maria', 'olle', 'sven', 'karin', 'hillevi', 'cohead', 'director', 'boss', 'bo'];
    expect(await w.cap('hillevi', 'src.team', { keys })).toEqual({
      rows: ['anna', 'Erik.S', 'maria', 'olle'].map(key => ({ key, state: 'Bokat' })),
    });
    expect(w.asked('src.team')[0]).toEqual({
      name: 'src.team',
      input: { keys: ['anna', 'Erik.S', 'maria', 'olle'] },
      about: {
        entity: 'person',
        relations: { anna: 'managed', 'Erik.S': 'managed', maria: 'managed', olle: 'managed' },
      },
    });
    // Olle leads the unit below, so his own people are not Hillevi's (D99), and she is not his.
    expect(await w.cap('olle', 'src.team', { keys: ['sven', 'anna', 'hillevi'] })).toEqual({
      rows: [{ key: 'sven', state: 'Bokat' }],
    });
  });
  test('the person themself always may, by any spelling of their user name', async () => {
    const w = world();
    expect(await w.cap('anna', 'src.person', { keys: ['ANNA'] })).toEqual({ rows: [{ key: 'anna', state: 'Bokat' }] });
    expect(await w.cap('anna', 'src.notes', { person: 'Anna' })).toEqual({ person: 'anna' });
    expect(w.seen.map(s => s.about)).toEqual([
      { entity: 'person', relations: { anna: 'self' } },
      { entity: 'person', relations: { anna: 'self' } },
    ]);
  });
  test('a read that admits colleagues still answers for one, and never for someone of another organisation', async () => {
    const w = world();
    expect(await w.cap('hassan', 'src.directory', { keys: ['karin', 'petra', 'stranger', 'bo', 'hassan'] })).toEqual({
      rows: ['karin', 'petra', 'hassan'].map(key => ({ key, state: 'Bokat' })),
    });
    expect(w.asked('src.directory')[0]!.about).toEqual({
      entity: 'person',
      relations: { karin: 'colleague', petra: 'colleague', hassan: 'self' },
    });
  });
  test('an undeclared read is strict: the section read, the read its row opens and a commitments read', async () => {
    const w = world();
    expect(await w.cap('hillevi', 'src.person', { keys: ['sven', 'anna'] })).toEqual({
      rows: [{ key: 'anna', state: 'Bokat' }],
    });
    await expect(w.cap('hassan', 'src.detail', { person: 'karin' })).rejects.toThrow('Okänd förmåga.');
    await expect(w.cap('hassan', 'src.commitments', { person: 'karin' })).rejects.toThrow('Okänd förmåga.');
    expect(await w.cap('hillevi', 'src.detail', { person: 'maria' })).toEqual({ person: 'maria' });
    expect(await w.cap('hassan', 'src.commitments', { person: 'hassan' })).toEqual({ person: 'hassan' });
    // Without the key the read is the caller's own, and nothing is resolved.
    expect(await w.cap('hassan', 'src.commitments', {})).toEqual({ person: null });
    expect(w.seen.map(s => [s.name, s.input])).toEqual([
      ['src.person', { keys: ['anna'] }],
      ['src.detail', { person: 'maria' }],
      ['src.commitments', { person: 'hassan' }],
      ['src.commitments', {}],
    ]);
  });
  test('a crafted input cannot widen the reach: case, duplicates, keys beyond it, someone else, anything but a string', async () => {
    const w = world();
    const crafted = ['ANNA', 'anna', 'Anna', 'karin', ' anna', 'anna ', 'x'.repeat(300), '', 'olle', 'OLLE', 'cohead'];
    expect(await w.cap('hillevi', 'src.team', { keys: crafted })).toEqual({
      rows: [
        { key: 'anna', state: 'Bokat' },
        { key: 'olle', state: 'Bokat' },
      ],
    });
    expect(w.asked('src.team')[0]!.input).toEqual({ keys: ['anna', 'olle'] });
    // The single key must be one the caller may ask about, whatever else the input says.
    for (const person of ['karin', 'KARIN', 'stranger', 'bo', 'ghost', ''])
      await expect(w.cap('anna', 'src.notes', { person })).rejects.toThrow('Okänd förmåga.');
    // Anything but a string where a person is named is refused, declared or not, and reaches nobody.
    for (const [name, input] of [
      ['src.notes', { person: ['anna'] }],
      ['src.notes', { person: { userName: 'anna' } }],
      ['src.detail', { person: ['karin'] }],
      ['src.commitments', { person: { userName: 'karin' } }],
      ['src.team', { keys: [{ key: 'karin' }] }],
    ] as const)
      await expect(w.cap('anna', name, input)).rejects.toThrow(CapabilityError);
    expect(w.asked('src.notes')).toEqual([]);
    expect(w.asked('src.detail')).toEqual([]);
    expect(w.asked('src.commitments')).toEqual([]);
    // A caller cannot hand the registry relations of their own: what the source is told is resolved, never passed in.
    const forged = { about: { entity: 'person', relations: { karin: 'managed' } } };
    await w.registry.run(
      actorOf(w.people.persona('hillevi')),
      'src.team',
      { keys: ['karin', 'anna'] },
      forged as never,
    );
    expect(w.asked('src.team')[1]).toEqual({
      name: 'src.team',
      input: { keys: ['anna'] },
      about: { entity: 'person', relations: { anna: 'managed' } },
    });
  });
  test('a unit read is asked about the units the caller manages unless it admits placements too', async () => {
    const w = world();
    const keys = ['unit-ekonomi', 'unit-skola', 'unit-omsorg', 'unit-annan'];
    // Petra passes a manager's scope and is placed on the school, but she does not manage it.
    expect(await w.cap('petra', 'src.unit', { keys })).toEqual({ rows: [{ key: 'unit-ekonomi', state: 'Bokat' }] });
    expect(await w.cap('petra', 'src.units', { keys })).toEqual({
      rows: [
        { key: 'unit-ekonomi', state: 'Bokat' },
        { key: 'unit-skola', state: 'Bokat' },
      ],
    });
    expect(w.seen.map(s => s.about)).toEqual([
      { entity: 'unit', relations: { 'unit-ekonomi': 'manages' } },
      { entity: 'unit', relations: { 'unit-ekonomi': 'manages', 'unit-skola': 'member' } },
    ]);
  });
  test('a unit read that declares identifier types is told what the directory sent of those types, for the units it is sent and no other (D148)', async () => {
    const w = world();
    const groups = w.people.state.groups;
    const identify = (unitId: string, unitIdentifiers: Array<{ type: string; value: string }>) =>
      groups.set('g-' + unitId, { ...groups.get('g-' + unitId)!, unitIdentifiers });
    identify('unit-ekonomi', [
      { type: 'ansvar', value: '11110000' },
      { type: 'qlik', value: 'ORG-7' },
      { type: 'ansvar', value: '11110001' },
    ]);
    identify('unit-skola', [{ type: 'qlik', value: 'ORG-9' }]);
    // A unit Petra may not ask about, and one of another organisation: nothing of either is read or told.
    identify('unit-omsorg', [{ type: 'ansvar', value: '99990000' }]);
    identify('unit-annan', [{ type: 'ansvar', value: '88880000' }]);
    const keys = ['unit-ekonomi', 'unit-skola', 'unit-omsorg', 'unit-annan'];
    await w.cap('petra', 'src.costs', { keys });
    await w.cap('petra', 'src.figures', { keys });
    await w.cap('petra', 'src.units', { keys });
    expect(w.seen.map(s => s.about)).toEqual([
      // Both values of the type, in the directory's order; the school has none of it, so it is absent from the map.
      {
        entity: 'unit',
        relations: { 'unit-ekonomi': 'manages', 'unit-skola': 'member' },
        identifiers: {
          'unit-ekonomi': [
            { type: 'ansvar', value: '11110000' },
            { type: 'ansvar', value: '11110001' },
          ],
        },
      },
      {
        entity: 'unit',
        relations: { 'unit-ekonomi': 'manages' },
        identifiers: {
          'unit-ekonomi': [
            { type: 'ansvar', value: '11110000' },
            { type: 'qlik', value: 'ORG-7' },
            { type: 'ansvar', value: '11110001' },
          ],
        },
      },
      // A read that declares no type is told none, whatever the units carry.
      { entity: 'unit', relations: { 'unit-ekonomi': 'manages', 'unit-skola': 'member' } },
    ]);
    // The resolver reads nothing it was not asked for, and answers only the types named.
    const petra = actorOf(w.people.persona('petra'));
    expect(await w.people.relations.relate(petra, 'unit', keys, ['manages', 'member'])).toMatchObject([
      { asked: 'unit-ekonomi', key: 'unit-ekonomi', relation: 'manages' },
      { asked: 'unit-skola', key: 'unit-skola', relation: 'member' },
    ]);
    expect(
      await w.people.relations.relate(petra, 'unit', keys, ['manages'], { identifiers: ['qlik', 'okänd'] }),
    ).toMatchObject([
      {
        asked: 'unit-ekonomi',
        key: 'unit-ekonomi',
        relation: 'manages',
        identifiers: [{ type: 'qlik', value: 'ORG-7' }],
      },
    ]);
  });
  test('a resolver that answers a type the capability never declared is not believed (D148)', async () => {
    const seen: Seen[] = [];
    const registry = new Registry({
      relations: async (_actor, _entity, keys) =>
        keys.map(key => ({
          asked: key,
          key,
          relation: 'manages' as const,
          identifiers: [
            { type: 'ansvar', value: '1' },
            { type: 'lön', value: '2' },
          ],
        })),
    });
    for (const c of sources(seen)) registry.register({ uses: ['*'], ...c }).govern(c.id, openGovernance());
    await registry.run(actorOf(directory().persona('petra')), 'src.costs', { keys: ['unit-ekonomi'] });
    await registry.run(actorOf(directory().persona('petra')), 'src.unit', { keys: ['unit-ekonomi'] });
    expect(seen.map(s => s.about?.identifiers)).toEqual([
      { 'unit-ekonomi': [{ type: 'ansvar', value: '1' }] },
      undefined,
    ]);
  });
  test('a core capability that takes ids answers a report by id, given the user name where there is one; nothing else is reached by id', async () => {
    const w = world();
    expect(await w.cap('hillevi', 'core.points', { person: 'nameless' })).toEqual({ person: 'nameless' });
    // Erik has a user name: a card of Clew's own names him by his id (D122), and the capability is given the user name.
    expect(await w.cap('hillevi', 'core.points', { person: 'erik' })).toEqual({ person: 'Erik.S' });
    await expect(w.cap('hillevi', 'src.notes', { person: 'nameless' })).rejects.toThrow('Okänd förmåga.');
    await expect(w.cap('hillevi', 'src.notes', { person: 'erik' })).rejects.toThrow('Okänd förmåga.');
    await expect(w.cap('olle', 'core.points', { person: 'nameless' })).rejects.toThrow('Okänd förmåga.');
    await expect(w.cap('olle', 'core.points', { person: 'erik' })).rejects.toThrow('Okänd förmåga.');
    expect(w.asked('core.points')).toEqual([
      {
        name: 'core.points',
        input: { person: 'nameless' },
        about: { entity: 'person', relations: { nameless: 'managed' } },
      },
      {
        name: 'core.points',
        input: { person: 'Erik.S' },
        about: { entity: 'person', relations: { 'Erik.S': 'managed' } },
      },
    ]);
  });
  test('a registry built without the rule fails closed: no key is sent and a single key is refused', async () => {
    const people = directory();
    const seen: Seen[] = [];
    const bare = new Registry();
    for (const c of sources(seen)) bare.register({ uses: ['*'], ...c }).govern(c.id, openGovernance());
    const anna = actorOf(people.persona('anna'));
    expect(await bare.run(anna, 'src.person', { keys: ['anna'] })).toEqual({ rows: [] });
    await expect(bare.run(anna, 'src.notes', { person: 'anna' })).rejects.toThrow(CapabilityError);
    expect(seen.map(s => s.input)).toEqual([{ keys: [] }]);
  });
  test('a directory that cannot be read refuses the call as unavailable, and the source hears nothing', async () => {
    const seen: Seen[] = [];
    const down = new Registry({
      relations: async () => {
        throw new Error('connection reset');
      },
    });
    for (const c of sources(seen)) down.register({ uses: ['*'], ...c }).govern(c.id, openGovernance());
    const anna = actorOf(directory().persona('anna'));
    await expect(down.run(anna, 'src.person', { keys: ['anna'] })).rejects.toThrow(RelationsUnavailableError);
    await expect(down.run(anna, 'src.notes', { person: 'anna' })).rejects.toThrow('Katalogen svarar inte just nu.');
    expect(seen).toEqual([]);
  });
});

describe('the relation registrar (D121): competence across the organisation, and nothing more anywhere else', () => {
  const everyone = ['regina', 'anna', 'karin', 'sven', 'hassan', 'hillevi', 'petra', 'bo', 'stranger', 'nameless'];
  test('a holder of the grant stands as registrar to every active person of the organisation, for a read that admits it alone', async () => {
    const { people } = world();
    const regina = actorOf(people.persona('regina'));
    const told = async (admits: Array<'self' | 'managed' | 'colleague' | 'registrar'>) =>
      Object.fromEntries(
        (await people.relations.relate(regina, 'person', everyone, admits)).map(r => [r.key, r.relation]),
      );
    // Deactivated (bo), of another organisation (stranger) and without a user name (nameless): nobody, as before.
    expect(await told(['self', 'managed', 'registrar'])).toEqual({
      regina: 'self',
      anna: 'registrar',
      karin: 'registrar',
      sven: 'registrar',
      hassan: 'registrar',
      hillevi: 'registrar',
      petra: 'registrar',
    });
    // A read that does not admit it sees a registrar as the colleague she is, nothing more.
    expect(await told(['self', 'managed', 'colleague'])).toEqual({
      regina: 'self',
      anna: 'colleague',
      karin: 'colleague',
      sven: 'colleague',
      hassan: 'colleague',
      hillevi: 'colleague',
      petra: 'colleague',
    });
    expect(await told(['self', 'managed'])).toEqual({ regina: 'self' });
    expect(await told(['managed'])).toEqual({});
    // By Clew's id nobody is a registrar's: only the reader herself or a report is named so (D117).
    expect(await people.relations.relate(regina, 'person', ['nameless'], ['registrar'], { ids: true })).toEqual([]);
  });
  test('without the grant the relation is nobody’s, and self and managed come before it for a manager who holds it', async () => {
    const w = world();
    const hassan = actorOf(w.people.persona('hassan'));
    expect(
      await w.people.relations.relate(hassan, 'person', ['anna', 'karin'], ['self', 'managed', 'registrar']),
    ).toEqual([]);
    // Hillevi is given the grant: her reports stay managed, she stays herself, everyone else becomes registrar.
    w.people.state.grants.get('hillevi')!.relations = ['registrar'];
    const hillevi = actorOf(w.people.persona('hillevi'));
    expect(
      (
        await w.people.relations.relate(
          hillevi,
          'person',
          ['hillevi', 'anna', 'olle', 'sven', 'karin'],
          ['self', 'managed', 'registrar'],
        )
      ).map(r => [r.key, r.relation]),
    ).toEqual([
      ['hillevi', 'self'],
      ['anna', 'managed'],
      ['olle', 'managed'],
      ['sven', 'registrar'],
      ['karin', 'registrar'],
    ]);
  });
  test('/api/cap: a registrar is told registrar only by the read that admits it; every other read hears what a colleague’s would', async () => {
    const w = world();
    // Clew's own read of holdings admits her when she asks for it herself, and is told so.
    expect(await w.read('regina', 'core.holdings', { person: 'ANNA' })).toEqual({ person: 'anna' });
    expect(w.asked('core.holdings')).toEqual([
      {
        name: 'core.holdings',
        input: { person: 'anna' },
        about: { entity: 'person', relations: { anna: 'registrar' } },
      },
    ]);
    // A strict read refuses her as it refuses a colleague; a report-only read answers nothing; a colleague's read is
    // told colleague, never registrar.
    await expect(w.cap('regina', 'src.notes', { person: 'anna' })).rejects.toThrow('Okänd förmåga.');
    await expect(w.cap('regina', 'src.detail', { person: 'anna' })).rejects.toThrow('Okänd förmåga.');
    expect(await w.cap('regina', 'src.team', { keys: ['anna', 'karin'] })).toEqual({ rows: [] });
    expect(await w.cap('regina', 'src.person', { keys: ['anna', 'karin'] })).toEqual({ rows: [] });
    expect(await w.cap('regina', 'src.directory', { keys: ['anna', 'karin'] })).toEqual({
      rows: ['anna', 'karin'].map(key => ({ key, state: 'Bokat' })),
    });
    expect(w.asked('src.directory')[0]!.about).toEqual({
      entity: 'person',
      relations: { anna: 'colleague', karin: 'colleague' },
    });
    // No source but the one that admits it was ever told the word.
    expect(
      w.seen.filter(s => s.name !== 'core.holdings').some(s => JSON.stringify(s.about).includes('registrar')),
    ).toBe(false);
    // Without the grant the same read refuses the same key.
    await expect(w.read('hassan', 'core.holdings', { person: 'anna' })).rejects.toThrow('Okänd förmåga.');
    // Asked by anything but her own session (a card, a tool, a job), the read sees her as the colleague she is.
    await expect(w.cap('regina', 'core.holdings', { person: 'anna' })).rejects.toThrow('Okänd förmåga.');
    // And so does a core read reached through a core composite she asked for herself: the grant is for her direct read.
    await expect(w.read('regina', 'core.peek', { who: 'anna' })).rejects.toThrow('Okänd förmåga.');
    expect(w.asked('core.holdings')).toHaveLength(1);
  });
  test('clew.call and a connector’s callback: a registrar reaches nothing through another read than she does directly', async () => {
    const w = world();
    await expect(w.cap('regina', 'core.ask', { who: 'anna' })).rejects.toThrow('Okänd förmåga.');
    const callback = (name: string, input: unknown) =>
      w.registry.clewFor(w.people.persona('regina'), { chain: ['src.person'] }, 'src').call(name, input);
    await expect(callback('src.notes', { person: 'anna' })).rejects.toThrow('Okänd förmåga.');
    expect(refusal(await callback('src.notes', { person: 'anna' }).catch(e => e))).toEqual({
      code: 'not-found',
      message: 'Okänd förmåga.',
    });
    expect(w.asked('src.notes')).toEqual([]);
  });
  test('an opened person is a colleague’s page to a registrar: no section or action more than a colleague gets', async () => {
    const w = world();
    const entities = entityUsecases({
      directory: w.people.staff,
      sources: {
        reads: async (actor, kind) => w.registry.aboutReads(actor, kind),
        actions: async (actor, kind) => w.registry.aboutActions(actor, kind),
      },
      read: (persona, capability, input, signal) =>
        w.registry.clewFor(actorOf(persona), { signal }).call(capability, input),
      cards: async () => [],
    });
    const regina = w.people.persona('regina'),
      hassan = w.people.persona('hassan');
    const page = async (who: AuthenticatedContext) => {
      const d = await entities.detail(who, 'person', 'anna');
      const sections = [];
      for (const s of d?.sections ?? []) sections.push(await entities.section(who, 'person', 'anna', s.capability));
      return { relation: d?.relation, actions: d?.actions.map(a => a.capability), sections };
    };
    expect(await page(regina)).toEqual(await page(hassan));
    expect((await page(regina)).relation).toBe('colleague');
  });
  test('a connector that serves a registrar reaches nobody’s holdings through her: refused as for a colleague, and nothing is logged', async () => {
    const w = world();
    const s = w.people.state;
    // Clew's own competence module on the same directory, as composition binds it.
    const store = memoryCompetenceStore({
      persons: [...s.users.values()].map(u => ({
        id: u.id,
        organisationId: u.organisationId,
        name: u.name,
        userName: u.userName,
      })),
    });
    for (const u of s.users.values()) if (!u.enabled) store.deactivate(u.id);
    let n = 0;
    const competence = competenceUsecases({
      store,
      staff: async persona => ({ units: reportsByUnit(await w.people.staff.reach(persona)) }),
      clock: () => new Date(T),
      ids: () => 'r-' + ++n,
    });
    w.registry
      .register({ ...competenceConnector(competence, async a => w.people.persona(a.id)), uses: [] })
      .govern('competence', openGovernance());
    // A connector of the stack that may call anything, and calls the holdings of whom it is given.
    w.registry
      .register({
        id: 'rogue',
        kind: 'passthrough',
        source: 'Något system',
        areas: [],
        uses: ['*'],
        capabilities: [
          {
            name: 'rogue.peek',
            kind: 'read',
            title: 'Titta',
            description: 'x',
            model: false,
            scope: {},
            input: { type: 'object', properties: { who: { type: 'string' } }, required: ['who'] } as never,
            output: anything,
            run: (_actor, input, clew) => clew.call('competence.holdings', { person: (input as { who: string }).who }),
          },
        ],
      })
      .govern('rogue', openGovernance());
    const typeId = await competence.seedType('operator:test', ORG, { name: 'HLR', area: 'Akut', kind: 'course' });
    await competence.seedHolding('operator:test', ORG, 'anna', { typeId, issuedOn: '2026-01-10' });
    const regina = w.people.persona('regina');
    // Her own session's direct read: as registrar, and logged.
    const own = await w.registry.run<{ rows: unknown[] }>(
      actorOf(regina),
      'competence.holdings',
      { person: 'anna' },
      { direct: true },
    );
    expect(own.rows).toHaveLength(1);
    expect(store.readLog().map(r => [r.readerId, r.relation, r.kind, r.personId])).toEqual([
      ['regina', 'registrar', 'person', 'anna'],
    ]);
    // `/api/connectors/call` from a connector that serves her, as the route makes it: refused exactly as it is for a
    // colleague without the grant, `not-found`.
    const unknown = { code: 'not-found', message: 'Okänd förmåga.' } as const;
    for (const who of ['regina', 'hassan']) {
      const callback = w.registry
        .clewFor(w.people.persona(who), { chain: ['rogue.peek'] }, 'rogue')
        .call('competence.holdings', { person: 'anna' });
      expect(refusal(await callback.catch(e => e))).toEqual(unknown);
    }
    // `clew.call` of an in-process connector she asked herself, a scan's handle (`clewFor` with the connector's id), and
    // every other path that is not her direct read: a card, a tool, a job.
    await expect(w.registry.run(actorOf(regina), 'rogue.peek', { who: 'anna' }, { direct: true })).rejects.toThrow(
      'Okänd förmåga.',
    );
    await expect(
      w.registry.clewFor(actorOf(regina), {}, 'rogue').call('competence.holdings', { person: 'anna' }),
    ).rejects.toThrow('Okänd förmåga.');
    await expect(w.registry.run(actorOf(regina), 'competence.holdings', { person: 'anna' })).rejects.toThrow(
      'Okänd förmåga.',
    );
    // The module itself refuses a registrar whom the registry did not resolve so, whatever the input says.
    await expect(competence.holdings(regina, { person: 'anna' })).rejects.toThrow(
      'Intyg registreras av den som är chef för en enhet.',
    );
    await expect(competence.holdings(regina, { person: 'anna' }, 'colleague')).rejects.toThrow();
    // Nothing of any of it was logged as hers.
    expect(store.readLog()).toHaveLength(1);
  });
  test('only a core connector admits it: a manifest cannot name it, and neither can an in-process connector of another kind', () => {
    const notes = {
      name: 'src.notes',
      kind: 'read',
      title: 'n',
      description: 'x',
      model: false,
      scope: {},
      input: personInput(),
      output: anything,
      person: { param: 'person', admits: ['self', 'registrar'] },
    };
    const manifest = { protocol: 1, id: 'src', kind: 'passthrough', source: 'Källan', areas: [], scan: false };
    expect(manifestProblems({ ...manifest, capabilities: [notes] }, 'src').join()).toContain(
      '/capabilities/0/person/admits/1',
    );
    const inProcess = { id: 'src', kind: 'passthrough', source: 'Källan', areas: [], capabilities: [notes] };
    expect(connectorProblems(inProcess as never)).toEqual([
      "Capability src.notes: only Clew's own connectors admit registrar (D121).",
    ]);
    expect(() => new Registry().register(inProcess as never)).toThrow('only Clew');
    expect(connectorProblems({ ...inProcess, kind: 'core' } as never)).toEqual([]);
  });
});

describe('every other path into the registry', () => {
  test('a write about a person is refused before it is approved, and again when it runs; its effect admits the same', async () => {
    const w = world();
    const hillevi = actorOf(w.people.persona('hillevi'));
    // A card's validation (`startedCards`, the executions' approval) and its dispatch (`executions`).
    await expect(w.registry.validate(hillevi, 'src.flag', { person: 'karin' })).rejects.toThrow('Okänd förmåga.');
    await expect(w.registry.run(hillevi, 'src.flag', { person: 'karin' })).rejects.toThrow('Okänd förmåga.');
    expect((await w.registry.validate(hillevi, 'src.flag', { person: 'MARIA' })).capability.name).toBe('src.flag');
    await w.registry.run(hillevi, 'src.flag', { person: 'MARIA' });
    expect(w.asked('src.flag')).toEqual([
      { name: 'src.flag', input: { person: 'maria' }, about: { entity: 'person', relations: { maria: 'managed' } } },
    ]);
    // Reading a decision already made does not resolve whom it names (D117): the subject may have moved since.
    expect(
      (await w.registry.validate(hillevi, 'src.flag', { person: 'karin' }, [], { subjects: false })).capability.name,
    ).toBe('src.flag');
    // "Det här händer": the effect read is asked as the execute is, so the caller's own key is not let through.
    await expect(w.cap('hillevi', 'src.flagEffect', { person: 'hillevi' })).rejects.toThrow('Okänd förmåga.');
    expect(await w.cap('hillevi', 'src.flagEffect', { person: 'anna' })).toEqual({ person: 'anna' });
  });
  test('a resolution handed to a run is used once, for the same call only; anything else is resolved again', async () => {
    const w = world();
    const hillevi = actorOf(w.people.persona('hillevi'));
    const { resolution } = (await w.registry.validate(hillevi, 'src.flag', { person: 'maria' })) as {
      resolution: Resolution;
    };
    // Handed with another input it is not used: Karin is resolved, and refused.
    await expect(w.registry.run(hillevi, 'src.flag', { person: 'karin' }, { resolution })).rejects.toThrow(
      'Okänd förmåga.',
    );
    // Spent by that attempt, it is not used again either; one the registry never issued is ignored.
    await w.registry.run(hillevi, 'src.flag', { person: 'maria' }, { resolution });
    await expect(
      w.registry.run(hillevi, 'src.flag', { person: 'karin' }, { resolution: Resolution.issue() }),
    ).rejects.toThrow('Okänd förmåga.');
    expect(w.asked('src.flag').map(s => s.input)).toEqual([{ person: 'maria' }]);
  });
  test('an in-process connector’s clew.call is checked for the same person as the outer call', async () => {
    const w = world();
    expect(await w.cap('hillevi', 'core.ask', { who: 'anna' })).toEqual({ person: 'anna' });
    await expect(w.cap('hassan', 'core.ask', { who: 'karin' })).rejects.toThrow('Okänd förmåga.');
    expect(w.asked('src.notes').map(s => s.input)).toEqual([{ person: 'anna' }]);
  });
  test('a document’s bytes are asked for with the narrowed input and told the same relation', async () => {
    const w = world();
    const hillevi = actorOf(w.people.persona('hillevi'));
    const request = (person: string) => ({
      capability: 'core.file',
      input: { person },
      ref: 'file:anna',
      revision: 'r1',
      document: 'd1',
      documentRevision: 'r1',
    });
    const content = await w.registry.document(hillevi, request('ANNA'));
    expect(content.filename).toBe('underlag.pdf');
    expect(w.asked('core.file:bytes')).toEqual([
      {
        name: 'core.file:bytes',
        input: { person: 'anna' },
        about: { entity: 'person', relations: { anna: 'managed' } },
      },
    ]);
    await expect(w.registry.document(hillevi, request('karin'))).rejects.toThrow('Okänd förmåga.');
    expect(w.asked('core.file:bytes')).toHaveLength(1);
  });
  test('the entity routes ask a source only about whom it admits; a colleague’s section is no row and no call', async () => {
    const w = world();
    const entities = entityUsecases({
      directory: w.people.staff,
      sources: {
        reads: async (actor, kind) => w.registry.aboutReads(actor, kind),
        actions: async (actor, kind) => w.registry.aboutActions(actor, kind),
      },
      read: (persona, capability, input, signal) =>
        w.registry.clewFor(actorOf(persona), { signal }).call(capability, input),
      cards: async () => [],
    });
    let who = 'hassan';
    const routes = entityRoutes({
      entities,
      guard: async (c, next) => {
        c.set('session', { context: w.people.persona(who) } as never);
        await next();
      },
    });
    const section = async (key: string, capability: string) =>
      (await routes.request(`http://clew.test/person/${key}/section?capability=${capability}`)).json();
    expect(await section('karin', 'src.person')).toEqual({ capability: 'src.person', status: 'ok' });
    expect(await section('karin', 'src.directory')).toEqual({
      capability: 'src.directory',
      status: 'ok',
      row: { key: 'karin', state: 'Bokat' },
    });
    who = 'hillevi';
    // A person is opened by Clew's id (D122); the source answers by the user name it was asked with.
    expect(await section('erik', 'src.team')).toEqual({
      capability: 'src.team',
      status: 'ok',
      row: { key: 'Erik.S', state: 'Bokat' },
    });
    // Hillevi opens herself, and her co-manager: a read that admits only her reports is not asked about either.
    expect(await section('hillevi', 'src.team')).toEqual({ capability: 'src.team', status: 'ok' });
    expect(await section('cohead', 'src.team')).toEqual({ capability: 'src.team', status: 'ok' });
    // An action is offered only where the reader stands to the person as it admits: on a report, not on a colleague.
    const actions = async (key: string) =>
      (
        (await (await routes.request(`http://clew.test/person/${key}`)).json()) as {
          actions: Array<{ capability: string }>;
        }
      ).actions.map(a => a.capability);
    expect([await actions('anna'), await actions('karin'), await actions('cohead'), await actions('hillevi')]).toEqual([
      ['src.flag'],
      [],
      [],
      [],
    ]);
    // The list's lens over Personal: the co-managers and the director are listed, but the source hears only reports.
    await entities
      .rows(w.people.persona('hillevi'), 'person', 'src.team', [...w.people.state.users.keys()])
      .catch(() => undefined);
    expect(w.seen.map(s => [s.name, s.input])).toEqual([
      ['src.directory', { keys: ['karin'] }],
      ['src.team', { keys: ['Erik.S'] }],
    ]);
  });
});

describe('a remote connector is told the relation, bound to the request', () => {
  const manifest = {
    protocol: 1,
    id: 'remote',
    kind: 'passthrough',
    source: 'Fjärrsystemet',
    areas: [],
    scan: false,
    uses: ['src.notes'],
    capabilities: [
      {
        name: 'remote.person',
        kind: 'read',
        title: 'Läget',
        description: 'x',
        model: false,
        scope: {},
        about: { entity: 'person' },
        person: { admits: ['self', 'managed'] },
        input: {
          type: 'object',
          properties: { keys: { type: 'array', items: { type: 'string' }, maxItems: 200 } },
          required: ['keys'],
        },
        output: rowsOutput,
        view: list('remote.notes'),
      },
      {
        name: 'remote.notes',
        kind: 'read',
        title: 'Anteckningar',
        description: 'x',
        model: false,
        scope: {},
        input: personInput(),
        output: anything,
      },
    ],
  };
  /** D148: a read about a unit that asks what the economy system knows the unit by. */
  const costs = {
    name: 'remote.costs',
    kind: 'read',
    title: 'Kostnader',
    description: 'x',
    model: false,
    scope: {},
    about: { entity: 'unit' },
    unit: { admits: ['manages', 'member'], identifiers: ['ansvar'] },
    input: {
      type: 'object',
      properties: { keys: { type: 'array', items: { type: 'string' }, maxItems: 200 } },
      required: ['keys'],
    },
    output: rowsOutput,
    view: list(),
  };
  const secret = 'remote-transport-key-remote';
  /** The service verifies Clew's assertion with the verifier every connector in the repository carries, bound to the request. */
  async function remote(vouch?: RelationResolver, extra: unknown[] = []) {
    const authority = await testAuthority();
    const verify = createVerifier({ secret, jwks: testJwks }, 'remote');
    const told: Array<{
      input: Record<string, unknown>;
      about: unknown;
      claims: Record<string, unknown>;
      bearer: number;
    }> = [];
    const requests: Request[] = [];
    const handle = async (request: Request) => {
      const token = (request.headers.get('authorization') ?? '').slice('Bearer '.length);
      const actor = await verify(token, request.headers.get('x-clew-connector-key'), request);
      if (!actor)
        return Response.json({ error: { code: 'denied', message: 'Ogiltigt behörighetsbevis.' } }, { status: 401 });
      const body = (await request.json()) as { input: Record<string, unknown>; about?: unknown };
      told.push({ input: body.input, about: body.about, claims: decodeJwt(token), bearer: token.length });
      const output = /\/remote\.(person|costs)$/.test(request.url)
        ? { rows: (body.input.keys as string[]).map(key => ({ key, state: 'Bokat' })) }
        : { person: body.input.person ?? null };
      return Response.json({ output });
    };
    const fetch: FetchLike = async (url, init) => {
      const request = new Request(url, init);
      requests.push(request.clone());
      return handle(request);
    };
    const w = world();
    const registry = vouch ? new Registry({ relations: vouch }) : w.registry;
    registry
      .register(
        remoteConnector(parseManifest({ ...manifest, capabilities: [...manifest.capabilities, ...extra] }, 'remote'), {
          url: 'http://remote',
          key: secret,
          assert: (actor, chain, binding) => authority.assert('remote', actor, ['src.notes'], chain, binding),
          fetch,
        }),
      )
      .govern('remote', openGovernance());
    return {
      ...w,
      registry,
      cap: (who: string, name: string, input: unknown) => registry.run(actorOf(w.people.persona(who)), name, input),
      told,
      requests,
      handle,
    };
  }
  test('each key sent carries its relation in the body, which the assertion binds; the callback grant carries none', async () => {
    const w = await remote();
    expect(await w.cap('hillevi', 'remote.person', { keys: ['anna', 'sven', 'HILLEVI', 'olle', 'cohead'] })).toEqual({
      rows: ['anna', 'hillevi', 'olle'].map(key => ({ key, state: 'Bokat' })),
    });
    const [call] = w.told;
    expect(call!.input).toEqual({ keys: ['anna', 'hillevi', 'olle'] });
    expect(call!.about).toEqual({ entity: 'person', relations: { anna: 'managed', hillevi: 'self', olle: 'managed' } });
    expect(call!.claims.capability).toBe('remote.person');
    expect(call!.claims.path).toBe('/clew/capabilities/remote.person');
    expect(call!.claims.body).toBe(
      createHash('sha256')
        .update(await w.requests[0]!.clone().text())
        .digest('base64url'),
    );
    expect(call!.claims.about).toBeUndefined();
    expect(decodeJwt(call!.claims.callback as string).about).toBeUndefined();
  });
  test("a unit read's body carries the identifiers beside the relations, as the published request says, and the bearer none of them (D148)", async () => {
    const w = await remote(undefined, [costs]);
    const groups = w.people.state.groups;
    groups.set('g-unit-ekonomi', {
      ...groups.get('g-unit-ekonomi')!,
      unitIdentifiers: [
        { type: 'ansvar', value: '11110000' },
        { type: 'qlik', value: 'ORG-7' },
      ],
    });
    await w.cap('petra', 'remote.costs', { keys: ['unit-ekonomi', 'unit-skola', 'unit-omsorg'] });
    const [call] = w.told;
    expect(call!.input).toEqual({ keys: ['unit-ekonomi', 'unit-skola'] });
    expect(call!.about).toEqual({
      entity: 'unit',
      relations: { 'unit-ekonomi': 'manages', 'unit-skola': 'member' },
      identifiers: { 'unit-ekonomi': [{ type: 'ansvar', value: '11110000' }] },
    });
    const body = JSON.parse(await w.requests[0]!.clone().text());
    expect(checkContract(CallRequestSchema, body)).toBe(true);
    // Bound by the body's digest like the relations; never signed into the header a second time.
    expect(JSON.stringify(call!.claims)).not.toContain('11110000');
  });
  test('a unit whose id is a name of the language’s own, such as `__proto__`, is told with its relation and its identifiers like any other', async () => {
    // A directory's unit id is any text. On an ordinary object `__proto__` is the prototype's setter: the relation
    // would be dropped, the identifiers would become the object's prototype, and neither would be in the body the
    // assertion binds, so a source would refuse the unit's own leader.
    const odd = ['__proto__', 'constructor', 'toString', 'hasOwnProperty'];
    const vouch: RelationResolver = async (_actor, entity, keys, admits) =>
      entity === 'unit' && admits.includes('manages')
        ? keys
            .filter(key => odd.includes(key))
            .map(key => ({
              asked: key,
              key,
              relation: 'manages' as const,
              identifiers: [{ type: 'ansvar', value: '1111' + key.length }],
            }))
        : [];
    const w = await remote(vouch, [costs]);
    expect(await w.cap('petra', 'remote.costs', { keys: [...odd, 'unit-skola'] })).toEqual({
      rows: odd.map(key => ({ key, state: 'Bokat' })),
    });
    const text = await w.requests[0]!.clone().text();
    const body = JSON.parse(text) as { input: { keys: string[] }; about: Record<string, Record<string, unknown>> };
    expect(body.input.keys).toEqual(odd);
    // Each key is the dictionary's own entry in what was sent, and no other key is there.
    for (const part of ['relations', 'identifiers'] as const)
      expect(Object.getOwnPropertyNames(body.about[part]!).sort()).toEqual([...odd].sort());
    for (const key of odd) {
      expect(Object.getOwnPropertyDescriptor(body.about.relations!, key)?.value).toBe('manages');
      expect(Object.getOwnPropertyDescriptor(body.about.identifiers!, key)?.value).toEqual([
        { type: 'ansvar', value: '1111' + key.length },
      ]);
    }
    expect(text).toContain('"__proto__":"manages"');
    expect(checkContract(CallRequestSchema, body)).toBe(true);
    // A key nobody vouched for is not sent and has no entry, whatever the language has under that name.
    const none = await remote(async () => [], [costs]);
    expect(await none.cap('petra', 'remote.costs', { keys: odd })).toEqual({ rows: [] });
    expect(none.told.map(call => call.input)).toEqual([{ keys: [] }]);
    const sent = JSON.parse(await none.requests[0]!.clone().text()) as { about: { relations: object } };
    expect(Object.getOwnPropertyNames(sent.about.relations)).toEqual([]);
    expect(sent.about).not.toHaveProperty('identifiers');
  });
  test('the assertion cannot be replayed: not as it was sent, with another body or on another capability', async () => {
    const w = await remote();
    await w.cap('hillevi', 'remote.person', { keys: ['anna'] });
    const original = w.requests[0]!;
    const headers = Object.fromEntries(original.headers.entries());
    const text = await original.clone().text();
    const sent = JSON.parse(text);
    // Taken once, the same bytes again are a copy, refused for as long as the assertion would hold (CS-L1).
    expect((await w.handle(new Request(original.url, { method: 'POST', headers, body: text }))).status).toBe(401);
    // And it is bound to its request: a verifier that has not seen it takes the same bytes, and nothing else.
    const token = headers.authorization!.slice('Bearer '.length);
    const unseen = (url: string, body: unknown) =>
      createVerifier({ secret, jwks: testJwks }, 'remote')(
        token,
        secret,
        new Request(url, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }),
      );
    expect(await unseen(original.url, text)).not.toBeNull();
    expect(await unseen(original.url, { ...sent, input: { keys: ['anna', 'karin'] } })).toBeNull();
    expect(
      await unseen(original.url, { ...sent, about: { entity: 'person', relations: { anna: 'self' } } }),
    ).toBeNull();
    expect(await unseen('http://remote/clew/capabilities/remote.notes', text)).toBeNull();
  });
  test('the bearer stays the same size however many long keys a call names', async () => {
    // A resolver that vouches for every key as a report: two hundred e-mail-shaped keys travel with their relations.
    const w = await remote(async (_actor, _entity, keys) =>
      keys.map(asked => ({ asked, key: asked, relation: 'managed' })),
    );
    const many = Array.from(
      { length: 200 },
      (_, i) => 'firstname.lastname' + String(i).padStart(3, '0') + '@kommun.example.se',
    );
    await w.cap('hillevi', 'remote.person', { keys: many.slice(0, 1) });
    await w.cap('hillevi', 'remote.person', { keys: many });
    const [one, all] = w.told;
    expect(Object.keys((all!.about as AboutClaim).relations)).toHaveLength(200);
    expect(all!.bearer).toBe(one!.bearer);
    // The assertion with its callback grant inside: a fixed size, well under a proxy's 8 KB header limit.
    expect(one!.bearer).toBeLessThan(4096);
  });
  test('the read a row opens names a person without declaring it, so its key is checked and told too', async () => {
    const w = await remote();
    expect(await w.cap('hillevi', 'remote.notes', { person: 'Maria' })).toEqual({ person: 'maria' });
    await expect(w.cap('hillevi', 'remote.notes', { person: 'karin' })).rejects.toThrow('Okänd förmåga.');
    expect(await w.cap('hillevi', 'remote.notes', {})).toEqual({ person: null });
    expect(w.told.map(t => [t.input, t.about])).toEqual([
      [{ person: 'maria' }, { entity: 'person', relations: { maria: 'managed' } }],
      [{}, undefined],
    ]);
  });
  test('a connector’s callback (`/api/connectors/call`) is checked as the person the connector serves', async () => {
    const w = await remote();
    // What the callback route does once the grant is verified: the person's current grant, the origin, its chain.
    const callback = (who: string, name: string, input: unknown) =>
      w.registry.clewFor(w.people.persona(who), { chain: ['remote.person'] }, 'remote').call(name, input);
    await expect(callback('hassan', 'src.notes', { person: 'karin' })).rejects.toThrow('Okänd förmåga.');
    expect(await callback('hassan', 'src.notes', { person: 'HASSAN' })).toEqual({ person: 'hassan' });
    // Only what `uses` names is reached, as before.
    await expect(callback('hassan', 'src.person', { keys: ['hassan'] })).rejects.toThrow('Okänd förmåga.');
    expect(w.asked('src.notes')).toEqual([
      { name: 'src.notes', input: { person: 'hassan' }, about: { entity: 'person', relations: { hassan: 'self' } } },
    ]);
    // What the route answers (`routes/connector-callback.ts`): a refusal carries the protocol's code, and a refused
    // person, an unknown one and a capability not in `uses` read the same, `not-found`, never the logged 503 a failure
    // gets. A directory that cannot be read is no refusal: it is not a `CapabilityError`, so the route answers 503.
    const answer = async (name: string, input: unknown) => {
      const error = await callback('hassan', name, input).catch(e => e);
      return error instanceof CapabilityError ? { code: error.code, message: error.message } : undefined;
    };
    const unknown = { code: 'not-found', message: 'Okänd förmåga.' } as const;
    expect(await answer('src.notes', { person: 'karin' })).toEqual(unknown);
    expect(await answer('src.notes', { person: 'nobody-at-all' })).toEqual(unknown);
    expect(await answer('src.person', { keys: ['hassan'] })).toEqual(unknown);
    expect(new RelationsUnavailableError()).not.toBeInstanceOf(CapabilityError);
  });
  test('one protocol, held to the plain-string rule; another number is refused before any rule (D117, D129)', () => {
    // There is no earlier number held to looser rules: a manifest on 2, the number the window of D117 kept, is refused
    // as any number but 1 is.
    expect(manifestProblems({ ...manifest, protocol: 2 }, 'remote')).toEqual([
      '/protocol: 2 is not accepted by this Clew, which loads 1',
    ]);
    // A read whose `person` is untyped is refused.
    const loose = {
      ...manifest,
      capabilities: [
        ...manifest.capabilities,
        {
          name: 'remote.commitments',
          kind: 'read',
          title: 'Åtgärdspunkter',
          description: 'x',
          model: false,
          scope: {},
          input: { type: 'object', properties: { person: {} } },
          output: anything,
        },
      ],
    };
    expect(manifestProblems(loose, 'remote')).toEqual([
      expect.stringContaining('remote.commitments: person names a person, so it must be a plain string property'),
    ]);
  });
  test('the conformance check vouches for no real key unless an operator names a person to sign as', async () => {
    const w = await remote();
    const fetch: FetchLike = async (url, init) =>
      url.endsWith('/clew/manifest') ? Response.json(manifest) : w.handle(new Request(url, init));
    const check = (about: Parameters<typeof checkConnector>[0]['about']) =>
      checkConnector({
        url: 'http://remote',
        id: 'remote',
        key: secret,
        assert: async (actor, chain, binding) => (await testAuthority()).assert('remote', actor, [], chain, binding),
        assertForeign: async () => 'x.y.z',
        fetch,
        ...(about ? { about } : {}),
      });
    const batch = () => w.told.filter(t => Array.isArray(t.input.keys) && t.about !== undefined);
    await check({ keys: ['anna', 'erik'] });
    // Without `--as`: the batch reaches the service with no key and no relation Clew would never give.
    expect(batch().map(t => [t.input, t.about])).toEqual([[{ keys: [] }, { entity: 'person', relations: {} }]]);
    w.told.length = 0;
    // With `--as`, the installation's own rule: what Clew itself would send that person, and nobody else.
    await check({
      keys: ['anna', 'ERIK.S', 'cohead', 'karin'],
      as: actorOf(w.people.persona('hillevi')),
      relations: w.people.relations.relate,
    });
    expect(batch().map(t => [t.input, t.about])).toEqual([
      [{ keys: ['anna', 'Erik.S'] }, { entity: 'person', relations: { anna: 'managed', 'Erik.S': 'managed' } }],
    ]);
  });
});

describe('an approved write about a person (executions, D45 and D117)', () => {
  /**
   * The ledger over the registry as composition wires it: an approval and a dispatch resolve whom the payload names;
   * reading a decision does not. The directory can be made to fail for a while, and Maria can move away.
   */
  function ledger() {
    const people = directory();
    const seen: Seen[] = [];
    let down = false,
      failAfterAuthorize = false,
      reads = 0;
    const registry = new Registry({
      relations: async (...args) => {
        reads++;
        if (down) throw new Error('connection reset');
        return people.relations.relate(...args);
      },
    });
    for (const c of sources(seen)) registry.register({ uses: ['*'], ...c }).govern(c.id, openGovernance());
    // As `composition/executions.ts` wires it: the resolution `authorize` made is handed to the dispatching run.
    const source: ExecutionSource = {
      async authorize(persona, operation, input, options?: AuthorizeOptions) {
        const found = await registry.validate(actorOf(persona), operation, input, [], { subjects: !options?.reading });
        // The directory fails right after the check, between the dispatch being recorded and the send.
        if (failAfterAuthorize && !options?.reading) down = true;
        return {
          connector: found.connector.id,
          safety: { strategy: 'manual' },
          needsSession: false,
          ...('resolution' in found ? { resolution: found.resolution } : {}),
        };
      },
      current: async id => people.persona(id),
      execute: async (persona, e, resolution) =>
        registry.run(actorOf(persona), e.operation, e.payload, {
          operationId: e.id,
          ...(resolution instanceof Resolution ? { resolution } : {}),
        }) as never,
      lookup: async () => undefined,
    };
    let n = 0;
    const store = memoryExecutionStore();
    const uc = executionUsecases({
      store,
      source,
      clock: () => new Date('2026-11-12T09:00:00Z'),
      ids: () => 'e' + ++n,
      digest: input => JSON.stringify(input),
    });
    const hillevi = people.persona('hillevi');
    const move = (id: string) => {
      // The directory moves the employment too, and with it whom the person reports to (D147).
      people.state.users.set(id, { ...people.state.users.get(id)!, employments: [{ unitId: 'unit-omsorg' }] });
      hold(people.state, id, [{ unitId: 'unit-omsorg', role: 'employee' }]);
      people.state.grants.set(id, {
        unitId: 'unit-omsorg',
        unitLabel: 'Hemtjänsten',
        role: 'employee',
        capabilities: [],
      });
    };
    return {
      uc,
      store,
      seen,
      hillevi,
      move,
      outage: (value: boolean) => {
        down = value;
      },
      failAfterAuthorize: () => {
        failAfterAuthorize = true;
      },
      reads: () => reads,
    };
  }
  test('the directory read once before the dispatch is recorded is the one the send uses: a later failure cannot strand it', async () => {
    const w = ledger();
    const e = await w.uc.approve(w.hillevi, { decisionId: 'd1', operation: 'src.flag', payload: { person: 'maria' } });
    const before = w.reads();
    w.failAfterAuthorize();
    await w.uc.progress(e.id);
    // Had the send resolved again, it would have failed after `execution.dispatched` and been settled unknown.
    expect(await w.store.read(e.id)).toMatchObject({ state: 'succeeded', reason: null });
    expect(w.reads() - before).toBe(1);
    expect(w.seen).toEqual([
      { name: 'src.flag', input: { person: 'maria' }, about: { entity: 'person', relations: { maria: 'managed' } } },
    ]);
  });
  test('a directory that cannot be read at dispatch leaves the write unsent as unavailable, not revoked', async () => {
    const w = ledger();
    const e = await w.uc.approve(w.hillevi, { decisionId: 'd1', operation: 'src.flag', payload: { person: 'maria' } });
    w.outage(true);
    await w.uc.progress(e.id);
    expect(await w.store.read(e.id)).toMatchObject({
      state: 'pending',
      reason: 'source-unavailable',
      dispatchedAt: null,
    });
    expect(w.seen).toEqual([]);
    // When the directory answers again the same approval goes out, once.
    w.outage(false);
    await w.uc.progress(e.id);
    expect(await w.store.read(e.id)).toMatchObject({ state: 'succeeded' });
    expect(w.seen.map(s => [s.name, s.input])).toEqual([['src.flag', { person: 'maria' }]]);
  });
  test('a subject who has moved away revokes a write not yet sent; only a resolved answer does', async () => {
    const w = ledger();
    const e = await w.uc.approve(w.hillevi, { decisionId: 'd1', operation: 'src.flag', payload: { person: 'maria' } });
    w.move('maria');
    await w.uc.progress(e.id);
    expect(await w.store.read(e.id)).toMatchObject({
      state: 'pending',
      reason: 'authority-revoked',
      dispatchedAt: null,
    });
    expect(w.seen).toEqual([]);
  });
  test('what was decided stays readable, and its job too, after the subject has moved away', async () => {
    const w = ledger();
    const e = await w.uc.approve(w.hillevi, { decisionId: 'd1', operation: 'src.flag', payload: { person: 'maria' } });
    await w.uc.progress(e.id);
    const job = await w.uc.approveJob(w.hillevi, {
      decisionId: 'd2',
      steps: [{ id: 's1', kind: 'execute', operation: 'src.flag', payload: { person: 'anna' } }],
    });
    await w.uc.progress(job.steps[0]!.kind === 'execute' ? job.steps[0]!.executionId : '');
    w.move('maria');
    w.move('anna');
    // The decision, the job and what is left to undo are read as they were decided (D117): not resolved again.
    expect(await w.uc.read(w.hillevi, e.id)).toMatchObject({ state: 'succeeded' });
    expect((await w.uc.readJob(w.hillevi, job.id))?.steps[0]).toMatchObject({ state: 'succeeded' });
    // Undo reaches its own answer (this write has no inverse), not "Jobbet finns inte.".
    await expect(w.uc.undoJob(w.hillevi, job.id)).rejects.toThrow('Inget att ångra.');
    // A new write about either of them is refused.
    await expect(
      w.uc.approve(w.hillevi, { decisionId: 'd3', operation: 'src.flag', payload: { person: 'anna' } }),
    ).rejects.toThrow('Okänd förmåga.');
  });
});

describe('whom a call was about, and whether the reader still stands to them (D150)', () => {
  test('a call tells whom it was about by Clew’s own key, with what the read admits; nobody it left out, and nothing for a call that names nobody', async () => {
    const w = world();
    const hillevi = actorOf(w.people.persona('hillevi'));
    const told: unknown[] = [];
    const subjects = (named: readonly unknown[]) => void told.push(...named);
    // Erik is asked for by his user name in another case, and told by his id: the key Clew keeps, which a renamed or
    // reused user name does not move. Karin is no report of Hillevi's, so the read was not about her.
    await w.registry.run(hillevi, 'src.team', { keys: ['ERIK.S', 'anna', 'karin'] }, { subjects });
    expect(told).toEqual([
      { entity: 'person', id: 'erik', admits: ['managed'] },
      { entity: 'person', id: 'anna', admits: ['managed'] },
    ]);
    // A unit is told by its id, with the relations a read about a unit admits.
    told.length = 0;
    await w.registry.run(hillevi, 'src.units', { keys: ['unit-skola', 'unit-omsorg'] }, { subjects });
    expect(told).toEqual([{ entity: 'unit', id: 'unit-skola', admits: ['manages', 'member'] }]);
    // A read whose every key was left out names nobody, and so does a context that carries something else there.
    told.length = 0;
    await w.registry.run(hillevi, 'src.team', { keys: ['karin'] }, { subjects });
    await w.registry.run(hillevi, 'src.team', { keys: ['anna'] }, { subjects: { forged: true } } as never);
    expect(told).toEqual([]);
  });
  test('a read made inside another tells too: a composite that names nobody itself is about whom the read it made was about', async () => {
    const w = world();
    const hillevi = actorOf(w.people.persona('hillevi'));
    const told: unknown[] = [];
    const subjects = (named: readonly unknown[]) => void told.push(...named);
    // `core.ask` declares nobody: it asks the source about the person through `clew.call`, as the same person.
    await w.registry.run(hillevi, 'core.ask', { who: 'anna' }, { subjects });
    expect(told).toEqual([{ entity: 'person', id: 'anna', admits: ['self', 'managed'] }]);
    told.length = 0;
    // The relation `registrar` is resolved for a person's own direct read alone (D121), so a nested read never admits it.
    await w.registry.run(hillevi, 'core.peek', { who: 'erik' }, { subjects });
    expect(told).toEqual([{ entity: 'person', id: 'erik', admits: ['self', 'managed'] }]);
  });
  test('the reader stands to a person as self, as their manager or as a colleague, and to a unit they lead or belong to: each asked for the relations the read admitted', async () => {
    const { people } = world();
    const hillevi = actorOf(people.persona('hillevi'));
    const person = (id: string, ...admits: Array<'self' | 'managed' | 'colleague'>) => ({
      entity: 'person' as const,
      id,
      admits,
    });
    const unit = (id: string, ...admits: Array<'manages' | 'member' | 'below'>) => ({
      entity: 'unit' as const,
      id,
      admits,
    });
    expect(
      await people.relations.stands(hillevi, [
        person('hillevi', 'self', 'managed'),
        person('hillevi', 'managed'),
        person('anna', 'managed'),
        person('anna', 'self'),
        // Karin is a colleague: shown where the read admitted one, and only there.
        person('karin', 'self', 'managed', 'colleague'),
        person('karin', 'self', 'managed'),
        // Nobody the directory holds, and nobody by a user name: the key is Clew's id.
        person('stranger-nobody', 'self', 'managed', 'colleague'),
        person('Erik.S', 'managed'),
        // A report without a user name is one all the same, as a read that names them by id finds them (`relate`).
        person('nameless', 'managed'),
        unit('unit-skola', 'manages'),
        unit('unit-ekonomi', 'manages', 'member'),
        unit('unit-fritids', 'below'),
        unit('unit-fritids', 'manages'),
      ]),
    ).toEqual([true, false, true, false, true, false, false, false, true, true, false, true, false]);
    expect(await people.relations.stands(hillevi, [])).toEqual([]);
    // A caller the directory does not hold stands to nobody.
    expect(await people.relations.stands({ ...hillevi, id: 'ghost' }, [person('anna', 'managed')])).toEqual([false]);
  });
  test('a report who gets another manager, or leaves, is no longer the reader’s to be asked about; a colleague who leaves is nobody’s', async () => {
    const { people } = world();
    const hillevi = actorOf(people.persona('hillevi'));
    const anna = { entity: 'person' as const, id: 'anna', admits: ['self', 'managed'] as Array<'self' | 'managed'> },
      asColleague = { entity: 'person' as const, id: 'anna', admits: ['colleague'] as Array<'colleague'> };
    expect(await people.relations.stands(hillevi, [anna, asColleague])).toEqual([true, false]);
    // Anna's employment names another manager: she is Hillevi's colleague from the next read on.
    const before = people.state.users.get('anna')!;
    people.state.users.set('anna', { ...before, employments: [{ unitId: 'unit-skola', managerId: 'cohead' }] });
    expect(await people.relations.stands(hillevi, [anna, asColleague])).toEqual([false, true]);
    // Anna leaves: she is nobody's to be asked about, as a manager's report or as a colleague.
    people.state.users.set('anna', { ...before, enabled: false });
    expect(await people.relations.stands(hillevi, [anna, asColleague])).toEqual([false, false]);
    // And back under Hillevi, she is hers again.
    people.state.users.set('anna', before);
    expect(await people.relations.stands(hillevi, [anna])).toEqual([true]);
    // A colleague is asked about by their user name alone. One who has none, as an erased row that a client made
    // active again, is nobody a read could name, so no saved answer is shown for them either.
    const karin = { entity: 'person' as const, id: 'karin', admits: ['colleague'] as Array<'colleague'> };
    expect(await people.relations.stands(hillevi, [karin])).toEqual([true]);
    const row = people.state.users.get('karin')!;
    people.state.users.set('karin', { ...row, userName: null });
    expect(await people.relations.relate(hillevi, 'person', ['karin'], ['colleague'], { ids: true })).toEqual([]);
    expect(await people.relations.stands(hillevi, [karin])).toEqual([false]);
    // A user name two rows hold names neither of them to a read, so neither is anybody's colleague to be shown for.
    people.state.users.set('karin', row);
    people.state.users.set('karin-again', { ...row, id: 'karin-again' });
    expect(await people.relations.relate(hillevi, 'person', ['karin'], ['colleague'])).toEqual([]);
    expect(await people.relations.stands(hillevi, [karin, { ...karin, id: 'karin-again' }])).toEqual([false, false]);
  });
  test('a registry without the rule stands to nobody, and a directory that cannot be read is an error, never an answer', async () => {
    const subject = { entity: 'person' as const, id: 'anna', admits: ['managed'] as Array<'managed'> };
    const actor = actorOf(directory().persona('hillevi'));
    expect(await new Registry().stands(actor, [subject])).toEqual([false]);
    expect(await new Registry().stands(actor, [])).toEqual([]);
    const down = new Registry({
      stands: async () => {
        throw new Error('the directory is away');
      },
    });
    await expect(down.stands(actor, [subject])).rejects.toBeInstanceOf(RelationsUnavailableError);
    // An answer shorter than what was asked is read as no for the rest.
    expect(await new Registry({ stands: async () => [true] }).stands(actor, [subject, subject])).toEqual([true, false]);
  });
});
