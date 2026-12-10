import { Registry } from '../registry';
import { describe, expect, test } from 'bun:test';
import type { Actor } from '../../packages/connectors/src/index';
import { checkConnector } from '../../packages/connectors/src/check';
import {
  manifestProblems,
  parseManifest,
  remoteConnector,
  type FetchLike,
  type SettingsAnswer,
} from '../../packages/connectors/src/remote';
import { createConnector } from '../../connectors/billing/connector.mjs';
import {
  createFixtureRecords,
  FIXTURE_CUSTOMERS,
  SourceRefused,
  SourceUnavailable,
  type BillingSource,
} from '../../connectors/billing/records.mjs';
import { customersFrom } from '../../connectors/billing/customers.mjs';
import { createBillingPreprocessor } from '../../connectors/billing/billingpreprocessor.mjs';
import { gatewaySettings, overGateway, type GatewayGiven } from '../../connectors/billing/gateway.mjs';
import { createService } from '../../connectors/billing/service.mjs';
import { assertionFor, installationAssertionFor, testJwks } from '../connector-authority';

/** The billing connector over the protocol: Lön och pension's records that wait for attest, decided one by one. */
const secret = 'test-secret-test-secret';
const lena: Actor = {
  id: 'lena',
  name: 'Lena Lönesson',
  unitId: 'unit-lop',
  unitLabel: 'Lön och pension',
  role: 'employee',
  userName: 'len01les',
};
const unnamed: Actor = { ...lena, id: 'unnamed', userName: undefined };
type Result = {
  headline: string;
  undoCapability?: string;
  undoInput?: { refs: string[]; references: Record<string, string> };
  rows: Array<{ ref: string; outcome: string; detail: string }>;
};
const NEW = ['6b1f3c1e-2a51-4d1e-9a3e-0c5a7d2e9b01', '9c2d4e5f-3b62-4e2f-8b4f-1d6b8e3f0c12'].map(id => 'billing:' + id);
const APPROVED = 'billing:c5071829-6e95-4152-9e72-40aeb1623f45';

function stack(source: BillingSource = createFixtureRecords({ today: () => '2026-11-24' }), errandLink?: string) {
  const service = createConnector({
    jwks: testJwks,
    secret,
    source,
    errandLink,
    customers: FIXTURE_CUSTOMERS,
    clock: () => new Date('2026-11-24T09:00:00+01:00'),
  });
  const connectorFetch: FetchLike = (input, init) => service.handle(new Request(input, init));
  const registry = new Registry();
  registry.register(
    remoteConnector(parseManifest(service.manifest, 'billing'), {
      url: 'http://billing',
      key: secret,
      assert: assertionFor('billing', secret),
      fetch: connectorFetch,
    }),
  );
  return { registry, connectorFetch, source, manifest: service.manifest };
}

describe('the billing connector', () => {
  test('the manifest is valid and passes the conformance check', async () => {
    const { connectorFetch, manifest } = stack(undefined, 'https://draken.example.invalid/arende/{errandNumber}');
    expect(manifestProblems(manifest, 'billing')).toEqual([]);
    const sign = (key: string) => assertionFor('billing', key);
    const report = await checkConnector({
      key: secret,
      url: 'http://billing',
      id: 'billing',
      assert: sign(secret),
      assertForeign: sign('another-secret-entirely'),
      fetch: connectorFetch,
    });
    expect(report.findings.filter(f => f.level === 'fail')).toEqual([]);
    expect(report.ok).toBe(true);
  });

  test('the scan gives one card with the waiting records as items, each named as Draken lists it, reviewed one at a time', async () => {
    const { registry } = stack();
    const [draft] = await registry.scan(lena);
    expect(draft!.topic).toBe('billing:records');
    expect(draft!.title).toMatch(/^Attestera 4 fakturor, 21\s374\skr$/);
    expect(draft!.deadline).toBe('2026-12-15');
    expect(draft!.items!.map(i => i.selected)).toEqual([false, false, false, false]);
    expect(draft!.items![0]!.label).toMatch(/^Extra löneutbetalning - Direktinsättning · 12\s500\skr$/);
    expect(draft!.items![0]!.detail).toMatch(
      /^Chef Per Holm · Vård- och omsorgsförvaltningen · 1 × 12\s500\skr · Ärende LoP-26110142$/,
    );
    expect(draft!.items![1]!.detail).toMatch(
      /^Chef Maria Sundin · Barn- och utbildningsförvaltningen · 2 × 1\s850\skr \+ Utvecklingskostnad 2% · /,
    );
    expect(draft!.items![2]!.detail).toMatch(/^Chef Jonas Ek · Kommunledningskontoret · 3 × 300\skr · /);
    expect(draft!.actions.map(a => [a.capability, a.role, !!a.confirm, a.review, a.preview])).toEqual([
      ['billing.approve', 'primary', false, 'each', 'billing.preview'],
      ['billing.reject', 'secondary', true, undefined, undefined],
    ]);
    // Clew refuses an observation whose scope is not the assignment it scanned (`stale-observation`).
    const observed = await registry.scanOne(lena, 'billing');
    expect(observed.observation).toMatchObject({ scope: 'unit-lop:employee', completeness: 'complete' });
  });

  test('the preview draws the record as one page, with its customer, its manager and its rows', async () => {
    const { registry } = stack();
    const out = await registry.run<{ title: string; mediaType: string; data: string }>(lena, 'billing.preview', {
      ref: NEW[1]!,
    });
    expect(out.title).toBe('Extra löneutbetalning - Systemet · LoP-26110198');
    expect(out.mediaType).toBe('image/svg+xml');
    const svg = Buffer.from(out.data, 'base64').toString('utf8');
    for (const text of ['Kommunledningskontoret', 'Jonas Ek', 'Ärende LoP-26110198', 'ansvar 15400', 'Att debitera'])
      expect(svg).toContain(text);
    expect(svg).not.toContain('<script');
    expect(svg).toContain('aria-label="Faktureringsunderlag: Extra löneutbetalning - Systemet');
    await expect(registry.run(lena, 'billing.preview', { ref: 'billing:0000' })).rejects.toThrow(/finns inte/);
  });

  test('the customer table is per type, since internal and external numbers overlap, and a wrong table stops the start', () => {
    const table = customersFrom('{"INTERNAL":{"15":"Servicecenter"},"EXTERNAL":{"15":"SKIFU"}}');
    expect(table).toEqual({ INTERNAL: { 15: 'Servicecenter' }, EXTERNAL: { 15: 'SKIFU' } });
    expect(customersFrom(undefined)).toEqual({ INTERNAL: {}, EXTERNAL: {} });
    expect(() => customersFrom('{"PRIVATE":{}}')).toThrow(/unknown type/);
    expect(() => customersFrom('{"INTERNAL":{"10":""}}')).toThrow(/needs a name/);
    expect(() => customersFrom('not json')).toThrow(/valid JSON/);
  });

  test('attest writes the decision as Draken does, reads it back, and the undo puts it back to wait with the reference it had', async () => {
    const source = createFixtureRecords({ today: () => '2026-11-24' });
    const { registry } = stack(source);
    const result = await registry.run<Result>(lena, 'billing.approve', { refs: NEW }, { operationId: 'op-1' });
    expect(result.rows.map(r => r.outcome)).toEqual(['done', 'done']);
    expect(result.headline).toBe('2 fakturor attesterade.');
    const after = await source.get('len01les', NEW[0]!.slice('billing:'.length));
    expect(after).toMatchObject({ status: 'APPROVED', approvedBy: 'Lena Lönesson' });
    expect(after.invoice.ourReference).toBe('Lena Lönesson');
    expect(source.calls.every(c => c.userName === 'len01les')).toBe(true);
    // The same operation again gets the first answer and changes nothing.
    expect(await registry.run<Result>(lena, 'billing.approve', { refs: NEW }, { operationId: 'op-1' })).toEqual(result);
    // A new decision on an attested record is refused with who decided.
    const again = await registry.run<Result>(lena, 'billing.approve', { refs: [NEW[0]!] });
    expect(again.rows[0]).toMatchObject({
      outcome: 'failed',
      detail: 'Fakturan är redan attesterad av Lena Lönesson.',
    });
    expect((await registry.scan(lena))[0]!.items).toHaveLength(2);

    expect(result.undoCapability).toBe('billing.reopen');
    const undo = await registry.run<Result>(lena, 'billing.reopen', result.undoInput!);
    expect(undo.rows.map(r => r.outcome)).toEqual(['done', 'done']);
    const back = await source.get('len01les', NEW[0]!.slice('billing:'.length));
    expect(back.status).toBe('NEW');
    expect(back.invoice.ourReference).toBe('Lön och pension');
    expect((await registry.scan(lena))[0]!.items).toHaveLength(4);
    // What the source keeps is its own (D143 item 2): BillingPreprocessor never clears who attested first, and does
    // not write it again when another person attests the record after the undo.
    expect(back.approvedBy).toBe('Lena Lönesson');
    const other = { ...lena, id: 'person-other', name: 'Otto Andersson', userName: 'ott01and' };
    await registry.run<Result>(other, 'billing.approve', { refs: [NEW[0]!] });
    const second = await source.get('ott01and', NEW[0]!.slice('billing:'.length));
    expect(second).toMatchObject({ status: 'APPROVED', approvedBy: 'Lena Lönesson', approved: after.approved });
    expect(second.invoice.ourReference).toBe('Otto Andersson');
  });

  test('reject is its own decision, and a record that has left for the economy system cannot be undone', async () => {
    const source = createFixtureRecords({ today: () => '2026-11-24' });
    const { registry } = stack(source);
    const rejected = await registry.run<Result>(lena, 'billing.reject', { refs: [NEW[1]!] });
    expect(rejected.headline).toBe('1 faktura avslagen.');
    expect((await source.get('len01les', NEW[1]!.slice(8))).status).toBe('REJECTED');
    const approved = await registry.run<Result>(lena, 'billing.approve', { refs: [NEW[0]!] });
    source.transfer();
    const undo = await registry.run<Result>(lena, 'billing.reopen', approved.undoInput!);
    expect(undo.rows[0]).toMatchObject({ outcome: 'failed' });
    expect(
      (await registry.run<Result>(lena, 'billing.approve', { refs: [APPROVED, 'billing:0000'] })).rows.map(r => [
        r.outcome,
        r.detail,
      ]),
    ).toEqual([
      ['failed', 'Fakturan är redan överförd till ekonomisystemet.'],
      ['failed', 'Finns inte i Lön och pension.'],
    ]);
  });

  test('a write whose answer is missing is unknown, and the lookup settles it from the source', async () => {
    const fixture = createFixtureRecords({ today: () => '2026-11-24' });
    let lose = true;
    const source: BillingSource = {
      ...fixture,
      async put(userName, record) {
        const written = await fixture.put(userName, record);
        if (lose) throw new SourceUnavailable('The answer was lost.');
        return written;
      },
    };
    const { registry } = stack(source);
    const result = await registry.run<Result>(lena, 'billing.approve', { refs: [NEW[0]!] }, { operationId: 'op-u' });
    expect(result.rows[0]!.outcome).toBe('unknown');
    lose = false;
    const looked = await registry.run<{ found: boolean; result: Result }>(lena, 'billing.lookup', {
      operationId: 'op-u',
    });
    expect(looked.found).toBe(true);
    expect(looked.result.rows[0]!.outcome).toBe('done');
    expect(
      await registry.run<{ found: boolean }>({ ...lena, id: 'someone-else' }, 'billing.lookup', {
        operationId: 'op-u',
      }),
    ).toEqual({ found: false });
  });

  test('a write the source knows never left is failed, not unknown: nothing was sent and there is nothing to look up', async () => {
    const fixture = createFixtureRecords({ today: () => '2026-11-24' });
    const source: BillingSource = {
      ...fixture,
      async put() {
        throw Object.assign(new SourceUnavailable('No token.'), { sent: false as const });
      },
    };
    const { registry } = stack(source);
    const result = await registry.run<Result>(lena, 'billing.approve', { refs: [NEW[0]!] });
    expect(result.rows[0]).toMatchObject({
      outcome: 'failed',
      detail: 'Lön och pension svarar inte. Inget skickades.',
    });
    expect((await fixture.get('len01les', NEW[0]!.slice('billing:'.length))).status).toBe('NEW');
    // The undo of a decided record likewise: failed, and said to have changed nothing.
    const undone = await registry.run<Result>(lena, 'billing.reopen', { refs: [APPROVED], references: {} });
    expect(undone.rows[0]).toMatchObject({ outcome: 'failed', detail: 'Lön och pension svarar inte. Inget ändrades.' });
  });

  test('a write the source refuses is failed, not unknown, and a record that takes no change any more says why', async () => {
    const fixture = createFixtureRecords({ today: () => '2026-11-24' });
    let refusal = new SourceRefused('BillingPreprocessor refused the change: 400');
    const source: BillingSource = {
      ...fixture,
      async put() {
        throw refusal;
      },
    };
    const { registry } = stack(source);
    const refused = await registry.run<Result>(lena, 'billing.approve', { refs: [NEW[0]!] }, { operationId: 'op-r' });
    expect(refused.rows[0]).toMatchObject({ outcome: 'failed', detail: 'Lön och pension tog inte emot beslutet.' });
    expect(refused.headline).not.toContain('väntar på svar');
    expect(refused.undoCapability).toBeUndefined();
    // Nothing is left to look up: the row is settled, and reading the operation back leaves it failed.
    const looked = await registry.run<{ found: boolean; result: Result }>(lena, 'billing.lookup', {
      operationId: 'op-r',
    });
    expect(looked.result.rows[0]!.outcome).toBe('failed');

    // The API's 405 (4.6): the record is invoiced or its transfer date is reached, and deciding again will not help.
    const closed =
      'Fakturan kan inte längre ändras i Lön och pension: den är överförd, eller så är överföringsdatumet nått.';
    refusal = Object.assign(new SourceRefused('BillingPreprocessor refused the change: 405'), {
      closed: true as const,
    });
    const late = await registry.run<Result>(lena, 'billing.approve', { refs: [NEW[1]!] });
    expect(late.rows[0]).toMatchObject({ outcome: 'failed', detail: closed });
    const undone = await registry.run<Result>(lena, 'billing.reopen', { refs: [APPROVED], references: {} });
    expect(undone.rows[0]).toMatchObject({ outcome: 'failed', detail: closed });
    expect((await fixture.get('len01les', NEW[1]!.slice('billing:'.length))).status).toBe('NEW');
  });

  test('a person without a user name reads nothing and decides nothing, and an outage is not an empty list', async () => {
    const { registry } = stack();
    await expect(registry.run(unnamed, 'billing.records', {})).rejects.toThrow(/användarnamn/);
    const decided = await registry.run<Result>(unnamed, 'billing.approve', { refs: [NEW[0]!] });
    expect(decided.rows[0]!.outcome).toBe('failed');
    const down = stack(createFixtureRecords({ fault: 'unavailable' }));
    await expect(down.registry.run(lena, 'billing.records', {})).rejects.toThrow(/svarar inte/);
    const decidedDown = await down.registry.run<Result>(lena, 'billing.approve', { refs: [NEW[0]!] });
    expect(decidedDown.rows[0]).toMatchObject({
      outcome: 'failed',
      detail: 'Lön och pension svarar inte. Inget skickades.',
    });
  });

  test('the record names its manager and customer, and the link leads to its errand', async () => {
    const { registry } = stack(undefined, 'https://draken.example.invalid/arende/{errandNumber}');
    const record = await registry.run<{ chef: string; customer: string; status: string; lines: unknown[] }>(
      lena,
      'billing.record',
      { ref: NEW[0]! },
    );
    expect(record).toMatchObject({ chef: 'Tove Lind', customer: 'Kommunledningskontoret', status: 'Väntar på attest' });
    expect(record.lines).toHaveLength(1);
    expect(await registry.run(lena, 'billing.open', { ref: NEW[0]! })).toEqual({
      url: 'https://draken.example.invalid/arende/LoP-26110214',
    });
  });
});

describe('BillingPreprocessor behind the gateway', () => {
  test('a token from the client credentials, the person in X-Sent-By, and only the category', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const record = {
      id: 'abc-1',
      category: 'SALARY_AND_PENSION',
      status: 'NEW',
      type: 'INTERNAL',
      created: '2026-11-02T09:00:00Z',
      recipient: { organizationName: 'Kommunstyrelsekontoret' },
      extraParameters: { errandNumber: 'LoP-1' },
      invoice: {
        description: 'Extra utbetalning',
        totalAmount: 306,
        invoiceRows: [
          { descriptions: ['Ärendenummer: LoP-1'], quantity: '1', costPerUnit: 300, totalAmount: 300 },
          {
            descriptions: ['Utvecklingskostnad 2%'],
            quantity: 1,
            costPerUnit: 6,
            totalAmount: 6,
            detailedDescriptions: [''],
          },
        ],
      },
    };
    const fetch = async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      if (url.endsWith('/token')) return Response.json({ access_token: 'gateway-token', expires_in: 3600 });
      if (url.includes('/billingrecords/other'))
        return Response.json({ ...record, id: 'other', category: 'MEX_INVOICE' });
      if (init.method === 'PUT') return new Response(null, { status: 204 });
      if (url.includes('/billingrecords/abc-1')) return Response.json(record);
      return Response.json({ content: [record, { ...record, id: 'x', category: 'MEX_INVOICE' }], last: true });
    };
    const api = createBillingPreprocessor({
      url: 'https://gateway.example.invalid/billingpreprocessor/4.5',
      tokenUrl: 'https://gateway.example.invalid/token',
      clientId: 'clew',
      clientSecret: 'client-secret',
      municipalityId: '2281',
      fetch,
    });
    expect((await api.list('len01les')).map(r => r.id)).toEqual(['abc-1']);
    const listed = calls.find(c => c.url.includes('/2281/billingrecords?'))!;
    expect(decodeURIComponent(listed.url)).toContain("filter=category:'SALARY_AND_PENSION' and status:'NEW'");
    expect(listed.init.headers).toMatchObject({
      authorization: 'Bearer gateway-token',
      'x-sent-by': 'type=adAccount; len01les',
    });
    await expect(api.get('len01les', 'other')).rejects.toThrow();
    expect(await api.put('len01les', { ...record, status: 'APPROVED', approvedBy: 'Lena Lestander' })).toBeNull();
    // Written as Draken shapes it: what the API computes or owns is left out, the rest goes as it was read.
    expect(JSON.parse(String(calls.find(c => c.init.method === 'PUT')!.init.body))).toEqual({
      category: 'SALARY_AND_PENSION',
      type: 'INTERNAL',
      status: 'APPROVED',
      approvedBy: 'Lena Lestander',
      extraParameters: { errandNumber: 'LoP-1' },
      invoice: {
        description: 'Extra utbetalning',
        invoiceRows: [
          { descriptions: ['Ärendenummer: LoP-1'], quantity: 1, costPerUnit: 300, detailedDescriptions: [] },
          { descriptions: ['Utvecklingskostnad 2%'], quantity: 1, costPerUnit: 6, detailedDescriptions: [] },
        ],
      },
    });
    expect(calls.filter(c => c.url.endsWith('/token'))).toHaveLength(1);
    await expect(api.list('not an account')).rejects.toThrow();
  });

  test('a call that gets no token is known not to have been sent', async () => {
    const sent: string[] = [];
    const api = createBillingPreprocessor({
      url: 'https://gateway.example.invalid/billingpreprocessor/4.5',
      tokenUrl: 'https://gateway.example.invalid/token',
      clientId: 'clew',
      clientSecret: 'a-secret-the-gateway-has-withdrawn',
      municipalityId: '2281',
      fetch: async url => {
        sent.push(url);
        return new Response('{"error":"invalid_client"}', { status: 401 });
      },
    });
    const refused = await api
      .put('len01les', { id: 'abc-1', category: 'SALARY_AND_PENSION', status: 'APPROVED' })
      .catch(error => error);
    expect(refused).toBeInstanceOf(SourceUnavailable);
    expect(refused).toMatchObject({ sent: false, reason: 'credentials', status: 401 });
    expect(sent).toEqual(['https://gateway.example.invalid/token']);
  });

  test('a change the API answers 405 is refused, not unknown: the record is invoiced or its transfer date is reached', async () => {
    const api = createBillingPreprocessor({
      url: 'https://gateway.example.invalid/billingpreprocessor/4.5',
      tokenUrl: 'https://gateway.example.invalid/token',
      clientId: 'clew',
      clientSecret: 'a-secret',
      municipalityId: '2281',
      fetch: async url =>
        url.endsWith('/token')
          ? Response.json({ access_token: 'a-token', expires_in: 3600 })
          : Response.json(
              { title: 'Method Not Allowed', status: 405, detail: 'The transfer date has passed.' },
              { status: 405 },
            ),
    });
    const refused = await api
      .put('len01les', { id: 'abc-1', category: 'SALARY_AND_PENSION', status: 'NEW' })
      .catch(error => error);
    expect(refused).toBeInstanceOf(SourceRefused);
    expect(refused.message).toContain('405');
    expect(refused.closed).toBe(true);
    expect(refused.sent).toBeUndefined();
  });
});

/**
 * The gateway's address and client credentials as settings (D167): what the deployment does not state, an administrator
 * gives on Clew's page. The connector over a made-up gateway, behind the wrapper it serves its settings through, called
 * by the real registry and transport.
 */
describe('the gateway given as settings', () => {
  const GATEWAY = 'https://gateway.example.invalid';
  const VALUES = {
    'billing.url': GATEWAY + '/billingpreprocessor/4.5',
    'billing.tokenUrl': GATEWAY + '/token',
    'billing.clientId': 'clew-billing',
    'billing.clientSecret': 'a-made-up-client-secret',
  };
  const waitingRecord = {
    id: 'abc-1',
    category: 'SALARY_AND_PENSION',
    status: 'NEW',
    type: 'INTERNAL',
    created: '2026-11-02T09:00:00Z',
    extraParameters: { errandNumber: 'LoP-1' },
    invoice: {
      description: 'Extra utbetalning',
      totalAmount: 300,
      invoiceRows: [{ descriptions: ['Ärendenummer: LoP-1'], quantity: 1, costPerUnit: 300, totalAmount: 300 }],
    },
  };
  const token = () => Response.json({ access_token: 'gateway-token', expires_in: 3600 });

  /** A connector that waits for what `given` (the deployment) leaves out, and the gateway it will call. */
  function waiting(given: GatewayGiven = {}, tokenAnswer: () => Response | Promise<Response> = token) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    // The gateway's one record, as BillingPreprocessor holds it: a write changes it, a read answers what it is now.
    let held: Record<string, unknown> = structuredClone(waitingRecord);
    const gateway = overGateway({
      given,
      municipalityId: '2281',
      checkMs: 200,
      fetch: async (url, init = {}) => {
        calls.push({ url, init });
        if (new URL(url).pathname === '/token') return tokenAnswer();
        if (init.method === 'PUT') {
          held = { ...held, ...JSON.parse(String(init.body)) };
          return new Response(null, { status: 204 });
        }
        return url.includes('/billingrecords/')
          ? Response.json(held)
          : Response.json({ content: held.status === 'NEW' ? [held] : [], last: true });
      },
    });
    // What server.mjs serves: the connector behind the wrapper that waits for its settings.
    const service = createService({
      jwks: testJwks,
      secret,
      source: gateway.source,
      customers: FIXTURE_CUSTOMERS,
      clock: () => new Date('2026-11-24T09:00:00+01:00'),
      settings: gateway,
    });
    const connectorFetch: FetchLike = (input, init) => service.handle(new Request(input, init));
    const answers: SettingsAnswer[] = [];
    /** Clew with these values saved for the connector under `revision`. */
    const clewHolding = (values: Record<string, string>, revision: string) => {
      const registry = new Registry();
      registry.register(
        remoteConnector(parseManifest(service.manifest, 'billing'), {
          url: 'http://billing',
          key: secret,
          assert: assertionFor('billing', secret),
          installation: installationAssertionFor('billing', secret),
          settings: { revision, complete: true, values: () => values, answered: answer => answers.push(answer) },
          fetch: connectorFetch,
        }),
      );
      return registry;
    };
    const tokenCalls = () => calls.filter(c => new URL(c.url).pathname === '/token');
    return { gateway, service, calls, tokenCalls, answers, clewHolding };
  }

  test('each of the four the deployment does not state is a setting, and what it does state is still checked at the start', () => {
    const all = gatewaySettings({});
    expect(all.map(s => [s.key, s.kind, s.required])).toEqual([
      ['billing.url', 'url', true],
      ['billing.tokenUrl', 'url', true],
      ['billing.clientId', 'text', true],
      ['billing.clientSecret', 'secret', true],
    ]);
    // The secret is sent to the token address alone, so that is the address Clew keeps it for.
    expect(all[3]!.belongsTo).toBe('billing.tokenUrl');
    const { service } = waiting();
    expect(manifestProblems(service.manifest, 'billing')).toEqual([]);
    // A deployment that states everything declares nothing; one that states the token address keeps the secret to it.
    expect(
      gatewaySettings({
        url: VALUES['billing.url'],
        tokenUrl: VALUES['billing.tokenUrl'],
        clientId: 'a',
        clientSecret: 'b',
      }),
    ).toEqual([]);
    expect(gatewaySettings({ tokenUrl: VALUES['billing.tokenUrl'] }).map(s => [s.key, s.belongsTo])).toEqual([
      ['billing.url', undefined],
      ['billing.clientId', undefined],
      ['billing.clientSecret', undefined],
    ]);
    // What the deployment states is checked when the connector starts, whether or not the rest is given.
    expect(() => overGateway({ given: {} })).toThrow('BILLING_MUNICIPALITY_ID');
    expect(() => overGateway({ given: { url: 'http://gateway.example.invalid/api' }, municipalityId: '2281' })).toThrow(
      'BILLING_URL',
    );
    // A secret of the deployment's is never sent to an address typed in Clew.
    expect(() => overGateway({ given: { clientSecret: 'stated' }, municipalityId: '2281' })).toThrow(
      'BILLING_TOKEN_URL',
    );
  });

  test('the connector answers nobody until Clew has handed the settings over, then reads through the gateway with them', async () => {
    const w = waiting();
    const call = (headers: Record<string, string>) =>
      w.service.handle(new Request('http://billing/clew/scan', { method: 'POST', headers, body: '{}' }));
    expect((await call({ 'x-clew-connector-key': secret })).status).toBe(428);
    expect((await call({})).status).toBe(401);
    expect(w.calls).toEqual([]);

    // The first call names a revision the connector does not hold: Clew hands the values over and calls again.
    const [draft] = await w.clewHolding(VALUES, 'r1').scan(lena);
    expect(draft!.title).toBe('Attestera en faktura, 300 kr');
    expect(w.answers).toEqual([{ state: 'applied', problems: [] }]);
    // One token, fetched with the credentials given, from the address given; the records from the other address.
    expect(w.tokenCalls()).toHaveLength(1);
    expect(w.tokenCalls()[0]!.url).toBe(VALUES['billing.tokenUrl']);
    expect(w.tokenCalls()[0]!.init.headers).toMatchObject({
      authorization: 'Basic ' + Buffer.from('clew-billing:a-made-up-client-secret').toString('base64'),
    });
    const listed = w.calls.find(c => c.url.includes('/billingrecords'))!;
    expect(listed.url.startsWith(VALUES['billing.url'] + '/2281/billingrecords?')).toBe(true);
    expect(listed.init.headers).toMatchObject({
      authorization: 'Bearer gateway-token',
      'x-sent-by': 'type=adAccount; len01les',
    });

    // A secret given anew is a new revision: the connector is handed it and fetches its next token with it.
    await w.clewHolding({ ...VALUES, 'billing.clientSecret': 'the-next-secret' }, 'r2').scan(lena);
    expect(w.tokenCalls()).toHaveLength(2);
    expect(w.tokenCalls()[1]!.init.headers).toMatchObject({
      authorization: 'Basic ' + Buffer.from('clew-billing:the-next-secret').toString('base64'),
    });
  });

  test('the connector is built once: a decision it sent is remembered through a change of settings', async () => {
    const w = waiting();
    const ref = 'billing:' + waitingRecord.id;
    const first = await w
      .clewHolding(VALUES, 'r1')
      .run<Result>(lena, 'billing.approve', { refs: [ref] }, { operationId: 'op-1' });
    expect(first.rows.map(r => r.outcome)).toEqual(['done']);
    const writes = () => w.calls.filter(c => c.init.method === 'PUT').length;
    expect(writes()).toBe(1);
    // The same operation after the secret was changed gets the first answer, and nothing is written again.
    const again = await w
      .clewHolding({ ...VALUES, 'billing.clientSecret': 'the-next-secret' }, 'r2')
      .run<Result>(lena, 'billing.approve', { refs: [ref] }, { operationId: 'op-1' });
    expect(again).toEqual(first);
    expect(writes()).toBe(1);
    expect(w.answers.map(a => a.state)).toEqual(['applied', 'applied']);
  });

  test('what the gateway says about the values refuses them at the right field: the application, or the token address', async () => {
    const oauth = (error: string) => () => Response.json({ error }, { status: 400 });
    // A wrong secret may be said with 400 too; only then, and on 401, are the credentials the ones refused.
    expect((await waiting({}, oauth('invalid_client')).gateway.apply(VALUES)).problems.map(p => p.key)).toEqual([
      'billing.clientSecret',
    ]);
    // An application that may not fetch a token with client credentials is not a wrong secret.
    for (const error of ['unauthorized_client', 'unsupported_grant_type']) {
      const answer = await waiting({}, oauth(error)).gateway.apply(VALUES);
      expect(answer.applied).toBeUndefined();
      expect(answer.problems.map(p => p.key)).toEqual(['billing.clientId']);
      expect(answer.problems[0]!.message).toContain('Client Credentials');
    }
    // An address that answers well, and with no token, is not a token address: a page, or JSON without one.
    for (const page of [
      () => new Response('<html>Portal</html>', { headers: { 'content-type': 'text/html' } }),
      () => Response.json({ status: 'ok' }),
    ]) {
      const w = waiting({}, page);
      const answer = await w.gateway.apply(VALUES);
      expect(answer.applied).toBeUndefined();
      expect(answer.problems.map(p => p.key)).toEqual(['billing.tokenUrl']);
      expect(answer.problems[0]!.message).toContain('inte med en token');
      await expect(w.gateway.source.list('len01les')).rejects.toBeInstanceOf(SourceUnavailable);
    }
    // A redirect is never followed, and any other error of the gateway's own is said with its status: applied.
    for (const [status, body] of [
      [302, null],
      [400, '{"error":"invalid_request"}'],
      [503, 'Maintenance'],
    ] as const) {
      const answer = await waiting({}, () => new Response(body, { status })).gateway.apply(VALUES);
      expect(answer.applied).toBe(true);
      expect(answer.problems.map(p => p.key)).toEqual(['billing.tokenUrl']);
      expect(answer.problems[0]!.message).toContain('status ' + status);
    }
  });

  test('credentials the gateway refuses refuse the settings, and a gateway that does not answer is a warning beside applied ones', async () => {
    const refusing = waiting({}, () => new Response('{"error":"invalid_client"}', { status: 401 }));
    expect(await refusing.gateway.apply(VALUES)).toEqual({
      problems: [{ key: 'billing.clientSecret', message: 'Gatewayen godtar inte klient-id:t och hemligheten.' }],
    });
    // Nothing is applied: the source still answers nobody.
    await expect(refusing.gateway.source.list('len01les')).rejects.toBeInstanceOf(SourceUnavailable);
    // Said at the setting an administrator can change: the client id, when the secret is the deployment's.
    const stated = waiting(
      { tokenUrl: VALUES['billing.tokenUrl'], clientSecret: 'stated' },
      () => new Response(null, { status: 401 }),
    );
    expect((await stated.gateway.apply(VALUES)).problems.map(p => p.key)).toEqual(['billing.clientId']);

    const silent = waiting({}, () => Promise.reject(new Error('no route')));
    const applied = await silent.gateway.apply(VALUES);
    expect(applied.applied).toBe(true);
    expect(applied.problems.map(p => p.key)).toEqual(['billing.tokenUrl']);
    expect(applied.problems[0]!.message).toContain('svarade inte');
    // An address that answers, but not with a token: applied, with the status said.
    const wrongPath = waiting({}, () => new Response('Not found', { status: 404 }));
    expect((await wrongPath.gateway.apply(VALUES)).problems[0]!.message).toContain('status 404');
    // No message carries a value.
    for (const answer of [await refusing.gateway.apply(VALUES), applied])
      for (const problem of answer.problems)
        for (const value of Object.values(VALUES)) expect(problem.message).not.toContain(value);
  });

  test('the secret and the token it buys are kept to one host, and an address or a client id of the wrong form is said at its field', async () => {
    const elsewhere = 'https://elsewhere.example.invalid/billingpreprocessor/4.5';
    const w = waiting();
    // The token would go to another host than the one the secret was given for.
    expect((await w.gateway.apply({ ...VALUES, 'billing.url': elsewhere })).problems.map(p => p.key)).toEqual([
      'billing.url',
    ]);
    // Against an address the deployment states, the one typed in Clew is the one refused.
    const tokenStated = waiting({ tokenUrl: VALUES['billing.tokenUrl'] });
    expect((await tokenStated.gateway.apply({ ...VALUES, 'billing.url': elsewhere })).problems.map(p => p.key)).toEqual(
      ['billing.url'],
    );
    const urlStated = waiting({ url: VALUES['billing.url'] });
    expect(
      (
        await urlStated.gateway.apply({ ...VALUES, 'billing.tokenUrl': 'https://elsewhere.example.invalid/token' })
      ).problems.map(p => p.key),
    ).toEqual(['billing.tokenUrl']);
    // Plain http, a user name in the address, and a client id that cannot go in the token call.
    expect(
      (
        await w.gateway.apply({
          'billing.url': 'http://gateway.example.invalid/billingpreprocessor/4.5',
          'billing.tokenUrl': 'https://someone:word@gateway.example.invalid/token',
          'billing.clientId': 'clew:billing',
          'billing.clientSecret': 'x',
        })
      ).problems.map(p => p.key),
    ).toEqual(['billing.url', 'billing.tokenUrl', 'billing.clientId']);
    // Plain http to the connector's own machine is the deployment's to state, never a value typed in Clew; and an
    // address with a query would have the record's path put after it.
    expect(
      (
        await w.gateway.apply({
          ...VALUES,
          'billing.url': VALUES['billing.url'] + '?version=4.5',
          'billing.tokenUrl': 'http://localhost:8080/token',
        })
      ).problems.map(p => p.key),
    ).toEqual(['billing.url', 'billing.tokenUrl']);
    expect(() =>
      overGateway({
        given: { url: 'http://localhost:8080/api', tokenUrl: 'http://localhost:8080/token' },
        municipalityId: '2281',
      }),
    ).not.toThrow();
    // None of it reached the gateway.
    expect([...w.calls, ...tokenStated.calls, ...urlStated.calls]).toEqual([]);
  });
});
