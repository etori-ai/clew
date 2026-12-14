import { describe, expect, test } from 'bun:test';
import { setImmediate } from 'node:timers/promises';
import type { AuthenticatedContext } from '../../packages/contracts/src/index';
import { Registry, openGovernance, type Capability, type Connector } from '../../packages/connectors/src/index';
import { registryCatalogue } from '../../apps/server/src/composition/entrance-catalogue';

/**
 * The entrances' catalogue as the server binds it (D178; the system design for entrances, sections 3 and 6), over a
 * registry of the test's own with in-process connectors: what a person is answered is what the registry answers for
 * them anywhere else. A view is a read with a view that opens without input, named by its menu row; a figure is an
 * area's figure the person would be shown on Hem, not one an administrator switched off; an action is one that stands
 * by itself; an assistant is one its source lists for the person. It lives here, beside the other bindings of
 * `composition/`, which the unit tests do not import; it needs no database.
 */
const persona = (
  id: string,
  role: 'manager' | 'employee',
  unitId: string,
  groups?: string[],
): AuthenticatedContext => ({
  id,
  name: id,
  unitId,
  unitLabel: unitId,
  role,
  organisationId: 'org',
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities: [],
  ...(groups ? { groups } : {}),
  authorizationVersion: 'v',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v' }),
});
const hillevi = persona('hillevi', 'manager', 'unit-skola');
const hassan = persona('hassan', 'employee', 'unit-omsorg');
const object = (properties: Record<string, unknown> = {}, required: string[] = []) =>
  ({ type: 'object', properties, required }) as never;
const capability = (name: string, title: string, more: Partial<Capability> = {}): Capability => ({
  name,
  kind: 'read',
  title,
  description: `${title}, som källan beskriver det.`,
  input: object(),
  output: object({ rows: { type: 'array', items: object({ label: { type: 'string' } }) } }),
  model: false,
  scope: {},
  run: async () => ({ rows: [] }),
  ...more,
});
const list = { kind: 'list' as const, title: 'label', fields: [{ key: 'label', label: 'Rad' }] };
const qlik: Connector = {
  id: 'qlik',
  kind: 'passthrough',
  source: 'Beslutsstödet',
  areas: [
    {
      id: 'sickleave',
      title: 'Sjukfrånvaro',
      roles: ['manager'],
      figure: async () => ({ label: 'Sjukfrånvaro', value: '6,2 %', tone: 'warn', opens: 'qlik.byUnit' }),
      standing: [],
      schedules: [],
    },
    { id: 'budget', title: 'Budget', roles: ['manager'], standing: [], schedules: [] },
    {
      id: 'switched-off',
      title: 'Avslagen',
      roles: ['manager'],
      figure: async () => ({ label: 'Avslagen', tone: 'ok' }),
      standing: [],
      schedules: [],
    },
  ],
  capabilities: [
    capability('qlik.byUnit', 'Sjukfrånvaro per enhet', {
      view: list,
      menu: { label: 'Sjukfrånvaro', icon: 'chart' },
      scope: { roles: ['manager'] },
    }),
    capability('qlik.titled', 'Budgetuppföljning', { view: list }),
    capability('qlik.asks', 'Per enhet', {
      view: list,
      input: object({ unit: { type: 'string' } }, ['unit']),
    }),
    capability('qlik.plain', 'Utan vy'),
    capability('qlik.order', 'Beställ rapport', {
      kind: 'propose',
      input: object({ month: { type: 'string' } }, ['month']),
      asks: [{ property: 'month', kind: 'text', label: 'Månad', required: true }],
      output: object(),
    }),
    capability('qlik.unasked', 'Beställ utan fråga', {
      kind: 'propose',
      input: object({ month: { type: 'string' } }, ['month']),
      output: object(),
    }),
  ],
};
const eneo: Connector = {
  id: 'eneo',
  kind: 'passthrough',
  source: 'Eneo',
  areas: [],
  capabilities: [capability('eneo.assistants', 'Assistenter', { output: object({ assistants: { type: 'array' } }) })],
  assistants: {
    list: 'eneo.assistants',
    ask: async function* () {},
  },
};
eneo.capabilities[0]!.run = async actor => ({
  assistants:
    actor.role === 'manager'
      ? [
          { ref: 'hr', name: 'HR-assistenten', description: 'Svarar på frågor om avtal.' },
          { ref: 'plain', name: 'Klarspråksassistenten' },
        ]
      : [{ ref: 'plain', name: 'Klarspråksassistenten' }],
});
function registry() {
  const r = new Registry();
  r.register(qlik);
  r.register(eneo);
  r.govern('qlik', { ...openGovernance(), areas: { 'switched-off': { figure: false } } });
  // The assistants' source only for those on the school.
  r.govern('eneo', { ...openGovernance(), audience: { mode: 'selected', units: ['unit-skola'] } });
  return r;
}

describe('the entrances catalogue over the registry', () => {
  test('one view and action across an entrance, the direct page and the model', async () => {
    const r = registry();
    const names = ['qlik.byUnit', 'qlik.order'];
    r.replace({
      ...qlik,
      capabilities: qlik.capabilities.map(c => (names.includes(c.name) ? { ...c, model: true } : c)),
    });
    const catalogue = registryCatalogue(r);
    for (const [rule, person, model] of [
      [{}, true, true],
      [{ model: false }, true, false],
      [{ enabled: false }, false, false],
    ] as const) {
      r.govern('qlik', { ...openGovernance(), capabilities: Object.fromEntries(names.map(name => [name, rule])) });
      expect((await catalogue.views(hillevi)).some(v => v.capability === 'qlik.byUnit')).toBe(person);
      expect(!!r.viewFor(hillevi, 'qlik.byUnit')).toBe(person);
      expect((await catalogue.actions(hillevi)).some(a => a.capability === 'qlik.order')).toBe(person);
      expect(r.standaloneAction(hillevi, 'qlik.order')).toBe(person);
      expect(
        r
          .tools(hillevi)
          .filter(t => names.includes(t.name))
          .map(t => t.name),
      ).toEqual(model ? names : []);
    }
  });
  test('an area switched off during its read supplies no figure to either the entrance or home', async () => {
    const r = registry();
    r.replace({
      ...qlik,
      areas: [
        {
          ...qlik.areas[0]!,
          figure: async () => {
            r.govern('qlik', { ...openGovernance(), areas: { sickleave: { figure: false } } });
            return { label: 'Sjukfrånvaro', value: '6,2 %', tone: 'warn' };
          },
        },
      ],
    });
    const catalogue = registryCatalogue(r);
    expect(await catalogue.figure(hillevi, 'qlik', 'sickleave')).toBeUndefined();
    expect(await catalogue.figures(hillevi)).toEqual([]);
    r.govern('qlik', openGovernance());
    expect((await r.areas(hillevi))[0]?.figure).toBeNull();
  });
  test('a single failed specialist read also refreshes permission before naming a silent source', async () => {
    const r = registry();
    let revoked = false;
    r.setRefresh(async () => {
      if (revoked) r.govern('eneo', { ...openGovernance(), state: 'disabled' });
    });
    r.replace({
      ...eneo,
      capabilities: eneo.capabilities.map(c => ({
        ...c,
        run: async () => {
          revoked = true;
          throw new Error('unavailable');
        },
      })),
    });
    expect(await registryCatalogue(r).assistants(hillevi)).toMatchObject({
      complete: false,
      silent: [],
      assistants: [],
    });
  });
  test('a revoked specialist source disappears from results and failure notices while another answers', async () => {
    for (const fails of [false, true]) {
      const r = registry();
      if (fails)
        r.replace({
          ...eneo,
          capabilities: eneo.capabilities.map(c => ({
            ...c,
            run: async () => {
              throw new Error('unavailable');
            },
          })),
        });
      r.register({
        ...eneo,
        id: 'other',
        source: 'Annan källa',
        assistants: { list: 'other.assistants', ask: async function* () {} },
        capabilities: [
          capability('other.assistants', 'Assistenter', {
            output: object({ assistants: { type: 'array' } }),
            run: async () => {
              await setImmediate();
              r.govern('eneo', { ...openGovernance(), state: 'disabled' });
              return { assistants: [{ ref: 'general', name: 'Allmänt' }] };
            },
          }),
        ],
      });
      r.govern('other', openGovernance());
      const listed = await registryCatalogue(r).assistants(hillevi);
      expect(listed.complete).toBe(false);
      expect(listed.silent).toEqual([]);
      expect(listed.assistants.map(a => a.id)).toEqual(['other:general']);
      expect((await r.assistantsFor(hillevi)).map(a => a.id)).toEqual(['other:general']);
    }
  });
  test('views are reads with a view that open without input, by their menu row or title, for whoever may call them', async () => {
    const catalogue = registryCatalogue(registry());
    expect(await catalogue.views(hillevi)).toEqual([
      {
        capability: 'qlik.byUnit',
        name: 'Sjukfrånvaro',
        description: 'Sjukfrånvaro per enhet, som källan beskriver det.',
        connector: 'qlik',
        source: 'Beslutsstödet',
      },
      {
        capability: 'qlik.titled',
        name: 'Budgetuppföljning',
        description: 'Budgetuppföljning, som källan beskriver det.',
        connector: 'qlik',
        source: 'Beslutsstödet',
      },
    ]);
    expect((await catalogue.views(hassan)).map(v => v.capability)).toEqual(['qlik.titled']);
  });
  test("figures are the areas' figures the person would be shown, and one is read with its opens resolved", async () => {
    const catalogue = registryCatalogue(registry());
    expect(await catalogue.figures(hillevi)).toEqual([
      { connector: 'qlik', area: 'sickleave', name: 'Sjukfrånvaro', source: 'Beslutsstödet' },
    ]);
    expect(await catalogue.figures(hassan)).toEqual([]);
    expect(await catalogue.figure(hillevi, 'qlik', 'sickleave')).toEqual({
      label: 'Sjukfrånvaro',
      value: '6,2 %',
      tone: 'warn',
      opens: { capability: 'qlik.byUnit', title: 'Sjukfrånvaro per enhet' },
    });
    // An area without a figure, one switched off, one the person has no area of, and one nobody declared.
    expect(await catalogue.figure(hillevi, 'qlik', 'budget')).toBeUndefined();
    expect(await catalogue.figure(hillevi, 'qlik', 'switched-off')).toBeUndefined();
    expect(await catalogue.figure(hassan, 'qlik', 'sickleave')).toBeUndefined();
    expect(await catalogue.figure(hillevi, 'qlik', 'nothing')).toBeUndefined();
  });
  test('actions are those that stand by themselves, and assistants those the source lists for the person', async () => {
    const catalogue = registryCatalogue(registry());
    expect(await catalogue.actions(hillevi)).toEqual([
      {
        capability: 'qlik.order',
        name: 'Beställ rapport',
        description: 'Beställ rapport, som källan beskriver det.',
        connector: 'qlik',
        source: 'Beslutsstödet',
      },
    ]);
    expect(await catalogue.assistants(hillevi)).toEqual({
      assistants: [
        {
          id: 'eneo:hr',
          name: 'HR-assistenten',
          description: 'Svarar på frågor om avtal.',
          connector: 'eneo',
          source: 'Eneo',
        },
        { id: 'eneo:plain', name: 'Klarspråksassistenten', connector: 'eneo', source: 'Eneo' },
      ],
      complete: true,
      silent: [],
    });
    // Outside the source's audience, its assistants are not there at all, and nothing failed.
    expect(await catalogue.assistants(hassan)).toEqual({ assistants: [], complete: true, silent: [] });
  });
  test('a source of assistants that fails lists nothing, and the answer says it is not complete', async () => {
    const r = registry();
    const failing: Connector = {
      ...eneo,
      id: 'second',
      source: 'Andra källan',
      capabilities: [
        capability('second.assistants', 'Assistenter', { output: object({ assistants: { type: 'array' } }) }),
      ],
      assistants: { list: 'second.assistants', ask: async function* () {} },
    };
    failing.capabilities[0]!.run = async () => {
      throw new Error('down');
    };
    r.register(failing);
    r.govern('second', openGovernance());
    const answer = await registryCatalogue(r).assistants(hillevi);
    expect(answer.complete).toBe(false);
    expect(answer.assistants.map(a => a.id)).toEqual(['eneo:hr', 'eneo:plain']);
    // The source that did not answer is named by its connector and its label, since the person may have assistants
    // from it (D23); the one that answered is not.
    expect(answer.silent).toEqual([{ connector: 'second', source: 'Andra källan' }]);
  });
  test('one figure is one read of its source, not of every figure its connector has, and the governance is read by refresh', async () => {
    const r = registry();
    const asked: string[] = [];
    const counting: Connector = {
      id: 'counting',
      kind: 'passthrough',
      source: 'Räknaren',
      capabilities: [],
      areas: ['ett', 'två', 'tre'].map(id => ({
        id,
        title: id,
        roles: ['manager' as const],
        figure: async () => {
          asked.push(id);
          return { label: id, value: '1', tone: 'ok' as const };
        },
        standing: [],
        schedules: [],
      })),
    };
    r.register(counting);
    r.govern('counting', openGovernance());
    let refreshed = 0;
    r.setRefresh(async () => {
      refreshed++;
    });
    const catalogue = registryCatalogue(r);
    expect(await catalogue.figure(hillevi, 'counting', 'två')).toMatchObject({ label: 'två' });
    expect(asked).toEqual(['två']);
    // The use case reads the governance once per answer through `refresh`; an action list reads it no more by itself.
    const before = refreshed;
    await catalogue.refresh!();
    expect(refreshed).toBe(before + 1);
    await catalogue.actions(hillevi);
    expect(refreshed).toBe(before + 1);
  });
  test('an audience is the one rule (D160): by role, by any unit the person belongs to or leads, or by group', () => {
    const catalogue = registryCatalogue(registry());
    expect(catalogue.inAudience({ mode: 'all' }, hassan)).toBe(true);
    expect(catalogue.inAudience({ mode: 'selected', roles: ['manager'] }, hillevi)).toBe(true);
    expect(catalogue.inAudience({ mode: 'selected', roles: ['manager'] }, hassan)).toBe(false);
    expect(
      catalogue.inAudience({ mode: 'selected', groups: ['ad:x'] }, persona('otto', 'employee', 'u', ['ad:x'])),
    ).toBe(true);
    const second = {
      ...hassan,
      assignments: [
        { unitId: 'unit-omsorg', unitLabel: 'Omsorg', role: 'employee' as const },
        { unitId: 'unit-skola', unitLabel: 'Skolan', role: 'employee' as const },
      ],
    };
    expect(catalogue.inAudience({ mode: 'selected', units: ['unit-skola'] }, second)).toBe(true);
    expect(catalogue.inAudience({ mode: 'selected' }, hillevi)).toBe(false);
  });
});
