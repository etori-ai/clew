import { Registry } from '../registry';
import { describe, expect, test } from 'bun:test';
import { createServer } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import {
  RequestsOutputSchema,
  checkContract,
  type ErrandsResult,
  type RequestsResult,
} from '../../packages/contracts/src/index';
import { SEARCH_CONNECTOR, type Actor } from '../../packages/connectors/src/index';
import { errandCapabilities } from '../../apps/server/src/modules/errands/capabilities';
import { errandUsecases } from '../../apps/server/src/modules/errands/usecases';
import { requestCapabilities } from '../../apps/server/src/modules/requests/capabilities';
import { requestUsecases } from '../../apps/server/src/modules/requests/usecases';
import { parseManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import { readConfig } from '../../connectors/servicedesk/config.mjs';
import { createConnector } from '../../connectors/servicedesk/connector.mjs';
import { HISTORY_MAX, pobDesk, requestDetail } from '../../connectors/servicedesk/desk.mjs';
import {
  commentMark,
  commentText,
  holds,
  memoEntries,
  plainText,
  readMemo,
  relationOf,
  resolved,
  type CaseSettings,
  type CaseSource,
  type SourceCase,
  type StatusKind,
} from '../../connectors/servicedesk/cases.mjs';
import { listener } from '../../connectors/servicedesk/http.mjs';
import { verifyPersonToken } from '../../connectors/servicedesk/identity.mjs';
import { errandRefPattern, requestRefPattern } from '../../connectors/servicedesk/manifest.mjs';
import {
  DEFAULT_FIELDS,
  SourceUnavailable,
  createPobServices,
  fieldMap,
  instantIn,
} from '../../connectors/servicedesk/pob.mjs';
import { memoryState } from '../../connectors/servicedesk/state.mjs';
import {
  FIXTURE_PROBLEM_MEMO,
  createFixtureCases,
  fixtureCaseTypes,
  fixtureCreate,
  fixtureStatusKinds,
} from '../made-up-pob';
import { assertionFor, signedRequest, testJwks } from '../connector-authority';

/**
 * The service desk connector over a desk that takes one account (D151 item 3; the plan of 2026-11-13 for POB): POB is
 * reached with one account that can read every case, so the connector proves who the person is from their own token
 * and its desk decides which cases are theirs. These tests are about that boundary: nothing reaches POB without a
 * token the identity provider signed for this person, and nothing of another person's case leaves the connector,
 * whatever POB answers. A made-up POB (tests/made-up-pob.ts) stands in for the system.
 */
const ID = 'servicedesk';
const secret = 'test-secret-test-secret';
const at = Date.parse('2026-11-09T09:00:00Z');
const now = () => at;
const day = 86_400_000;
const ago = (days: number) => new Date(at - days * day).toISOString();
const issuer = 'https://idp.test/realms/clew';

const person = (userName: string, name: string): Actor => ({
  id: 'person-' + userName,
  name,
  unitId: 'unit-skola',
  unitLabel: 'Bergsåkers skola',
  role: 'employee',
  userName,
});
const mikael = person('mikael', 'Mikael Lind');
const hillevi = person('hillevi', 'Hillevi Berg');
const hassan = person('hassan', 'Hassan Ali');
const ingrid = person('ingrid', 'Ingrid Holm');
const karin = person('karin', 'Karin Holm');
const lena = person('lena', 'Lena Ek');

/** An identity provider: a key pair, its public key set, and tokens signed with it. A second one signs with another key under the same key id. */
function provider() {
  const keys = generateKeyPair('RS256', { extractable: true });
  return {
    jwks: async () => ({
      keys: [{ ...(await exportJWK((await keys).publicKey)), kid: 'idp-1', alg: 'RS256', use: 'sig' }],
    }),
    token: async (username: string, claims: Record<string, unknown> = {}, header: Record<string, unknown> = {}) =>
      new SignJWT({ preferred_username: username, iss: issuer, aud: ID, exp: at / 1000 + 60, ...claims })
        .setProtectedHeader({ alg: 'RS256', kid: 'idp-1', typ: 'JWT', ...header })
        .sign((await keys).privateKey),
  };
}
const idp = provider();
const stranger = provider();
const as = (username: string, claims?: Record<string, unknown>) => ({
  delegate: async () => idp.token(username, claims),
});

type Row = Record<string, unknown>;
type Line = Record<string, unknown>;
type ConnectorOptions = NonNullable<Parameters<typeof createConnector>[0]>;
type PobOptions = NonNullable<Parameters<typeof createPobServices>[0]>;
type PobApi = ReturnType<typeof createPobServices>;
const ref = (id: string) => `errand:servicedesk:${id}`;
const rref = (id: string) => `request:servicedesk:${id}`;

/** The made-up POB with every call to it recorded. */
function recorded(source: CaseSource) {
  const calls: string[] = [];
  const spy: CaseSource = {
    person: account => (calls.push('person ' + account), source.person(account)),
    list: (who, relation, types) => (calls.push('list ' + relation), source.list(who, relation, types)),
    one: id => (calls.push('one ' + id), source.one(id)),
    memo: (id, type) => (calls.push(`memo ${id} ${type}`), source.memo(id, type)),
    ...(source.create
      ? { create: (fault, operation) => (calls.push('create ' + fault.customerId), source.create!(fault, operation)) }
      : {}),
    ...(source.addToMemo
      ? { addToMemo: (id, type, note) => (calls.push(`add ${id} ${type}`), source.addToMemo!(id, type, note)) }
      : {}),
  };
  return { source: spy, calls };
}

/**
 * The connector over the POB desk, its cases answered by the made-up POB. `cases` overrides the installation's case
 * settings (and, as `source`, the made-up POB itself); `connector` the connector's own options; `now` the clock of
 * all three. `calls` is every question put to the case port. POB's own API is not part of these tests unless one
 * passes `api`, whose `cases` is then the case port: `asked` is every call the default one was sent, which is none.
 */
function stack({
  cases = {},
  connector = {},
  now: clock = now,
  api,
}: { cases?: CaseSettings; connector?: ConnectorOptions; now?: () => number; api?: PobApi } = {}) {
  const lines: Line[] = [];
  const asked: string[] = [];
  const { source, calls } = recorded(cases.source ?? createFixtureCases({ now: clock }));
  const desk = pobDesk({
    api:
      api ??
      createPobServices({
        url: 'https://pob.test/api/v23',
        authorization: 'POBApi made-up-key',
        fetch: async input => {
          asked.push(String(input));
          throw new Error('POB’s API is not part of this test.');
        },
        now: clock,
        log: () => {},
      }),
    now: clock,
    cases: {
      statusKinds: fixtureStatusKinds,
      caseTypes: fixtureCaseTypes,
      problemMemo: FIXTURE_PROBLEM_MEMO,
      ...cases,
      ...(api && !cases.source ? {} : { source }),
    },
  });
  const servicedesk = createConnector({
    jwks: testJwks,
    secret,
    identity: { issuer, jwks: idp.jwks },
    clock: () => new Date(clock()),
    state: memoryState(),
    log: line => lines.push(line),
    desk,
    ...connector,
  });
  const connectorFetch: FetchLike = (input, init) => servicedesk.handle(new Request(input, init));
  const registry = new Registry();
  registry.register(
    remoteConnector(parseManifest(servicedesk.manifest, ID), {
      url: 'http://servicedesk-connector',
      key: secret,
      assert: assertionFor(ID, secret),
      fetch: connectorFetch,
    }),
  );
  return { registry, servicedesk, calls, asked, lines };
}
const errands = async (registry: Registry, who: Actor, input: Record<string, unknown> = {}) =>
  (await registry.run<{ rows: Row[] }>(who, 'servicedesk.errands', input, as(who.userName!))).rows;
const open = (registry: Registry, who: Actor, id: string) =>
  registry.run<Row>(who, 'servicedesk.errand', { ref: ref(id) }, as(who.userName!));
/** What the person reported: the requests profile (D123). */
const requests = async (registry: Registry, who: Actor) =>
  (await registry.run<{ rows: Row[] }>(who, 'servicedesk.requests', {}, as(who.userName!))).rows;
const openRequest = (registry: Registry, who: Actor, id: string) =>
  registry.run<Row>(who, 'servicedesk.request', { ref: rref(id) }, as(who.userName!));

const NO_ERRAND = 'Ärendet finns inte, eller så har du inte tillgång till det.';
const NO_REQUEST = 'Beställningen finns inte, eller så får du inte se den.';
const REFUSED = 'IT-servicedesken godtar inte din inloggning just nu.';
const UNAVAILABLE = 'IT-servicedesken svarar inte just nu.';
const AMBIGUOUS = 'Personens uppgifter i IT-servicedesken är inte entydiga, så de kan inte visas här.';

/** Every case the made-up POB has, whoever it belongs to: what a POB that ignores the filter answers every question with. */
function careless(): CaseSource {
  const fixture = createFixtureCases({ now });
  const everything = async () => {
    const all: unknown[] = [];
    for (const id of ['48211', '48190', '48230', '48102', '48007', '00317', '48244', '48251'])
      all.push(await fixture.one(id));
    return all;
  };
  return { ...fixture, list: async () => ({ cases: await everything(), complete: true }) };
}

describe('the service desk connector over POB’s cases', () => {
  test('declares the errand profile and the requests profile beside the services, a scan, and acts as the person', () => {
    const parsed = parseManifest(stack().servicedesk.manifest, ID);
    expect(parsed.delegation).toEqual({ audience: ID });
    // What the person reported becomes cards, read with their token when their session asks.
    expect(parsed.scan).toBe(true);
    expect(parsed.areas.map(a => a.id)).toEqual(['it-service']);
    expect(parsed.source).toBe('IT-servicedesken');
    expect(parsed.capabilities.map(c => [c.name, c.kind, c.model])).toEqual([
      ['servicedesk.requests', 'read', true],
      ['servicedesk.request', 'read', false],
      ['servicedesk.person', 'read', false],
      ['servicedesk.equipment', 'read', false],
      ['servicedesk.errands', 'read', true],
      ['servicedesk.errand', 'read', false],
      ['servicedesk.mine', 'read', true],
      ['servicedesk.costs', 'read', false],
      ['servicedesk.costsByUnit', 'read', false],
      ['servicedesk.costsByPerson', 'read', false],
      ['servicedesk.attention', 'read', false],
      ['servicedesk.holder', 'read', false],
      ['servicedesk.service', 'read', false],
    ]);
    // The audience the person's token is bound to is the installation's to name.
    expect(
      parseManifest(stack({ connector: { audience: 'api://servicedesk' } }).servicedesk.manifest, ID).delegation,
    ).toEqual({ audience: 'api://servicedesk' });
  });

  test('what the person reported is their requests: what waits on them, then what is new, then what is open from the oldest, then what was closed', async () => {
    const { registry } = stack();
    const rows = await requests(registry, hillevi);
    expect(rows.map(r => [r.label, r.state, r.status])).toEqual([
      ['IT-48190 · Behörighet, Beställning', 'waiting-on-me', 'Väntar på användaren'],
      ['IT-48211 · Dator, Incident', 'active', 'Pågår'],
      ['IT-48007 · Nätverk, Incident', 'closed', 'Löst'],
    ]);
    // The row is the protocol's RequestRow and nothing besides: `since` is when she reported it.
    expect(rows[0]).toEqual({
      ref: rref('48190'),
      label: 'IT-48190 · Behörighet, Beställning',
      state: 'waiting-on-me',
      status: 'Väntar på användaren',
      since: ago(6),
    });
    expect(checkContract(RequestsOutputSchema, { rows })).toBe(true);
    for (const row of rows) expect(String(row.ref)).toMatch(new RegExp(requestRefPattern));
    // For the one who waits, everything open waits on the desk: new until someone starts, then active, parked or not.
    expect((await requests(registry, hassan)).map(r => [r.label, r.state])).toEqual([
      ['IT-48230 · Skrivare, Incident', 'new'],
      ['IT-48102 · Mobiltelefon, Beställning', 'active'],
    ]);
    // What she reported is not among the errands a person handles: the errand profile's reported view answers none.
    expect(await errands(registry, hillevi, { view: 'reported' })).toEqual([]);
  });

  test('a handler’s errands are what is assigned to them and what waits unassigned in their group', async () => {
    const { registry } = stack();
    const rows = await errands(registry, mikael);
    expect(rows.map(r => [r.label, r.state, r.waitingOn])).toEqual([
      ['IT-48211 · Dator, Incident', 'waiting-on-me', 'Dig'],
      ['IT-48230 · Skrivare, Incident', 'new', 'Din grupp'],
      ['IT-48102 · Mobiltelefon, Beställning', 'waiting-on-others', 'Parkerat till 12 nov.'],
    ]);
    expect(rows[0]).toEqual({
      ref: ref('48211'),
      label: 'IT-48211 · Dator, Incident',
      state: 'waiting-on-me',
      status: 'Pågår',
      waitingOn: 'Dig',
      since: ago(1),
      area: 'Servicedesk',
    });
    for (const row of rows) expect(String(row.ref)).toMatch(new RegExp(errandRefPattern));
    // The same list when it is asked for by name.
    expect(await errands(registry, mikael, { view: 'assigned' })).toEqual(rows);
    // An errand that waits for its reporter waits on someone else, for its handler; a closed one is not listed.
    const lenas = await errands(registry, lena);
    expect(lenas.find(r => r.ref === ref('48190'))).toMatchObject({
      state: 'waiting-on-others',
      waitingOn: 'Anmälaren',
    });
    expect(lenas.some(r => r.ref === ref('48007'))).toBe(false);
    // A handler is a reporter too, of what they reported themselves.
    expect((await requests(registry, mikael)).map(r => r.label)).toEqual(['IT-48244 · Programvara, Incident']);
    // The queue of a group the handler is not in is not theirs.
    expect(rows.some(r => r.ref === ref('48251'))).toBe(false);
  });

  test('a row carries the number and the type, never the title, the description, a name or an account', async () => {
    const { registry } = stack();
    const all = JSON.stringify([
      ...(await errands(registry, mikael)),
      ...(await requests(registry, hillevi)),
      ...(await requests(registry, hassan)),
    ]);
    for (const leaked of ['Datorn', 'Skärmen', 'diskkrasch', 'hillevi', 'mikael', 'c-hillevi', 'u-mikael'])
      expect(all).not.toContain(leaked);
  });

  test('what was closed long ago is listed, the last hundred of it, and what is of a case type outside the configuration is not', async () => {
    const { registry } = stack();
    const refs = (await requests(registry, hillevi)).map(r => r.ref);
    expect(refs).not.toContain(rref('00317')); // an HR case in the same POB
    // The HR case is hers, and still not found: which case types Clew reads is the installation's choice.
    await expect(openRequest(registry, hillevi, '00317')).rejects.toThrow(NO_REQUEST);
    // With the case type let in, it is listed.
    const wider = stack({ cases: { caseTypes: ['Incident', 'ServiceRequest', 'HRCase'] } });
    expect((await requests(wider.registry, hillevi)).map(r => r.ref)).toContain(rref('00317'));
    expect(refs).toContain(rref('48007'));
    // Closed years ago it is listed still, and of 120 closed ones the 100 closed last, after everything open.
    const fixture = createFixtureCases({ now });
    const longAgo: CaseSource = {
      ...fixture,
      list: async (who, relation, types) => {
        const answer = await fixture.list(who, relation, types);
        return {
          ...answer,
          cases: (answer.cases as SourceCase[]).flatMap(c =>
            c.id === '48007'
              ? Array.from({ length: 120 }, (_, i) => ({
                  ...c,
                  id: String(30000 + i),
                  created: ago(900 + i),
                  since: ago(800 + i),
                }))
              : [c],
          ),
        };
      },
    };
    const listed = await requests(stack({ cases: { source: longAgo } }).registry, hillevi);
    expect(listed.map(r => r.ref)).toEqual([
      rref('48190'),
      rref('48211'),
      ...Array.from({ length: 100 }, (_, i) => rref(String(30000 + i))),
    ]);
    // A closed case is no work item: the scan answers the two open ones.
    expect(
      (await stack({ cases: { source: longAgo } }).registry.scanOne(hillevi, ID, as('hillevi'))).drafts.length,
    ).toBe(2);
  });

  test('a person with no record in POB has no requests and no errands, and POB is asked for none', async () => {
    const { registry, calls, asked } = stack();
    expect(await requests(registry, ingrid)).toEqual([]);
    expect(await errands(registry, ingrid)).toEqual([]);
    expect(calls).toEqual(['person ingrid']);
    expect(asked).toEqual([]);
    // A reporter who is no handler has nothing assigned.
    expect(await errands(registry, hillevi)).toEqual([]);
  });

  test('a request opens for the one who reported it and an errand for the one who handles it, with the reporter’s own text, and for nobody else', async () => {
    const { registry, calls } = stack();
    const reporters = await openRequest(registry, hillevi, '48211');
    expect(reporters).toEqual({
      ref: rref('48211'),
      label: 'IT-48211 · Dator, Incident',
      state: 'active',
      status: 'Pågår',
      since: ago(4),
      group: 'Servicedesk',
      title: 'Datorn startar inte efter uppdateringen',
      // Stored as HTML in POB; answered as text.
      description: 'Skärmen är svart sedan gårdagens uppdatering.\nLaddaren lyser & fläkten går.',
    });
    const handlers = await open(registry, mikael, '48211');
    expect(handlers).toEqual({
      ref: ref('48211'),
      label: 'IT-48211 · Dator, Incident',
      state: 'waiting-on-me',
      status: 'Pågår',
      waitingOn: 'Dig',
      since: ago(1),
      area: 'Servicedesk',
      title: 'Datorn startar inte efter uppdateringen',
      description: 'Skärmen är svart sedan gårdagens uppdatering.\nLaddaren lyser & fläkten går.',
    });
    // Only the reporter's own memo is ever asked for: the internal note stays in POB, also for the handler.
    expect(calls.filter(c => c.startsWith('memo'))).toEqual(['memo 48211 Problem', 'memo 48211 Problem']);
    expect(JSON.stringify([reporters, handlers])).not.toContain('diskkrasch');

    // Each opens it in their own role only, and someone with no relation to it gets the same answer as for a case
    // that does not exist; no memo is read.
    calls.length = 0;
    await expect(open(registry, hillevi, '48211')).rejects.toThrow(NO_ERRAND);
    await expect(openRequest(registry, mikael, '48211')).rejects.toThrow(NO_REQUEST);
    await expect(open(registry, hassan, '48211')).rejects.toThrow(NO_ERRAND);
    await expect(openRequest(registry, hassan, '48211')).rejects.toThrow(NO_REQUEST);
    await expect(openRequest(registry, hassan, '99999')).rejects.toThrow(NO_REQUEST);
    await expect(open(registry, hassan, '99999')).rejects.toThrow(NO_ERRAND);
    expect(calls.some(c => c.startsWith('memo'))).toBe(false);
    // A closed request opens as closed.
    const closed = await openRequest(registry, hillevi, '48007');
    expect([closed.state, closed.status]).toEqual(['closed', 'Löst']);
  });

  test('whatever POB answers, only the person’s own leaves the connector', async () => {
    // A POB that ignores the filter and returns every case it has, for every question.
    const { registry } = stack({ cases: { source: careless() } });
    expect((await requests(registry, hassan)).map(r => r.ref)).toEqual([rref('48230'), rref('48102')]);
    expect((await requests(registry, hillevi)).map(r => r.ref)).toEqual([rref('48190'), rref('48211'), rref('48007')]);
    expect((await errands(registry, mikael)).map(r => r.ref)).toEqual([ref('48211'), ref('48230'), ref('48102')]);
    expect(await requests(registry, ingrid)).toEqual([]);
    expect(await errands(registry, hillevi)).toEqual([]);
  });

  test('a case POB answers under another id, or of another person, opens for nobody', async () => {
    const fixture = createFixtureCases({ now });
    // A POB that answers Hillevi's case whichever case is asked for.
    const wrong: CaseSource = { ...fixture, one: async () => fixture.one('48211') };
    const { registry, calls } = stack({ cases: { source: wrong } });
    await expect(openRequest(registry, hassan, '48230')).rejects.toThrow(NO_REQUEST);
    await expect(open(registry, lena, '48190')).rejects.toThrow(NO_ERRAND);
    expect(calls.some(c => c.startsWith('memo'))).toBe(false);
  });

  test('two records for one account in POB are nobody: the person is told, and nothing is listed', async () => {
    const { registry, calls, lines } = stack();
    await expect(requests(registry, karin)).rejects.toThrow(AMBIGUOUS);
    // One of the two customer records reported this case. It is not shown to either.
    await expect(openRequest(registry, karin, '48251')).rejects.toThrow(AMBIGUOUS);
    expect(calls.some(c => c.startsWith('list') || c.startsWith('memo'))).toBe(false);
    expect(lines.map(l => [l.capability, l.account, l.case, l.outcome])).toEqual([
      ['servicedesk.requests', 'karin', undefined, 'ambiguous'],
      ['servicedesk.request', 'karin', '48251', 'ambiguous'],
    ]);
    // In the role where there is no doubt, nothing is refused: Karin is no handler, so nothing is assigned.
    expect(await errands(registry, karin)).toEqual([]);
  });

  test('says who looked, without a word of what they saw', async () => {
    const { registry, lines } = stack();
    await requests(registry, hillevi);
    await openRequest(registry, hillevi, '48211');
    await expect(openRequest(registry, hassan, '48211')).rejects.toThrow();
    await errands(registry, mikael);
    await open(registry, mikael, '48211');
    await expect(open(registry, hillevi, '48211')).rejects.toThrow();
    const line = (rest: Line) => ({ at: new Date(at).toISOString(), ...rest, ms: 0 });
    expect(lines).toEqual([
      line({ capability: 'servicedesk.requests', account: 'hillevi', outcome: 'answered', rows: 3 }),
      line({ capability: 'servicedesk.request', account: 'hillevi', case: '48211', outcome: 'answered' }),
      line({ capability: 'servicedesk.request', account: 'hassan', case: '48211', outcome: 'not-found' }),
      line({ capability: 'servicedesk.errands', account: 'mikael', outcome: 'answered', rows: 3 }),
      line({ capability: 'servicedesk.errand', account: 'mikael', case: '48211', outcome: 'answered' }),
      line({ capability: 'servicedesk.errand', account: 'hillevi', case: '48211', outcome: 'not-found' }),
    ]);
    // Nothing of a case but its id: no title, no text, no name from the desk.
    for (const leaked of ['Datorn', 'Skärmen', 'IT-48211', 'c-hillevi', 'u-mikael'])
      expect(JSON.stringify(lines)).not.toContain(leaked);
  });

  test('refuses a ref that is not this connector’s, a view it does not have and an input to the requests', async () => {
    const { registry, calls } = stack();
    const run = (name: string, input: Record<string, unknown>) => registry.run(hillevi, name, input, as('hillevi'));
    await expect(run('servicedesk.errand', { ref: 'errand:sm:0000:IK:1' })).rejects.toThrow();
    await expect(run('servicedesk.errand', { ref: 'errand:pob:48211' })).rejects.toThrow();
    await expect(run('servicedesk.errand', { ref: 'errand:servicedesk:../48211' })).rejects.toThrow();
    // An errand's ref does not open a request, nor the other way round.
    await expect(run('servicedesk.request', { ref: 'errand:servicedesk:48211' })).rejects.toThrow();
    await expect(run('servicedesk.errand', { ref: 'request:servicedesk:48211' })).rejects.toThrow();
    await expect(run('servicedesk.request', { ref: 'request:servicedesk:../48211' })).rejects.toThrow();
    await expect(run('servicedesk.errands', { view: 'everything' })).rejects.toThrow();
    await expect(run('servicedesk.requests', { view: 'assigned' })).rejects.toThrow();
    // None of them was a question to POB.
    expect(calls.filter(c => !c.startsWith('person'))).toEqual([]);
  });

  test('an outage, or an answer that was cut, is unavailable and never a short list', async () => {
    const fixture = createFixtureCases({ now });
    const down: CaseSource = {
      ...fixture,
      list: async () => {
        throw new SourceUnavailable('down');
      },
      one: async () => {
        throw new SourceUnavailable('socket hang up');
      },
    };
    const outage = stack({ cases: { source: down } });
    await expect(requests(outage.registry, hillevi)).rejects.toThrow(UNAVAILABLE);
    await expect(errands(outage.registry, mikael)).rejects.toThrow(UNAVAILABLE);
    await expect(openRequest(outage.registry, hillevi, '48211')).rejects.toThrow(UNAVAILABLE);
    await expect(open(outage.registry, mikael, '48211')).rejects.toThrow(UNAVAILABLE);
    expect(outage.lines.map(l => l.outcome)).toEqual(['unavailable', 'unavailable', 'unavailable', 'unavailable']);

    const cut: CaseSource = {
      ...fixture,
      list: async (who, relation, types) => ({ ...(await fixture.list(who, relation, types)), complete: false }),
    };
    await expect(requests(stack({ cases: { source: cut } }).registry, hillevi)).rejects.toThrow(UNAVAILABLE);
    await expect(errands(stack({ cases: { source: cut } }).registry, mikael)).rejects.toThrow(UNAVAILABLE);
    // One of a handler's two lists cut is the whole answer cut: the group's queue alone is never shown as the list.
    const half: CaseSource = {
      ...fixture,
      list: async (who, relation, types) => ({
        ...(await fixture.list(who, relation, types)),
        complete: relation !== 'assigned',
      }),
    };
    await expect(errands(stack({ cases: { source: half } }).registry, mikael)).rejects.toThrow(UNAVAILABLE);
    // An answer that does not say it is whole is not taken as whole.
    const silent = {
      ...fixture,
      list: async (...args: Parameters<CaseSource['list']>) => ({ cases: (await fixture.list(...args)).cases }),
    } as unknown as CaseSource;
    await expect(requests(stack({ cases: { source: silent } }).registry, hillevi)).rejects.toThrow(UNAVAILABLE);
  });

  test('the operator configures the link out and what a status means; none of it decides access', async () => {
    const { registry } = stack({
      cases: {
        caseLink: 'https://pob.example/case/{id}?n={number}',
        statusKinds: { Registered: 'new', InProgress: 'waiting-reporter', WaitingCustomer: 'open', Solved: 'closed' },
      },
    });
    const rows = await requests(registry, hillevi);
    expect(rows.map(r => [r.ref, r.state, r.link])).toEqual([
      [rref('48211'), 'waiting-on-me', 'https://pob.example/case/48211?n=IT-48211'],
      [rref('48190'), 'active', 'https://pob.example/case/48190?n=IT-48190'],
      [rref('48007'), 'closed', 'https://pob.example/case/48007?n=IT-48007'],
    ]);
    expect(checkContract(RequestsOutputSchema, { rows })).toBe(true);
    expect((await errands(registry, mikael)).find(r => r.ref === ref('48211'))!.link).toBe(
      'https://pob.example/case/48211?n=IT-48211',
    );
    await expect(openRequest(registry, hassan, '48211')).rejects.toThrow(NO_REQUEST);
    // A link that is not an address is no link.
    const odd = stack({ cases: { caseLink: 'javascript:alert(1)//{id}' } });
    expect((await requests(odd.registry, hillevi)).every(r => r.link === undefined)).toBe(true);
    expect((await errands(odd.registry, mikael)).every(r => r.link === undefined)).toBe(true);
  });

  test('keeps the person lookup for five minutes, per account, and nothing of a case', async () => {
    let clock = at;
    const { registry, calls } = stack({ now: () => clock });
    await requests(registry, hillevi);
    await requests(registry, hillevi);
    await requests(registry, hassan);
    expect(calls.filter(c => c.startsWith('person'))).toEqual(['person hillevi', 'person hassan']);
    expect(calls.filter(c => c.startsWith('list'))).toHaveLength(3);
    clock += 301_000;
    // The token is from the first minute; a new one is issued for the later call.
    const later = { delegate: async () => idp.token('hillevi', { exp: clock / 1000 + 60 }) };
    await registry.run(hillevi, 'servicedesk.requests', {}, later);
    expect(calls.filter(c => c === 'person hillevi')).toHaveLength(2);
  });
});

describe('who the person is', () => {
  const refusedWith = async (context: object, who: Actor = hillevi, capability = 'servicedesk.requests') => {
    const { registry, calls, asked } = stack();
    const outcome = await registry.run(who, capability, {}, context).then(
      () => 'answered',
      (error: Error) => error.message,
    );
    // Whatever the reason, POB was never asked: neither for a case nor for anything else.
    expect(calls).toEqual([]);
    expect(asked).toEqual([]);
    return outcome;
  };

  test('without the person’s token nothing is asked of POB', async () => {
    for (const capability of ['servicedesk.requests', 'servicedesk.errands'])
      expect(await refusedWith({ delegate: async () => undefined }, hillevi, capability)).toBe(
        'Din inloggning kan inte styrkas mot IT-servicedesken i den här sessionen.',
      );
    // One case is not looked up either.
    const { registry, calls } = stack();
    for (const [capability, input] of [
      ['servicedesk.request', { ref: rref('48211') }],
      ['servicedesk.errand', { ref: ref('48211') }],
    ] as const)
      await expect(registry.run(hillevi, capability, input, { delegate: async () => undefined })).rejects.toThrow(
        'Din inloggning kan inte styrkas mot IT-servicedesken i den här sessionen.',
      );
    expect(calls).toEqual([]);
  });

  test('a token for another audience, an expired one, another issuer’s or another key’s is refused', async () => {
    for (const claims of [{ aud: 'supportmanagement' }, { exp: at / 1000 - 1 }, { iss: 'https://elsewhere.test' }])
      expect(await refusedWith(as('hillevi', claims))).toBe(REFUSED);
    // Signed by another key under the same key id.
    expect(await refusedWith({ delegate: async () => stranger.token('hillevi') })).toBe(REFUSED);
    // Unsigned, or with a header that asks for no signature at all.
    const [h, p] = (await idp.token('hillevi')).split('.');
    const none = Buffer.from(JSON.stringify({ alg: 'none', kid: 'idp-1' })).toString('base64url');
    for (const forged of [`${h}.${p}.`, `${none}.${p}.`, 'not-a-token'])
      expect(await refusedWith({ delegate: async () => forged })).toBe(REFUSED);
    // A token with several audiences is accepted when this one is among them.
    const { registry } = stack();
    expect(
      await registry.run(hillevi, 'servicedesk.requests', {}, as('hillevi', { aud: ['account', ID] })),
    ).toBeDefined();
  });

  test('a token for one person is never used under another person’s session', async () => {
    expect(await refusedWith(as('hassan'), hillevi)).toBe(
      'Inloggningen mot IT-servicedesken hör till en annan person än den som använder Clew.',
    );
    // Without a user name in Clew there is nobody to compare the token with.
    const nameless: Actor = { ...hillevi, userName: undefined };
    expect(await refusedWith(as('hillevi'), nameless)).toBe(
      'Ditt konto i Clew saknar användarnamn, så din inloggning kan inte styrkas mot IT-servicedesken.',
    );
    // The comparison is without regard to case.
    const { registry } = stack();
    expect((await registry.run<{ rows: Row[] }>(hillevi, 'servicedesk.requests', {}, as('Hillevi'))).rows).toHaveLength(
      3,
    );
  });

  test('an account that could change the question to POB never reaches it', async () => {
    for (const account of ['hillevi;Id>0', "hillevi' or '1'='1", 'hillevi&limit=10000', '', 'a'.repeat(129)])
      expect(await refusedWith(as(account), { ...hillevi, userName: account })).toBe(REFUSED);
  });

  test('when the provider’s keys cannot be fetched the system is unavailable, not refusing', async () => {
    const { registry, calls, asked } = stack({
      connector: {
        identity: {
          issuer,
          jwksUrl: 'https://idp.test/certs',
          fetch: async () => new Response('', { status: 503 }),
        } as never,
      },
    });
    await expect(requests(registry, hillevi)).rejects.toThrow(UNAVAILABLE);
    expect(calls).toEqual([]);
    expect(asked).toEqual([]);
  });

  test('the keys come from the configured address only, over https, and are kept between requests', async () => {
    const fetched: string[] = [];
    const keys = await idp.jwks();
    const fetchKeys = async (url: string) => (fetched.push(url), Response.json(keys));
    const { registry } = stack({
      connector: { identity: { issuer, jwksUrl: 'https://idp.test/certs', fetch: fetchKeys } as never },
    });
    await requests(registry, hillevi);
    await requests(registry, hassan);
    expect(fetched).toEqual(['https://idp.test/certs']);
    // Over plain http only for a host the operator has listed for development.
    const plain = stack({
      connector: { identity: { issuer, jwksUrl: 'http://idp.test/certs', fetch: fetchKeys } as never },
    });
    await expect(requests(plain.registry, hillevi)).rejects.toThrow(UNAVAILABLE);
    expect(plain.calls).toEqual([]);
    const listed = stack({
      connector: {
        identity: { issuer, jwksUrl: 'http://idp.test/certs', insecureHosts: ['idp.test'], fetch: fetchKeys } as never,
      },
    });
    expect(await requests(listed.registry, hillevi)).toHaveLength(3);
  });

  test('the token check on its own: the algorithm is chosen here, and a private key in the key set is not a key', async () => {
    const keys = (await idp.jwks()) as { keys: Array<Record<string, unknown>> };
    const token = await idp.token('hillevi');
    const check = (jwks: unknown, over: object = {}) =>
      verifyPersonToken(token, jwks, { issuer, audience: ID, now: at, ...over });
    expect(check(keys)?.preferred_username).toBe('hillevi');
    expect(check({ keys: [] })).toBeNull();
    expect(check({ keys: [{ ...keys.keys[0], d: 'private' }] })).toBeNull();
    expect(check({ keys: [keys.keys[0], keys.keys[0]] })).toBeNull();
    expect(check(keys, { audience: 'sm' })).toBeNull();
    expect(check(keys, { now: at + 61_000 })).toBeNull();
  });
});

describe('the rule for which cases are a person’s', () => {
  const errand = (over: Partial<SourceCase> = {}): SourceCase => ({
    id: '1',
    number: 'IT-1',
    caseType: 'Incident',
    type: 'Incident',
    status: 'InProgress',
    statusLabel: 'Pågår',
    closed: false,
    since: ago(1),
    ...over,
  });
  const handler = { handler: { id: 'u-1', groups: ['g-1'] } };
  const reporter = { customer: { id: 'c-1' } };

  test('handler, unassigned in their group, or reporter: nothing else', () => {
    expect(holds(errand({ handlerId: 'u-1' }), handler, 'assigned')).toBe(true);
    expect(holds(errand({ handlerId: 'u-2' }), handler, 'assigned')).toBe(false);
    expect(holds(errand({ groupId: 'g-1' }), handler, 'group')).toBe(true);
    // Assigned to a colleague in the same group: not the group's queue, and not this person's.
    expect(holds(errand({ groupId: 'g-1', handlerId: 'u-2' }), handler, 'group')).toBe(false);
    expect(holds(errand({ groupId: 'g-2' }), handler, 'group')).toBe(false);
    expect(holds(errand({ customerId: 'c-1' }), reporter, 'reported')).toBe(true);
    expect(holds(errand({ customerId: 'c-2' }), reporter, 'reported')).toBe(false);
    // A case with no handler, group or reporter is nobody's, also for a person with no record at all.
    for (const relation of ['assigned', 'group', 'reported'] as const)
      expect(holds(errand(), {}, relation)).toBe(false);
    expect(relationOf(errand({ handlerId: 'u-1', customerId: 'c-1' }), { ...handler, ...reporter })).toBe('assigned');
    expect(relationOf(errand({ handlerId: 'u-2', groupId: 'g-1' }), handler)).toBeUndefined();
  });

  test('only a record that matched exactly once is the person', () => {
    expect(resolved({ handler: { status: 'ambiguous' }, customer: { status: 'one', id: 'c-1' } })).toEqual(reporter);
    expect(resolved({ handler: { status: 'one', id: 'u-1', groups: ['g-1'] }, customer: { status: 'none' } })).toEqual(
      handler,
    );
    expect(resolved({ handler: { status: 'none' }, customer: { status: 'ambiguous' } })).toEqual({});
  });

  test('a memo is answered as text, whatever markup POB stored', () => {
    expect(plainText({ extension: '.txt', text: ' Rad ett <b>som den är</b> ' })).toBe('Rad ett <b>som den är</b>');
    expect(
      plainText({
        extension: '.html',
        text: '<div>Hej<br>då</div><script>alert(1)</script><p>1 &lt; 2 &amp; 3&nbsp;&#8364;</p>',
      }),
    ).toBe('Hej\ndå\n1 < 2 & 3 €');
    expect(plainText({ extension: '.html', text: '<p></p>' })).toBeUndefined();
    expect(plainText(null)).toBeUndefined();
  });
});

describe('the configuration of how POB’s cases are read', () => {
  const env = {
    SERVICEDESK_SOURCE: 'pob',
    POB_URL: 'https://pob.test/api/v23',
    POB_API_KEY: 'made-up-key',
    SERVICEDESK_IDP_ISSUER: issuer,
    SERVICEDESK_IDP_JWKS_URL: 'https://idp.test/certs',
  };
  const statusKinds: Record<string, StatusKind> = { Open: 'open', Waiting: 'waiting-reporter', Closed: 'closed' };
  const reading = {
    ...env,
    POB_CASE_TYPES: '["Incident","ServiceRequest"]',
    POB_STATUS_KINDS: JSON.stringify(statusKinds),
  };

  test('cases are read only when the installation says which case types, and what each of its statuses means', () => {
    // A POB holds other kinds of cases too, so there is nothing to default to: without the case types, no cases.
    const without = readConfig(env);
    expect(without.cases).toBeUndefined();
    expect(without.caseCheck).toBeUndefined();
    const read = readConfig(reading);
    expect(read).toMatchObject({
      source: 'pob',
      audience: ID,
      accountClaim: 'preferred_username',
      identity: { issuer, jwksUrl: 'https://idp.test/certs' },
      caseCheck: 'warn',
      pob: {
        url: 'https://pob.test/api/v23',
        authorization: 'POBApi made-up-key',
        fields: DEFAULT_FIELDS,
        timeZone: 'Europe/Stockholm',
        caseLimit: 500,
        statusLabels: {},
        typeLabels: {},
      },
    });
    // The settings `pobDesk` takes as `cases`, and nothing that would switch a fault report on.
    expect(read.cases).toEqual({
      statusKinds,
      caseTypes: ['Incident', 'ServiceRequest'],
      problemMemo: 'Problem',
    });
  });

  test('a person may comment on what they reported only where the installation turns it on', () => {
    expect(readConfig(reading).cases).not.toHaveProperty('comments');
    expect(readConfig({ ...reading, POB_COMMENTS: 'off' }).cases).not.toHaveProperty('comments');
    expect(readConfig({ ...reading, POB_COMMENTS: 'on' }).cases).toMatchObject({ comments: true });
    expect(() => readConfig({ ...reading, POB_COMMENTS: 'yes' })).toThrow('POB_COMMENTS must be on or off.');
    // It says something only about cases, so it is a mistake without them.
    expect(() => readConfig({ ...env, POB_COMMENTS: 'on' })).toThrow('POB_COMMENTS is set without POB_CASE_TYPES.');
  });

  test('reads what an operator sets: the memo, the link out, the words for a status and a type, the cap, the zone and this POB’s own field names', () => {
    const read = readConfig({
      ...reading,
      POB_PROBLEM_MEMO: 'Beskrivning',
      POB_CASE_LINK: 'https://pob.example/case/{id}',
      POB_STATUS_LABELS: '{"Open":"Pågår"}',
      POB_TYPE_LABELS: '{"Incident":"Felanmälan"}',
      POB_CASE_LIMIT: '200',
      POB_TIMEZONE: 'Europe/Helsinki',
      POB_START_CHECK: 'strict',
      POB_FIELDS: '{"caseChanged":"LastChangeDate","caseClosed":"","userAccount":"LoginName"}',
      SERVICEDESK_AUDIENCE: 'api://servicedesk',
    });
    expect(read).toMatchObject({
      audience: 'api://servicedesk',
      caseCheck: 'strict',
      cases: { problemMemo: 'Beskrivning', caseLink: 'https://pob.example/case/{id}' },
      pob: {
        statusLabels: { Open: 'Pågår' },
        typeLabels: { Incident: 'Felanmälan' },
        caseLimit: 200,
        timeZone: 'Europe/Helsinki',
        // A field this POB names otherwise is set by name; one it does not have is left empty.
        fields: { caseChanged: 'LastChangeDate', caseClosed: '', userAccount: 'LoginName', caseHandler: 'Responsible' },
      },
    });
  });

  test('a wrong setting stops the start and names its variable', () => {
    const bad = (over: Record<string, string | undefined>) => () => readConfig({ ...reading, ...over });
    expect(bad({ SERVICEDESK_IDP_ISSUER: undefined })).toThrow('SERVICEDESK_IDP_ISSUER');
    expect(bad({ SERVICEDESK_IDP_JWKS_URL: undefined })).toThrow('SERVICEDESK_IDP_JWKS_URL');
    expect(bad({ SERVICEDESK_IDP_JWKS_URL: 'http://idp.test/certs' })).toThrow('SERVICEDESK_INSECURE_HTTP_HOSTS');
    expect(
      bad({ SERVICEDESK_IDP_JWKS_URL: 'http://idp.test/certs', SERVICEDESK_INSECURE_HTTP_HOSTS: 'idp.test' }),
    ).not.toThrow();
    expect(bad({ SERVICEDESK_AUDIENCE: 'not an audience' })).toThrow('SERVICEDESK_AUDIENCE');
    // This POB's own statuses are never guessed at: with the case types, what each status means is required.
    expect(bad({ POB_STATUS_KINDS: undefined })).toThrow('POB_STATUS_KINDS is required with POB_CASE_TYPES');
    expect(bad({ POB_STATUS_KINDS: '{"Open":"sometimes"}' })).toThrow('POB_STATUS_KINDS');
    expect(bad({ POB_STATUS_KINDS: '["open"]' })).toThrow('POB_STATUS_KINDS');
    expect(bad({ POB_STATUS_KINDS: '{' })).toThrow('POB_STATUS_KINDS');
    expect(bad({ POB_CASE_TYPES: '[]' })).toThrow('POB_CASE_TYPES');
    expect(bad({ POB_CASE_TYPES: '"Incident"' })).toThrow('POB_CASE_TYPES');
    expect(bad({ POB_CASE_LINK: 'https://pob.example/case' })).toThrow('POB_CASE_LINK');
    expect(bad({ POB_PROBLEM_MEMO: 'Problem; drop' })).toThrow('POB_PROBLEM_MEMO');
    expect(bad({ POB_STATUS_LABELS: '{"Open":1}' })).toThrow('POB_STATUS_LABELS');
    expect(bad({ POB_TYPE_LABELS: '["Felanmälan"]' })).toThrow('POB_TYPE_LABELS');
    expect(bad({ POB_FIELDS: '{"owner":"X"}' })).toThrow('POB_FIELDS');
    expect(bad({ POB_FIELDS: '{"caseHandler":"Responsible; drop"}' })).toThrow('POB_FIELDS');
    // Only a field whose meaning can be done without may be left empty.
    expect(bad({ POB_FIELDS: '{"caseHandler":""}' })).toThrow('POB_FIELDS');
    expect(bad({ POB_TIMEZONE: 'Mars/Olympus' })).toThrow('POB_TIMEZONE');
    expect(bad({ POB_CASE_LIMIT: '0' })).toThrow('POB_CASE_LIMIT');
    expect(bad({ POB_START_CHECK: 'maybe' })).toThrow('POB_START_CHECK');
    // A setting that only says how cases are read, without the case types that turn the reading on, is a mistake.
    for (const [name, value] of [
      ['POB_STATUS_KINDS', '{"Open":"open"}'],
      ['POB_PROBLEM_MEMO', 'Problem'],
      ['POB_CASE_LINK', 'https://pob.example/case/{id}'],
      ['POB_STATUS_LABELS', '{"Open":"Pågår"}'],
      ['POB_TYPE_LABELS', '{"Incident":"Felanmälan"}'],
      ['POB_CASE_LIMIT', '200'],
    ] as const)
      expect(() => readConfig({ ...env, [name]: value })).toThrow(`${name} is set without POB_CASE_TYPES`);
  });

  test('the former connector’s switch for the fault report is an error, not a silent read-only connector', () => {
    expect(() => readConfig({ ...reading, POB_WRITES: 'create' })).toThrow('POB_WRITES');
    expect(() => readConfig({ ...env, POB_WRITES: 'create' })).toThrow('POB_WRITES');
    // What compose passes for an unset variable is the empty string.
    expect(readConfig({ ...reading, POB_WRITES: '' }).cases).toBeDefined();
  });

  test('a fault report is sent to POB only when the installation says what a reported fault becomes there', () => {
    // Which type, category, group and priority a fault gets are the desk's to say: nothing is defaulted to.
    expect(readConfig(reading).cases).not.toHaveProperty('fault');
    expect(readConfig(reading).pob).not.toHaveProperty('fault');
    const on = readConfig({
      ...reading,
      POB_FAULT_TYPE: 'Incident',
      POB_FAULT_CATEGORY: 'Dator & skärm',
      POB_FAULT_GROUP: 'IT Support',
      POB_FAULT_FIELDS: '{"PriorityInfo.Priority":"IT4"}',
      POB_FAULT_REFERENCE_FIELD: 'ExternalReference',
      POB_TYPE_LABELS: '{"Incident":"Felanmälan"}',
    });
    // What the rule files a fault as, with the installation's own word for the type for the person to read.
    expect(on.cases!.fault).toEqual({
      caseType: 'Incident',
      typeLabel: 'Felanmälan',
      category: 'Dator & skärm',
      groupId: 'IT Support',
    });
    // The adapter's part: the further case fields, and the field a repeated create finds the case by.
    expect(on.pob!.fault).toEqual({
      fields: { 'PriorityInfo.Priority': 'IT4' },
      referenceField: 'ExternalReference',
    });
    // The type alone switches it on.
    const bare = readConfig({ ...reading, POB_FAULT_TYPE: 'Incident' });
    expect(bare.cases!.fault).toEqual({ caseType: 'Incident' });
    expect(bare.pob!.fault).toEqual({ fields: {} });

    // Its place is searched among POB's places where the installation says so.
    expect(bare).not.toHaveProperty('places');
    expect(readConfig({ ...reading, POB_FAULT_TYPE: 'Incident', POB_PLACES: 'on' }).places).toBe(true);
    expect(() => readConfig({ ...reading, POB_FAULT_TYPE: 'Incident', POB_PLACES: 'yes' })).toThrow(
      'POB_PLACES must be on or off.',
    );

    const bad = (over: Record<string, string>) => () => readConfig({ ...reading, ...over });
    // A fault of a type Clew does not read would be a request the person never finds again.
    expect(bad({ POB_FAULT_TYPE: 'Problem' })).toThrow('POB_FAULT_TYPE must be one of POB_CASE_TYPES');
    expect(() => readConfig({ ...env, POB_FAULT_TYPE: 'Incident' })).toThrow(
      'POB_FAULT_TYPE is set without POB_CASE_TYPES',
    );
    for (const [name, value] of [
      ['POB_FAULT_CATEGORY', 'Dator'],
      ['POB_FAULT_GROUP', 'IT Support'],
      ['POB_FAULT_FIELDS', '{"PriorityInfo.Priority":"IT4"}'],
      ['POB_FAULT_REFERENCE_FIELD', 'ExternalReference'],
      ['POB_FAULT_PLACE_FIELD', 'Contact.Location'],
      ['POB_FAULT_COMPUTER_FIELD', 'CIInfo.Ci'],
      ['POB_PLACES', 'on'],
    ] as const)
      expect(bad({ [name]: value })).toThrow(`${name} is set without POB_FAULT_TYPE`);
    const faulty = (over: Record<string, string>) => bad({ POB_FAULT_TYPE: 'Incident', ...over });
    expect(faulty({ POB_FAULT_FIELDS: '{"PriorityInfo.Priority":4}' })).toThrow('POB_FAULT_FIELDS');
    expect(faulty({ POB_FAULT_FIELDS: '{"Priority; drop":"IT4"}' })).toThrow('POB_FAULT_FIELDS');
    expect(faulty({ POB_FAULT_FIELDS: '["IT4"]' })).toThrow('POB_FAULT_FIELDS');
    expect(faulty({ POB_FAULT_REFERENCE_FIELD: 'External Reference' })).toThrow('POB_FAULT_REFERENCE_FIELD');
    expect(faulty({ POB_FAULT_CATEGORY: 'Dator\u0000' })).toThrow('POB_FAULT_CATEGORY');
    // The case's own fields for the place and the computer: named, or not written. A place is known by its id from the
    // list of places alone, and no field stands for two things.
    expect(faulty({ POB_FAULT_PLACE_FIELD: 'Contact Location', POB_PLACES: 'on' })).toThrow('POB_FAULT_PLACE_FIELD');
    expect(faulty({ POB_FAULT_COMPUTER_FIELD: 'CIInfo Ci' })).toThrow('POB_FAULT_COMPUTER_FIELD');
    expect(faulty({ POB_FAULT_PLACE_FIELD: 'Contact.Location' })).toThrow('needs POB_PLACES=on');
    expect(
      faulty({ POB_FAULT_PLACE_FIELD: 'Contact.Location', POB_FAULT_COMPUTER_FIELD: 'CIInfo.Ci', POB_PLACES: 'on' })()
        .pob!.fault,
    ).toEqual({ fields: {}, placeField: 'Contact.Location', computerField: 'CIInfo.Ci' });
    const doubled: Array<Record<string, string>> = [
      { POB_FAULT_COMPUTER_FIELD: 'Contact.Customer' },
      { POB_FAULT_COMPUTER_FIELD: 'CIInfo.Ci', POB_FAULT_REFERENCE_FIELD: 'CIInfo.Ci' },
    ];
    for (const over of doubled)
      expect(() => createPobServices({ ...faulty(over)().pob })).toThrow('one field used for two things');
    expect(() =>
      createPobServices({
        ...faulty({ POB_FAULT_COMPUTER_FIELD: 'CIInfo.Ci', POB_FAULT_FIELDS: '{"CIInfo.Ci":"1"}' })().pob,
      }),
    ).toThrow('POB_FAULT_FIELDS: "CIInfo.Ci"');
    // The type, the reporter and the title are written from what the person sent, never from a setting.
    expect(() => createPobServices({ ...faulty({ POB_FAULT_FIELDS: '{"CaseType":"Problem"}' })().pob })).toThrow(
      'POB_FAULT_FIELDS: "CaseType"',
    );
    expect(() => createPobServices({ ...faulty({ POB_FAULT_FIELDS: '{"Contact.Customer":"c-1"}' })().pob })).toThrow(
      'POB_FAULT_FIELDS: "Contact.Customer"',
    );
  });

  test('the made-up desk never starts beside a POB address or credential (CS-L7)', () => {
    // The fixture is the default source (D151 item 1), so an address and a credential without the source named
    // would start the made-up desk where an operator meant POB.
    expect(() => readConfig({ POB_URL: 'https://pob.test/api/v23', POB_API_KEY: 'made-up-key' })).toThrow('POB_URL');
    expect(() => readConfig({ SERVICEDESK_SOURCE: 'fixture', POB_URL: 'https://pob.test/api/v23' })).toThrow('POB_URL');
    expect(() => readConfig({ SERVICEDESK_SOURCE: 'fixture', POB_API_KEY_FILE: '/run/secrets/pob' })).toThrow(
      'POB_API_KEY_FILE',
    );
    // What compose passes for an unset variable is the empty string.
    expect(readConfig({ POB_URL: '', POB_API_KEY: '', POB_AUTHORIZATION: '' })).toMatchObject({ source: 'fixture' });
  });
});

/**
 * POB's API as the case port (pob.mjs `cases`), against answers in the shape it assumes (connectors/servicedesk
 * README.md, "POB as the source"). These tests cannot say that POB answers this way. They say what the adapter does
 * when it does, and that when it does not, the adapter fails as an outage and never as a wrong or a short list.
 */
describe('POB’s API as the case port', () => {
  const AUTHORIZATION = 'POBApi made-up-key';
  const pobRef = (type: string, id: string, name?: string) => ({
    Type: type,
    $id: id,
    Data: { Id: id, ...(name ? { Description: name } : {}) },
  });
  const pobCase = (id: number, data: Record<string, unknown> = {}) => ({
    Type: 'Case',
    Links: [],
    Data: {
      Id: id,
      Description: 'Datorn startar inte',
      CaseStatus: 'InProgress',
      // As POB answers a reference (seen 2026-12-03): the id is the name, the description a text about it.
      CaseType: pobRef('CaseType', 'Incident', 'Incidenter, fel'),
      CaseCategory: pobRef('CaseCategory', 'Dator', 'Fyll gärna i frågan i ärenderubriken'),
      ResponsibleGroup: pobRef('UserGroup', 'g-1', 'Default group for the service desk'),
      'Times.OpenedDate': '2026-11-07 08:30:00',
      ...data,
    },
  });
  const user = (id: string, account: string, groups: unknown[] = []) => ({
    Type: 'User',
    Data: { Id: id, DomainUserName: account, UserGroupList: groups },
  });
  const customer = (id: string, account: string) => ({ Type: 'Customer', Data: { Id: id, DomainUserId: account } });

  type Call = { key: string; method: string; headers: Record<string, string>; fields: string[]; body?: unknown };
  /**
   * A POB that answers each question by its path and its query as it was asked (the filter, the limit; the list of
   * fields aside, kept on the call): a list, a record, or a status when the answer is a number. Anything else is 404.
   */
  function pobApi(answers: Record<string, unknown>, options: PobOptions = {}) {
    const calls: Call[] = [];
    const fetchPob = async (address: string, init?: RequestInit) => {
      const url = new URL(address);
      const query = [...url.searchParams]
        .filter(([name]) => name !== 'fields')
        .map(([name, value]) => `${name}=${value}`);
      const key = url.pathname.replace('/api/v23', '') + (query.length ? '?' + query.join('&') : '');
      calls.push({
        key,
        method: init?.method ?? 'GET',
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
        fields: (url.searchParams.get('fields') ?? '').split(',').filter(Boolean),
        ...(typeof init?.body === 'string' ? { body: JSON.parse(init.body) } : {}),
      });
      const answer = answers[key];
      if (answer === undefined) return new Response('', { status: 404 });
      if (typeof answer === 'number') return new Response('POB says: SQL error near Customer', { status: answer });
      return Response.json(answer);
    };
    const api = createPobServices({
      url: 'https://pob.test/api/v23',
      authorization: AUTHORIZATION,
      fetch: fetchPob,
      now,
      log: () => {},
      ...options,
    });
    return { api, source: api.cases, calls };
  }
  /** The two questions that find a person: the handler they are and the customer record they report as. */
  const who = (account: string, users: unknown[] = [], customers: unknown[] = []) => ({
    [`/user?filter=DomainUserName=%${account}&limit=5`]: users,
    [`/customer?filter=DomainUserId=%${account}&limit=5`]: customers,
  });

  test('finds a person by their account, exactly once, and compares the record again itself', async () => {
    const { source, calls } = pobApi({
      // POB keeps the account with a domain before it; a handler's groups are references, or bare ids.
      ...who(
        'mikael',
        [user('u-1', 'KOMMUN\\Mikael', [pobRef('UserGroup', 'g-1'), 'g-2'])],
        [customer('c-9', 'KOMMUN\\mikael')],
      ),
      ...who('ingrid'),
      // Two customer records for one account.
      ...who('karin', [], [customer('c-1', 'KOMMUN\\karin'), customer('c-2', 'SKOLA\\KARIN')]),
      // Two handlers for one account.
      ...who('lena', [user('u-4', 'lena'), user('u-5', 'KOMMUN\\lena')], [customer('c-4', 'lena')]),
      // Asked for by how the account ends, POB answers every account that ends so, or ignores the filter: the
      // records that are not this account are not this person.
      ...who('anna', [user('u-7', 'KOMMUN\\xanna'), user('u-8', 'hanna')], [customer('c-7', 'KOMMUN\\joanna')]),
    });
    expect(await source.person('mikael')).toEqual({
      handler: { status: 'one', id: 'u-1', groups: ['g-1', 'g-2'] },
      customer: { status: 'one', id: 'c-9' },
    });
    expect(await source.person('ingrid')).toEqual({ handler: { status: 'none' }, customer: { status: 'none' } });
    expect(await source.person('karin')).toEqual({ handler: { status: 'none' }, customer: { status: 'ambiguous' } });
    expect(await source.person('lena')).toEqual({
      handler: { status: 'ambiguous' },
      customer: { status: 'one', id: 'c-4' },
    });
    expect(await source.person('anna')).toEqual({ handler: { status: 'none' }, customer: { status: 'none' } });
    // Every call is a GET with the credential, and asks for the id and the account alone, with a handler's groups.
    for (const call of calls)
      expect([call.method, call.headers.authorization, call.headers.accept]).toEqual([
        'GET',
        AUTHORIZATION,
        'application/json',
      ]);
    expect(calls.slice(0, 2).map(c => [c.key, c.fields])).toEqual([
      ['/user?filter=DomainUserName=%mikael&limit=5', ['Id', 'DomainUserName', 'UserGroupList']],
      ['/customer?filter=DomainUserId=%mikael&limit=5', ['Id', 'DomainUserId']],
    ]);
  });

  test('with the account’s domain configured, a record under another domain is not the person', async () => {
    const answers = who(
      'karin',
      [user('u-2', 'SKOLA\\karin', ['g-1'])],
      [customer('c-1', 'KOMMUN\\karin'), customer('c-2', 'SKOLA\\karin')],
    );
    expect(await pobApi(answers, { accountDomain: 'KOMMUN' }).source.person('karin')).toEqual({
      handler: { status: 'none' },
      customer: { status: 'one', id: 'c-1' },
    });
    expect(await pobApi(answers, { accountDomain: 'SKOLA' }).source.person('karin')).toEqual({
      handler: { status: 'one', id: 'u-2', groups: ['g-1'] },
      customer: { status: 'one', id: 'c-2' },
    });
  });

  test('a record that cannot be compared is an outage, and an account that cannot stand in a filter is never sent', async () => {
    for (const answers of [
      who('hassan', [{ Type: 'User', Data: { Id: 'u-3' } }], []),
      who('hassan', [], [{ Type: 'Customer', Data: { Id: 'c-3' } }]),
      // A record with an id that could not be asked by again.
      who('hassan', [user('u 3', 'hassan')], []),
    ])
      await expect(pobApi(answers).source.person('hassan')).rejects.toBeInstanceOf(SourceUnavailable);
    const { source, calls } = pobApi({});
    for (const account of ['hassan;Id>0', 'hassan,Id=1', 'hassan&limit=10000', 'hassan%', ''])
      expect(await source.person(account)).toEqual({ handler: { status: 'none' }, customer: { status: 'none' } });
    expect(calls).toEqual([]);
  });

  test('asks one condition per question and reads a case from POB’s envelope', async () => {
    const { source, calls } = pobApi(
      {
        '/case?filter=Contact.Customer.Id=c-9&limit=501': [
          pobCase(48211, {
            'Contact.Customer': pobRef('Customer', 'c-9'),
            Responsible: pobRef('User', 'u-1'),
            Modified: '2026-11-08T10:00:00',
          }),
        ],
        '/case?filter=Responsible.Id=u-1&limit=501': [
          pobCase(48102, { Responsible: pobRef('User', 'u-1'), Modified: '2026-11-08T10:00:00' }),
        ],
        '/case?filter=ResponsibleGroup.Id=g-1&limit=501': [pobCase(48230, { Modified: '2026-11-08T10:00:00' })],
        '/case?filter=ResponsibleGroup.Id=g-2&limit=501': [],
      },
      { fields: fieldMap({ caseChanged: 'Modified' }) },
    );
    const me = { handler: { id: 'u-1', groups: ['g-1', 'g-2'] }, customer: { id: 'c-9' } };
    const reported = await source.list(me, 'reported', ['Incident']);
    expect(reported).toEqual({
      complete: true,
      cases: [
        {
          id: '48211',
          number: '48211',
          caseType: 'Incident',
          // A type, a category and a group are named by the reference's id, never by its description.
          type: 'Incident',
          category: 'Dator',
          status: 'InProgress',
          statusLabel: 'InProgress',
          closed: false,
          handlerId: 'u-1',
          groupId: 'g-1',
          group: 'g-1',
          customerId: 'c-9',
          title: 'Datorn startar inte',
          // Written without a zone; read in the installation's, Swedish winter time here.
          since: '2026-11-08T09:00:00.000Z',
          created: '2026-11-07T07:30:00.000Z',
        },
      ],
    });
    // POB's description of a type or a category is often a help text for the one who files a case.
    expect(JSON.stringify(reported)).not.toContain('Fyll gärna');
    expect(JSON.stringify(reported)).not.toContain('Incidenter, fel');
    expect(JSON.stringify(reported)).not.toContain('Default group');
    expect((await source.list(me, 'assigned', ['Incident'])).cases.map(c => (c as SourceCase).id)).toEqual(['48102']);
    expect((await source.list(me, 'group', ['Incident'])).cases.map(c => (c as SourceCase).id)).toEqual(['48230']);
    expect(calls.map(c => c.key)).toEqual([
      '/case?filter=Contact.Customer.Id=c-9&limit=501',
      '/case?filter=Responsible.Id=u-1&limit=501',
      '/case?filter=ResponsibleGroup.Id=g-1&limit=501',
      '/case?filter=ResponsibleGroup.Id=g-2&limit=501',
    ]);
    // Only the fields the rule and a row need are asked for: never a memo, a note or a name.
    expect(calls[0]!.fields).toEqual([
      'Id',
      'Description',
      'CaseStatus',
      'CaseType',
      'CaseCategory',
      'Responsible',
      'ResponsibleGroup',
      'Contact.Customer',
      'Times.OpenedDate',
      'Times.ClosedDate',
      'Modified',
    ]);
    expect(calls.every(c => c.method === 'GET')).toBe(true);
    // A person with no record in a role is not asked about: there is no question to put.
    calls.length = 0;
    expect(await source.list({}, 'reported', ['Incident'])).toEqual({ cases: [], complete: true });
    expect(await source.list({ customer: { id: 'c-9' } }, 'assigned', ['Incident'])).toEqual({
      cases: [],
      complete: true,
    });
    expect(calls).toEqual([]);
  });

  test('a case says when it was opened where POB has no field for when it changed, and is closed when POB says the day', async () => {
    const { source } = pobApi({
      '/case?filter=Contact.Customer.Id=c-9&limit=501': [
        pobCase(1, { 'Contact.Customer': pobRef('Customer', 'c-9') }),
        pobCase(2, { 'Contact.Customer': pobRef('Customer', 'c-9'), 'Times.ClosedDate': '2026-11-08 16:00:00' }),
      ],
    });
    const { cases } = await source.list({ customer: { id: 'c-9' } }, 'reported', []);
    expect((cases as SourceCase[]).map(c => [c.id, c.closed, c.since, c.created])).toEqual([
      ['1', false, '2026-11-07T07:30:00.000Z', '2026-11-07T07:30:00.000Z'],
      ['2', true, '2026-11-08T15:00:00.000Z', '2026-11-07T07:30:00.000Z'],
    ]);
  });

  test('an answer that was cut says so, and one that cannot be read is an outage, never a shorter list', async () => {
    const me = { customer: { id: 'c-9' } };
    const three = [1, 2, 3].map(n => pobCase(n, { 'Contact.Customer': pobRef('Customer', 'c-9') }));
    const cut = pobApi({ '/case?filter=Contact.Customer.Id=c-9&limit=3': three }, { caseLimit: 2 });
    expect((await cut.source.list(me, 'reported', [])).complete).toBe(false);
    // Exactly as many as the cap is the whole list.
    const whole = pobApi({ '/case?filter=Contact.Customer.Id=c-9&limit=4': three }, { caseLimit: 3 });
    expect(await whole.source.list(me, 'reported', [])).toMatchObject({ complete: true, cases: { length: 3 } });

    const key = '/case?filter=Contact.Customer.Id=c-9&limit=501';
    for (const answer of [
      { rows: three }, // not a list
      [pobCase(1, { 'Times.OpenedDate': undefined })], // a case without the time it was opened
      [pobCase(1, { 'Times.OpenedDate': 'i går' })], // with a time that is none
      [pobCase(1, { CaseStatus: undefined })], // without a status
      [pobCase(1, { CaseType: undefined })], // without a type
      [{ Type: 'Case' }], // without anything
      500,
    ])
      await expect(pobApi({ [key]: answer }).source.list(me, 'reported', [])).rejects.toBeInstanceOf(SourceUnavailable);
    // Without the time it changed, where a field for it is configured.
    await expect(
      pobApi({ [key]: [pobCase(1)] }, { fields: fieldMap({ caseChanged: 'Modified' }) }).source.list(
        me,
        'reported',
        [],
      ),
    ).rejects.toBeInstanceOf(SourceUnavailable);
    // A case POB holds without a type (the reference is there, its id empty) is of none of the types Clew may read:
    // it is left out, and the person's other cases are still answered.
    const untyped = { Type: 'CaseType', Data: { Id: '', Description: 'Välj en typ' } };
    const mixed = pobApi({
      [key]: [three[0], pobCase(7, { 'Contact.Customer': pobRef('Customer', 'c-9'), CaseType: untyped })],
      '/case/7': pobCase(7, { CaseType: untyped }),
    });
    const answered = await mixed.source.list(me, 'reported', []);
    expect(answered.complete).toBe(true);
    expect(answered.cases.map(c => (c as { id: string }).id)).toEqual(['1']);
    expect(await mixed.source.one('7')).toBeNull();
    // POB's own error text goes no further than the adapter.
    const failure = await pobApi({ [key]: 500 })
      .source.list(me, 'reported', [])
      .catch((e: Error) => e.message);
    expect(failure).not.toContain('SQL');
  });

  test('one case by its id, its memo of one type, and a case that does not exist', async () => {
    const { source, calls } = pobApi(
      {
        '/case/48211': pobCase(48211, { CaseStatus: pobRef('CaseStatus', 'Solved', 'Löst') }),
        '/case/48212': pobCase(48212, { CaseType: pobRef('CaseType', 'Service Request', 'Beställningar, frågor') }),
        '/case/48211/memo?type=Problem&scope=all': {
          Type: 'Case',
          Memo: { Problem: { Memo: '<p>Skärmen är svart.</p>', Extension: '.html', Style: 2 } },
        },
      },
      { statusLabels: { InProgress: 'Pågår' }, typeLabels: { Incident: 'Felanmälan' } },
    );
    expect(await source.one('48211')).toMatchObject({ id: '48211', status: 'Solved', statusLabel: 'Löst' });
    // A type reads as the installation's own word for it, and is still POB's type for the rule.
    expect(await source.one('48211')).toMatchObject({ caseType: 'Incident', type: 'Felanmälan' });
    // What a person reads for a bare status value is the installation's to say.
    expect(await source.one('48212')).toMatchObject({ status: 'InProgress', statusLabel: 'Pågår' });
    // A type the installation has no word for reads as POB names it.
    expect(await source.one('48212')).toMatchObject({ caseType: 'Service Request', type: 'Service Request' });
    expect(await source.one('99999')).toBeNull();
    expect(await source.memo('48211', 'Problem')).toEqual({ text: '<p>Skärmen är svart.</p>', extension: '.html' });
    expect(await source.memo('48211', 'CaseInternalNotesCustom')).toBeNull();
    expect(calls.every(c => c.method === 'GET')).toBe(true);
    // An id or a memo type that could change the question is never sent.
    calls.length = 0;
    expect(await source.one('48211/memo')).toBeNull();
    expect(await source.one('../user')).toBeNull();
    expect(await source.memo('48211', 'Problem&scope=x')).toBeNull();
    expect(calls).toEqual([]);
  });

  test('a reported fault is written as a case once, with what the installation says a fault is, and read back as any case', async () => {
    const options = { fault: { fields: { 'PriorityInfo.Priority': 'IT4' }, referenceField: 'ExternalReference' } };
    const fault = {
      customerId: 'c-9',
      title: 'Skärmen är svart',
      description: 'Skärmen är svart.\n\nPlats: Sal 12',
      caseType: 'Incident',
      category: 'Dator',
      groupId: 'IT Support',
      memoType: 'Problem',
    };
    const filed = pobCase(48300, { 'Contact.Customer': pobRef('Customer', 'c-9') });
    const asked = '/case?filter=ExternalReference=op-1&limit=2';
    // POB answers a create with a list of the one record it made, and the triggers that ran.
    const made = [{ Type: 'Case', Data: { Id: 48300 }, TriggerResults: [{ Name: 'Mail' }] }];
    const { source, calls } = pobApi({ [asked]: [], '/case': made, '/case/48300': filed }, options);
    expect(await source.create!(fault, 'op-1')).toMatchObject({ id: '48300', caseType: 'Incident', customerId: 'c-9' });
    // The reference is looked for before anything is created, and the case is read as any case is.
    expect(calls.map(c => [c.method, c.key])).toEqual([
      ['GET', asked],
      ['PUT', '/case'],
      ['GET', '/case/48300'],
    ]);
    expect(calls[1]!.body).toEqual({
      Type: 'Case',
      Data: {
        'PriorityInfo.Priority': 'IT4',
        CaseType: 'Incident',
        CaseCategory: 'Dator',
        ResponsibleGroup: 'IT Support',
        'Contact.Customer': 'c-9',
        Description: 'Skärmen är svart',
        ExternalReference: 'op-1',
      },
      // The person's own text is the memo it is read from again.
      Memo: { Problem: { Memo: 'Skärmen är svart.\n\nPlats: Sal 12', Extension: '.txt' } },
    });

    // Sent again under the same reference, the case is found and nothing is created.
    const again = pobApi(
      { [asked]: [{ Type: 'Case', Data: { Id: 48300, ExternalReference: 'op-1' } }], '/case/48300': filed },
      options,
    );
    expect(await again.source.create!(fault, 'op-1')).toMatchObject({ id: '48300' });
    expect(again.calls.some(c => c.method === 'PUT')).toBe(false);
    // Two cases under one reference are an outage, and a third is not made.
    const twice = pobApi(
      { [asked]: [48300, 48301].map(Id => ({ Type: 'Case', Data: { Id, ExternalReference: 'op-1' } })) },
      options,
    );
    await expect(twice.source.create!(fault, 'op-1')).rejects.toBeInstanceOf(SourceUnavailable);
    expect(twice.calls.some(c => c.method === 'PUT')).toBe(false);

    // Without a field for the reference nothing is looked for and nothing of it is written: every call is a case.
    const plain = pobApi({ '/case': made, '/case/48300': filed }, { fault: { fields: {} } });
    await plain.source.create!({ ...fault, category: undefined, groupId: undefined }, 'op-2');
    expect(plain.calls.map(c => c.method)).toEqual(['PUT', 'GET']);
    expect((plain.calls[0]!.body as { Data: object }).Data).toEqual({
      CaseType: 'Incident',
      'Contact.Customer': 'c-9',
      Description: 'Skärmen är svart',
    });

    // The case's references to a place and to an item are written by id, each only where the installation names its
    // field and the report has one.
    const links = { ...fault, placeId: 'Havsskolan', computerId: '412345' };
    expect(plain.source.faultLinks).toEqual({ place: false, computer: false });
    const answers = { '/case': made, '/case/48300': filed };
    const linked = pobApi(answers, {
      fault: { fields: {}, placeField: 'Contact.Location', computerField: 'CIInfo.Ci' },
    });
    expect(linked.source.faultLinks).toEqual({ place: true, computer: true });
    await linked.source.create!(links);
    expect((linked.calls[0]!.body as { Data: object }).Data).toMatchObject({
      'Contact.Location': 'Havsskolan',
      'CIInfo.Ci': '412345',
    });
    linked.calls.length = 0;
    await linked.source.create!(fault);
    expect(Object.keys((linked.calls[0]!.body as { Data: object }).Data)).not.toContain('CIInfo.Ci');
    const unnamed = pobApi(answers, { fault: { fields: {} } });
    await unnamed.source.create!(links);
    expect(JSON.stringify(unnamed.calls[0]!.body)).not.toContain('412345');

    // A POB that refuses the case, or does not say which case it made, is an outage with nothing of its text.
    for (const answers of [{ '/case': 400 }, { '/case': [{ Type: 'Case', Data: {} }] }, { '/case': made }])
      await expect(pobApi(answers, { fault: { fields: {} } }).source.create!(fault)).rejects.toBeInstanceOf(
        SourceUnavailable,
      );
    // Without the installation's word on what a fault becomes, the port cannot create at all.
    expect(pobApi({}).source.create).toBeUndefined();
  });

  test('a credential POB refuses is not tried again at once', async () => {
    let clock = at;
    const { source, calls } = pobApi({ '/case/1': 401, '/case/2': pobCase(2) }, { now: () => clock });
    await expect(source.one('1')).rejects.toBeInstanceOf(SourceUnavailable);
    // Within the wait nothing is sent, also for a case POB would have answered.
    await expect(source.one('2')).rejects.toBeInstanceOf(SourceUnavailable);
    expect(calls.map(c => c.key)).toEqual(['/case/1']);
    clock += 31_000;
    expect(await source.one('2')).toMatchObject({ id: '2' });
  });

  test('asks POB which fields a case has, and names the configured ones it does not find', async () => {
    const described = (names: string[]) => ({
      Type: 'Entity',
      Data: { fields: names.map(field => ({ Type: 'Field', Data: { field } })) },
    });
    const names = [
      'Id',
      'Description',
      'CaseStatus',
      'CaseType',
      'CaseCategory',
      'Responsible',
      'ResponsibleGroup',
      'Contact.Customer',
      'Times.OpenedDate',
      'Times.ClosedDate',
    ];
    expect(await pobApi({ '/entity/Case': described(names) }).source.missingFields()).toEqual([]);
    const fewer = { '/entity/Case': described(names.filter(name => !name.startsWith('Times.'))) };
    expect(await pobApi(fewer).source.missingFields()).toEqual(['Times.OpenedDate', 'Times.ClosedDate']);
    // A field the installation names is looked for; one it says this POB does not have is not.
    const renamed = pobApi(fewer, {
      fields: fieldMap({ caseOpened: 'Created', caseClosed: '', caseChanged: 'LastChangeDate' }),
    });
    expect(await renamed.source.missingFields()).toEqual(['Created', 'LastChangeDate']);
    // A POB that does not describe a case leaves the names unchecked, which is said as an outage and not as "all there".
    // The fields a reported fault is written with are checked with the ones that are read.
    const filing = { fault: { fields: { 'PriorityInfo.Priority': 'IT4' }, referenceField: 'ExternalReference' } };
    expect(await pobApi({ '/entity/Case': described(names) }, filing).source.missingFields()).toEqual([
      'PriorityInfo.Priority',
      'ExternalReference',
    ]);
    await expect(pobApi({}).source.missingFields()).rejects.toBeInstanceOf(SourceUnavailable);
    await expect(pobApi({ '/entity/Case': { Fields: [] } }).source.missingFields()).rejects.toBeInstanceOf(
      SourceUnavailable,
    );
  });

  test('the field names are a table an installation may change, and nothing more', () => {
    expect(fieldMap()).toEqual(DEFAULT_FIELDS);
    expect(fieldMap({ caseHandler: 'ResponsibleUserId', caseClosed: 'CloseDate' })).toMatchObject({
      caseHandler: 'ResponsibleUserId',
      caseClosed: 'CloseDate',
      caseCustomer: 'Contact.Customer',
    });
    expect(fieldMap({ userGroups: '' }).userGroups).toBe('');
    expect(fieldMap({ caseClosed: '' }).caseClosed).toBe('');
    expect(() => fieldMap({ owner: 'Responsible' })).toThrow('owner');
    expect(() => fieldMap({ caseHandler: '' })).toThrow('caseHandler');
    expect(() => fieldMap({ caseHandler: 'Responsible eq 1' })).toThrow('caseHandler');
  });

  test('a time without a zone is read in the installation’s zone, summer and winter', () => {
    expect(instantIn('2026-11-08T10:00:00', 'Europe/Stockholm')).toBe('2026-11-08T09:00:00.000Z');
    expect(instantIn('2026-07-01 10:00', 'Europe/Stockholm')).toBe('2026-07-01T08:00:00.000Z');
    expect(instantIn('2026-11-08T10:00:00Z', 'Europe/Stockholm')).toBe('2026-11-08T10:00:00.000Z');
    expect(instantIn('2026-11-08T10:00:00+02:00', 'Europe/Stockholm')).toBe('2026-11-08T08:00:00.000Z');
    expect(instantIn('i går', 'Europe/Stockholm')).toBeUndefined();
    expect(instantIn(undefined, 'Europe/Stockholm')).toBeUndefined();
  });

  describe('behind the connector', () => {
    const everything = [
      pobCase(1, { 'Contact.Customer': pobRef('Customer', 'c-hillevi'), Responsible: pobRef('User', 'u-1') }),
      pobCase(2, { 'Contact.Customer': pobRef('Customer', 'c-hassan') }),
      pobCase(3, { 'Contact.Customer': pobRef('Customer', 'c-hillevi'), CaseStatus: 'Closed' }),
      pobCase(4, {
        'Contact.Customer': pobRef('Customer', 'c-hillevi'),
        CaseType: pobRef('CaseType', 'HRCase', 'HR-ärende'),
      }),
    ];
    const settings = { statusKinds: { InProgress: 'open', Closed: 'closed' }, caseTypes: ['Incident'] } as const;
    /** A POB that ignores every filter: both people's records, and every case, whatever is asked for. */
    const loose = (options: PobOptions = {}) =>
      pobApi(
        {
          ...who('hillevi', [], [customer('c-hillevi', 'KOMMUN\\hillevi'), customer('c-hassan', 'KOMMUN\\hassan')]),
          '/case?filter=Contact.Customer.Id=c-hillevi&limit=501': everything,
          '/case?filter=Contact.Customer.Id=c-hillevi&limit=4': everything,
          '/case/1': everything[0],
          '/case/2': everything[1],
          '/case/4': everything[3],
          '/case/1/memo?type=Problem&scope=all': {
            Type: 'Case',
            Memo: { Problem: { Memo: 'Skärmen är svart.', Extension: '.txt' } },
          },
        },
        options,
      );

    test('a POB that ignores every filter still gives each person only their own', async () => {
      const pob = loose();
      // The case port is the API's own: nothing stands between the connector's desk and POB's answers here.
      const { registry } = stack({ api: pob.api, cases: { ...settings, caseTypes: [...settings.caseTypes] } });
      const rows = await requests(registry, hillevi);
      expect(rows.map(r => [r.label, r.state, r.status, r.since])).toEqual([
        ['1 · Dator, Incident', 'active', 'InProgress', '2026-11-07T07:30:00.000Z'],
        // Closed, and reported two days ago: listed as closed.
        ['3 · Dator, Incident', 'closed', 'Closed', '2026-11-07T07:30:00.000Z'],
      ]);
      expect(checkContract(RequestsOutputSchema, { rows })).toBe(true);
      expect(await openRequest(registry, hillevi, '1')).toMatchObject({
        ref: rref('1'),
        title: 'Datorn startar inte',
        description: 'Skärmen är svart.',
      });
      // Hassan's case, and her own of a type Clew may not read, are not found; no memo of either is asked for.
      await expect(openRequest(registry, hillevi, '2')).rejects.toThrow(NO_REQUEST);
      await expect(openRequest(registry, hillevi, '4')).rejects.toThrow(NO_REQUEST);
      expect(pob.calls.filter(c => c.key.includes('/memo')).map(c => c.key)).toEqual([
        '/case/1/memo?type=Problem&scope=all',
      ]);
      // She is no handler in this POB, so no case is hers to handle, and none is asked for.
      expect(await errands(registry, hillevi)).toEqual([]);
      await expect(open(registry, hillevi, '1')).rejects.toThrow(NO_ERRAND);
      expect(pob.calls.some(c => c.key.includes('Responsible'))).toBe(false);
    });

    test('a list POB cut is an outage for the person, never the part that came', async () => {
      const { registry } = stack({
        api: loose({ caseLimit: 3 }).api,
        cases: { ...settings, caseTypes: [...settings.caseTypes] },
      });
      await expect(requests(registry, hillevi)).rejects.toThrow(UNAVAILABLE);
    });

    test('no call reaches POB without the person’s own token', async () => {
      const pob = loose();
      const { registry } = stack({ api: pob.api, cases: { ...settings, caseTypes: [...settings.caseTypes] } });
      const run = (context: object) => registry.run(hillevi, 'servicedesk.requests', {}, context);
      await expect(run({ delegate: async () => undefined })).rejects.toThrow('kan inte styrkas');
      await expect(run(as('hillevi', { aud: 'another' }))).rejects.toThrow(REFUSED);
      await expect(run(as('hassan'))).rejects.toThrow('hör till en annan person');
      expect(pob.calls).toEqual([]);
    });
  });
});

/**
 * Reporting a fault over a case desk (cases.mjs): the assistant prepares, the person sends. The propose writes
 * nothing and answers a work item with one button; the execute behind that button creates the case, with the reporter
 * taken from the token and from nowhere else. It is on only where the installation's case settings say what a fault
 * becomes (`fault`) and the case port can create: the made-up POB here, and POB's API where the installation has said
 * how a fault is written as a case (`POB_FAULT_TYPE`).
 */
describe('reporting a fault', () => {
  const fault = {
    problem: 'Skärmen är svart sedan i morse. Laddaren lyser.',
    place: 'Sal 12',
    computer: 'SK-48213',
  };
  const on = (cases: CaseSettings = {}) => stack({ cases: { fault: fixtureCreate, ...cases } });
  let op = 0;
  const send = (registry: Registry, who: Actor, input: Record<string, unknown>, context: object = {}) =>
    registry.run<{ headline: string; rows: Row[] }>(who, 'servicedesk.createCase', input, {
      operationId: 'op-' + ++op,
      ...as(who.userName!),
      ...context,
    });
  const WRITES = ['servicedesk.reportFault', 'servicedesk.createCase', 'servicedesk.createEffect'];

  test('is declared only when the installation has switched it on: a propose the model may call, an execute it may not', async () => {
    const names = (manifest: unknown) => parseManifest(manifest, ID).capabilities.map(c => c.name);
    for (const name of WRITES) expect(names(stack().servicedesk.manifest)).not.toContain(name);
    const parsed = parseManifest(on().servicedesk.manifest, ID);
    expect(parsed.capabilities.filter(c => WRITES.includes(c.name)).map(c => [c.name, c.kind, c.model])).toEqual([
      ['servicedesk.reportFault', 'propose', true],
      ['servicedesk.createCase', 'execute', false],
      ['servicedesk.createEffect', 'read', false],
    ]);
    const create = parsed.capabilities.find(c => c.name === 'servicedesk.createCase')!;
    expect(create.execution).toEqual({ strategy: 'manual' });
    expect(create.effect).toBe('servicedesk.createEffect');
    expect(create.asks!.map(a => [a.property, a.kind, a.required])).toEqual([
      ['problem', 'long-text', true],
      ['computer', 'text', false],
      ['place', 'text', false],
      ['contactName', 'text', false],
      ['contactPhone', 'text', false],
      ['contactEmail', 'text', false],
    ]);
    // Whom to contact is filled in from Clew's directory, which a connector is given only where it says so (D165).
    expect(parsed.contact).toBe(true);
    // Without it the connector answers none of them, to Clew or to a call sent past it.
    const off = stack();
    await expect(send(off.registry, hillevi, fault)).rejects.toThrow();
    for (const name of WRITES) {
      const direct = await off.servicedesk.handle(
        await signedRequest('http://servicedesk-connector/clew/capabilities/' + name, {
          id: ID,
          actor: hillevi,
          body: { input: fault },
          key: secret,
          label: secret,
          headers: { 'x-clew-delegated-token': await idp.token('hillevi') },
        }),
      );
      expect([name, direct.status]).toEqual([name, 404]);
    }
    expect(off.calls.some(c => c.startsWith('create'))).toBe(false);
  });

  test('the place is searched among POB’s places only where the installation says so, and they are read once (D163)', async () => {
    const place = (Id: string, extra: Record<string, unknown> = {}) => ({
      Type: 'Location',
      Data: { Id, DeleteDate: '', ...extra },
    });
    const held = [
      place('Havsskolan', { Description: 'Havsskolan', Addr1: 'Strandvägen 65-67', Addr2: '800 40 Exempelvik' }),
      // The same school under a number: one answer, the one with a name of its own.
      place('74', { Description: 'HAVSSKOLAN', Addr1: 'Strandvägen 65', Addr2: '800 40 Exempelvik' }),
      // Another place under a number, at the same address, is called by its description.
      place('34', { Description: 'Vågens särskola', Addr1: 'Strandvägen 65', Addr2: '800 40 Exempelvik' }),
      place('Parkgatan 7 lgh 1102', { Addr1: 'Parkgatan 7', Addr2: '851 00 Exempelstad' }),
      place('Gamla skolan', { Addr1: 'Strandvägen 1', DeleteDate: '2024-01-01 00:00:00' }),
    ];
    let asked: string[] = [];
    let rows: unknown = held;
    const api = () =>
      createPobServices({
        url: 'https://pob.test/api/v23',
        authorization: 'POBApi made-up-key',
        fetch: async input => {
          asked.push(String(input));
          return Response.json(rows);
        },
        now,
        log: () => {},
      });
    const pob = api();
    const source = createFixtureCases({ now });
    const on = (places: boolean) => {
      const desk = pobDesk({
        api: pob,
        now,
        places,
        cases: {
          statusKinds: fixtureStatusKinds,
          caseTypes: fixtureCaseTypes,
          problemMemo: FIXTURE_PROBLEM_MEMO,
          fault: fixtureCreate,
          source,
        },
      });
      const service = createConnector({
        jwks: testJwks,
        secret,
        identity: { issuer, jwks: idp.jwks },
        clock: () => new Date(now()),
        state: memoryState(),
        desk,
      });
      const find = async (query: string) =>
        (await (
          await service.handle(
            await signedRequest('http://servicedesk-connector/clew/capabilities/servicedesk.places', {
              id: ID,
              actor: hillevi,
              body: { input: { query } },
              key: secret,
              label: secret,
              headers: { 'x-clew-delegated-token': await idp.token('hillevi') },
            }),
          )
        ).json()) as { output?: { options: Array<{ value: string }> }; options?: Array<{ value: string }> };
      const asks = parseManifest(service.manifest, ID).capabilities.find(
        c => c.name === 'servicedesk.createCase',
      )!.asks!;
      return { find, place: asks.find(a => a.property === 'place')!, service };
    };
    const without = on(false);
    expect(without.place).not.toHaveProperty('search');
    expect(parseManifest(without.service.manifest, ID).capabilities.map(c => c.name)).not.toContain(
      'servicedesk.places',
    );
    const { find, place: ask } = on(true);
    expect(ask).toHaveProperty('search', 'servicedesk.places');
    const values = async (query: string) => JSON.stringify(await find(query));
    const school = await values('strandvägen 65');
    expect(school).toContain('"Havsskolan"');
    expect(school).toContain('"Vågens särskola"');
    expect(school).not.toContain('HAVSSKOLAN');
    expect(school).not.toContain('"74"');
    // A flat is found, a place POB has removed is not.
    expect(await values('lgh 1102')).toContain('Parkgatan 7 lgh 1102');
    expect(await values('gamla')).not.toContain('Gamla skolan');
    // However many search: POB was asked once, for the fields that are shown and no other.
    expect(asked).toEqual([
      'https://pob.test/api/v23/location?limit=10001&fields=Id,Description,Addr1,Addr2,DeleteDate',
    ]);
    // A place that cannot be read is an outage, never a list that looks whole.
    rows = [{ Type: 'Location', Data: {} }];
    asked = [];
    await expect(api().places()).rejects.toThrow('A place that could not be read.');
  });

  test('the place and the reporter’s own computer are written as references, and anything else is in the text alone (D163)', async () => {
    const created: Array<Record<string, unknown>> = [];
    const fixture = createFixtureCases({ now });
    const source: CaseSource = {
      ...fixture,
      faultLinks: { place: true, computer: true },
      create: async (filed, reference) => {
        created.push({ ...filed });
        return fixture.create!(filed, reference);
      },
    };
    const desk = pobDesk({
      api: createPobServices({ url: 'https://pob.test/api/v23', authorization: 'POBApi made-up-key', log: () => {} }),
      now,
      places: true,
      cases: {
        statusKinds: fixtureStatusKinds,
        caseTypes: fixtureCaseTypes,
        problemMemo: FIXTURE_PROBLEM_MEMO,
        fault: fixtureCreate,
        source,
      },
    });
    let places: () => Promise<unknown> = async () => ({
      complete: true,
      places: [
        { id: 'Havsskolan', name: 'Havsskolan', numbered: false, town: 'Exempelvik' },
        { id: '74', name: 'HAVSSKOLAN', numbered: true, town: 'Exempelvik' },
        { id: 'p-1', name: 'Biblioteket', numbered: false, street: 'Storgatan 1', town: 'Exempelvik' },
        { id: 'p-2', name: 'Biblioteket', numbered: false, street: 'Storgatan 9', town: 'Exempelstad' },
      ],
    });
    const item = (InventoryNumber: string, Designation: string, Hardware = 'Bärbar dator') => ({
      Type: 'Service',
      Data: { InventoryNumber, Designation, Hardware, Kind: 'PC', Model: 'PC', AssignedOn: '2026-01-01' },
    });
    const service = createConnector({
      jwks: testJwks,
      secret,
      identity: { issuer, jwks: idp.jwks },
      clock: () => new Date(now()),
      state: memoryState(),
      desk: {
        ...desk,
        listPlaces: () => places(),
        listEquipment: async () => ({
          complete: true,
          items: [
            item('412345', 'SK-48213'),
            item('412346', 'SK-00001'),
            item('412347', 'SK-00001'),
            item('412348', 'SK-SKARM', 'Datorskärm'),
          ],
        }),
      } as ConnectorOptions['desk'],
    });
    const registry = new Registry();
    registry.register(
      remoteConnector(parseManifest(service.manifest, ID), {
        url: 'http://servicedesk-connector',
        key: secret,
        assert: assertionFor(ID, secret),
        fetch: async (input, init) => service.handle(new Request(input, init)),
      }),
    );
    const sent = async (over: Record<string, unknown>) => {
      created.length = 0;
      await send(registry, hillevi, { ...fault, ...over });
      const { placeId, computerId, description } = created[0]!;
      expect(String(description)).toContain(`Plats: ${over.place ?? fault.place}`);
      return [placeId, computerId];
    };
    // Both are the desk's own, however they are cased; the place under its name and a number is the one with a name.
    expect(await sent({ place: 'havsskolan', computer: 'sk-48213' })).toEqual(['Havsskolan', '412345']);
    // A place of the person's own words, a name two places share, and one of the two told apart by its address.
    expect(await sent({})).toEqual([undefined, '412345']);
    expect(await sent({ place: 'Biblioteket' })).toEqual([undefined, '412345']);
    expect(await sent({ place: 'Biblioteket, Storgatan 9, Exempelstad' })).toEqual(['p-2', '412345']);
    // A computer that is not registered to the reporter, a name two items share, and something that is no computer.
    for (const computer of ['SK-99999', 'SK-00001', 'SK-SKARM'])
      expect(await sent({ place: 'Havsskolan', computer })).toEqual(['Havsskolan', undefined]);
    // "Det här händer" says what the case is linked to, and nothing when it is linked to nothing.
    const effect = async (over: Record<string, unknown>) =>
      JSON.stringify(await registry.run(hillevi, 'servicedesk.createEffect', { ...fault, ...over }, as('hillevi')));
    expect(await effect({ place: 'Havsskolan' })).toContain(
      'Ärendet kopplas till platsen Havsskolan och datorn SK-48213.',
    );
    expect(await effect({ computer: 'SK-99999' })).not.toContain('kopplas');
    // A desk that does not answer about its places, or whose list was cut, does not hold the report up.
    places = async () => {
      throw new Error('down');
    };
    expect(await sent({ place: 'Havsskolan' })).toEqual([undefined, '412345']);
    places = async () => ({ complete: false, places: [{ id: 'Havsskolan', name: 'Havsskolan', numbered: false }] });
    expect(await sent({ place: 'Havsskolan' })).toEqual([undefined, '412345']);
  });

  test('a case port that cannot create declares no fault report, whatever the installation says a fault becomes', async () => {
    const fixture = createFixtureCases({ now });
    const readOnly: CaseSource = { person: fixture.person, list: fixture.list, one: fixture.one, memo: fixture.memo };
    const { registry, servicedesk } = on({ source: readOnly });
    const names = parseManifest(servicedesk.manifest, ID).capabilities.map(c => c.name);
    for (const name of WRITES) expect(names).not.toContain(name);
    // Never a report that looks sent.
    await expect(send(registry, hillevi, fault)).rejects.toThrow();
    // The reads are as they were.
    expect(await requests(registry, hillevi)).toHaveLength(3);
  });

  test('the propose writes nothing and answers a work item whose one button is the send', async () => {
    const { registry, calls } = on();
    const draft = await registry.run<Record<string, unknown>>(hillevi, 'servicedesk.reportFault', fault, as('hillevi'));
    expect(draft).toEqual({
      topic: 'servicedesk:fault',
      area: 'it-service',
      title: 'Felanmäl IT',
      summary:
        'Ett utkast till en felanmälan i IT-servicedesken. Inget är skickat: fyll i det som saknas och skicka. Fel i lokaler anmäls inte här.',
      reason: 'Du bad om att göra en felanmälan',
      items: [],
      // No input on the button: what the person or the assistant fills in are answers to its asks, open to change.
      actions: [
        {
          id: 'send',
          label: 'Skicka felanmälan',
          capability: 'servicedesk.createCase',
          kind: 'execute',
          role: 'primary',
          // The unit she works on is no place of the desk's, so the place is hers to say (D163). This POB does not
          // answer what she holds, so no computer is suggested, and the draft is prepared all the same. Whom to
          // contact is she (D165); this test's Clew has no address or phone number for her.
          suggested: { contactName: { value: 'Hillevi Berg' } },
        },
      ],
    });
    expect(registry.draftProblem(ID, draft as never)).toBeUndefined();
    // The cases were asked who the person is, and nothing else: nothing is written.
    expect(calls).toEqual(['person hillevi']);
  });

  test('says what will be created, for exactly that input, without creating it', async () => {
    const { registry, calls } = on();
    expect(await registry.run(hillevi, 'servicedesk.createEffect', fault, as('hillevi'))).toEqual({
      rows: [
        {
          label: 'Ett ärende skapas i IT-servicedesken',
          detail:
            'Skärmen är svart sedan i morse. Du står som anmälare. Typ: Incident, Dator. Beskrivningen får också din avdelning (Bergsåkers skola).',
        },
      ],
    });
    expect(calls).toEqual(['person hillevi']);
  });

  test('sends the report with the person as reporter, and the new case is in their list', async () => {
    const { registry, lines, calls } = on();
    const result = await send(registry, hillevi, fault);
    expect(result).toEqual({
      headline: 'Felanmälan är skickad',
      rows: [
        {
          ref: rref('48300'),
          label: 'IT-48300 · Dator, Incident',
          outcome: 'done',
          detail: 'Ärendet IT-48300 är skapat i IT-servicedesken med dig som anmälare.',
        },
      ],
    });
    // The case was created under her one customer record.
    expect(calls.filter(c => c.startsWith('create'))).toEqual(['create c-hillevi']);
    // The new case is among her requests, as new, reported now.
    expect((await requests(registry, hillevi)).find(r => r.ref === rref('48300'))).toMatchObject({
      state: 'new',
      since: new Date(at).toISOString(),
    });
    expect(await openRequest(registry, hillevi, '48300')).toMatchObject({
      title: 'Skärmen är svart sedan i morse.',
      description:
        'Skärmen är svart sedan i morse. Laddaren lyser.\n\nDatornamn: SK-48213\n\nAvdelning/Arbetsplats: Bergsåkers skola\nPlats: Sal 12',
      state: 'new',
    });
    // It is hers alone, and for the group that takes faults it waits in their queue.
    await expect(openRequest(registry, hassan, '48300')).rejects.toThrow(NO_REQUEST);
    expect((await errands(registry, mikael)).find(r => r.ref === ref('48300'))).toMatchObject({
      state: 'new',
      waitingOn: 'Din grupp',
    });
    expect(lines.find(l => l.capability === 'servicedesk.createCase')).toMatchObject({
      account: 'hillevi',
      case: '48300',
      outcome: 'answered',
      rows: 1,
    });
    // The log says who sent a report and which case it became, and nothing of what was written.
    expect(JSON.stringify(lines)).not.toContain('Skärmen');
    expect(JSON.stringify(lines)).not.toContain('SK-48213');
  });

  test('whose fault it is is not asked: who it is about is in the person’s own words, and the reporter is the person', async () => {
    const { registry } = on();
    const problem = 'Karin Holms skärm är svart.';
    await send(registry, hassan, { ...fault, problem });
    const made = (await requests(registry, hassan)).find(r => r.label === 'IT-48300 · Dator, Incident')!;
    expect((await registry.run<Row>(hassan, 'servicedesk.request', { ref: made.ref }, as('hassan'))).description).toBe(
      'Karin Holms skärm är svart.\n\nDatornamn: SK-48213\n\nAvdelning/Arbetsplats: Bergsåkers skola\nPlats: Sal 12',
    );
    // The answers the form no longer asks for are no input of the report.
    await expect(send(registry, hassan, { ...fault, about: 'other' })).rejects.toThrow();
    await expect(send(registry, hassan, { ...fault, otherName: 'Karin Holm' })).rejects.toThrow();
  });

  test('the reporter comes from the token and from nowhere else', async () => {
    const { registry, calls } = on();
    // A reporter slipped into the input is not an input at all.
    await expect(send(registry, hassan, { ...fault, customerId: 'c-hillevi' })).rejects.toThrow();
    await expect(send(registry, hassan, { ...fault, reporter: 'hillevi' })).rejects.toThrow();
    // A person who is no customer in POB, or who is two, cannot report from here, and nothing is created.
    await expect(send(registry, ingrid, fault)).rejects.toThrow(
      'Du finns inte som anmälare i IT-servicedesken, så en felanmälan kan inte skickas härifrån.',
    );
    await expect(send(registry, karin, fault)).rejects.toThrow(AMBIGUOUS);
    await expect(registry.run(ingrid, 'servicedesk.reportFault', {}, as('ingrid'))).rejects.toThrow('anmälare');
    await expect(registry.run(karin, 'servicedesk.createEffect', fault, as('karin'))).rejects.toThrow(AMBIGUOUS);
    // Without the person's token, or with someone else's, nothing is prepared and nothing is sent.
    await expect(send(registry, hassan, fault, { delegate: async () => undefined })).rejects.toThrow(
      'Din inloggning kan inte styrkas mot IT-servicedesken i den här sessionen.',
    );
    await expect(send(registry, hassan, fault, as('hillevi'))).rejects.toThrow(
      'Inloggningen mot IT-servicedesken hör till en annan person än den som använder Clew.',
    );
    await expect(
      registry.run(hassan, 'servicedesk.reportFault', {}, { delegate: async () => undefined }),
    ).rejects.toThrow('Din inloggning kan inte styrkas mot IT-servicedesken i den här sessionen.');
    expect(calls.some(c => c.startsWith('create'))).toBe(false);
  });

  test('what is missing is said in the person’s own language, and the same operation sent twice is one case', async () => {
    const { registry, calls } = on();
    await expect(send(registry, hillevi, { ...fault, problem: '  ' })).rejects.toThrow('Beskriv vad som är fel.');
    const first = await send(registry, hillevi, fault, { operationId: 'same' });
    const again = await send(registry, hillevi, fault, { operationId: 'same' });
    expect(again).toEqual(first);
    expect((await requests(registry, hillevi)).filter(r => String(r.label).startsWith('IT-483'))).toHaveLength(1);
    expect(calls.filter(c => c.startsWith('create'))).toHaveLength(1);
    // The same operation with another text, or from another person, is refused and creates nothing.
    await expect(send(registry, hillevi, { ...fault, place: 'Sal 13' }, { operationId: 'same' })).rejects.toThrow(
      'Beslutet gäller annat innehåll.',
    );
    await expect(send(registry, hassan, fault, { operationId: 'same' })).rejects.toThrow(
      'Beslutet gäller annat innehåll.',
    );
    expect(calls.filter(c => c.startsWith('create'))).toHaveLength(1);
  });

  test('what is wrong is all a report needs: the computer and the place are lines of the text only when they are said', async () => {
    const problem = 'Jag kommer inte in i lönesystemet.';
    const filed = async (more: Record<string, string>) => {
      const { registry } = on();
      await send(registry, hillevi, { problem, ...more });
      return (await openRequest(registry, hillevi, '48300')).description;
    };
    // The unit the person is employed on is always said (D165); everything else only when it is.
    const unit = 'Avdelning/Arbetsplats: Bergsåkers skola';
    expect(await filed({})).toBe(`${problem}\n\n${unit}`);
    expect(await filed({ place: 'Sal 12' })).toBe(`${problem}\n\n${unit}\nPlats: Sal 12`);
    expect(await filed({ computer: 'SK-48213' })).toBe(`${problem}\n\nDatornamn: SK-48213\n\n${unit}`);
    expect(await filed({ contactPhone: '060-19 10 00' })).toBe(`${problem}\n\n${unit}\n\nTelefonnummer: 060-19 10 00`);
    // Nobody is asked to sort the fault: the desk's own staff give the case its category.
    const { registry } = on();
    await expect(send(registry, hillevi, { problem, subject: 'sign-in' })).rejects.toThrow();
  });

  test('a POB that does not take the report is an outage, never a report that looks sent', async () => {
    const fixture = createFixtureCases({ now });
    const refusing: CaseSource = {
      ...fixture,
      create: async () => {
        throw new SourceUnavailable('POB answered 500.');
      },
    };
    const { registry } = on({ source: refusing });
    await expect(send(registry, hillevi, fault)).rejects.toThrow(UNAVAILABLE);
    // A case POB answers that cannot be read is no receipt either.
    const unreadable: CaseSource = { ...fixture, create: async () => ({ id: '48300' }) };
    await expect(send(on({ source: unreadable }).registry, hillevi, fault)).rejects.toThrow(UNAVAILABLE);
    expect((await requests(registry, hillevi)).some(r => String(r.label).startsWith('IT-483'))).toBe(false);
  });

  test('a create that POB answers with someone else’s case is no receipt, and nothing of that case is said', async () => {
    const fixture = createFixtureCases({ now });
    // A POB that answers a create with a case it already had: Hassan's, reported by him.
    const crossed: CaseSource = { ...fixture, create: async () => fixture.one('48230') };
    const { registry } = on({ source: crossed });
    const answer = await send(registry, hillevi, fault).then(
      result => JSON.stringify(result),
      (error: Error) => error.message,
    );
    expect(answer).not.toContain('48230');
    expect(answer).not.toContain('Skrivare');
    expect(answer).not.toContain('Felanmälan är skickad');
  });
});

/**
 * The desk in Clew's two combined lists (D89, D123): the same connector is a case system for the one who handles a
 * case and a service desk for the one who reported it. Each list asks only its own profile, with the person's own
 * token.
 */
describe('POB’s cases in Clew’s combined lists', () => {
  function clew() {
    const { registry } = stack();
    const requestList = requestUsecases({
      sources: a => registry.requestSources(a),
      budget: { perSourceMs: 2000, totalMs: 3000 },
    });
    const errandList = errandUsecases({
      sources: a => registry.errandSources(a),
      budget: { perSourceMs: 2000, totalMs: 3000 },
    });
    const errandPart = errandCapabilities(errandList, a => registry.errandSources(a).length > 0);
    const requestPart = requestCapabilities(requestList, a => registry.requestSources(a).length > 0);
    registry.register({
      id: SEARCH_CONNECTOR,
      kind: 'core',
      source: 'Clew',
      areas: [...errandPart.areas, ...requestPart.areas],
      capabilities: [...errandPart.capabilities, ...requestPart.capabilities],
      uses: ['*'],
    });
    return registry;
  }

  test('what a person reported is listed under "Mina beställningar", each row opening as a request in the desk', async () => {
    const result = await clew().run<RequestsResult>(hillevi, 'clew.requests', {}, as('hillevi'));
    expect(result.rows.map(r => [r.label, r.state, r.status, r.system, r.view?.capability])).toEqual([
      [
        'IT-48190 · Behörighet, Beställning',
        'Väntar på dig',
        'Väntar på användaren',
        'IT-servicedesken',
        'servicedesk.request',
      ],
      ['IT-48211 · Dator, Incident', 'Pågår', 'Pågår', 'IT-servicedesken', 'servicedesk.request'],
      ['IT-48007 · Nätverk, Incident', 'Stängd', 'Löst', 'IT-servicedesken', 'servicedesk.request'],
    ]);
    expect(result.rows[0]!.view).toMatchObject({ input: { ref: rref('48190') } });
    expect(result.unanswered).toEqual([]);
  });

  test('what a person handles is listed under "Mina ärenden", and neither list holds the other’s rows', async () => {
    const registry = clew();
    const handled = await registry.run<ErrandsResult>(mikael, 'clew.errands', {}, as('mikael'));
    expect(handled.rows.map(r => [r.label, r.view?.capability])).toEqual([
      ['IT-48211 · Dator, Incident', 'servicedesk.errand'],
      ['IT-48230 · Skrivare, Incident', 'servicedesk.errand'],
      ['IT-48102 · Mobiltelefon, Beställning', 'servicedesk.errand'],
    ]);
    expect(handled.rows[0]!.view).toMatchObject({ input: { ref: ref('48211') } });
    // He reported one case himself: it is his request, and not among what he handles.
    const reported = await registry.run<RequestsResult>(mikael, 'clew.requests', {}, as('mikael'));
    expect(reported.rows.map(r => r.label)).toEqual(['IT-48244 · Programvara, Incident']);
    // A reporter who handles nothing has an empty errand list, which is an answer.
    expect((await registry.run<ErrandsResult>(hillevi, 'clew.errands', {}, as('hillevi'))).rows).toEqual([]);
    // The model is offered the two combined lists, never the desk's own reads beside them.
    const tools = registry.tools(hillevi).map(t => t.name);
    expect(tools).toEqual(expect.arrayContaining(['clew.requests', 'clew.errands']));
    // What the person holds is the one read of the desk's own the model may make: it names the computer in a fault report.
    expect(tools.filter(name => name.startsWith('servicedesk.'))).toEqual(['servicedesk.mine']);
  });

  test('without the person’s token neither list has anything of the desk’s, and POB is not asked', async () => {
    const { registry, calls } = stack();
    const requestList = requestUsecases({
      sources: a => registry.requestSources(a),
      budget: { perSourceMs: 2000, totalMs: 3000 },
    });
    registry.register({
      id: SEARCH_CONNECTOR,
      kind: 'core',
      source: 'Clew',
      ...requestCapabilities(requestList, a => registry.requestSources(a).length > 0),
      uses: ['*'],
    });
    await expect(registry.run<RequestsResult>(hillevi, 'clew.requests', {})).rejects.toThrow('IT-servicedesken');
    expect(calls).toEqual([]);
  });
});

/**
 * Cards: one for every open request the person reported, waiting on the desk or, when the desk has asked them
 * something, on the person (D123). The scan is a read like the list, with the person's token and the same check of
 * every case, so a card can never be about what someone else reported.
 */
describe('a card for each open request the person reported', () => {
  const scan = (registry: Registry, who: Actor, context: object = as(who.userName!)) =>
    registry.scanOne(who, ID, context);
  const topics = (seen: Awaited<ReturnType<typeof scan>>) => seen.drafts.map(d => d.topic).sort();

  test('one card per open request, with the row’s words and nothing of the case’s text; the desk’s question makes it the person’s', async () => {
    const { registry, lines } = stack();
    const seen = await scan(registry, hillevi);
    expect(seen.observation).toMatchObject({ completeness: 'complete', exhausted: true });
    expect(topics(seen)).toEqual(['servicedesk:req:IT-48190', 'servicedesk:req:IT-48211']);
    // A scan reads the person's cases with the desk's one account, so it is a line in the log like any read.
    expect(lines.map(l => [l.capability, l.account, l.outcome, l.rows])).toEqual([['scan', 'hillevi', 'answered', 2]]);
    expect(seen.drafts.find(d => d.topic === 'servicedesk:req:IT-48190')).toEqual({
      topic: 'servicedesk:req:IT-48190',
      area: 'it-service',
      title: 'IT-48190 · Behörighet, Beställning',
      summary: 'Väntar på användaren. Servicedesken väntar på dig.',
      reason: 'Du anmälde eller beställde 3 nov.',
      items: [
        {
          ref: rref('48190'),
          label: 'IT-48190 · Behörighet, Beställning',
          detail: 'Väntar på användaren',
          selectable: false,
          selected: true,
        },
      ],
      actions: [
        {
          id: 'open',
          label: 'Visa',
          capability: 'servicedesk.request',
          kind: 'read',
          role: 'primary',
          target: 'panel',
          input: { ref: rref('48190') },
        },
      ],
      // The desk has asked her something: the card is hers to act on.
      waitingOn: null,
      deadline: null,
      // The same work for as long as it is open; when its state or status changes, the same work changed.
      occurrences: [{ key: rref('48190'), revision: expect.stringMatching(/^[0-9a-f]{64}$/), period: 'once' }],
    });
    // Her other open request waits on the desk.
    expect(seen.drafts.find(d => d.topic === 'servicedesk:req:IT-48211')).toMatchObject({
      title: 'IT-48211 · Dator, Incident',
      summary: 'Pågår.',
      waitingOn: 'IT-servicedesken',
      actions: [{ capability: 'servicedesk.request', role: 'secondary', input: { ref: rref('48211') } }],
    });
    // The closed one is in her list and gets no card, and no card says a word of what she wrote.
    expect(JSON.stringify(seen.drafts)).not.toContain('48007');
    for (const leaked of ['ekonomisystemet', 'Datorn', 'Skärmen', 'Vikarien', 'hillevi'])
      expect(JSON.stringify(seen.drafts)).not.toContain(leaked);
    for (const draft of seen.drafts) expect(registry.draftProblem(ID, draft)).toBeUndefined();
  });

  test('the cases a person handles are their work in POB and get no cards; a person who reported nothing gets none', async () => {
    const { registry } = stack();
    // Mikael handles three cases and reported one: the one he reported is his card.
    const handlers = await scan(registry, mikael);
    expect(topics(handlers)).toEqual(['servicedesk:req:IT-48244']);
    expect(handlers.observation?.completeness).toBe('complete');
    expect(topics(await scan(registry, hassan))).toEqual(['servicedesk:req:IT-48102', 'servicedesk:req:IT-48230']);
    for (const who of [ingrid, lena]) {
      const seen = await scan(registry, who);
      expect([who.userName, seen.drafts, seen.observation?.completeness]).toEqual([who.userName, [], 'complete']);
    }
  });

  test('without the person’s token, with one that is refused, with two records for them or with POB down, no scan is an observation of nothing', async () => {
    const { registry, calls, lines } = stack();
    // No token in the session: Clew does not call the connector at all.
    const without = await scan(registry, hillevi, { delegate: async () => undefined });
    expect([without.drafts, without.observation?.completeness]).toEqual([[], 'authorization-required']);
    // A token the connector refuses: the scan fails, and a failed scan resolves no card.
    await expect(scan(registry, hillevi, as('hillevi', { aud: 'another' }))).rejects.toThrow(UNAVAILABLE);
    await expect(scan(registry, hillevi, as('hassan'))).rejects.toThrow(UNAVAILABLE);
    expect(calls).toEqual([]);
    expect(lines.map(l => [l.capability, l.outcome, l.reason])).toEqual([
      ['scan', 'refused', 'refused'],
      ['scan', 'refused', 'mismatch'],
    ]);
    // Two records for the account: who the person is cannot be told, so nothing is said and the cards stay.
    await expect(scan(registry, karin)).rejects.toThrow(UNAVAILABLE);
    expect(lines.at(-1)).toMatchObject({ capability: 'scan', account: 'karin', outcome: 'ambiguous' });
    const fixture = createFixtureCases({ now });
    const down: CaseSource = {
      ...fixture,
      list: async () => {
        throw new SourceUnavailable('down');
      },
    };
    await expect(scan(stack({ cases: { source: down } }).registry, hillevi)).rejects.toThrow(UNAVAILABLE);
    // An answer that was cut would resolve the cards of what it left out.
    const cut: CaseSource = {
      ...fixture,
      list: async (who, relation, types) => ({ ...(await fixture.list(who, relation, types)), complete: false }),
    };
    await expect(scan(stack({ cases: { source: cut } }).registry, hillevi)).rejects.toThrow(UNAVAILABLE);
  });

  test('whatever POB answers, a card is only ever about the person’s own request', async () => {
    const { registry } = stack({ cases: { source: careless() } });
    expect(topics(await scan(registry, hillevi))).toEqual(['servicedesk:req:IT-48190', 'servicedesk:req:IT-48211']);
    expect(topics(await scan(registry, hassan))).toEqual(['servicedesk:req:IT-48102', 'servicedesk:req:IT-48230']);
    expect((await scan(registry, ingrid)).drafts).toEqual([]);
  });
});

/**
 * The HTTP listener is reached by anyone who reaches the port, before Clew's signature is checked. Whatever a request
 * holds, the connector answers it and goes on.
 */
describe('the HTTP listener', () => {
  const serve = async (handle: (request: Request) => Promise<Response>, limit?: number) => {
    const unexpected: unknown[] = [];
    const server = createServer(listener(handle, { ...(limit ? { limit } : {}), log: name => unexpected.push(name) }));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    /** One request written by hand, so that it can be one a well-behaved client would not send. */
    const raw = (text: string) =>
      new Promise<string>((resolve, reject) => {
        const socket = connect(port, '127.0.0.1', () => socket.write(text));
        let answer = '';
        socket.on('data', chunk => (answer += chunk));
        socket.on('end', () => resolve(answer));
        socket.on('error', reject);
      });
    return { raw, unexpected, close: () => new Promise(resolve => server.close(resolve)) };
  };
  const ok = async () => new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } });

  test('a request that cannot be read is answered, and the next one is served', async () => {
    const seen: string[] = [];
    const { raw, close } = await serve(async request => {
      seen.push(`${request.method} ${new URL(request.url).pathname} ${await request.text()}`);
      return ok();
    });
    try {
      // A GET with a body: the body is not read, and the request is served.
      expect(
        await raw('GET /clew/manifest HTTP/1.1\r\nHost: connector\r\nContent-Length: 1\r\nConnection: close\r\n\r\nx'),
      ).toStartWith('HTTP/1.1 200');
      // A Host that is no host does not matter: only the path is read.
      expect(await raw('POST /clew/scan HTTP/1.1\r\nHost: a b\r\nConnection: close\r\n\r\n')).toStartWith(
        'HTTP/1.1 200',
      );
      // And the connector still answers.
      expect(
        await raw('POST /clew/scan HTTP/1.1\r\nHost: connector\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}'),
      ).toStartWith('HTTP/1.1 200');
      expect(seen).toEqual(['GET /clew/manifest ', 'POST /clew/scan ', 'POST /clew/scan {}']);
    } finally {
      await close();
    }
  });

  test('a body over the limit is refused without being kept, and a handler that throws is an answer, not an exit', async () => {
    let calls = 0;
    const { raw, unexpected, close } = await serve(async () => {
      if (++calls === 1) throw new TypeError('with a person’s text in it');
      return ok();
    }, 8);
    try {
      const big = await raw(
        'POST /clew/scan HTTP/1.1\r\nHost: connector\r\nContent-Length: 9\r\nConnection: close\r\n\r\n123456789',
      );
      expect(big).toStartWith('HTTP/1.1 413');
      expect(calls).toBe(0);
      const thrown = await raw('POST /clew/scan HTTP/1.1\r\nHost: connector\r\nConnection: close\r\n\r\n');
      expect(thrown).toStartWith('HTTP/1.1 500');
      expect(thrown).toContain('Tjänsten svarar inte just nu.');
      // Only the error's name is logged.
      expect(unexpected).toEqual(['TypeError']);
      expect(await raw('POST /clew/scan HTTP/1.1\r\nHost: connector\r\nConnection: close\r\n\r\n')).toStartWith(
        'HTTP/1.1 200',
      );
    } finally {
      await close();
    }
  });

  test('a capability name that cannot be decoded matches no assertion, and one that is no capability is not found', async () => {
    const { servicedesk, calls } = stack();
    const url = (name: string) => 'http://connector/clew/capabilities/' + name;
    // The assertion is bound to the capability in the route (D117): a name that cannot be read is bound to nothing,
    // so no assertion matches it and the call is refused before anything is looked up.
    const unreadable = await servicedesk.handle(
      new Request(url('%E0%A4%A'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + (await assertionFor(ID, secret)(hillevi)),
          'x-clew-connector-key': secret,
          'x-clew-delegated-token': await idp.token('hillevi'),
        },
        body: '{}',
      }),
    );
    expect(unreadable.status).toBe(401);
    const unknown = async (headers?: Record<string, string>) =>
      servicedesk.handle(
        await signedRequest(url('constructor'), {
          id: ID,
          actor: hillevi,
          body: { input: {} },
          key: secret,
          label: secret,
          ...(headers ? { headers } : {}),
        }),
      );
    // With the person's token it is no capability; without it the person is refused before any name is looked up.
    expect((await unknown({ 'x-clew-delegated-token': await idp.token('hillevi') })).status).toBe(404);
    expect((await unknown()).status).toBe(403);
    expect(calls).toEqual([]);
  });
});

/**
 * A comment from the person on a case they reported, written to POB (D137). POB has no call for a comment: the text is
 * added to the memo that holds the person's own description, as a new entry at the top, and POB records neither who
 * wrote it nor when (tried on a test case on 2026-12-04). So the comment says both in its first line, and ends with a
 * mark made from Clew's operation id, so that a comment sent again after a lost answer is found and not written twice.
 */
describe('a comment on a case in POB', () => {
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  /**
   * The made-up POB with a memo that grows as POB's does: one HTML block per entry, the newest at the top, the case's
   * own text at the bottom. `lose` makes the next write go through and its answer get lost on the way.
   */
  function memoPob() {
    const base = createFixtureCases({ now });
    const added = new Map<string, string[]>();
    const writes: string[] = [];
    let lose = false;
    const source: CaseSource = {
      ...base,
      async memo(id, type) {
        const own = await base.memo(id, type);
        const more = type === FIXTURE_PROBLEM_MEMO ? (added.get(id) ?? []) : [];
        if (!more.length) return own;
        const first = own ? (plainText(own) ?? '') : '';
        const blocks = [...more, first].map(
          (entry, i) => `<div id='memo${900 - i}'>${escape(entry).replace(/\n/g, '<br>')}</div>`,
        );
        return { text: blocks.join(''), extension: '.html' };
      },
      async addToMemo(id, type, note) {
        writes.push(`${id} ${type}`);
        added.set(id, [note, ...(added.get(id) ?? [])]);
        if (lose) {
          lose = false;
          throw new SourceUnavailable('The answer was lost.');
        }
      },
    };
    return { source, writes, loseNext: () => (lose = true) };
  }
  const on = (source: CaseSource) => stack({ cases: { source, comments: true } });
  const send = (registry: Registry, who: Actor, id: string, text: string, operationId: string) =>
    registry.run<{ headline: string; rows: Row[] }>(
      who,
      'servicedesk.comment',
      { ref: rref(id), text },
      { operationId, ...as(who.userName!) },
    );
  const lookup = (registry: Registry, who: Actor, operationId: string) =>
    registry.run<Record<string, unknown>>(who, 'servicedesk.lookup', { operationId }, as(who.userName!));
  const COMMENTS = ['servicedesk.comment', 'servicedesk.commentEffect', 'servicedesk.lookup'];

  test('is written with who and when first and the mark last, and read back as the person’s text alone', () => {
    const mark = commentMark('op-1');
    expect(mark).toMatch(/^[0-9a-f]{12}$/);
    const note = commentText({ name: 'Hillevi Berg', at: new Date(at), text: 'Felkoden är E07.', mark });
    expect(note).toBe(
      `Kommentar från Hillevi Berg via Clew, 9 november 2026 kl. 10:00:\nFelkoden är E07.\n\nClew-referens: ${mark}`,
    );
    const memo = {
      extension: '.html',
      text: [
        `<div id='memo3'>Kommentar från Hillevi Berg via Clew, 9 november 2026 kl. 10:00:<br>Felkoden är E07.<br><br>Clew-referens: ${mark}</div>`,
        // An entry added outside Clew, in POB's own portal or by the desk, is still read: it is part of the history.
        `<div id='memo2'>Det gäller även den andra skärmen.</div>`,
        `<div id='memo1'>Skärmen är svart.<br>Laddaren lyser &amp; fläkten går.</div>`,
      ].join(''),
    };
    expect(memoEntries(memo)).toHaveLength(3);
    expect(readMemo(memo)).toEqual({
      // Every entry, oldest first; Clew's comment under who and when, its mark left out.
      description: [
        'Skärmen är svart.\nLaddaren lyser & fläkten går.',
        'Det gäller även den andra skärmen.',
        'Kommentar från Hillevi Berg via Clew, 9 november 2026 kl. 10:00:\n\nFelkoden är E07.',
      ].join('\n\n---\n\n'),
      comments: [{ text: 'Felkoden är E07.', mark }],
    });
    // As POB keeps them (seen 2026-12-04; the text here is made up): an entry written in POB's own interface has a line
    // saying when and by whom, its lines as paragraphs and a rule of underscores; a mail taken into POB is Word's HTML,
    // laid out with `\r\n` under a line of its own saying when; a text sent through the API keeps its own `\n`. Both of
    // POB's lines saying when stand apart from the text under them.
    const kept = {
      extension: '.html',
      text: [
        '<html><head></head><body style="font-family:Segoe UI;font-size:9pt;">',
        `<div id='memo3'><div style="font-family:Segoe UI;font-size:9pt;">Kommentar från Hillevi Berg via Clew, 9 november 2026 kl. 10:00:\nFelkoden är E07.\n\nClew-referens: ${mark}<br></div></div>`,
        `<div id='memo2'><p class="pobg6_delimiter" style="margin:0 0 0 0;">2026-11-08 15:22 Mikael Lind Servicedesk</p>`,
        '<p style="margin:0 0 0 0;">Jag har en skärm över, vi kan ta den.</p>',
        '<p style="margin:0 0 0 0;">Kollar när jag är på kontoret.</p>',
        `<p class="pobg6_separator" style="margin:0 0 0 0;">${'_'.repeat(59)}</p></div>`,
        '<div id=\'memo1\'><div style=\'word-wrap:break-word\'><div style="font-family:Segoe UI;font-size:9pt;">2026-11-07 11:16 Systemanvändare  Hillevi Berg</div><div class="WordSection1">\r\n',
        '<p class="MsoNormal">Hej,<br>\r\n<br>\r\nSkärmen är svart sedan\r\nigår.<br>\r\n<br>\r\nHälsningar<o:p></o:p></p>\r\n</div></div></div>',
        '</body></html>',
      ].join(''),
    };
    expect(readMemo(kept)).toEqual({
      description: [
        '2026-11-07 11:16 Systemanvändare Hillevi Berg\n\nHej,\n\nSkärmen är svart sedan igår.\n\nHälsningar',
        '2026-11-08 15:22 Mikael Lind Servicedesk\n\nJag har en skärm över, vi kan ta den.\nKollar när jag är på kontoret.',
        'Kommentar från Hillevi Berg via Clew, 9 november 2026 kl. 10:00:\n\nFelkoden är E07.',
      ].join('\n\n---\n\n'),
      comments: [{ text: 'Felkoden är E07.', mark }],
    });
    // The text a case was reported with is the description, even when it reads like a comment from Clew.
    expect(
      readMemo({
        extension: '.html',
        text: `<div id='memo1'>Kommentar från Hillevi Berg via Clew, 9 november 2026 kl. 10:00:<br>Skärmen är svart.</div>`,
      }),
    ).toEqual({
      description: 'Kommentar från Hillevi Berg via Clew, 9 november 2026 kl. 10:00:\nSkärmen är svart.',
      comments: [],
    });
    // A memo that is one plain text is the description alone.
    expect(readMemo({ extension: '.txt', text: 'Gäller alla utskrifter.' })).toEqual({
      description: 'Gäller alla utskrifter.',
      comments: [],
    });
  });

  test('a request’s history keeps its comments in order, and too long a history loses its oldest text, never the newest', () => {
    const at = Date.parse('2026-11-09T09:00:00Z');
    const kase = (memo: string, comments: { At?: string; Text: string }[], inMemo = false) => ({
      Type: 'Incident',
      Data: {
        Id: 'c1',
        Number: '48211',
        Status: 'New',
        OpenedAt: new Date(at).toISOString(),
        ChangedAt: new Date(at).toISOString(),
        Comments: comments,
        ...(inMemo ? { CommentsInMemo: true } : {}),
      },
      Memo: memo,
    });
    // A desk that keeps comments beside the case's text: each one after it, under when it was written.
    expect(
      requestDetail(kase('Skärmen är svart.', [{ At: new Date(at).toISOString(), Text: 'Felkoden är E07.' }]))
        .description,
    ).toBe('Skärmen är svart.\n\n---\n\nDin kommentar, 9 november 2026 kl. 10:00:\n\nFelkoden är E07.');
    // A desk that keeps them in the text (POB) has them there already: they are not added twice.
    expect(requestDetail(kase('Skärmen är svart.', [{ Text: 'Felkoden är E07.' }], true)).description).toBe(
      'Skärmen är svart.',
    );
    const long = requestDetail(
      kase('x'.repeat(HISTORY_MAX), [{ At: new Date(at).toISOString(), Text: 'Nu fungerar den igen.' }]),
    ).description as string;
    expect(long.length).toBe(HISTORY_MAX);
    expect(long.startsWith('…')).toBe(true);
    expect(long.endsWith('Nu fungerar den igen.')).toBe(true);
  });

  test('is declared only when the installation has switched it on and the case port can add to a memo', () => {
    const names = (manifest: unknown) => parseManifest(manifest, ID).capabilities.map(c => c.name);
    for (const name of COMMENTS) expect(names(stack().servicedesk.manifest)).not.toContain(name);
    for (const name of COMMENTS)
      expect(names(stack({ cases: { comments: true } }).servicedesk.manifest)).not.toContain(name);
    for (const name of COMMENTS)
      expect(names(stack({ cases: { source: memoPob().source } }).servicedesk.manifest)).not.toContain(name);
    expect(names(on(memoPob().source).servicedesk.manifest)).toEqual(expect.arrayContaining(COMMENTS));
  });

  test('the person’s comment is added to the memo with their own text, and the request shows it', async () => {
    const pob = memoPob();
    const { registry, calls } = on(pob.source);
    const effect = await registry.run<{ rows: Row[] }>(
      hillevi,
      'servicedesk.commentEffect',
      { ref: rref('48211'), text: 'Felkoden är E07.' },
      as('hillevi'),
    );
    expect(effect.rows[0]?.detail).toBe('Servicedesk ser den i ärendet, med ditt namn och tiden först i texten');
    expect(pob.writes).toEqual([]);

    const receipt = await send(registry, hillevi, '48211', '  Felkoden är E07.  ', 'op-1');
    expect(receipt.headline).toBe('Kommentaren är tillagd i IT-servicedesken.');
    expect(pob.writes).toEqual(['48211 Problem']);
    // Only the memo that holds the person's own text is read or written; no other memo type is asked for.
    expect(calls.filter(c => c.startsWith('memo') || c.startsWith('add')).every(c => c.endsWith(' Problem'))).toBe(
      true,
    );
    const written = readMemo(await pob.source.memo('48211', FIXTURE_PROBLEM_MEMO));
    expect(written.comments).toEqual([{ text: 'Felkoden är E07.', mark: commentMark('op-1') }]);
    expect((await pob.source.memo('48211', FIXTURE_PROBLEM_MEMO))!.text).toContain(
      'Kommentar från Hillevi Berg via Clew, 9 november 2026 kl. 10:00:',
    );

    const request = await openRequest(registry, hillevi, '48211');
    // The page reads the case's history: what the person reported, then the comment under who and when, no mark.
    expect(request.description).toBe(
      'Skärmen är svart sedan gårdagens uppdatering.\nLaddaren lyser & fläkten går.\n\n---\n\n' +
        'Kommentar från Hillevi Berg via Clew, 9 november 2026 kl. 10:00:\n\nFelkoden är E07.',
    );
    expect(request).not.toHaveProperty('text');
    expect(await lookup(registry, hillevi, 'op-1')).toMatchObject({ found: true });
  });

  test('a comment whose answer was lost is found again and never written twice, even after a restart', async () => {
    const pob = memoPob();
    const first = on(pob.source);
    pob.loseNext();
    await expect(send(first.registry, hillevi, '48211', 'Felkoden är E07.', 'op-2')).rejects.toThrow();
    expect(pob.writes).toHaveLength(1);
    // Clew asks before it sends again: the comment is there, under the person who wrote it, and nobody else's.
    expect(await lookup(first.registry, hillevi, 'op-2')).toMatchObject({ found: true });
    expect(await lookup(first.registry, hassan, 'op-2')).toEqual({ found: false });
    // Sent again under the same operation, it is the same comment.
    await send(first.registry, hillevi, '48211', 'Felkoden är E07.', 'op-2');
    expect(pob.writes).toHaveLength(1);
    // A connector that started again knows nothing of the operation, so the lookup says so, and the mark in the memo
    // still keeps the comment from being written twice.
    const again = on(pob.source);
    expect(await lookup(again.registry, hillevi, 'op-2')).toEqual({ found: false });
    await send(again.registry, hillevi, '48211', 'Felkoden är E07.', 'op-2');
    expect(pob.writes).toHaveLength(1);
    // A new operation is a new comment.
    await send(again.registry, hillevi, '48211', 'Nu fungerar den igen.', 'op-3');
    expect(pob.writes).toHaveLength(2);
    const history = (await openRequest(again.registry, hillevi, '48211')).description as string;
    expect(history.split('\n\n---\n\n')).toHaveLength(3);
    expect(history).toEndWith('Nu fungerar den igen.');
    expect(history.match(/Felkoden är E07\./g)).toHaveLength(1);
  });

  test('POB’s API adds it as the trial did: the case changed with one memo entry, and an empty answer', async () => {
    const sent: { method: string; path: string; body: unknown }[] = [];
    const api = createPobServices({
      url: 'https://pob.test/api/v23',
      authorization: 'POBApi made-up-key',
      fetch: async (address, init) => {
        sent.push({
          method: init?.method ?? 'GET',
          path: new URL(String(address)).pathname,
          body: JSON.parse(String(init?.body)),
        });
        return new Response('', { status: 200 });
      },
      now,
      log: () => {},
    });
    await api.cases.addToMemo!(
      '1150073',
      'Problem',
      'Kommentar från Hillevi Berg via Clew, 9 november 2026 kl. 10:00:',
    );
    expect(sent).toEqual([
      {
        method: 'POST',
        path: '/api/v23/case',
        body: {
          Type: 'Case',
          Data: { Id: '1150073' },
          Memo: {
            Problem: { Memo: 'Kommentar från Hillevi Berg via Clew, 9 november 2026 kl. 10:00:', Extension: '.txt' },
          },
        },
      },
    ]);
    // A case id or memo type that is not one, or no text, is never sent.
    const refused: [string, string, string][] = [
      ['1150073 or 1=1', 'Problem', 'Hej.'],
      ['1150073', 'Problem;', 'Hej.'],
      ['1150073', 'Problem', '  '],
    ];
    for (const [id, type, note] of refused)
      await expect(api.cases.addToMemo!(id, type, note)).rejects.toThrow(SourceUnavailable);
    expect(sent).toHaveLength(1);
  });

  test('nobody comments on a case they did not report, and nothing is written', async () => {
    const pob = memoPob();
    const { registry } = on(pob.source);
    // Hassan did not report 48211, and Mikael handles it: neither is told it exists.
    for (const who of [hassan, mikael])
      await expect(send(registry, who, '48211', 'Felkoden är E07.', 'op-' + who.userName)).rejects.toThrow(NO_REQUEST);
    // A case of a type Clew may not read is nobody's.
    await expect(send(registry, hillevi, '00317', 'Hej.', 'op-hr')).rejects.toThrow(NO_REQUEST);
    expect(pob.writes).toEqual([]);
  });

  test('a closed case takes no comment: nobody at the desk works on it any more', async () => {
    const pob = memoPob();
    const { registry } = on(pob.source);
    const closed =
      'Ärendet är avslutat och tar inte emot kommentarer. Gör en ny felanmälan eller beställning om något behöver göras.';
    // 48007 is Hillevi's, and solved. "Det här händer" says so before anything is sent, and the comment is refused.
    await expect(
      registry.run(
        hillevi,
        'servicedesk.commentEffect',
        { ref: rref('48007'), text: 'Det är trasigt igen.' },
        as('hillevi'),
      ),
    ).rejects.toThrow(closed);
    await expect(send(registry, hillevi, '48007', 'Det är trasigt igen.', 'op-closed')).rejects.toThrow(closed);
    expect(pob.writes).toEqual([]);
  });
});
