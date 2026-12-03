import { Registry } from '../registry';
import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext, EntityCard, Subject } from '../../packages/contracts/src/index';
import {
  actorOf,
  audiencedActorOf,
  openGovernance,
  type Actor,
  type Capability,
  type Connector,
} from '../../packages/connectors/src/index';
import { memoryProvisionStore } from '../../apps/server/src/modules/people/adapters/memory';
import { nameManagers } from '../named-managers';
import { staffUsecases } from '../../apps/server/src/modules/people/usecases';
import {
  checkRows,
  chunk,
  followedUnits,
  isKey,
  listedKeys,
  managedPerson,
  nameHolds,
  pageSizeOf,
  pagesOf,
  searchTerms,
} from '../../apps/server/src/modules/entities/domain';
import { entityUsecases } from '../../apps/server/src/modules/entities/usecases';
import { relationUsecases } from '../../apps/server/src/modules/entities/relations';
import type { DirectoryPerson, EntityBudget } from '../../apps/server/src/modules/entities/model';
import { memoryPersonKeys } from '../person-keys';
import { hold, unitsHeld } from '../held-units';

/**
 * Entities (D97) as the person meets them: the real registry with small in-test sources that declare `about`, the
 * people module's directory on its memory store, and the entities use cases wired as the composition wires them. Who
 * may be asked about, what a source is sent and what of its answer is kept, a source that fails or never answers, and
 * authority that changes while the sources answer.
 */
const T = '2026-11-10T08:00:00.000Z';
type Person = { id: string; name: string; userName: string | null; enabled?: boolean; organisationId?: string };

/** The synthetic directory: Hillevi manages the school, Petra the economy unit, Hassan and Mikael are employees. */
function directory(extra: { onSkola?: Person[] } = {}) {
  const store = memoryProvisionStore(),
    s = store.state;
  const person = (p: Person, unitId: string, role: 'manager' | 'employee') => {
    s.users.set(p.id, {
      id: p.id,
      organisationId: p.organisationId ?? 'poc',
      externalId: 'dev:' + p.id,
      userName: p.userName,
      name: p.name,
      email: null,
      photos: [],
      phoneNumbers: [],
      employments: [],
      title: null,
      enabled: p.enabled ?? true,
      createdAt: T,
      updatedAt: T,
    });
    hold(s, p.id, [...(unitsHeld(s, p.id) ?? []), { unitId, role }]);
    s.grants.set(p.id, { unitId, unitLabel: s.units.get(unitId)!.label, role, capabilities: [] });
  };
  s.units.set('unit-skola', { organisationId: 'poc', label: 'Bergsåkers skola' });
  s.units.set('unit-ekonomi', { organisationId: 'poc', label: 'Ekonomiavdelningen' });
  s.units.set('unit-omsorg', { organisationId: 'poc', label: 'Hemtjänsten' });
  s.units.set('unit-annan', { organisationId: 'other', label: 'Annan kommun' });
  person({ id: 'hillevi', name: 'Hillevi Berg', userName: 'hillevi' }, 'unit-skola', 'manager');
  person({ id: 'anna', name: 'Anna Lindqvist', userName: 'anna' }, 'unit-skola', 'employee');
  person({ id: 'erik', name: 'Erik Sund', userName: 'Erik.S' }, 'unit-skola', 'employee');
  person({ id: 'maria', name: 'Maria Öst', userName: 'maria' }, 'unit-skola', 'employee');
  person({ id: 'bo', name: 'Bo Ärlig', userName: 'bo', enabled: false }, 'unit-skola', 'employee');
  person({ id: 'nameless', name: 'Utan Namn', userName: null }, 'unit-skola', 'employee');
  for (const p of extra.onSkola ?? []) person(p, 'unit-skola', 'employee');
  person({ id: 'petra', name: 'Petra Nyström', userName: 'petra' }, 'unit-ekonomi', 'manager');
  person({ id: 'karin', name: 'Karin Åberg', userName: 'karin' }, 'unit-ekonomi', 'employee');
  person({ id: 'hassan', name: 'Hassan Ali', userName: 'hassan' }, 'unit-omsorg', 'employee');
  person(
    { id: 'stranger', name: 'Annan Person', userName: 'stranger', organisationId: 'other' },
    'unit-annan',
    'employee',
  );
  const staff = staffUsecases({ store });
  const persona = (id: string): AuthenticatedContext & { revoke(): void } => {
    const user = s.users.get(id)!,
      grant = s.grants.get(id)!;
    let revoked = false;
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
      authorizationVersion: 'v1',
      sessionBinding: 'test',
      expiresAt: '2099-01-01T00:00:00.000Z',
      async authorize() {
        if (revoked) throw new Error('Authorization changed.');
        return { version: 'v1' };
      },
      revoke() {
        revoked = true;
      },
    };
  };
  /** A node of the tree (D99): the unit and the `unit:` group that names its parent. */
  const node = (unitId: string, label: string, parentUnitId: string | null) => {
    s.units.set(unitId, { organisationId: 'poc', label });
    s.groups.set('group-' + unitId, {
      unitIdentifiers: [],
      id: 'group-' + unitId,
      organisationId: 'poc',
      externalId: 'unit:' + unitId,
      label,
      parentUnitId,
      createdAt: T,
      updatedAt: T,
    });
  };
  // D147: who reports to whom is said on the employments, as a directory says it.
  nameManagers(store.state);
  return { staff, persona, state: s, place: person, node };
}

interface SourceOptions {
  entity?: 'person' | 'unit';
  /** Who it may be asked about (D117); undeclared, the reader themself and their reports. */
  admits?: Array<'self' | 'managed' | 'colleague'>;
  /** For a read about a unit, which units it may be asked about (D117); undeclared, the units the reader manages. */
  unitAdmits?: Array<'manages' | 'member' | 'below'>;
  /** The rows the source answers for the keys it is asked; default one row per key. */
  answer?: (keys: string[], actor: Actor) => Record<string, unknown>;
  roles?: Actor['role'][];
  maxItems?: number;
  /** Never answers; the signal it was given is kept. */
  hang?: boolean;
  fail?: boolean;
  delayMs?: number;
  /** What the source was asked, call by call, and the signals it got. */
  calls?: string[][];
  signals?: AbortSignal[];
  during?: () => void;
}
/** A read about an entity as a connector declares it (D97): `{ keys }` in, one row per key it knows out, a table view. */
function aboutRead(name: string, title: string, options: SourceOptions = {}): Capability {
  let inFlight = 0;
  return {
    name,
    kind: 'read',
    title,
    description: 'x',
    model: false,
    about: { entity: options.entity ?? 'person' },
    ...(options.admits ? { person: { admits: options.admits } } : {}),
    ...(options.unitAdmits ? { unit: { admits: options.unitAdmits } } : {}),
    input: {
      type: 'object',
      properties: { keys: { type: 'array', items: { type: 'string' }, maxItems: options.maxItems ?? 200 } },
      required: ['keys'],
      additionalProperties: false,
    } as never,
    output: {
      type: 'object',
      properties: {
        rows: {
          type: 'array',
          items: {
            type: 'object',
            properties: { key: { type: 'string' }, state: { type: 'string' }, count: { type: 'number' } },
            required: ['key'],
          },
        },
        heading: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['rows'],
    } as never,
    scope: options.roles ? { roles: options.roles } : {},
    view: {
      kind: 'table',
      title: 'state',
      fields: [
        { key: 'state', label: 'Status', format: 'status', tones: { Försenat: 'warn' } },
        { key: 'count', label: 'Antal', format: 'number' },
      ],
    },
    run: async (actor, input: unknown, clew) => {
      const keys = (input as { keys: string[] }).keys;
      options.calls?.push(keys);
      if (clew.signal) options.signals?.push(clew.signal);
      inFlight++;
      peak.value = Math.max(peak.value, inFlight);
      try {
        options.during?.();
        if (options.hang) await new Promise(() => {});
        if (options.delayMs) await new Promise(r => setTimeout(r, options.delayMs));
        if (options.fail) throw new Error('The source is down.');
        return options.answer
          ? options.answer(keys, actor)
          : { rows: keys.map(key => ({ key, state: 'Bokat', count: 1, secret: 'never shown' })) };
      } finally {
        inFlight--;
      }
    },
  };
}
const peak = { value: 0 };
const bookTalk: Capability = {
  name: 'hr.book',
  kind: 'propose',
  title: 'Boka samtal',
  description: 'x',
  model: false,
  about: { entity: 'person', param: 'person' },
  input: {
    type: 'object',
    properties: { person: { type: 'string' } },
    required: ['person'],
    additionalProperties: false,
  } as never,
  output: { type: 'object' } as never,
  scope: { roles: ['manager'] },
  run: async () => ({}),
};
const connector = (id: string, source: string, capabilities: Capability[]): Connector => ({
  id,
  kind: 'passthrough',
  source,
  areas: [],
  capabilities,
});

function world(
  sources: Connector[],
  options: {
    budget?: Partial<EntityBudget>;
    directory?: ReturnType<typeof directory>;
    /** What a kept lens order is built under (composition: the reader's change counters); absent, nothing moves it. */
    lensRevision?: () => string;
  } = {},
) {
  const people = options.directory ?? directory();
  // Who may be asked about as composition installs it (D117): the entities module's rule over the same directory, so
  // every scenario here runs with the real rule, not the test registry's trusting one.
  const relations = relationUsecases({
    directory: people.staff,
    reader: async actor => people.persona(actor.id),
    holders: memoryPersonKeys(people.state).holders,
  });
  const registry = new Registry({ relations: relations.relate });
  for (const c of sources) registry.register(c);
  const cardsAsked: Subject[] = [];
  const card: EntityCard = { threadId: 'thread-1', title: 'Sjukanmälan', source: 'Personalsystemet', kind: 'act' };
  const logged: unknown[][] = [];
  const real = entityUsecases({
    directory: people.staff,
    sources: {
      reads: async (actor, kind) => registry.aboutReads(actor, kind),
      actions: async (actor, kind) => registry.aboutActions(actor, kind),
    },
    read: (persona, capability, input, signal) =>
      registry.clewFor(audiencedActorOf(persona), { signal }).call(capability, input),
    cards: async (_persona, subject) => {
      cardsAsked.push(subject);
      return subject.key === 'anna' ? [card] : [];
    },
    budget: { totalMs: 200, concurrency: 2, ...options.budget },
    ...(options.lensRevision && { lensRevision: async () => options.lensRevision!() }),
    log: (...line) => logged.push(line),
  });
  /**
   * A read of rows that names no keys asks as a page that names everybody the directory holds, people and units alike:
   * the rule keeps the reader's own (D161), so such a test says what it said when the list was read whole.
   */
  const entities = {
    ...real,
    rows: (
      persona: AuthenticatedContext,
      kind: 'person' | 'unit',
      capability: string,
      keys: readonly string[] = [...people.state.users.keys(), ...people.state.units.keys()],
    ) => real.rows(persona, kind, capability, keys),
  };
  /** What an administrator chose for a connector (D97 items 3 and 4), as the governance carries it. */
  const choose = (id: string, capabilities: Record<string, { lens?: true; column?: string; enabled?: false }>) =>
    registry.govern(id, { ...openGovernance(), capabilities });
  return { registry, entities, people, choose, cardsAsked, logged };
}

/** Personalsystemet with a lens and a column chosen, the appraisal source with a lens, and the booking action. */
function standard(options: { hr?: SourceOptions; appraisals?: SourceOptions } = {}) {
  const w = world([
    connector('hr', 'Personalsystemet', [
      aboutRead('hr.absence', 'Frånvaro', options.hr),
      aboutRead('hr.skills', 'Kompetenser'),
      bookTalk,
    ]),
    connector('appraisals', 'Utvecklingssamtal', [aboutRead('appraisals.round', 'Samtal', options.appraisals)]),
  ]);
  w.choose('hr', { 'hr.absence': { lens: true, column: 'state' } });
  w.choose('appraisals', { 'appraisals.round': { lens: true } });
  return w;
}

describe('the pure rules: keys, calls and what is kept of an answer', () => {
  const view = {
    kind: 'table' as const,
    title: 'state',
    fields: [{ key: 'state', label: 'Status' }],
    open: { capability: 'x.one', title: 'En', params: { id: 'ref' } },
  };
  test('a row about a key not asked, a second row for a key and what the view does not draw are dropped; case is not a difference for a person', () => {
    const checked = checkRows('person', ['anna', 'Erik.S'], view, {
      rows: [
        { key: 'ANNA', state: 'Bokat', ref: 'r1', secret: 'x' },
        { key: 'anna', state: 'Klart' },
        { key: 'erik.s', state: 'Ej bokat' },
        { key: 'karin', state: 'Bokat' },
        { state: 'utan nyckel' },
      ],
      heading: 'Utvecklingssamtal 2026',
      note: 42,
    });
    expect(checked).toEqual({
      rows: [
        { key: 'anna', state: 'Bokat', ref: 'r1' },
        { key: 'Erik.S', state: 'Ej bokat' },
      ],
      heading: 'Utvecklingssamtal 2026',
    });
  });
  test("a unit's key is its id, exactly; an answer without rows where the view says is a broken source", () => {
    expect(checkRows('unit', ['unit-a'], view, { rows: [{ key: 'UNIT-A' }, { key: 'unit-a' }] })?.rows).toEqual([
      { key: 'unit-a' },
    ]);
    expect(checkRows('person', ['anna'], view, { items: [] })).toBeUndefined();
  });
  test('keys go in calls of at most what the source takes, never more than 200', () => {
    const keys = Array.from({ length: 450 }, (_, i) => 'p' + i);
    expect(chunk(keys, 200).map(c => c.length)).toEqual([200, 200, 50]);
    expect(chunk(keys, 500).map(c => c.length)).toEqual([200, 200, 50]);
    expect(chunk(keys, 100).map(c => c.length)).toEqual([100, 100, 100, 100, 50]);
    expect(chunk([], 200)).toEqual([]);
  });
  test('the list asks about each person once, by id in Clew and user name at the source, never the deactivated or someone without a user name', () => {
    const reach = {
      units: [],
      managed: [
        {
          unitId: 'a',
          unitLabel: 'A',
          people: [
            { id: '1', name: 'Anna', userName: 'anna', enabled: true },
            { id: '2', name: 'Bo', userName: 'bo', enabled: false },
            { id: '3', name: 'Cia', userName: null, enabled: true },
          ],
        },
        { unitId: 'b', unitLabel: 'B', people: [{ id: '1', name: 'Anna', userName: 'ANNA', enabled: true }] },
      ],
      above: [],
    };
    expect(listedKeys('person', reach)).toEqual([{ key: '1', sourceKey: 'anna' }]);
    expect(
      listedKeys('unit', {
        units: [{ unitId: 'a', unitLabel: 'A', role: 'employee' }],
        managed: [],
        above: [],
      }),
    ).toEqual([{ key: 'a', sourceKey: 'a' }]);
  });
  test('a source is told as followed the units the reader manages and those below, never one they are only placed on (D117, D135 item 5)', () => {
    // Anna leads A and is a teacher on B as well. Bo, employed on A, reports to her and leads C (D147), so C is below.
    const reach = {
      units: [
        { unitId: 'a', unitLabel: 'A', role: 'manager' as const },
        { unitId: 'b', unitLabel: 'B', role: 'employee' as const },
      ],
      managed: [
        {
          unitId: 'a',
          unitLabel: 'A',
          people: [
            {
              id: 'bo',
              name: 'Bo',
              userName: 'bo',
              enabled: true,
              below: [{ unitId: 'c', unitLabel: 'C', role: 'manager' as const }],
            },
          ],
        },
      ],
      above: [],
    };
    expect(followedUnits(reach)).toEqual([
      { unitId: 'a', unitLabel: 'A' },
      { unitId: 'c', unitLabel: 'C' },
    ]);
    // The list still has B, where she is a member, and a read that admits a member is asked about it.
    expect(listedKeys('unit', reach).map(u => u.key)).toEqual(['a', 'b', 'c']);
    // A manager's role on a unit not on her cards is still one she manages.
    expect(followedUnits({ ...reach, units: [{ unitId: 'd', unitLabel: 'D', role: 'manager' }], managed: [] })).toEqual(
      [{ unitId: 'd', unitLabel: 'D' }],
    );
    // Placed on C as an employee as well, Anna still follows it up below A: being placed on a unit takes nothing away.
    const onC = { ...reach, units: [...reach.units, { unitId: 'c', unitLabel: 'C', role: 'employee' as const }] };
    expect(followedUnits(onC)).toEqual([
      { unitId: 'a', unitLabel: 'A' },
      { unitId: 'c', unitLabel: 'C' },
    ]);
    // The list is unchanged by it: C is one of her units, listed once there.
    expect(listedKeys('unit', onC).map(u => u.key)).toEqual(['a', 'b', 'c']);
    // D147: Cia is employed on E, which she leads, and reports to Anna, so E is below though Anna has its card and does
    // not lead it. F only holds Dan, a report of hers who leads nothing: it is no unit of Anna's in any way.
    const person = (id: string, role: 'manager' | 'employee') => ({ id, name: id, userName: id, enabled: true, role });
    const cards = {
      ...reach,
      managed: [
        ...reach.managed,
        { unitId: 'e', unitLabel: 'E', people: [person('cia', 'manager')] },
        { unitId: 'f', unitLabel: 'F', people: [person('dan', 'employee')] },
      ],
    };
    expect(followedUnits(cards).map(u => u.unitId)).toEqual(['a', 'c', 'e']);
    expect(listedKeys('unit', cards).map(u => u.key)).toEqual(['a', 'b', 'c', 'e']);
    // Someone who also manages Anna is not her report, so what they lead is not below her.
    expect(followedUnits({ ...cards, above: ['bo'] }).map(u => u.unitId)).toEqual(['a', 'e']);
    // A report who has been deactivated and is still in a unit's manager group leads nobody: the unit is not below
    // Anna through them, and a source is not told it as one she follows up.
    const left = {
      ...cards,
      managed: cards.managed.map(unit =>
        unit.unitId === 'e' ? { ...unit, people: unit.people.map(p => ({ ...p, enabled: false })) } : unit,
      ),
    };
    expect(followedUnits(left).map(u => u.unitId)).toEqual(['a', 'c']);
    expect(listedKeys('unit', left).map(u => u.key)).toEqual(['a', 'b', 'c']);
  });
  /** A reader who leads no unit, with nobody who reports to them and nobody above. */
  const NO_LINE = { units: [], managed: [], above: [] };
  test("a person on the reader's list is found on the first card that holds them, and is employed there (D147, W1)", () => {
    const sara = { id: 'sara', name: 'Sara Ek', userName: 'sara', enabled: true };
    // Sara leads Arkivdepån as well: `below` is the other units a report leads, and takes her off no card.
    const leading = { ...sara, below: [{ unitId: 'depa', unitLabel: 'Arkivdepån', role: 'manager' as const }] };
    const card = (unitId: string, unitLabel: string, people: DirectoryPerson[]) => ({ unitId, unitLabel, people });
    const arkivet = card('arkiv', 'Arkivet', [leading]);
    // Three employments name the reader: the first card in the list's order, also when she leads a unit beside it.
    // Every card is the unit of an employment, so she is placed on it; before D147 a card with `below` did not place.
    expect(
      managedPerson(
        {
          ...NO_LINE,
          managed: [arkivet, card('skola', 'Bergsåkers skola', [sara]), card('omsorg', 'Hemtjänsten', [sara])],
        },
        'sara',
      ),
    ).toEqual({ person: leading, unit: { unitId: 'arkiv', unitLabel: 'Arkivet' }, placed: true });
    // Without a unit of her own to lead she is found the same way.
    expect(
      managedPerson(
        { ...NO_LINE, managed: [card('skola', 'Bergsåkers skola', [sara]), card('omsorg', 'Hemtjänsten', [sara])] },
        'sara',
      ),
    ).toEqual({ person: sara, unit: { unitId: 'skola', unitLabel: 'Bergsåkers skola' }, placed: true });
    // Not on the reader's list, or not someone who can be asked about: nobody.
    expect(managedPerson({ ...NO_LINE, managed: [arkivet] }, 'anna')).toBeUndefined();
    expect(
      managedPerson(
        { ...NO_LINE, managed: [card('skola', 'Bergsåkers skola', [{ ...sara, userName: null }])] },
        'sara',
      ),
    ).toBeUndefined();
  });
  test('a key with a NUL names no entity of either kind, and a person key is no longer than an id (D122)', () => {
    for (const kind of ['person', 'unit'] as const) {
      expect(isKey(kind, 'anna')).toBe(true);
      expect(isKey(kind, '')).toBe(false);
      expect(isKey(kind, 'an\u0000na')).toBe(false);
      expect(isKey(kind, '\u0000')).toBe(false);
    }
    expect(isKey('person', 'x'.repeat(80))).toBe(true);
    expect(isKey('person', 'x'.repeat(81))).toBe(false);
    expect(isKey('unit', 'x'.repeat(81))).toBe(true);
  });
});

describe('the list of people or units', () => {
  test("a manager gets one group per unit they manage, with the administrator's columns and lenses and the actions", async () => {
    const { entities, people } = standard();
    const list = await entities.list(people.persona('hillevi'), 'person');
    expect(list.groups).toEqual([
      {
        id: 'unit-skola',
        label: 'Bergsåkers skola',
        count: 3,
        total: 3,
        page: 1,
        entities: [
          // Clew's key is the id (D122); the source's key is the user name, in the directory's spelling.
          {
            kind: 'person',
            key: 'anna',
            sourceKey: 'anna',
            name: 'Anna Lindqvist',
            detail: 'Bergsåkers skola',
            id: 'anna',
          },
          {
            kind: 'person',
            key: 'erik',
            sourceKey: 'Erik.S',
            name: 'Erik Sund',
            detail: 'Bergsåkers skola',
            id: 'erik',
          },
          {
            kind: 'person',
            key: 'maria',
            sourceKey: 'maria',
            name: 'Maria Öst',
            detail: 'Bergsåkers skola',
            id: 'maria',
          },
        ],
      },
    ]);
    expect([list.people, list.allGroups]).toEqual([3, [{ id: 'unit-skola', label: 'Bergsåkers skola', count: 3 }]]);
    // No lens was asked for, so none is answered and no source was called.
    expect(list.lens).toBeUndefined();
    expect(list.columns).toEqual([
      {
        capability: 'hr.absence',
        source: 'Personalsystemet',
        title: 'Frånvaro',
        field: { key: 'state', label: 'Status', format: 'status', tones: { Försenat: 'warn' } },
      },
    ]);
    // By the source's name in Swedish order (no source here is Clew's own), whatever was registered first.
    expect(list.lenses.map(l => [l.connector, l.capability, l.source])).toEqual([
      ['hr', 'hr.absence', 'Personalsystemet'],
      ['appraisals', 'appraisals.round', 'Utvecklingssamtal'],
    ]);
    expect(list.actions).toEqual([
      {
        capability: 'hr.book',
        connector: 'hr',
        source: 'Personalsystemet',
        title: 'Boka samtal',
        kind: 'propose',
        param: 'person',
        // It asks nothing and says nothing beforehand (D112): the dialog draws only its description.
        path: { asks: [], effect: false, description: 'x' },
      },
    ]);
  });
  test('an employee is not refused: no groups, and only what their scope reaches', async () => {
    const { entities, people } = standard();
    const list = await entities.list(people.persona('hassan'), 'person');
    expect(list.groups).toEqual([]);
    expect(list.lenses.map(l => l.capability)).toEqual(['hr.absence', 'appraisals.round']);
    expect(list.actions).toEqual([]);
  });
  test("another unit's manager sees their own people and none of the colleague's", async () => {
    const { entities, people } = standard();
    const list = await entities.list(people.persona('petra'), 'person');
    expect(list.groups.map(g => [g.id, g.entities.map(e => e.key)])).toEqual([['unit-ekonomi', ['karin']]]);
  });
  test('units: one group with the units the reader manages or belongs to', async () => {
    const { entities, people } = standard();
    expect((await entities.list(people.persona('hassan'), 'unit')).groups).toEqual([
      {
        id: 'units',
        label: 'Mina enheter',
        count: 1,
        total: 1,
        page: 1,
        entities: [
          { kind: 'unit', key: 'unit-omsorg', sourceKey: 'unit-omsorg', name: 'Hemtjänsten', id: 'unit-omsorg' },
        ],
      },
    ]);
  });
  test('a source that is switched off, or an action outside the scope, is not offered', async () => {
    const { entities, people, choose } = standard();
    choose('hr', { 'hr.absence': { lens: true, column: 'state', enabled: false } });
    const list = await entities.list(people.persona('hillevi'), 'person');
    expect(list.columns).toEqual([]);
    expect(list.lenses.map(l => l.capability)).toEqual(['appraisals.round']);
  });
});

/** Forty-five more people on the school, whose names sort after Anna, Erik and Maria: "Person 00" to "Person 44". */
const crowd = (n = 45) =>
  Array.from({ length: n }, (_, i) => ({
    id: 'p' + i,
    name: 'Person ' + String(i).padStart(2, '0'),
    userName: 'p' + i,
  }));
/** Hillevi with the school's crowd and, on Arkivet which she also leads, five archivists who report to her. */
function twoUnits(sources: Connector[], options: Parameters<typeof world>[1] = {}) {
  const people = directory({ onSkola: crowd() });
  people.state.units.set('unit-arkiv', { organisationId: 'poc', label: 'Arkivet' });
  hold(people.state, 'hillevi', [...unitsHeld(people.state, 'hillevi')!, { unitId: 'unit-arkiv', role: 'manager' }]);
  for (let i = 0; i < 5; i++) {
    people.place({ id: 'a' + i, name: 'Arkivarie ' + i, userName: 'a' + i }, 'unit-arkiv', 'employee');
    people.state.users.get('a' + i)!.employments = [{ unitId: 'unit-arkiv', managerId: 'hillevi' }];
  }
  return world(sources, { ...options, directory: people });
}
const names = (group: { entities: Array<{ name: string }> } | undefined) => group?.entities.map(e => e.name);

describe('a page of each unit, cut by the server from everybody (D161)', () => {
  test("a unit answers twenty people at a time, at the page asked for, with how many it holds; the size is the reader's", async () => {
    const w = world([], { directory: directory({ onSkola: crowd() }) });
    const hillevi = w.people.persona('hillevi');
    const whole = (await w.entities.list(hillevi, 'person', { size: 100 })).groups[0]!;
    // Everybody: Anna, Erik, Maria and the forty-five. The deactivated and the nameless are never listed.
    expect([whole.count, whole.total, whole.page, whole.entities.length]).toEqual([48, 48, 1, 48]);
    const order = names(whole)!;
    const first = await w.entities.list(hillevi, 'person');
    expect([first.people, first.allGroups]).toEqual([48, [{ id: 'unit-skola', label: 'Bergsåkers skola', count: 48 }]]);
    expect(first.groups).toHaveLength(1);
    expect([first.groups[0]!.count, first.groups[0]!.total, first.groups[0]!.page]).toEqual([48, 48, 1]);
    expect(names(first.groups[0])).toEqual(order.slice(0, 20));
    // The page of the one unit drawn is the number alone, as the address says it.
    const second = (await w.entities.list(hillevi, 'person', { page: 2 })).groups[0]!;
    expect([second.page, names(second)]).toEqual([2, order.slice(20, 40)]);
    const last = (await w.entities.list(hillevi, 'person', { pages: [{ group: 'unit-skola', page: 3 }] })).groups[0]!;
    expect([last.page, names(last)]).toEqual([3, order.slice(40)]);
    // A page past the last is the last, and fifty at a time is two pages: a selection never answers an empty page.
    const past = (await w.entities.list(hillevi, 'person', { page: 99 })).groups[0]!;
    expect([past.page, names(past)]).toEqual([3, order.slice(40)]);
    const fifty = (await w.entities.list(hillevi, 'person', { size: 50, page: 2 })).groups[0]!;
    expect([fifty.page, names(fifty)]).toEqual([1, order]);
  });
  test("a list of units is answered whole, whatever size is asked for: the pages are a list of people's", async () => {
    const units = Array.from({ length: 45 }, (_, i) => ({
      kind: 'unit' as const,
      key: 'u' + i,
      sourceKey: 'u' + i,
      name: 'Enhet ' + i,
      id: 'u' + i,
    }));
    const below = [{ id: 'below', label: 'Enheter under dig', entities: units }];
    // Läget's register and the menu of the units followed up draw every unit: forty-five are one page.
    const [whole] = pagesOf(below, { page: 3 }, pageSizeOf('unit', { size: 20 }));
    expect([whole!.count, whole!.total, whole!.page, whole!.entities.length]).toEqual([45, 45, 1, 45]);
    // The words narrow units as they narrow people: nine hold a "4".
    expect(pagesOf(below, { words: 'ENHET 4' }, pageSizeOf('unit', {}))[0]!.total).toBe(9);
    expect([pageSizeOf('person', {}), pageSizeOf('person', { size: 50 })]).toEqual([20, 50]);
    // And through the use case: the school's manager has one unit in the list, drawn whole on its one page.
    const w = world([]);
    const list = await w.entities.list(w.people.persona('hillevi'), 'unit', { size: 20, page: 9 });
    expect(list.groups.map(g => [g.id, g.count, g.page, g.entities.map(e => e.key)])).toEqual([
      ['units', 1, 1, ['unit-skola']],
    ]);
  });
  test('a search looks through everybody of every unit and the pages are cut from what it leaves, never one page alone', async () => {
    const w = twoUnits([]);
    const hillevi = w.people.persona('hillevi');
    // "Person 44" is on the school's third page. Asked for from the first, the search finds them all the same.
    const found = await w.entities.list(hillevi, 'person', { words: 'person 44' });
    expect(found.groups.map(g => [g.id, g.count, g.total, g.page, names(g)])).toEqual([
      ['unit-arkiv', 5, 0, 1, []],
      ['unit-skola', 48, 1, 1, ['Person 44']],
    ]);
    // Every word must be in the name, wherever and in any order; case is no difference, in Swedish letters too.
    const of = async (words: string) =>
      (await w.entities.list(hillevi, 'person', { words })).groups.flatMap(g => names(g)!);
    expect(await of('LIND an')).toEqual(['Anna Lindqvist']);
    expect(await of('öst')).toEqual(['Maria Öst']);
    expect(await of('  ')).toHaveLength(25);
    expect(await of('person arkivarie')).toEqual([]);
    // A letter with dots or a ring is the same letter however it is encoded: the words typed as an "o" and its dots
    // find the name kept as one letter, and a name a directory sent in pieces is found by the words typed whole.
    expect(await of('öst')).toEqual(['Maria Öst']);
    expect(nameHolds('Åsa Ström', searchTerms('ström åsa'))).toBe(true);
    // Forty-five match "person": the pager counts the matches, and their third page holds the last five.
    const many = await w.entities.list(hillevi, 'person', {
      words: 'person',
      pages: [{ group: 'unit-skola', page: 3 }],
    });
    const school = many.groups.find(g => g.id === 'unit-skola')!;
    expect([school.count, school.total, school.page, school.entities.length]).toEqual([48, 45, 3, 5]);
    // Fourteen have a "1" in the name. The third page that was asked for is not there, so the last one is answered.
    const fewer = await w.entities.list(hillevi, 'person', {
      words: 'person 1',
      pages: [{ group: 'unit-skola', page: 3 }],
    });
    const left = fewer.groups.find(g => g.id === 'unit-skola')!;
    expect([left.total, left.page, names(left)]).toEqual([
      14,
      1,
      ['Person 01', ...Array.from({ length: 10 }, (_, i) => 'Person 1' + i), 'Person 21', 'Person 31', 'Person 41'],
    ]);
    // How many people there are is said before the search: forty-eight on the school and five in the archive.
    expect([found.people, found.found, found.allGroups.map(g => g.count)]).toEqual([53, 1, [5, 48]]);
    expect((await w.entities.list(hillevi, 'person')).found).toBe(53);
  });
  test("someone on two of the reader's units stands under both and is one person, and one hit of a search", async () => {
    const w = twoUnits([]);
    // Anna of the school has an employment in the archive too, and reports to Hillevi on both.
    w.people.place({ id: 'anna', name: 'Anna Lindqvist', userName: 'anna' }, 'unit-arkiv', 'employee');
    w.people.state.users.get('anna')!.employments = [
      { unitId: 'unit-skola', managerId: 'hillevi' },
      { unitId: 'unit-arkiv', managerId: 'hillevi' },
    ];
    const hillevi = w.people.persona('hillevi');
    const all = await w.entities.list(hillevi, 'person');
    expect([all.people, all.found, all.allGroups.map(g => g.count)]).toEqual([53, 53, [6, 48]]);
    const anna = await w.entities.list(hillevi, 'person', { words: 'anna lind' });
    expect(anna.groups.map(g => [g.id, g.total, names(g)])).toEqual([
      ['unit-arkiv', 1, ['Anna Lindqvist']],
      ['unit-skola', 1, ['Anna Lindqvist']],
    ]);
    expect([anna.people, anna.found]).toEqual([53, 1]);
    // In the one unit drawn alone she is counted there, as everybody is.
    const archive = await w.entities.list(hillevi, 'person', { group: 'unit-arkiv', words: 'a' });
    expect([archive.people, archive.found]).toEqual([6, 6]);
  });
  test('each unit is stepped through on its own, one unit can be drawn alone, and a unit the reader has not narrows nothing', async () => {
    const w = twoUnits([]);
    const hillevi = w.people.persona('hillevi');
    const both = await w.entities.list(hillevi, 'person', { pages: [{ group: 'unit-skola', page: 2 }] });
    expect(both.groups.map(g => [g.id, g.page, g.entities.length])).toEqual([
      ['unit-arkiv', 1, 5],
      ['unit-skola', 2, 20],
    ]);
    // A page named without its unit is nobody's where several units are drawn.
    expect((await w.entities.list(hillevi, 'person', { page: 2 })).groups.map(g => g.page)).toEqual([1, 1]);
    const one = await w.entities.list(hillevi, 'person', { group: 'unit-skola', page: 2 });
    expect(one.groups.map(g => [g.id, g.page, g.entities.length])).toEqual([['unit-skola', 2, 20]]);
    // The units to narrow to are all of them, whatever was chosen; the people counted are those of the unit drawn.
    expect([one.people, one.allGroups.map(g => g.id)]).toEqual([48, ['unit-arkiv', 'unit-skola']]);
    const mistaken = await w.entities.list(hillevi, 'person', { group: 'unit-ekonomi' });
    expect(mistaken.groups.map(g => g.id)).toEqual(['unit-arkiv', 'unit-skola']);
  });
  test('"Just nu" is read for the people the pages draw, and nobody else', async () => {
    const naming: Subject[][] = [];
    const people = directory({ onSkola: crowd() });
    const registry = new Registry({});
    const entities = entityUsecases({
      directory: people.staff,
      sources: {
        reads: async (a, k) => registry.aboutReads(a, k),
        actions: async (a, k) => registry.aboutActions(a, k),
      },
      read: async () => ({}),
      cards: async () => [],
      cardsNaming: async (_p, subjects) => {
        naming.push(subjects);
        return [{ threadId: 't1', title: 'x', source: 'y', kind: 'act', subjects: [{ entity: 'person', key: 'p44' }] }];
      },
    });
    const hillevi = people.persona('hillevi');
    expect((await entities.list(hillevi, 'person')).attention).toEqual([]);
    expect(naming[0]).toHaveLength(20);
    expect((await entities.list(hillevi, 'person', { page: 3 })).attention).toEqual([
      { key: 'p44', act: 1, proposals: 0, threadId: 't1' },
    ]);
    expect(naming[1]).toHaveLength(8);
  });
  test('under a lens the whole unit is put in its order of need before the page is cut; its rows come for the people drawn and its numbers for everybody', async () => {
    const calls: string[][] = [];
    // The source knows forty of the forty-eight: "Person 44", last in the directory, is late, as "Person 30" is.
    const answer = (keys: string[]) => ({
      rows: keys
        .filter(k => /^p\d+$/.test(k) && Number(k.slice(1)) >= 5)
        .map(key => ({ key, state: key === 'p44' || key === 'p30' ? 'Försenat' : 'Bokat', count: 1 })),
      heading: 'Samtal 2026',
    });
    const w = world([connector('hr', 'Personalsystemet', [aboutRead('hr.absence', 'Frånvaro', { calls, answer })])], {
      directory: directory({ onSkola: crowd() }),
    });
    w.choose('hr', { 'hr.absence': { lens: true } });
    const hillevi = w.people.persona('hillevi');
    const list = await w.entities.list(hillevi, 'person', { lens: 'hr.absence' });
    // One call for everybody of the unit: the order is the whole unit's.
    expect(calls.map(c => c.length)).toEqual([48]);
    const page = list.groups[0]!;
    // The late ones first, in the directory's order, then those with a row; the people the source does not know last.
    expect(names(page)!.slice(0, 3)).toEqual(['Person 30', 'Person 44', 'Person 05']);
    expect(list.lens).toMatchObject({ capability: 'hr.absence', status: 'ok', heading: 'Samtal 2026' });
    // The rows that reach the browser are the twenty drawn, and only what the view draws of each.
    expect(list.lens!.rows).toHaveLength(20);
    expect(list.lens!.rows[0]).toEqual({ key: 'p30', state: 'Försenat', count: 1 });
    expect(list.lens!.summary).toEqual({
      capability: 'hr.absence',
      status: 'ok',
      of: 48,
      covered: 40,
      marked: 2,
      tone: 'warn',
      values: [
        { value: 'Bokat', count: 38 },
        { value: 'Försenat', count: 2 },
      ],
    });
    // The last page holds those the source has no row for, and no row comes with them.
    const last = await w.entities.list(hillevi, 'person', { lens: 'hr.absence', page: 3 });
    expect(names(last.groups[0])).toEqual([
      'Anna Lindqvist',
      'Erik Sund',
      'Maria Öst',
      'Person 00',
      'Person 01',
      'Person 02',
      'Person 03',
      'Person 04',
    ]);
    expect(last.lens!.rows).toEqual([]);
    // A search under the lens keeps the lens's order among those it leaves, and the numbers stay everybody's.
    const searched = await w.entities.list(hillevi, 'person', { lens: 'hr.absence', words: 'person 4' });
    // Nine have a "4" in the name: the late one first, those with a row after, and "Person 04" without one last.
    expect(names(searched.groups[0])).toEqual([
      'Person 44',
      'Person 14',
      'Person 24',
      'Person 34',
      'Person 40',
      'Person 41',
      'Person 42',
      'Person 43',
      'Person 04',
    ]);
    expect([searched.groups[0]!.total, searched.lens!.summary.of, searched.lens!.summary.marked]).toEqual([9, 48, 2]);
  });
  test('paging or searching a warm lens only asks for visible people, and a membership change rebuilds its order', async () => {
    const calls: string[][] = [];
    const w = twoUnits([connector('hr', 'HR', [aboutRead('hr.status', 'Status', { calls })])]);
    w.choose('hr', { 'hr.status': { lens: true } });
    const actor = w.people.persona('hillevi');
    const select = { lens: 'hr.status' };
    const first = await w.entities.list(actor, 'person', select);
    expect(calls.flat()).toHaveLength(first.people);
    calls.length = 0;
    const second = await w.entities.list(actor, 'person', {
      ...select,
      pageUnit: 'unit-skola',
      pages: [{ group: 'unit-skola', page: 2 }],
    });
    expect(second.groups.map(g => [g.id, g.page])).toEqual([['unit-skola', 2]]);
    expect(calls.flat()).toEqual(second.groups[0]!.entities.map(e => e.sourceKey));
    calls.length = 0;
    const searched = await w.entities.list(actor, 'person', { ...select, words: 'Person 44' });
    expect(searched.found).toBe(1);
    expect(calls).toEqual([['p44']]);
    calls.length = 0;
    w.people.state.users.get('p44')!.enabled = false;
    const updated = await w.entities.list(actor, 'person', { ...select, words: 'Person 44' });
    expect(updated.found).toBe(0);
    expect(updated.lens?.summary.of).toBe(first.people - 1);
    expect(calls.flat()).toHaveLength(first.people - 1);
    expect(calls.flat()).not.toContain('p44');
  });
  test('a changed priority in a visible source row rebuilds the order before returning the page', async () => {
    let overdue = false;
    const calls: string[][] = [];
    const source = aboutRead('hr.status', 'Status', {
      calls,
      answer: keys => ({
        rows: keys.map(key => ({ key, state: overdue && key === 'p44' ? 'Försenat' : 'Bokat' })),
      }),
    });
    const w = twoUnits([connector('hr', 'HR', [source])]);
    w.choose('hr', { 'hr.status': { lens: true } });
    const actor = w.people.persona('hillevi');
    const select = { lens: 'hr.status', group: 'unit-skola' };
    const first = await w.entities.list(actor, 'person', select);
    expect(first.lens!.summary.marked).toBe(0);
    overdue = true;
    calls.length = 0;
    const last = await w.entities.list(actor, 'person', { ...select, page: 3 });
    expect(last.lens!.summary.marked).toBe(1);
    expect(last.groups[0]!.entities.map(e => e.id)).not.toContain('p44');
    expect(calls.map(keys => keys.length)).toEqual([8, 48]);
    const updated = await w.entities.list(actor, 'person', select);
    expect(updated.groups[0]!.entities[0]!.id).toBe('p44');
  });
  test('a warm lens discards its order and summary if a visible read fails, and is read again if its people change during the call', async () => {
    const source: SourceOptions = {};
    const w = twoUnits([connector('hr', 'HR', [aboutRead('hr.status', 'Status', source)])]);
    w.choose('hr', { 'hr.status': { lens: true } });
    const actor = w.people.persona('hillevi');
    const select = { lens: 'hr.status', words: 'Person 44' };
    const first = await w.entities.list(actor, 'person', select);
    expect(first.lens!.summary.covered).toBe(first.people);
    source.fail = true;
    const failed = await w.entities.list(actor, 'person', select);
    expect(failed.lens).toMatchObject({
      status: 'unavailable',
      rows: [],
      summary: { status: 'unavailable', covered: 0 },
    });
    source.fail = false;
    await w.entities.list(actor, 'person', select);
    // Someone leaves while the source answers. The numbers made before are about a list that is no more, so the lens is
    // read once more and answers about the people as they then are.
    source.during = () => {
      w.people.state.users.get('p44')!.enabled = false;
    };
    const changed = await w.entities.list(actor, 'person', select);
    expect(changed.found).toBe(0);
    expect(changed.lens).toMatchObject({
      status: 'ok',
      rows: [],
      summary: { status: 'ok', of: first.people - 1, covered: first.people - 1 },
    });
  });
  test('people who change on every read of a lens leave it unanswered: it is read twice, never without end', async () => {
    const calls: string[][] = [];
    const source: SourceOptions = { calls };
    const w = twoUnits([connector('hr', 'HR', [aboutRead('hr.status', 'Status', source)])]);
    w.choose('hr', { 'hr.status': { lens: true } });
    const actor = w.people.persona('hillevi');
    const plain = await w.entities.list(actor, 'person');
    let leaving = 0;
    source.during = () => {
      w.people.state.users.get('p' + leaving++)!.enabled = false;
    };
    const list = await w.entities.list(actor, 'person', { lens: 'hr.status' });
    expect(calls).toHaveLength(2);
    expect(list.people).toBe(plain.people - 2);
    expect(list.lens).toEqual({
      capability: 'hr.status',
      status: 'unavailable',
      rows: [],
      summary: {
        capability: 'hr.status',
        status: 'unavailable',
        of: plain.people - 2,
        covered: 0,
        marked: 0,
        values: [],
      },
    });
    // The list is the directory's, in its own order, and the next read answers once the people stand still.
    expect(names(list.groups[1])!.slice(0, 3)).toEqual(['Anna Lindqvist', 'Erik Sund', 'Maria Öst']);
    source.during = undefined;
    const settled = await w.entities.list(actor, 'person', { lens: 'hr.status' });
    expect(settled.lens).toMatchObject({ status: 'ok', summary: { covered: plain.people - 2 } });
  });
  test('a counter that moves while the source answers withholds nothing: the lens answers, and its order is built again next time', async () => {
    const calls: string[][] = [];
    const source: SourceOptions = { calls };
    let revision = 1;
    const w = twoUnits([connector('hr', 'HR', [aboutRead('hr.status', 'Status', source)])], {
      lensRevision: () => String(revision),
    });
    w.choose('hr', { 'hr.status': { lens: true } });
    const actor = w.people.persona('hillevi');
    const select = { lens: 'hr.status' };
    // The reader's own content moves while the source answers (a card of theirs is written, a timer of theirs fires).
    source.during = () => {
      revision++;
    };
    const first = await w.entities.list(actor, 'person', select);
    expect(first.lens).toMatchObject({ status: 'ok', summary: { status: 'ok', covered: first.people } });
    expect(first.lens!.rows.length).toBeGreaterThan(0);
    expect(calls.flat()).toHaveLength(first.people);
    // The order was built under a revision that is no more, so it was not kept: everybody is asked about again.
    source.during = undefined;
    calls.length = 0;
    await w.entities.list(actor, 'person', select);
    expect(calls.flat()).toHaveLength(first.people);
    // Under a revision that stands the order is kept, and the next page asks about those it draws.
    calls.length = 0;
    const warm = await w.entities.list(actor, 'person', select);
    const drawn = new Set(warm.groups.flatMap(g => g.entities.map(e => e.sourceKey)));
    expect(drawn.size).toBeLessThan(first.people);
    expect(new Set(calls.flat())).toEqual(drawn);
    // And a revision that moved between two reads builds it again.
    revision++;
    calls.length = 0;
    await w.entities.list(actor, 'person', select);
    expect(calls.flat()).toHaveLength(first.people);
  });
  test("a unit that is not the reader's narrows nothing, and its read shares the whole list's order", async () => {
    const calls: string[][] = [];
    const w = twoUnits([connector('hr', 'HR', [aboutRead('hr.status', 'Status', { calls })])], {
      budget: { lensOrders: 1 },
    });
    w.choose('hr', { 'hr.status': { lens: true } });
    const actor = w.people.persona('hillevi');
    const whole = await w.entities.list(actor, 'person', { lens: 'hr.status' });
    expect(calls.flat()).toHaveLength(whole.people);
    // Any string may be posted as the unit. None of them takes a place among the orders kept.
    for (const group of ['unit-none', 'unit-other', 'x']) {
      calls.length = 0;
      const stray = await w.entities.list(actor, 'person', { lens: 'hr.status', group });
      expect(stray.groups.map(g => [g.id, names(g)])).toEqual(whole.groups.map(g => [g.id, names(g)]));
      expect(stray.lens!.summary).toEqual(whole.lens!.summary);
      expect(calls.flat().length).toBeLessThan(whole.people);
    }
    calls.length = 0;
    await w.entities.list(actor, 'person', { lens: 'hr.status' });
    expect(calls.flat().length).toBeLessThan(whole.people);
  });
  test('the orders kept are bounded: the oldest gives way, and a budget of none keeps none', async () => {
    const calls: string[][] = [];
    const build = (budget: Partial<EntityBudget>) => {
      const w = twoUnits([connector('hr', 'HR', [aboutRead('hr.status', 'Status', { calls })])], { budget });
      w.choose('hr', { 'hr.status': { lens: true } });
      const actor = w.people.persona('hillevi');
      /** How many people the source was asked about when the list narrowed to this unit was read. */
      return async (group?: string) => {
        calls.length = 0;
        const list = await w.entities.list(actor, 'person', { lens: 'hr.status', ...(group && { group }) });
        return [new Set(calls.flat()).size, list.people] as const;
      };
    };
    const cold = ([asked, people]: readonly [number, number]) => asked === people;
    // Room for one: the unit's order takes the whole list's place.
    const one = build({ lensOrders: 1 });
    expect(cold(await one())).toBe(true);
    expect(cold(await one())).toBe(false);
    expect(cold(await one('unit-arkiv'))).toBe(true);
    expect(cold(await one())).toBe(true);
    // Room for none.
    const none = build({ lensOrders: 0 });
    expect(cold(await none())).toBe(true);
    expect(cold(await none())).toBe(true);
    // Room for a hundred and one priorities in all: everybody's fifty-three and the school's forty-eight fit together.
    // Arkivet's five then push out the oldest, which is everybody's, and the school's stays.
    const both = build({ lensOrderPeopleInAll: 101 });
    expect(await both()).toEqual([53, 53]);
    expect(await both('unit-skola')).toEqual([48, 48]);
    expect(cold(await both())).toBe(false);
    expect(cold(await both('unit-skola'))).toBe(false);
    await both('unit-arkiv');
    expect(cold(await both('unit-skola'))).toBe(false);
    expect(cold(await both())).toBe(true);
    // A list larger than an order may be is asked about on every read; a smaller one's order is kept.
    const small = build({ lensOrderPeople: 50 });
    expect(cold(await small())).toBe(true);
    expect(cold(await small())).toBe(true);
    expect(cold(await small('unit-skola'))).toBe(true);
    expect(cold(await small('unit-skola'))).toBe(false);
  });
  test('the page of a unit that is none of those drawn narrows nothing: a selection never answers a list without its groups', async () => {
    const w = twoUnits([]);
    const actor = w.people.persona('hillevi');
    const all = await w.entities.list(actor, 'person');
    expect(all.groups.map(g => g.id)).toEqual(['unit-arkiv', 'unit-skola']);
    const one = await w.entities.list(actor, 'person', {
      pageUnit: 'unit-skola',
      pages: [{ group: 'unit-skola', page: 2 }],
    });
    expect(one.groups.map(g => [g.id, g.page])).toEqual([['unit-skola', 2]]);
    const stray = await w.entities.list(actor, 'person', { pageUnit: 'unit-none' });
    expect(stray.groups.map(g => [g.id, names(g)])).toEqual(all.groups.map(g => [g.id, names(g)]));
    // Narrowed to one unit and asked for the page of another: the unit narrowed to is drawn.
    const other = await w.entities.list(actor, 'person', { group: 'unit-skola', pageUnit: 'unit-arkiv' });
    expect(other.groups.map(g => g.id)).toEqual(['unit-skola']);
    expect([other.people, other.allGroups.map(g => g.id)]).toEqual([48, ['unit-arkiv', 'unit-skola']]);
  });
  test("a lens nobody offers orders nothing and calls nothing; one that does not answer says so and the directory's order stands", async () => {
    const calls: string[][] = [];
    const w = world(
      [
        connector('hr', 'Personalsystemet', [
          aboutRead('hr.absence', 'Frånvaro', { calls, fail: true }),
          aboutRead('hr.skills', 'Kompetenser', { calls }),
        ]),
      ],
      { directory: directory({ onSkola: crowd() }) },
    );
    w.choose('hr', { 'hr.absence': { lens: true }, 'hr.skills': { column: 'state' } });
    const hillevi = w.people.persona('hillevi');
    const plain = names((await w.entities.list(hillevi, 'person')).groups[0]);
    // A column is no lens, and neither is a source that does not exist.
    for (const lens of ['hr.skills', 'hr.none']) {
      const list = await w.entities.list(hillevi, 'person', { lens });
      expect([lens, list.lens, names(list.groups[0])]).toEqual([lens, undefined, plain]);
    }
    expect(calls).toEqual([]);
    const silent = await w.entities.list(hillevi, 'person', { lens: 'hr.absence' });
    expect(silent.lens).toEqual({
      capability: 'hr.absence',
      status: 'unavailable',
      rows: [],
      summary: { capability: 'hr.absence', status: 'unavailable', of: 48, covered: 0, marked: 0, values: [] },
    });
    expect(names(silent.groups[0])).toEqual(plain);
  });
  test('a lens taken back while its source answers releases nothing: neither its rows nor its order', async () => {
    let w!: ReturnType<typeof world>;
    const answer = (keys: string[]) => ({
      rows: keys.map(key => ({ key, state: key === 'p44' ? 'Försenat' : 'Bokat' })),
    });
    w = world(
      [
        connector('hr', 'Personalsystemet', [
          aboutRead('hr.absence', 'Frånvaro', { answer, during: () => w.choose('hr', { 'hr.absence': {} }) }),
        ]),
      ],
      { directory: directory({ onSkola: crowd() }) },
    );
    w.choose('hr', { 'hr.absence': { lens: true } });
    const list = await w.entities.list(w.people.persona('hillevi'), 'person', { lens: 'hr.absence' });
    expect(list.lens).toBeUndefined();
    expect(names(list.groups[0])![0]).toBe('Anna Lindqvist');
  });
  test("a page of twenty asks a source about those twenty in one call, and a key that is not the reader's is left out", async () => {
    const calls: string[][] = [];
    const w = world([connector('hr', 'Personalsystemet', [aboutRead('hr.absence', 'Frånvaro', { calls })])], {
      directory: directory({ onSkola: crowd() }),
    });
    w.choose('hr', { 'hr.absence': { column: 'state' } });
    const hillevi = w.people.persona('hillevi');
    const page = (await w.entities.list(hillevi, 'person', { page: 2 })).groups[0]!;
    const keys = page.entities.map(e => e.key);
    const rows = await w.entities.rows(hillevi, 'person', 'hr.absence', keys);
    expect(calls).toEqual([page.entities.map(e => e.sourceKey)]);
    expect(rows?.rows.map(r => r.key)).toEqual(page.entities.map(e => e.sourceKey));
    // Another manager's report, the reader, a deactivated person, nobody at all and a key asked twice: none is asked.
    calls.length = 0;
    await w.entities.rows(hillevi, 'person', 'hr.absence', ['anna', 'anna', 'karin', 'hillevi', 'bo', 'nobody']);
    expect(calls).toEqual([['anna']]);
    // No key of the reader's: the source is not called at all.
    calls.length = 0;
    expect(await w.entities.rows(hillevi, 'person', 'hr.absence', ['karin'])).toEqual({
      capability: 'hr.absence',
      status: 'ok',
      rows: [],
    });
    expect(calls).toEqual([]);
  });
  test('a lens as numbers over everybody, or over one unit: none of its rows leaves the server', async () => {
    const calls: string[][] = [];
    const answer = (keys: string[]) => ({
      rows: keys
        .filter(k => k !== 'a4')
        .map(key => ({ key, state: key === 'a0' ? 'Försenat' : 'Bokat', secret: 'never shown' })),
    });
    const w = twoUnits([
      connector('hr', 'Personalsystemet', [
        aboutRead('hr.absence', 'Frånvaro', { calls, answer }),
        aboutRead('hr.skills', 'Kompetenser'),
        aboutRead('hr.down', 'Nere', { fail: true }),
      ]),
    ]);
    w.choose('hr', { 'hr.absence': { lens: true }, 'hr.skills': { column: 'state' }, 'hr.down': { lens: true } });
    const hillevi = w.people.persona('hillevi');
    expect(await w.entities.summary(hillevi, 'person', 'hr.absence')).toEqual({
      capability: 'hr.absence',
      status: 'ok',
      of: 53,
      covered: 52,
      marked: 1,
      tone: 'warn',
      values: [
        { value: 'Försenat', count: 1 },
        { value: 'Bokat', count: 51 },
      ],
    });
    expect(calls.map(c => c.length)).toEqual([53]);
    expect(await w.entities.summary(hillevi, 'person', 'hr.absence', 'unit-arkiv')).toMatchObject({
      of: 5,
      covered: 4,
      marked: 1,
    });
    expect(await w.entities.summary(hillevi, 'person', 'hr.absence', 'unit-skola')).toEqual({
      capability: 'hr.absence',
      status: 'ok',
      of: 48,
      covered: 48,
      marked: 0,
      values: [{ value: 'Bokat', count: 48 }],
    });
    // A source that does not answer gives its status and no numbers; a column and an unknown source are not there.
    expect(await w.entities.summary(hillevi, 'person', 'hr.down')).toEqual({
      capability: 'hr.down',
      status: 'unavailable',
      of: 53,
      covered: 0,
      marked: 0,
      values: [],
    });
    expect(await w.entities.summary(hillevi, 'person', 'hr.skills')).toBeUndefined();
    expect(await w.entities.summary(hillevi, 'person', 'hr.none')).toBeUndefined();
    // Someone who manages nobody asks no source.
    calls.length = 0;
    expect(await w.entities.summary(w.people.persona('hassan'), 'person', 'hr.absence')).toMatchObject({ of: 0 });
    expect(calls).toEqual([]);
  });
  test('the person a row of a lens is about is found among everybody, by the values the row holds', async () => {
    const answer = (keys: string[]) => ({
      rows: keys.map(key => ({ key, state: 'Bokat', count: key === 'p44' ? 44 : key === 'Erik.S' ? 7 : 1 })),
    });
    const w = world(
      [
        connector('hr', 'Personalsystemet', [
          aboutRead('hr.absence', 'Frånvaro', { answer }),
          aboutRead('hr.skills', 'Kompetenser'),
          aboutRead('hr.down', 'Nere', { fail: true }),
        ]),
      ],
      { directory: directory({ onSkola: crowd() }) },
    );
    w.choose('hr', { 'hr.absence': { lens: true }, 'hr.skills': { column: 'state' }, 'hr.down': { lens: true } });
    const hillevi = w.people.persona('hillevi');
    // "Person 44" is on the third page of the list; the answer is Clew's key, never the source's.
    expect(await w.entities.match(hillevi, 'person', 'hr.absence', { count: '44' })).toEqual({ key: 'p44' });
    expect(await w.entities.match(hillevi, 'person', 'hr.absence', { count: '7', state: 'Bokat' })).toEqual({
      key: 'erik',
    });
    // No row holds the values, a field the rows lack, or a source that does not answer: an answer without a key.
    expect(await w.entities.match(hillevi, 'person', 'hr.absence', { count: '999' })).toEqual({});
    expect(await w.entities.match(hillevi, 'person', 'hr.absence', { secret: 'never shown' })).toEqual({});
    expect(await w.entities.match(hillevi, 'person', 'hr.down', { count: '44' })).toEqual({});
    // A source that is no lens of the reader's is not there.
    expect(await w.entities.match(hillevi, 'person', 'hr.skills', { count: '44' })).toBeUndefined();
    expect(await w.entities.match(hillevi, 'person', 'hr.none', { count: '44' })).toBeUndefined();
  });
});

describe('one source about the people a page draws', () => {
  test('the rows are about the people asked, each once, in the spelling Clew asked with; heading and note pass', async () => {
    const { entities, people } = standard({
      hr: {
        answer: () => ({
          rows: [
            { key: 'ANNA', state: 'Bokat', count: 2, secret: 'utelämnas' },
            { key: 'anna', state: 'Försenat' },
            { key: 'erik.s', state: 'Försenat', count: 1 },
            { key: 'karin', state: 'Bokat' },
            { key: 'hillevi', state: 'Bokat' },
          ],
          heading: 'Utvecklingssamtal 2026',
          note: 'Senast lör 28 nov',
        }),
      },
    });
    expect(await entities.rows(people.persona('hillevi'), 'person', 'hr.absence')).toEqual({
      capability: 'hr.absence',
      status: 'ok',
      rows: [
        { key: 'anna', state: 'Bokat', count: 2 },
        { key: 'Erik.S', state: 'Försenat', count: 1 },
      ],
      heading: 'Utvecklingssamtal 2026',
      note: 'Senast lör 28 nov',
    });
  });
  test('the source is sent only the keys the rule allows, never the deactivated, the nameless or the reader', async () => {
    const calls: string[][] = [];
    const { entities, people } = standard({ hr: { calls } });
    await entities.rows(people.persona('hillevi'), 'person', 'hr.absence');
    expect(calls).toEqual([['anna', 'Erik.S', 'maria']]);
  });
  test('a source that fails gives its status and no rows, and another source still answers', async () => {
    const { entities, people, logged } = standard({ hr: { fail: true } });
    const persona = people.persona('hillevi');
    expect(await entities.rows(persona, 'person', 'hr.absence')).toEqual({
      capability: 'hr.absence',
      status: 'unavailable',
      rows: [],
    });
    expect((await entities.rows(persona, 'person', 'appraisals.round'))?.rows).toHaveLength(3);
    // The operator learns which source and how, never whom it was asked about.
    expect(logged).toEqual([
      ['a source about an entity gave no rows', { capability: 'hr.absence', status: 'unavailable' }],
    ]);
  });
  test('an answer out of shape is a source that failed, not an empty list', async () => {
    const { entities, people } = standard({ hr: { answer: () => ({ rows: 'nothing' }) } });
    expect((await entities.rows(people.persona('hillevi'), 'person', 'hr.absence'))?.status).toBe('unavailable');
  });
  test('a source that never answers times out within the budget and is cancelled', async () => {
    const signals: AbortSignal[] = [];
    const { entities, people } = standard({ hr: { hang: true, signals } });
    const started = performance.now();
    expect(await entities.rows(people.persona('hillevi'), 'person', 'hr.absence')).toEqual({
      capability: 'hr.absence',
      status: 'timeout',
      rows: [],
    });
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(signals).toHaveLength(1);
    expect(signals[0]!.aborted).toBe(true);
  });
  test('a source switched off while it answers releases nothing: the read is gone for the person', async () => {
    let w: ReturnType<typeof standard>;
    w = standard({
      hr: { during: () => w.choose('hr', { 'hr.absence': { lens: true, column: 'state', enabled: false } }) },
    });
    expect(await w.entities.rows(w.people.persona('hillevi'), 'person', 'hr.absence')).toBeUndefined();
  });
  test('a choice taken back while the source answers releases nothing either', async () => {
    let w: ReturnType<typeof standard>;
    w = standard({ hr: { during: () => w.choose('hr', {}) } });
    expect(await w.entities.rows(w.people.persona('hillevi'), 'person', 'hr.absence')).toBeUndefined();
  });
  test("the person's own authority is checked again after the batch", async () => {
    let persona: ReturnType<ReturnType<typeof directory>['persona']>;
    const w = standard({ hr: { during: () => persona.revoke() } });
    persona = w.people.persona('hillevi');
    await expect(w.entities.rows(persona, 'person', 'hr.absence')).rejects.toThrow('Authorization changed.');
  });
  test('a source nobody placed, one the person may not call, another kind or no such source: none is called', async () => {
    const calls: string[][] = [];
    const w = world([
      connector('hr', 'Personalsystemet', [
        aboutRead('hr.skills', 'Kompetenser', { calls }),
        aboutRead('hr.salary', 'Lön', { calls, roles: ['manager'] }),
        aboutRead('hr.staffing', 'Bemanning', { calls, entity: 'unit' }),
        bookTalk,
      ]),
    ]);
    w.choose('hr', { 'hr.salary': { lens: true }, 'hr.staffing': { lens: true } });
    const hillevi = w.people.persona('hillevi'),
      hassan = w.people.persona('hassan');
    expect(await w.entities.rows(hillevi, 'person', 'hr.skills')).toBeUndefined();
    expect(await w.entities.rows(hassan, 'person', 'hr.salary')).toBeUndefined();
    expect(await w.entities.rows(hillevi, 'person', 'hr.staffing')).toBeUndefined();
    expect(await w.entities.rows(hillevi, 'person', 'hr.book')).toBeUndefined();
    expect(await w.entities.rows(hillevi, 'person', 'hr.nothing')).toBeUndefined();
    expect(calls).toEqual([]);
    // The placed ones answer.
    expect((await w.entities.rows(hillevi, 'person', 'hr.salary'))?.status).toBe('ok');
    expect(await w.entities.rows(hillevi, 'unit', 'hr.staffing')).toMatchObject({
      status: 'ok',
      rows: [{ key: 'unit-skola' }],
    });
  });
  test('an employee with nobody to ask about calls no source and gets no rows', async () => {
    const calls: string[][] = [];
    const { entities, people } = standard({ hr: { calls } });
    expect(await entities.rows(people.persona('hassan'), 'person', 'hr.absence')).toEqual({
      capability: 'hr.absence',
      status: 'ok',
      rows: [],
    });
    expect(calls).toEqual([]);
  });
  test('more than 200 people are asked in calls of 200 (or fewer, if the source takes fewer), a few at a time, and every row comes back', async () => {
    const many = Array.from({ length: 450 }, (_, i) => ({
      id: 'p' + i,
      name: 'Person ' + String(i).padStart(3, '0'),
      userName: 'p' + i,
    }));
    const calls: string[][] = [],
      small: string[][] = [];
    const w = world(
      [
        connector('hr', 'Personalsystemet', [
          aboutRead('hr.absence', 'Frånvaro', { calls, delayMs: 5 }),
          aboutRead('hr.small', 'Liten', { calls: small, maxItems: 50, delayMs: 1 }),
        ]),
      ],
      { directory: directory({ onSkola: many }), budget: { concurrency: 2, totalMs: 2_000 } },
    );
    w.choose('hr', { 'hr.absence': { lens: true }, 'hr.small': { lens: true } });
    peak.value = 0;
    const answer = await w.entities.rows(w.people.persona('hillevi'), 'person', 'hr.absence');
    expect(calls.map(c => c.length)).toEqual([200, 200, 53]);
    expect(new Set(calls.flat()).size).toBe(453);
    expect(answer?.rows).toHaveLength(453);
    expect(peak.value).toBe(2);
    await w.entities.rows(w.people.persona('hillevi'), 'person', 'hr.small');
    expect(small).toHaveLength(10);
    expect(Math.max(...small.map(c => c.length))).toBe(50);
  });
  test('one call of several that fails stops the rest and gives no rows at all', async () => {
    const many = Array.from({ length: 450 }, (_, i) => ({ id: 'p' + i, name: 'P' + i, userName: 'p' + i }));
    const calls: string[][] = [];
    const w = world(
      [
        connector('hr', 'Personalsystemet', [
          aboutRead('hr.absence', 'Frånvaro', {
            calls,
            answer: keys => {
              if (calls.length === 1) throw new Error('down');
              return { rows: keys.map(key => ({ key })) };
            },
          }),
        ]),
      ],
      { directory: directory({ onSkola: many }), budget: { concurrency: 1 } },
    );
    w.choose('hr', { 'hr.absence': { lens: true } });
    expect(await w.entities.rows(w.people.persona('hillevi'), 'person', 'hr.absence')).toEqual({
      capability: 'hr.absence',
      status: 'unavailable',
      rows: [],
    });
    expect(calls).toHaveLength(1);
  });
});

describe('the opened person or unit', () => {
  test('someone on a unit the reader manages: their unit, the actions, a section per source and the cards about them', async () => {
    const { entities, people, cardsAsked } = standard();
    const detail = await entities.detail(people.persona('hillevi'), 'person', 'anna');
    expect(detail).toEqual({
      entity: {
        kind: 'person',
        key: 'anna',
        sourceKey: 'anna',
        name: 'Anna Lindqvist',
        detail: 'Bergsåkers skola',
        id: 'anna',
        // The reader manages it, so its page opens for them.
        unit: { id: 'unit-skola', label: 'Bergsåkers skola', opens: true },
      },
      relation: 'managed',
      // D155: whom her employment reports to, here the reader, who has a page of their own. The employment is on a
      // unit without a name and says nothing else of the job: it is kept for the manager it names.
      profile: {
        email: null,
        phoneNumbers: [],
        title: null,
        employments: [{ unitId: 'unit-skola', above: [[{ key: 'hillevi', name: 'Hillevi Berg', opens: true }]] }],
      },
      line: { leads: [], reports: 0 },
      actions: [expect.objectContaining({ capability: 'hr.book', param: 'person' })],
      sections: [
        expect.objectContaining({ capability: 'hr.absence', source: 'Personalsystemet' }),
        expect.objectContaining({ capability: 'hr.skills', source: 'Personalsystemet', title: 'Kompetenser' }),
        expect.objectContaining({ capability: 'appraisals.round', source: 'Utvecklingssamtal' }),
      ],
      cards: [{ threadId: 'thread-1', title: 'Sjukanmälan', source: 'Personalsystemet', kind: 'act' }],
    });
    expect(cardsAsked).toEqual([{ entity: 'person', key: 'anna' }]);
  });
  test('an authorised profile shows the work address, every number and each employment on its named unit', async () => {
    const { people, entities } = standard();
    people.state.groups.set('school', {
      unitIdentifiers: [],
      id: 'school',
      organisationId: 'poc',
      externalId: 'unit:unit-skola',
      label: 'Skolans nya namn',
      parentUnitId: null,
      createdAt: T,
      updatedAt: T,
    });
    const row = people.state.users.get('anna')!;
    row.email = 'anna@example.test';
    row.phoneNumbers = [
      { type: 'work', value: '010-1' },
      { type: 'work', value: '010-2' },
    ];
    const jobs = [
      {
        unitId: 'unit-skola',
        title: 'Lärare',
        employmentType: 'Tillsvidare',
        startDate: '2019-02-01',
        employmentPercentage: 60,
      },
      { unitId: 'unit-skola', title: 'Samordnare' },
    ];
    // Both employments name Hillevi (D147), so she reads the profile as Anna's manager, Anna as herself and Hassan as a
    // colleague. The id an employment names as manager is not part of a profile; the person it reports to is, with
    // everyone above them (D155), on the employment it belongs to.
    row.employments = jobs.map(job => ({ ...job, managerId: 'hillevi' }));
    const above = [[{ key: 'hillevi', name: 'Hillevi Berg', opens: true as const }]];
    for (const [reader, relation] of [
      ['hillevi', 'managed'],
      ['anna', 'self'],
      ['hassan', 'colleague'],
    ] as const) {
      const found = await entities.detail(people.persona(reader), 'person', 'anna');
      expect(found?.relation).toBe(relation);
      expect(found?.profile).toEqual({
        email: row.email,
        title: null,
        phoneNumbers: row.phoneNumbers,
        employments: jobs.map(job => ({ ...job, unitLabel: 'Skolans nya namn', above })),
      });
      expect(JSON.stringify(found?.profile)).not.toContain('managerId');
    }
    row.enabled = false;
    expect(await entities.detail(people.persona('hassan'), 'person', 'anna')).toBeUndefined();
  });
  test('the reader themself, and another active person of the directory as a colleague', async () => {
    const { entities, people } = standard();
    const self = await entities.detail(people.persona('hassan'), 'person', 'hassan');
    expect(self).toMatchObject({
      relation: 'self',
      entity: {
        key: 'hassan',
        id: 'hassan',
        name: 'Hassan Ali',
        unit: { id: 'unit-omsorg', label: 'Hemtjänsten', opens: true },
      },
      actions: [],
    });
    const colleague = await entities.detail(people.persona('hassan'), 'person', 'erik');
    expect(colleague).toMatchObject({
      relation: 'colleague',
      entity: {
        key: 'erik',
        sourceKey: 'Erik.S',
        name: 'Erik Sund',
        detail: 'Bergsåkers skola',
        unit: { id: 'unit-skola' },
      },
    });
    // Hassan neither manages nor belongs to the school, so its page is named and does not open for him.
    expect(colleague?.entity.unit).toEqual({ id: 'unit-skola', label: 'Bergsåkers skola' });
    expect(colleague?.sections.map(s => s.capability)).toEqual(['hr.absence', 'hr.skills', 'appraisals.round']);
    // A colleague on the reader's own unit: its page opens, as the unit's address answers it.
    expect((await entities.detail(people.persona('anna'), 'person', 'erik'))?.entity.unit).toEqual({
      id: 'unit-skola',
      label: 'Bergsåkers skola',
      opens: true,
    });
  });
  test("a person's page carries their reporting for whoever may open it: who is above each employment, what they lead and how many report to them (D155)", async () => {
    const { entities, people } = standard();
    const aboveOf = async (reader: string, key: string) =>
      (await entities.detail(people.persona(reader), 'person', key))?.profile?.employments.map(e => e.above);
    // Anna reports to Hillevi, who leads the school and reports to nobody. Hassan is a colleague on another unit.
    expect(await aboveOf('hassan', 'anna')).toEqual([[[{ key: 'hillevi', name: 'Hillevi Berg', opens: true }]]]);
    expect((await entities.detail(people.persona('hassan'), 'person', 'anna'))?.line).toEqual({
      leads: [],
      reports: 0,
    });
    // The unit Hillevi leads is named for Hassan and opens for nobody who neither manages, belongs to nor follows it.
    // Bo is deactivated and so not among her reports.
    expect((await entities.detail(people.persona('hassan'), 'person', 'hillevi'))?.line).toEqual({
      gap: 'none',
      leads: [{ id: 'unit-skola', label: 'Bergsåkers skola' }],
      reports: 4,
    });
    // It opens for Anna, who belongs to it, and for Hillevi on her own page.
    for (const reader of ['anna', 'hillevi'])
      expect((await entities.detail(people.persona(reader), 'person', 'hillevi'))?.line?.leads).toEqual([
        { id: 'unit-skola', label: 'Bergsåkers skola', opens: true },
      ]);
    // A manager no source can be asked about has no page (D97): they are named and their name leads nowhere. The
    // line goes on above them, to Hillevi, whom they report to.
    const hassan = people.state.users.get('hassan')!;
    people.state.users.set('hassan', { ...hassan, employments: [{ unitId: 'unit-omsorg', managerId: 'nameless' }] });
    expect(await aboveOf('anna', 'hassan')).toEqual([
      [[{ key: 'nameless', name: 'Utan Namn' }], [{ key: 'hillevi', name: 'Hillevi Berg', opens: true }]],
    ]);
    // A unit has no line.
    expect(await entities.detail(people.persona('hillevi'), 'unit', 'unit-skola')).not.toHaveProperty('line');
  });
  test('a report employed on a unit the reader does not lead is shown on that unit, which opens as its page does: for a reader who manages, belongs to or follows it up (D147, D117, W1)', async () => {
    const people = directory();
    // Lena leads Fritidshemmet and Kim works in Köket, which nobody leads. Both employments name Hillevi as manager
    // (D147), so both are her reports, each listed under the unit of their employment, neither of which she leads.
    // Hillevi follows Fritidshemmet up, since the one who leads it reports to her (D117); Köket is not hers in any way.
    people.node('unit-skola', 'Bergsåkers skola', null);
    people.node('unit-fritids', 'Fritidshemmet', 'unit-skola');
    people.node('unit-kok', 'Köket', 'unit-skola');
    people.place({ id: 'lena', name: 'Lena Berg', userName: 'lena' }, 'unit-fritids', 'manager');
    people.place({ id: 'kim', name: 'Kim Ek', userName: 'kim' }, 'unit-kok', 'employee');
    people.state.users.get('lena')!.employments = [{ unitId: 'unit-fritids', managerId: 'hillevi' }];
    people.state.users.get('kim')!.employments = [{ unitId: 'unit-kok', managerId: 'hillevi' }];
    const w = world([connector('hr', 'Personalsystemet', [aboutRead('hr.absence', 'Frånvaro')])], {
      directory: people,
    });
    const hillevi = people.persona('hillevi');
    // Each has a card of their own unit after the school's, with the role they hold on that unit.
    const cards = (await people.staff.reach(hillevi)).managed;
    expect(cards.map(u => u.unitLabel)).toEqual(['Bergsåkers skola', 'Fritidshemmet', 'Köket']);
    expect(cards.slice(1).map(u => u.people.map(p => [p.id, p.role]))).toEqual([
      [['lena', 'manager']],
      [['kim', 'employee']],
    ]);
    const lena = await w.entities.detail(hillevi, 'person', 'lena');
    expect(lena).toMatchObject({ relation: 'managed', entity: { key: 'lena', detail: 'Fritidshemmet' } });
    expect(lena?.entity.unit).toEqual({ id: 'unit-fritids', label: 'Fritidshemmet', opens: true });
    expect((await w.entities.detail(hillevi, 'unit', 'unit-fritids'))?.relation).toBe('below');
    // A colleague who opens Lena reads the same unit, which is not theirs to open.
    expect((await w.entities.detail(people.persona('hassan'), 'person', 'lena'))?.entity.unit).toEqual({
      id: 'unit-fritids',
      label: 'Fritidshemmet',
    });
    // Kim's unit is not one Hillevi may open, and the link is not drawn.
    const kim = await w.entities.detail(hillevi, 'person', 'kim');
    expect(kim).toMatchObject({ relation: 'managed', entity: { key: 'kim', detail: 'Köket' } });
    expect(kim?.entity.unit).toEqual({ id: 'unit-kok', label: 'Köket' });
    expect(await w.entities.detail(hillevi, 'unit', 'unit-kok')).toBeUndefined();
    // Placed on Köket as well, Hillevi belongs to it, and its page opens for her.
    hold(people.state, 'hillevi', [...unitsHeld(people.state, 'hillevi')!, { unitId: 'unit-kok', role: 'employee' }]);
    expect((await w.entities.detail(hillevi, 'person', 'kim'))?.entity.unit).toEqual({
      id: 'unit-kok',
      label: 'Köket',
      opens: true,
    });
  });
  test('a report with employments on two units is listed under both and shown on the first card that holds them, whatever unit they act in (D147, W1)', async () => {
    const people = directory();
    // Hillevi also leads Arkivet. Sara leads Arkivdepån and teaches at the school, the unit she acts in (her grant), and
    // both employments name Hillevi as manager. So she is on the card of Arkivdepån, which Hillevi does not lead and
    // which comes first, and on the school's: the first card and the unit she acts in are different units. Nobody
    // employed on Arkivet reports to Hillevi, and it has its card all the same, since she leads it.
    people.node('unit-skola', 'Bergsåkers skola', null);
    people.node('unit-arkiv', 'Arkivet', null);
    people.node('unit-depa', 'Arkivdepån', 'unit-arkiv');
    hold(people.state, 'hillevi', [...unitsHeld(people.state, 'hillevi')!, { unitId: 'unit-arkiv', role: 'manager' }]);
    people.place({ id: 'sara', name: 'Sara Ek', userName: 'sara' }, 'unit-depa', 'manager');
    people.place({ id: 'sara', name: 'Sara Ek', userName: 'sara' }, 'unit-skola', 'employee');
    people.state.users.get('sara')!.employments = [
      { unitId: 'unit-skola', managerId: 'hillevi' },
      { unitId: 'unit-depa', managerId: 'hillevi' },
    ];
    const w = world([connector('hr', 'Personalsystemet', [aboutRead('hr.absence', 'Frånvaro')])], {
      directory: people,
    });
    const hillevi = people.persona('hillevi');
    const reach = await people.staff.reach(hillevi);
    // On each card she has the role she holds on that unit; a unit she leads beside the one she is listed under is
    // `below`, which no longer says that she is not placed on the card.
    const saraOn = (unit: (typeof reach.managed)[number]) => unit.people.find(p => p.id === 'sara');
    expect(reach.managed.map(u => [u.unitLabel, saraOn(u)?.role, saraOn(u)?.below])).toEqual([
      ['Arkivdepån', 'manager', undefined],
      ['Arkivet', undefined, undefined],
      ['Bergsåkers skola', 'employee', [{ unitId: 'unit-depa', unitLabel: 'Arkivdepån', role: 'manager' }]],
    ]);
    expect((await people.staff.person(hillevi, 'sara', false))?.unit).toEqual({
      unitId: 'unit-skola',
      unitLabel: 'Bergsåkers skola',
    });
    const sara = await w.entities.detail(hillevi, 'person', 'sara');
    expect(sara).toMatchObject({ relation: 'managed', entity: { key: 'sara', detail: 'Arkivdepån' } });
    // Hillevi follows Arkivdepån up, since the one who leads it reports to her (D117), so its page opens for her.
    expect(sara?.entity.unit).toEqual({ id: 'unit-depa', label: 'Arkivdepån', opens: true });
    // A colleague who opens her reads the unit she acts in, which is not theirs to open.
    expect((await w.entities.detail(people.persona('hassan'), 'person', 'sara'))?.entity.unit).toEqual({
      id: 'unit-skola',
      label: 'Bergsåkers skola',
    });
  });
  test('a person is opened by their id only: a user name, in any spelling, names nobody (D122)', async () => {
    const { entities, people, cardsAsked } = standard();
    const hillevi = people.persona('hillevi');
    for (const key of ['Erik.S', 'erik.s', 'ANNA', 'Hassan'])
      expect(await entities.detail(hillevi, 'person', key)).toBeUndefined();
    expect(await entities.section(hillevi, 'person', 'Erik.S', 'hr.skills')).toBeUndefined();
    expect(cardsAsked).toEqual([]);
  });
  test('a renamed person keeps their address and the cards about them; a reused user name opens its new holder alone (D122)', async () => {
    const w = world([connector('hr', 'Personalsystemet', [aboutRead('hr.absence', 'Frånvaro'), bookTalk])], {
      directory: directory({ onSkola: [{ id: 'anna-2', name: 'Anna Nygren', userName: 'anna' }] }),
    });
    // Anna Lindqvist is renamed, and her old user name is given to someone else: the directory holds one of each.
    w.people.state.users.get('anna')!.userName = 'anna.lindqvist';
    const hillevi = w.people.persona('hillevi');
    expect(await w.entities.detail(hillevi, 'person', 'anna')).toMatchObject({
      entity: { key: 'anna', sourceKey: 'anna.lindqvist', name: 'Anna Lindqvist' },
      cards: [{ threadId: 'thread-1' }],
    });
    expect(await w.entities.detail(hillevi, 'person', 'anna-2')).toMatchObject({
      entity: { key: 'anna-2', sourceKey: 'anna', name: 'Anna Nygren' },
      cards: [],
    });
    expect(w.cardsAsked).toEqual([
      { entity: 'person', key: 'anna' },
      { entity: 'person', key: 'anna-2' },
    ]);
    // The source is asked with the user name each holds now.
    expect((await w.entities.section(hillevi, 'person', 'anna', 'hr.absence'))?.row).toMatchObject({
      key: 'anna.lindqvist',
    });
    expect((await w.entities.section(hillevi, 'person', 'anna-2', 'hr.absence'))?.row).toMatchObject({ key: 'anna' });
  });
  test('an unknown key, a deactivated person, someone without a user name and another organisation are all not there', async () => {
    const { entities, people } = standard();
    const hillevi = people.persona('hillevi');
    for (const key of ['nobody', 'bo', 'nameless', 'stranger', '', 'x'.repeat(257), 'x'.repeat(81)])
      expect(await entities.detail(hillevi, 'person', key)).toBeUndefined();
  });
  test('a key with a NUL names nobody, and no source and no card is read for it (K3)', async () => {
    const calls: string[][] = [];
    const { entities, people, cardsAsked } = standard({ hr: { calls } });
    const hillevi = people.persona('hillevi');
    for (const key of ['anna\u0000', '\u0000anna', '\u0000']) {
      expect(await entities.detail(hillevi, 'person', key)).toBeUndefined();
      expect(await entities.section(hillevi, 'person', key, 'hr.absence')).toBeUndefined();
      expect(await entities.detail(hillevi, 'unit', 'unit-skola' + key)).toBeUndefined();
      expect(await entities.section(hillevi, 'unit', key, 'hr.absence')).toBeUndefined();
    }
    expect(calls).toEqual([]);
    expect(cardsAsked).toEqual([]);
  });
  test('a unit the reader manages or belongs to, and no other', async () => {
    const { entities, people } = standard();
    // Two relations to a unit (D117): the one she manages, and one an employee is placed on.
    expect(await entities.detail(people.persona('hillevi'), 'unit', 'unit-skola')).toMatchObject({
      relation: 'manages',
      entity: { kind: 'unit', key: 'unit-skola', name: 'Bergsåkers skola' },
      sections: [],
    });
    expect((await entities.detail(people.persona('anna'), 'unit', 'unit-skola'))?.relation).toBe('member');
    expect(await entities.detail(people.persona('hillevi'), 'unit', 'unit-omsorg')).toBeUndefined();
    expect(await entities.detail(people.persona('hillevi'), 'unit', 'UNIT-SKOLA')).toBeUndefined();
  });
});

describe('the names of the people and units a list is about', () => {
  /** What one request reads of the directory: where the reader stands, each person, and the most people read at once. */
  function counted(people: ReturnType<typeof directory>) {
    const staff = people.staff;
    const read = { reach: 0, person: 0, peak: 0 };
    let inFlight = 0;
    const reach = staff.reach.bind(staff),
      person = staff.person.bind(staff);
    staff.reach = async persona => {
      read.reach++;
      return reach(persona);
    };
    staff.person = async (persona, id, includeProfile) => {
      read.person++;
      read.peak = Math.max(read.peak, ++inFlight);
      try {
        await new Promise(r => setTimeout(r, 1));
        return await person(persona, id, includeProfile);
      } finally {
        inFlight--;
      }
    };
    return read;
  }

  test('each subject the reader may open, by the rule of the opened entity; the rest is absent and never told apart', async () => {
    const { entities, people, cardsAsked } = standard({ hr: { calls: [] } });
    const read = counted(people);
    const hillevi = people.persona('hillevi');
    const asked: Subject[] = [
      // Her report, a colleague elsewhere, herself, and the unit she manages.
      { entity: 'person', key: 'anna' },
      { entity: 'person', key: 'hassan' },
      { entity: 'person', key: 'hillevi' },
      { entity: 'unit', key: 'unit-skola' },
      // The same subject twice is read once and answered once.
      { entity: 'person', key: 'anna' },
      // Nobody, a deactivated person, one without a user name, another organisation, a user name in place of the id,
      // a key with a NUL, a unit she has no relation to and one of another organisation.
      { entity: 'person', key: 'nobody' },
      { entity: 'person', key: 'bo' },
      { entity: 'person', key: 'nameless' },
      { entity: 'person', key: 'stranger' },
      { entity: 'person', key: 'Erik.S' },
      { entity: 'person', key: 'anna\u0000' },
      { entity: 'unit', key: 'unit-omsorg' },
      { entity: 'unit', key: 'unit-annan' },
    ];
    expect(await entities.names(hillevi, asked)).toEqual([
      { entity: 'person', key: 'anna', name: 'Anna Lindqvist' },
      { entity: 'person', key: 'hassan', name: 'Hassan Ali' },
      { entity: 'person', key: 'hillevi', name: 'Hillevi Berg' },
      { entity: 'unit', key: 'unit-skola', name: 'Bergsåkers skola' },
    ]);
    // Where she stands is read once for the request and each person once (a key with a NUL never); no source or card is
    // asked.
    expect([read.reach, read.person]).toEqual([1, 8]);
    expect(cardsAsked).toEqual([]);
    // The same rule as the entity's page: every name answered opens there, and every key left out does not.
    for (const s of asked) {
      const named = (await entities.names(hillevi, [s])).length === 1;
      expect([s.key, named]).toEqual([s.key, !!(await entities.detail(hillevi, s.entity, s.key))]);
    }
    // An employee of the school reaches her own unit, and a colleague elsewhere does not.
    expect(await entities.names(people.persona('anna'), [{ entity: 'unit', key: 'unit-skola' }])).toEqual([
      { entity: 'unit', key: 'unit-skola', name: 'Bergsåkers skola' },
    ]);
    expect(await entities.names(people.persona('hassan'), [{ entity: 'unit', key: 'unit-skola' }])).toEqual([]);
    // A deactivated person is gone from the answer from the next read on, and a rename shows at once.
    people.state.users.get('anna')!.enabled = false;
    people.state.users.get('hassan')!.name = 'Hassan Ali Nur';
    expect(await entities.names(hillevi, asked.slice(0, 4))).toEqual([
      { entity: 'person', key: 'hassan', name: 'Hassan Ali Nur' },
      { entity: 'person', key: 'hillevi', name: 'Hillevi Berg' },
      { entity: 'unit', key: 'unit-skola', name: 'Bergsåkers skola' },
    ]);
  });

  test('a large list is read a few at a time, with one read of where the reader stands', async () => {
    const people = directory({
      onSkola: Array.from({ length: 150 }, (_, i) => ({ id: 'p' + i, name: 'Person ' + i, userName: 'p' + i })),
    });
    const { entities } = world([], { directory: people, budget: { concurrency: 3 } });
    const read = counted(people);
    const subjects: Subject[] = [
      ...Array.from({ length: 150 }, (_, i): Subject => ({ entity: 'person', key: 'p' + i })),
      ...Array.from({ length: 50 }, (_, i): Subject => ({ entity: 'person', key: 'gone' + i })),
    ];
    const names = await entities.names(people.persona('hillevi'), subjects);
    expect(names.map(n => n.key)).toEqual(subjects.slice(0, 150).map(s => s.key));
    expect(names[42]).toEqual({ entity: 'person', key: 'p42', name: 'Person 42' });
    expect([read.reach, read.person, read.peak]).toEqual([1, 200, 3]);
  });

  test('at most 200 subjects a request: more is refused before anything is read', async () => {
    const { entities, people } = standard();
    const read = counted(people);
    const hillevi = people.persona('hillevi');
    const many = (n: number) => Array.from({ length: n }, (): Subject => ({ entity: 'person', key: 'anna' }));
    expect(await entities.names(hillevi, many(200))).toEqual([
      { entity: 'person', key: 'anna', name: 'Anna Lindqvist' },
    ]);
    expect([read.reach, read.person]).toEqual([1, 1]);
    await expect(entities.names(hillevi, many(201))).rejects.toThrow('Ogiltig förfrågan.');
    expect([read.reach, read.person]).toEqual([1, 1]);
    expect(await entities.names(hillevi, [])).toEqual([]);
  });
});

describe("one source's section on the opened entity", () => {
  test('any read about the kind the reader may call answers for the one key, whatever was placed', async () => {
    const calls: string[][] = [];
    const w = world([
      connector('hr', 'Personalsystemet', [
        aboutRead('hr.skills', 'Kompetenser', {
          calls,
          answer: keys => ({ rows: [{ key: keys[0]!.toUpperCase(), state: 'Bokat', count: 3, secret: 'x' }] }),
        }),
      ]),
    ]);
    const hillevi = w.people.persona('hillevi');
    expect(await w.entities.section(hillevi, 'person', 'anna', 'hr.skills')).toEqual({
      capability: 'hr.skills',
      status: 'ok',
      row: { key: 'anna', state: 'Bokat', count: 3 },
    });
    expect(await w.entities.section(hillevi, 'person', 'hillevi', 'hr.skills')).toMatchObject({ status: 'ok' });
    // A colleague the reader may open, but the read admits only the reader and their reports (D117): no row, no call.
    expect(await w.entities.section(w.people.persona('hassan'), 'person', 'karin', 'hr.skills')).toEqual({
      capability: 'hr.skills',
      status: 'ok',
    });
    expect(calls).toEqual([['anna'], ['hillevi']]);
  });
  test('a read that admits colleagues answers for one (D117)', async () => {
    const calls: string[][] = [];
    const w = world([
      connector('phonebook', 'Telefonkatalogen', [
        aboutRead('phonebook.person', 'Kontakt', { calls, admits: ['self', 'managed', 'colleague'] }),
      ]),
    ]);
    expect(await w.entities.section(w.people.persona('hassan'), 'person', 'karin', 'phonebook.person')).toMatchObject({
      status: 'ok',
      row: { key: 'karin' },
    });
    expect(calls).toEqual([['karin']]);
  });
  test('no row is an answer; a key outside the rule or a source not about the kind calls nothing', async () => {
    const calls: string[][] = [];
    const w = world([
      connector('hr', 'Personalsystemet', [
        aboutRead('hr.skills', 'Kompetenser', { calls, answer: () => ({ rows: [] }) }),
        aboutRead('hr.staffing', 'Bemanning', { calls, entity: 'unit' }),
        bookTalk,
      ]),
    ]);
    const hillevi = w.people.persona('hillevi');
    expect(await w.entities.section(hillevi, 'person', 'anna', 'hr.skills')).toEqual({
      capability: 'hr.skills',
      status: 'ok',
    });
    calls.length = 0;
    expect(await w.entities.section(hillevi, 'person', 'nobody', 'hr.skills')).toBeUndefined();
    expect(await w.entities.section(hillevi, 'person', 'anna', 'hr.staffing')).toBeUndefined();
    expect(await w.entities.section(hillevi, 'person', 'anna', 'hr.book')).toBeUndefined();
    expect(await w.entities.section(hillevi, 'unit', 'unit-omsorg', 'hr.staffing')).toBeUndefined();
    expect(calls).toEqual([]);
    expect(await w.entities.section(hillevi, 'unit', 'unit-skola', 'hr.staffing')).toMatchObject({
      status: 'ok',
      row: { key: 'unit-skola' },
    });
  });
  test('a section that fails or never answers says so; one switched off meanwhile is gone', async () => {
    const failing = standard({ hr: { fail: true } });
    expect(await failing.entities.section(failing.people.persona('hillevi'), 'person', 'anna', 'hr.absence')).toEqual({
      capability: 'hr.absence',
      status: 'unavailable',
    });
    const hanging = standard({ hr: { hang: true } });
    expect(await hanging.entities.section(hanging.people.persona('hillevi'), 'person', 'anna', 'hr.absence')).toEqual({
      capability: 'hr.absence',
      status: 'timeout',
    });
    let w: ReturnType<typeof standard>;
    w = standard({ hr: { during: () => w.choose('hr', { 'hr.absence': { enabled: false } }) } });
    expect(await w.entities.section(w.people.persona('hillevi'), 'person', 'anna', 'hr.absence')).toBeUndefined();
  });
});

describe('the registry names the sources about an entity', () => {
  test("a read's view keeps a row's open only when the person may call it, and the batch is the read's own maximum", () => {
    const registry = new Registry();
    const read = aboutRead('hr.absence', 'Frånvaro', { maxItems: 25 });
    registry.register(
      connector('hr', 'Personalsystemet', [
        {
          ...read,
          view: {
            kind: 'table',
            title: 'state',
            fields: [{ key: 'state', label: 'Status' }],
            open: { capability: 'hr.case', title: 'Ärende', params: { ref: 'state' } },
          },
        },
        {
          name: 'hr.case',
          kind: 'read',
          title: 'Ärende',
          description: 'x',
          model: false,
          input: {} as never,
          output: {} as never,
          scope: { roles: ['manager'] },
          run: async () => ({}),
        },
      ]),
    );
    const manager: Actor = { id: 'm', name: 'M', unitId: 'u', unitLabel: 'U', role: 'manager' },
      employee: Actor = { ...manager, id: 'e', role: 'employee' };
    expect(registry.aboutReads(manager, 'person')[0]).toMatchObject({ batch: 25, lens: false, view: { open: {} } });
    expect(registry.aboutReads(employee, 'person')[0]!.view).not.toHaveProperty('open');
    expect(registry.aboutReads(manager, 'unit')).toEqual([]);
    // A column names a field of the view; a stored one the view no longer has is no column.
    registry.govern('hr', { ...openGovernance(), capabilities: { 'hr.absence': { column: 'gone' } } });
    expect(registry.aboutReads(manager, 'person')[0]).not.toHaveProperty('column');
  });
  test("Clew's core connector is never asked: a core scope may ask the registry", () => {
    const registry = new Registry();
    let asked = 0;
    registry.register({
      id: 'clew',
      kind: 'core',
      source: 'Clew',
      areas: [],
      capabilities: [
        {
          ...aboutRead('clew.people', 'Alla'),
          scope: () => {
            asked++;
            return true;
          },
        },
      ],
    });
    const actor: Actor = { id: 'm', name: 'M', unitId: 'u', unitLabel: 'U', role: 'manager' };
    expect(registry.aboutReads(actor, 'person')).toEqual([]);
    expect(asked).toBe(0);
  });
});

describe("Clew's own domain among the sources", () => {
  /** The standard sources and a core connector of Clew's (as the talks module is), with a read and an action about a person. */
  function withOwn() {
    const w = world([
      connector('hr', 'Personalsystemet', [aboutRead('hr.absence', 'Frånvaro'), bookTalk]),
      connector('appraisals', 'Utvecklingssamtal', [aboutRead('appraisals.round', 'Samtal')]),
      {
        id: 'talks',
        kind: 'core',
        source: 'Utvecklingssamtal',
        areas: [],
        capabilities: [aboutRead('talks.person', 'Utvecklingssamtal'), { ...bookTalk, name: 'talks.book' }],
      },
    ]);
    w.choose('hr', { 'hr.absence': { lens: true, column: 'state' } });
    w.choose('appraisals', { 'appraisals.round': { lens: true } });
    w.choose('talks', { 'talks.person': { lens: true, column: 'state' } });
    return w;
  }
  test('a source of a core connector is marked own, as its column and its action are, and comes first', async () => {
    const { entities, people } = withOwn();
    const hillevi = people.persona('hillevi');
    const list = await entities.list(hillevi, 'person');
    expect(list.lenses.map(l => [l.capability, l.own ?? false])).toEqual([
      ['talks.person', true],
      ['hr.absence', false],
      ['appraisals.round', false],
    ]);
    // The columns keep the connectors' order: an administrator's columns read left to right as chosen.
    expect(list.columns.map(c => [c.capability, c.source, c.own ?? false])).toEqual([
      ['hr.absence', 'Personalsystemet', false],
      ['talks.person', 'Utvecklingssamtal', true],
    ]);
    expect(list.actions.map(a => [a.capability, a.own ?? false])).toEqual([
      ['hr.book', false],
      ['talks.book', true],
    ]);
    // The source keeps its own name: the web captions an own section "Clew" and keeps the name for the column and menu.
    expect(list.lenses[0]).toMatchObject({ source: 'Utvecklingssamtal', connector: 'talks', own: true });
    const detail = await entities.detail(hillevi, 'person', 'anna');
    expect(detail?.sections.map(s => [s.capability, s.own ?? false])).toEqual([
      ['talks.person', true],
      ['hr.absence', false],
      ['appraisals.round', false],
    ]);
    expect(detail?.sections[1]).not.toHaveProperty('own');
  });
});

test('a source for one provisioned group only is asked for its members and is not there for anyone else (D68)', async () => {
  const calls: string[][] = [];
  const w = world([connector('hr', 'Personalsystemet', [aboutRead('hr.skills', 'Kompetenser', { calls }), bookTalk])]);
  w.registry.govern('hr', {
    ...openGovernance(),
    audience: { mode: 'selected', groups: ['S-1-5-21-hr'] },
    capabilities: { 'hr.skills': { lens: true } },
  });
  // Hillevi in the group and Hillevi outside it: the reads, the sections and the actions follow the group.
  const member = { ...w.people.persona('hillevi'), groups: ['S-1-5-21-hr'] },
    outsider = { ...w.people.persona('hillevi'), groups: ['S-1-5-21-annan'] };
  expect((await w.entities.rows(member, 'person', 'hr.skills'))?.status).toBe('ok');
  expect(await w.entities.section(member, 'person', 'anna', 'hr.skills')).toMatchObject({ status: 'ok' });
  const detail = await w.entities.detail(member, 'person', 'anna');
  expect(detail?.sections.map(s => s.connector)).toEqual(['hr']);
  expect(detail?.actions.map(a => a.capability)).toEqual(['hr.book']);
  const asked = calls.length;
  expect(await w.entities.rows(outsider, 'person', 'hr.skills')).toBeUndefined();
  expect(await w.entities.section(outsider, 'person', 'anna', 'hr.skills')).toBeUndefined();
  expect(await w.entities.detail(outsider, 'person', 'anna')).toMatchObject({ sections: [], actions: [] });
  expect(calls).toHaveLength(asked);
});

/**
 * The units below the reader (D117): Ingrid leads Grundskola, and Hillevi, who leads the school, reports to her: her
 * employment names Ingrid as manager (D147). So the school is a unit Ingrid follows up, by that fact and not by where
 * the tree puts it. Ingrid opens it and sees it listed among the units below her; nobody opens a unit above them, and a
 * source is asked about the units below like any other. `employedOn` is the unit of Hillevi's employment: the school
 * she leads, or Grundskola, in which case she is listed under Ingrid's own unit and the school stands under it.
 */
describe('the units below the reader (D117)', () => {
  function withIngrid(w: ReturnType<typeof standard>, employedOn: 'unit-skola' | 'unit-grundskola' = 'unit-skola') {
    const s = w.people.state;
    const group = (id: string, unitId: string, label: string, parentUnitId: string | null) =>
      s.groups.set(id, {
        unitIdentifiers: [],
        id,
        organisationId: 'poc',
        externalId: 'unit:' + unitId,
        label,
        parentUnitId,
        createdAt: T,
        updatedAt: T,
      });
    s.units.set('unit-grundskola', { organisationId: 'poc', label: 'Grundskola' });
    group('g-grundskola', 'unit-grundskola', 'Grundskola', null);
    group('g-skola', 'unit-skola', 'Bergsåkers skola', 'unit-grundskola');
    s.users.set('ingrid', {
      id: 'ingrid',
      organisationId: 'poc',
      externalId: 'dev:ingrid',
      userName: 'ingrid',
      name: 'Ingrid Holm',
      email: null,
      photos: [],
      phoneNumbers: [],
      employments: [],
      title: null,
      enabled: true,
      createdAt: T,
      updatedAt: T,
    });
    hold(s, 'ingrid', [{ unitId: 'unit-grundskola', role: 'manager' }]);
    s.grants.set('ingrid', { unitId: 'unit-grundskola', unitLabel: 'Grundskola', role: 'manager', capabilities: [] });
    s.users.get('hillevi')!.employments = [{ unitId: employedOn, managerId: 'ingrid' }];
    return w.people.persona('ingrid');
  }
  test('Ingrid opens her own unit with the school under it, and the school as a unit whose manager reports to her', async () => {
    const w = standard();
    // Hillevi is employed on Grundskola and leads the school: listed under Ingrid's own unit, so the school is under it.
    const ingrid = withIngrid(w, 'unit-grundskola');
    expect(await w.entities.detail(ingrid, 'unit', 'unit-grundskola')).toMatchObject({
      relation: 'manages',
      below: [{ key: 'unit-skola', name: 'Bergsåkers skola' }],
    });
    const school = await w.entities.detail(ingrid, 'unit', 'unit-skola');
    expect(school).toMatchObject({
      relation: 'below',
      entity: { kind: 'unit', key: 'unit-skola' },
      above: { key: 'unit-grundskola', name: 'Grundskola' },
    });
    expect(school?.below).toBeUndefined();
    // Nothing further than the reporting line, and nothing upward.
    expect(await w.entities.detail(ingrid, 'unit', 'unit-omsorg')).toBeUndefined();
    expect(await w.entities.detail(w.people.persona('hillevi'), 'unit', 'unit-grundskola')).toBeUndefined();
    expect((await w.entities.detail(w.people.persona('hillevi'), 'unit', 'unit-skola'))?.relation).toBe('manages');
  });
  test('the school is below her all the same when Hillevi is employed on it, and is not listed under itself', async () => {
    const w = standard();
    // Hillevi's employment is on the school she leads and names Ingrid, so she is listed under the school, which Ingrid
    // does not lead. The school is still a unit whose manager reports to Ingrid, and no unit stands under it for her.
    const ingrid = withIngrid(w);
    const school = await w.entities.detail(ingrid, 'unit', 'unit-skola');
    expect(school).toMatchObject({ relation: 'below', entity: { kind: 'unit', key: 'unit-skola' } });
    expect(school?.below).toBeUndefined();
    expect(await w.entities.detail(w.people.persona('hillevi'), 'unit', 'unit-grundskola')).toBeUndefined();
  });
  test('the list of units has her own and the ones below, and a source that admits it is asked about the unit below', async () => {
    const calls: string[][] = [];
    const strict: string[][] = [];
    const w = world([
      connector('hr', 'Personalsystemet', [
        aboutRead('hr.staffing', 'Bemanning', { calls, entity: 'unit', unitAdmits: ['manages', 'below'] }),
        // Undeclared, a read about a unit admits the units the reader manages only (D117): a unit below is not asked.
        aboutRead('hr.units', 'Enheter', { calls: strict, entity: 'unit' }),
      ]),
    ]);
    const ingrid = withIngrid(w as ReturnType<typeof standard>);
    expect((await w.entities.list(ingrid, 'unit')).groups).toEqual([
      {
        id: 'units',
        label: 'Mina enheter',
        count: 1,
        total: 1,
        page: 1,
        entities: [
          {
            kind: 'unit',
            key: 'unit-grundskola',
            sourceKey: 'unit-grundskola',
            name: 'Grundskola',
            id: 'unit-grundskola',
          },
        ],
      },
      {
        id: 'below',
        label: 'Enheter under dig',
        count: 1,
        total: 1,
        page: 1,
        entities: [
          { kind: 'unit', key: 'unit-skola', sourceKey: 'unit-skola', name: 'Bergsåkers skola', id: 'unit-skola' },
        ],
      },
    ]);
    expect(await w.entities.section(ingrid, 'unit', 'unit-skola', 'hr.staffing')).toMatchObject({
      status: 'ok',
      row: { key: 'unit-skola' },
    });
    expect(calls).toContainEqual(['unit-skola']);
    expect(await w.entities.section(ingrid, 'unit', 'unit-skola', 'hr.units')).toEqual({
      capability: 'hr.units',
      status: 'ok',
    });
    expect(strict).toEqual([]);
  });
  test('the units a person follows up travel with the actor when a call has them, and not otherwise', () => {
    const base = {
      id: 'ingrid',
      name: 'Ingrid Holm',
      unitId: 'unit-grundskola',
      unitLabel: 'Grundskola',
      role: 'manager' as const,
    };
    // D149: a manager's actor says the units they lead; the units they follow up travel beside them.
    expect(actorOf(base)).toEqual({ ...base, leads: [{ unitId: 'unit-grundskola', unitLabel: 'Grundskola' }] });
    const units = [
      { unitId: 'unit-grundskola', unitLabel: 'Grundskola' },
      { unitId: 'unit-skola', unitLabel: 'Bergsåkers skola' },
    ];
    expect(actorOf({ ...base, units }).units).toEqual(units);
  });
});
