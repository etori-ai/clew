import { Registry } from '../registry';
import { describe, expect, test } from 'bun:test';
import type { ErrandRow, ErrandsResult } from '../../packages/contracts/src/index';
import {
  audiencedActorOf,
  CapabilityError,
  openGovernance,
  SEARCH_CONNECTOR,
  type Actor,
  type AudiencedActor,
  type Connector,
} from '../../packages/connectors/src/index';
import { parseManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import { merge, systemReport, unanswered } from '../../apps/server/src/modules/errands/domain';
import { errandCapabilities } from '../../apps/server/src/modules/errands/capabilities';
import { errandUsecases } from '../../apps/server/src/modules/errands/usecases';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { createConnector as createSm } from '../../connectors/supportmanagement/connector.mjs';
import { createFixtureErrands } from '../../connectors/supportmanagement/errands.mjs';
import { createConnector as createServicedesk } from '../../connectors/servicedesk/connector.mjs';
import type { CaseSource } from '../../connectors/servicedesk/cases.mjs';
import { pobDesk } from '../../connectors/servicedesk/desk.mjs';
import { createPobServices } from '../../connectors/servicedesk/pob.mjs';
import { memoryState } from '../../connectors/servicedesk/state.mjs';
import { FIXTURE_PROBLEM_MEMO, createFixtureCases, fixtureCaseTypes, fixtureStatusKinds } from '../made-up-pob';
import { assertionFor, testJwks } from '../connector-authority';

/**
 * The combined errand list (D35 item 4, D89): every case system at once under a budget, the rows ordered together by
 * the shared state, each opening in the system it came from, and the systems that missed named. Fake in-process case
 * systems stand in for two municipal systems; the SupportManagement connector joins as the real third.
 */
const at = Date.parse('2026-11-09T09:00:00Z');
const day = 86_400_000;
const ago = (days: number) => new Date(at - days * day).toISOString();
const ahead = (days: number) => new Date(at + days * day).toISOString();

const mikael: Actor = {
  id: 'mikael',
  name: 'Mikael Lind',
  unitId: 'unit-it',
  unitLabel: 'IT-enheten',
  role: 'employee',
};
const hillevi: Actor = { ...mikael, id: 'hillevi', name: 'Hillevi Berg', role: 'manager' };

const row = (system: string, n: number, over: Partial<ErrandRow> = {}): ErrandRow => ({
  ref: `errand:${system}:${n}`,
  label: `${system.toUpperCase()}-${n} · Ansökan`,
  state: 'active',
  status: 'Pågående',
  since: ago(1),
  area: 'Bygglov',
  ...over,
});

describe('rows from several case systems become one list, in pure code', () => {
  test('what waits on the person first, then the nearest deadline, then the longest wait, whichever system holds it', () => {
    const rows = merge([
      {
        id: 'a',
        source: 'A',
        status: 'ok',
        rows: [
          row('a', 1, { state: 'waiting-on-others' }),
          row('a', 2, { state: 'waiting-on-me', since: ago(1) }),
          row('a', 3, { state: 'closed' }),
        ],
      },
      {
        id: 'b',
        source: 'B',
        status: 'ok',
        rows: [
          row('b', 1, { state: 'waiting-on-me', since: ago(5) }),
          row('b', 2, { state: 'waiting-on-me', since: ago(0.5), dueAt: ahead(2) }),
          row('b', 3, { state: 'new' }),
          row('b', 4, { state: 'active' }),
        ],
      },
    ]);
    expect(rows.map(r => [r.ref, r.state])).toEqual([
      ['errand:b:2', 'waiting-on-me'],
      ['errand:b:1', 'waiting-on-me'],
      ['errand:a:2', 'waiting-on-me'],
      ['errand:b:3', 'new'],
      ['errand:b:4', 'active'],
      ['errand:a:1', 'waiting-on-others'],
      ['errand:a:3', 'closed'],
    ]);
    expect(rows[0]).toMatchObject({ connector: 'b', system: 'B' });
  });
  test('a repeated ref is one errand, the list is capped, and the systems that missed are named once', () => {
    const outcomes = [
      { id: 'a', source: 'A', status: 'ok' as const, rows: [row('a', 1), row('a', 1), row('a', 2)] },
      { id: 'b', source: 'Bygglovssystemet', status: 'timeout' as const },
      { id: 'c', source: 'Bygglovssystemet', status: 'unavailable' as const },
    ];
    expect(merge(outcomes).map(r => r.ref)).toEqual(['errand:a:1', 'errand:a:2']);
    expect(
      merge([{ id: 'a', source: 'A', status: 'ok', rows: Array.from({ length: 300 }, (_, i) => row('a', i)) }]),
    ).toHaveLength(200);
    expect(systemReport(outcomes).map(s => s.status)).toEqual(['ok', 'timeout', 'unavailable']);
    expect(unanswered(outcomes)).toEqual(['Bygglovssystemet']);
  });
});

/** A fake case system as an in-process connector: `<id>.errands` answers from a list, `<id>.errand` opens one. */
function caseSystem(
  id: string,
  source: string,
  rows: unknown[],
  options: { delayMs?: number; fail?: boolean; calls?: unknown[]; roles?: Actor['role'][] } = {},
): Connector {
  return {
    id,
    kind: 'passthrough',
    source,
    areas: [],
    capabilities: [
      {
        name: id + '.errands',
        kind: 'read',
        title: 'Ärenden i ' + source,
        description: 'x',
        input: {} as never,
        output: {} as never,
        model: true,
        scope: options.roles ? { roles: options.roles } : {},
        view: {
          kind: 'list',
          title: 'label',
          ref: 'ref',
          open: { capability: id + '.errand', title: 'Ärende', params: { ref: 'ref' } },
          fields: [{ key: 'label', label: 'Ärende' }],
        },
        run: async (_actor, input: unknown) => {
          options.calls?.push(input);
          if (options.delayMs) await new Promise(r => setTimeout(r, options.delayMs));
          if (options.fail) throw new CapabilityError(source + ' svarar inte just nu.');
          return { rows };
        },
      },
      {
        name: id + '.errand',
        kind: 'read',
        title: 'Ärende',
        description: 'x',
        input: {} as never,
        output: {} as never,
        model: false,
        scope: {},
        run: async () => ({}),
      },
    ],
  };
}
function world(connectors: Connector[], budget = { perSourceMs: 40, totalMs: 80 }) {
  const registry = new Registry();
  const errands = errandUsecases({ sources: (a, o) => registry.errandSources(a, o), budget });
  for (const c of connectors) registry.register(c);
  registry.register({
    id: SEARCH_CONNECTOR,
    kind: 'core',
    source: 'Clew',
    ...errandCapabilities(errands, a => registry.errandSources(a).length > 0),
    uses: ['*'],
  });
  return registry;
}
const list = (registry: Registry, actor: AudiencedActor, input: Record<string, unknown> = {}, context = {}) =>
  registry.run<ErrandsResult>(actor, 'clew.errands', input, context);

describe('clew.errands', () => {
  test('the model’s call leaves out a case system the administrator closed to the assistant, and none left offers no list; the person and the router get every one (D122 item 4)', async () => {
    const registry = world([
      caseSystem('permits', 'Bygglovssystemet', [row('permits', 1)]),
      caseSystem('support', 'Kundtjänsten', [row('support', 7)]),
    ]);
    registry.govern('permits', { ...openGovernance(), toolsEnabled: false });
    const forModel = await list(registry, mikael, {}, { caller: 'assistant', forModel: true });
    expect(forModel.rows.map(r => r.connector)).toEqual(['support']);
    expect(JSON.stringify(forModel)).not.toContain('Bygglovssystemet');
    for (const context of [{}, { caller: 'assistant' }])
      expect((await list(registry, mikael, {}, context)).rows.map(r => r.connector).sort()).toEqual([
        'permits',
        'support',
      ]);
    expect(registry.tools(mikael).map(t => t.name)).toContain('clew.errands');
    registry.govern('support', { ...openGovernance(), toolsEnabled: false });
    expect(registry.tools(mikael).map(t => t.name)).not.toContain('clew.errands');
  });
  test('asks every case system at once and answers with one list, each row opening in its own system', async () => {
    const calls: unknown[] = [];
    const registry = world([
      caseSystem('permits', 'Bygglovssystemet', [row('permits', 1, { state: 'waiting-on-others' })], { calls }),
      caseSystem('support', 'Kundtjänsten', [row('support', 7, { state: 'waiting-on-me', area: 'IT' })], { calls }),
    ]);
    const result = await list(registry, mikael, { view: 'reported' });
    expect(result.rows).toEqual([
      {
        ...row('support', 7, { state: 'waiting-on-me', area: 'IT' }),
        connector: 'support',
        system: 'Kundtjänsten',
        view: {
          capability: 'support.errand',
          input: { ref: 'errand:support:7' },
          title: 'Ärende',
          source: 'Kundtjänsten',
        },
      },
      {
        ...row('permits', 1, { state: 'waiting-on-others' }),
        connector: 'permits',
        system: 'Bygglovssystemet',
        view: {
          capability: 'permits.errand',
          input: { ref: 'errand:permits:1' },
          title: 'Ärende',
          source: 'Bygglovssystemet',
        },
      },
    ]);
    expect(result.systems).toEqual([
      { id: 'permits', source: 'Bygglovssystemet', status: 'ok' },
      { id: 'support', source: 'Kundtjänsten', status: 'ok' },
    ]);
    expect(result.unanswered).toEqual([]);
    // Every system is asked the same question, and nothing else.
    expect(calls).toEqual([{ view: 'reported' }, { view: 'reported' }]);
  });

  test('a system that fails or is late is named, and the rest are listed', async () => {
    const registry = world([
      caseSystem('permits', 'Bygglovssystemet', [row('permits', 1)]),
      caseSystem('support', 'Kundtjänsten', [row('support', 1)], { fail: true }),
      caseSystem('social', 'Verksamhetssystemet', [row('social', 1)], { delayMs: 200 }),
    ]);
    const result = await list(registry, mikael);
    expect(result.rows.map(r => r.ref)).toEqual(['errand:permits:1']);
    expect(result.systems.map(s => [s.id, s.status])).toEqual([
      ['permits', 'ok'],
      ['support', 'unavailable'],
      ['social', 'timeout'],
    ]);
    expect(result.unanswered).toEqual(['Kundtjänsten', 'Verksamhetssystemet']);
  });

  test('when nobody answers it is an error, never an empty list', async () => {
    const one = world([caseSystem('support', 'Kundtjänsten', [], { fail: true })]);
    await expect(list(one, mikael)).rejects.toThrow('Kundtjänsten svarar inte just nu.');
    const two = world([
      caseSystem('support', 'Kundtjänsten', [], { fail: true }),
      caseSystem('permits', 'Bygglovssystemet', [], { delayMs: 200 }),
    ]);
    await expect(list(two, mikael)).rejects.toThrow('Inget av ärendesystemen svarar just nu.');
    // The sources' failure, as a connector calling back is told (503 unavailable), never a refusal of its input.
    await expect(list(one, mikael)).rejects.toMatchObject({ code: 'unavailable' });
    await expect(list(two, mikael)).rejects.toMatchObject({ code: 'unavailable' });
    // A system that answers with no errands is an answer.
    const empty = world([caseSystem('support', 'Kundtjänsten', [])]);
    expect(await list(empty, mikael)).toEqual({
      rows: [],
      systems: [{ id: 'support', source: 'Kundtjänsten', status: 'ok' }],
      unanswered: [],
    });
  });

  test('an answer that is not errand rows is a broken system: nothing of it is shown', async () => {
    const registry = world([
      caseSystem('permits', 'Bygglovssystemet', [row('permits', 1)]),
      // A title would put free text, and possibly a name, in a list the model may be told about.
      caseSystem('support', 'Kundtjänsten', [
        { ...row('support', 1), title: 'Anna Andersson undrar över sin faktura' },
      ]),
      caseSystem('social', 'Verksamhetssystemet', [{ ...row('social', 1), state: 'urgent' }]),
      caseSystem('school', 'Elevsystemet', [{ ...row('school', 1), ref: 'not-an-errand-ref' }]),
      // A link that is not an http(s) address (D145 item 5).
      caseSystem('archive', 'Arkivet', [{ ...row('archive', 1), link: 'file:///arkiv/1' }]),
    ]);
    const result = await list(registry, mikael);
    expect(JSON.stringify(result)).not.toContain('Anna');
    expect(result.rows.map(r => r.ref)).toEqual(['errand:permits:1']);
    expect(result.unanswered).toEqual(['Kundtjänsten', 'Verksamhetssystemet', 'Elevsystemet', 'Arkivet']);
  });

  test('a person is only asked about the systems in their scope, and has no list without one', async () => {
    const calls: unknown[] = [];
    const registry = world([
      caseSystem('permits', 'Bygglovssystemet', [row('permits', 1)], { roles: ['manager'], calls }),
    ]);
    expect((await list(registry, hillevi)).rows).toHaveLength(1);
    expect(registry.errandSources(mikael)).toEqual([]);
    expect(registry.allowed(mikael, 'clew.errands')).toBeUndefined();
    await expect(list(registry, mikael)).rejects.toThrow();
    expect(calls).toHaveLength(1);
    expect(world([]).allowed(hillevi, 'clew.errands')).toBeUndefined();
    // The area follows the list: a person without a case system has no "Ärenden" to filter on or start from.
    const areasOf = async (actor: Actor) =>
      (await registry.areas(actor)).map(a => [a.id, a.standing.map(s => s.label)]);
    expect(await areasOf(hillevi)).toEqual([['arenden', ['Mina ärenden']]]);
    expect(await areasOf(mikael)).toEqual([]);
  });

  test('the model is offered the one combined list, and only its view lets a row open in another connector', async () => {
    const registry = world([
      caseSystem('permits', 'Bygglovssystemet', [row('permits', 1)]),
      caseSystem('support', 'Kundtjänsten', [row('support', 1)]),
    ]);
    expect(
      registry
        .tools(mikael)
        .map(t => t.name)
        .filter(name => name.endsWith('.errands')),
    ).toEqual(['clew.errands']);
    expect(registry.viewFor(mikael, 'clew.errands')).toMatchObject({ kind: 'list', connector: 'clew', rowViews: true });
    expect(registry.viewFor(mikael, 'permits.errands')).not.toHaveProperty('rowViews');
  });

  test('the SupportManagement connector is one system among the others, read with the person token', async () => {
    const secret = 'test-secret-test-secret';
    const sm = createSm({
      jwks: testJwks,
      secret,
      source: createFixtureErrands({ now: () => at }),
      now: () => at,
    });
    const connectorFetch: FetchLike = (input, init) => sm.handle(new Request(input, init));
    const registry = world(
      [
        remoteConnector(parseManifest(sm.manifest, 'sm'), {
          url: 'http://sm-connector',
          key: secret,
          assert: assertionFor('sm', secret),
          fetch: connectorFetch,
        }),
        caseSystem('permits', 'Bygglovssystemet', [
          row('permits', 12, { state: 'waiting-on-me', since: ago(9), dueAt: ahead(1) }),
        ]),
      ],
      { perSourceMs: 2000, totalMs: 3000 },
    );
    const token =
      'h.' +
      Buffer.from(
        JSON.stringify({ preferred_username: 'mikael', aud: 'supportmanagement', exp: at / 1000 + 60 }),
      ).toString('base64url') +
      '.s';
    const result = await list(registry, mikael, {}, { delegate: async () => token });
    expect(result.rows.map(r => [r.label, r.state, r.system])).toEqual([
      ['PERMITS-12 · Ansökan', 'waiting-on-me', 'Bygglovssystemet'],
      ['IK-26110007 · Behörighet, Beställning', 'waiting-on-me', 'Ärendesystemet'],
      ['IK-26110011 · Behörighet, Återställning', 'new', 'Ärendesystemet'],
      ['IK-26100031 · Behörighet, Beställning', 'waiting-on-others', 'Ärendesystemet'],
      ['IK-26110004 · Utrustning, Felanmälan', 'waiting-on-others', 'Ärendesystemet'],
    ]);
    expect(result.rows[1]!.view).toEqual({
      capability: 'sm.errand',
      input: { ref: 'errand:sm:0000:IK:a1f0c3d2-0001-4000-8000-000000000001' },
      title: 'Ärende',
      source: 'Ärendesystemet',
    });
    // Without the person's token SupportManagement cannot be asked; the other system still answers and the gap is named.
    const without = await list(registry, mikael);
    expect(without.rows.map(r => r.system)).toEqual(['Bygglovssystemet']);
    expect(without.unanswered).toEqual(['Ärendesystemet']);
  });
});

test('a case system for one provisioned group only is asked for its members, through the nested call, and for nobody else (D68)', async () => {
  const registry = world([
    caseSystem('permits', 'Bygglovssystemet', [row('permits', 1)]),
    caseSystem('support', 'Kundtjänsten', [row('support', 7)]),
  ]);
  registry.govern('support', {
    state: 'enabled',
    audience: { mode: 'selected', groups: ['S-1-5-21-it'] },
    scanEnabled: true,
    toolsEnabled: true,
    capabilities: {},
  });
  // The server hands the registry the person with their groups (audiencedActorOf), and the list's call into each system
  // keeps them.
  const member = audiencedActorOf({ ...mikael, groups: ['S-1-5-21-it'] }),
    outsider = audiencedActorOf({ ...mikael, groups: ['S-1-5-21-annan'] });
  expect((await list(registry, member)).systems.map(s => [s.id, s.status])).toEqual([
    ['permits', 'ok'],
    ['support', 'ok'],
  ]);
  expect((await list(registry, outsider)).systems.map(s => s.id)).toEqual(['permits']);
  // With only the group's system there, the list is not offered outside the group at all.
  registry.govern('permits', { ...registry.governance('support') });
  expect(registry.allowed(member, 'clew.errands')).toBeDefined();
  expect(registry.allowed(outsider, 'clew.errands')).toBeUndefined();
  expect(registry.allowed(mikael, 'clew.errands')).toBeUndefined();
});

/**
 * Two real connectors on their made-up systems (the plan in
 * docs/reviews/2026-11-13-a-pob-connector-and-errands-from-two-case-systems.md, phase 2): SupportManagement, which
 * reads the person from a token for its own audience, and POB behind the service desk connector (D151), which checks
 * a token for its own audience against the identity provider's keys. Clew trades the session for one token per
 * audience and each system gets its own.
 */
describe('SupportManagement and POB in one list of errands', () => {
  const secret = 'test-secret-test-secret';
  const issuer = 'https://idp.test/realms/clew';
  const keys = generateKeyPair('RS256', { extractable: true });
  const idpJwks = async () => ({
    keys: [{ ...(await exportJWK((await keys).publicKey)), kid: 'idp-1', alg: 'RS256', use: 'sig' }],
  });
  /** A token as the identity provider signs it for one audience. */
  const tokenFor = async (username: string, audience: string) =>
    new SignJWT({ preferred_username: username, iss: issuer, aud: audience, exp: at / 1000 + 60 })
      .setProtectedHeader({ alg: 'RS256', kid: 'idp-1', typ: 'JWT' })
      .sign((await keys).privateKey);
  const who = (base: Actor, userName: string): Actor => ({ ...base, id: userName, userName });
  const hilleviB = who(hillevi, 'hillevi');
  const mikaelB = who(mikael, 'mikael');

  function both(options: { pobSource?: CaseSource } = {}) {
    const sm = createSm({ jwks: testJwks, secret, source: createFixtureErrands({ now: () => at }), now: () => at });
    // POB's cases are answered by the made-up POB; its API is not part of these tests.
    const api = createPobServices({
      url: 'https://pob.test/api/v23',
      authorization: 'POBApi made-up-key',
      fetch: async () => {
        throw new Error('POB’s API is not part of this test.');
      },
      now: () => at,
      log: () => {},
    });
    const servicedesk = createServicedesk({
      jwks: testJwks,
      secret,
      identity: { issuer, jwks: idpJwks },
      clock: () => new Date(at),
      state: memoryState(),
      log: () => {},
      desk: pobDesk({
        api,
        now: () => at,
        cases: {
          source: options.pobSource ?? createFixtureCases({ now: () => at }),
          statusKinds: fixtureStatusKinds,
          caseTypes: fixtureCaseTypes,
          problemMemo: FIXTURE_PROBLEM_MEMO,
        },
      }),
    });
    const remote = (id: string, connector: { manifest: unknown; handle(request: Request): Promise<Response> }) =>
      remoteConnector(parseManifest(connector.manifest, id), {
        url: `http://${id}-connector`,
        key: secret,
        assert: assertionFor(id, secret),
        fetch: ((input, init) => connector.handle(new Request(input, init))) as FetchLike,
      });
    return world([remote('sm', sm), remote('servicedesk', servicedesk)], { perSourceMs: 2000, totalMs: 3000 });
  }
  /** The session as Clew's token exchange: one token per audience, and a note of which audiences were asked for. */
  function session(username: string, asked: string[] = [], swap: Record<string, string> = {}) {
    return {
      delegate: async (audience: string) => {
        asked.push(audience);
        return tokenFor(username, swap[audience] ?? audience);
      },
    };
  }
  const shown = (result: ErrandsResult) => result.rows.map(r => [r.label, r.state, r.system]);

  test('what a person handles in either system is one list, ordered by whose move it is', async () => {
    const asked: string[] = [];
    const result = await list(both(), mikaelB, {}, session('mikael', asked));
    expect(shown(result)).toEqual([
      ['IT-48211 · Dator, Incident', 'waiting-on-me', 'IT-servicedesken'],
      ['IK-26110007 · Behörighet, Beställning', 'waiting-on-me', 'Ärendesystemet'],
      ['IT-48230 · Skrivare, Incident', 'new', 'IT-servicedesken'],
      ['IK-26110011 · Behörighet, Återställning', 'new', 'Ärendesystemet'],
      ['IT-48102 · Mobiltelefon, Beställning', 'waiting-on-others', 'IT-servicedesken'],
      ['IK-26100031 · Behörighet, Beställning', 'waiting-on-others', 'Ärendesystemet'],
      ['IK-26110004 · Utrustning, Felanmälan', 'waiting-on-others', 'Ärendesystemet'],
    ]);
    expect(result.unanswered).toEqual([]);
    // One token per system, each for that system's own audience.
    expect(asked.sort()).toEqual(['servicedesk', 'supportmanagement']);
    // A row opens in the system it came from.
    expect(result.rows[0]!.view).toEqual({
      capability: 'servicedesk.errand',
      input: { ref: 'errand:servicedesk:48211' },
      title: 'Ärende',
      source: 'IT-servicedesken',
    });
    expect(result.rows[1]!.view?.capability).toBe('sm.errand');
  });

  test('what a person reported in POB is a request (D123): the reported view lists the other system only, and POB answers with none', async () => {
    const result = await list(both(), hilleviB, { view: 'reported' }, session('hillevi'));
    expect(shown(result)).toEqual([
      ['IK-26110004 · Utrustning, Felanmälan', 'waiting-on-me', 'Ärendesystemet'],
      ['IK-26110007 · Behörighet, Beställning', 'waiting-on-others', 'Ärendesystemet'],
    ]);
    // No rows from POB is an answer, not a system that is down.
    expect(result.unanswered).toEqual([]);
    expect(result.systems.map(s => [s.id, s.status])).toEqual([
      ['sm', 'ok'],
      ['servicedesk', 'ok'],
    ]);
  });

  test('a token for one system is not accepted by the other', async () => {
    const crossed = session('mikael', [], { servicedesk: 'supportmanagement', supportmanagement: 'servicedesk' });
    await expect(list(both(), mikaelB, {}, crossed)).rejects.toThrow('Inget av ärendesystemen svarar just nu.');
    // With only POB's token wrong, SupportManagement is listed and POB is named.
    const half = await list(both(), mikaelB, {}, session('mikael', [], { servicedesk: 'supportmanagement' }));
    expect([...new Set(half.rows.map(r => r.system))]).toEqual(['Ärendesystemet']);
    expect(half.unanswered).toEqual(['IT-servicedesken']);
  });

  test('when one of them is down the other is listed, and the one that is down is named', async () => {
    const fixture = createFixtureCases({ now: () => at });
    const down: CaseSource = {
      ...fixture,
      list: async () => {
        throw new Error('down');
      },
    };
    const result = await list(both({ pobSource: down }), mikaelB, {}, session('mikael'));
    expect([...new Set(result.rows.map(r => r.system))]).toEqual(['Ärendesystemet']);
    expect(result.rows).toHaveLength(4);
    expect(result.unanswered).toEqual(['IT-servicedesken']);
  });
});
