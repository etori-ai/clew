import { SCIM_EMPLOYMENT_SCHEMA } from '@clew/contracts';
import { describe, expect, test } from 'bun:test';
import { memoryProvisionStore } from '../../apps/server/src/modules/people/adapters/memory';
import { scimUsecases, staffUsecases } from '../../apps/server/src/modules/people/usecases';
import { scimRoutes } from '../../apps/server/src/routes/scim';

/**
 * `/scim/v2` as the directories send to it, over HTTP on the memory adapter. Every case here is a request that a
 * conforming or a common client sends (RFC 7643, RFC 7644; Microsoft Entra ID, Okta, a serializer that writes nulls)
 * and that the server once answered wrongly: it stored something else, said yes and did nothing, or answered 500.
 * They were found by the review of 2026-11-11 (`docs/reviews/2026-11-11-scim-full-review.md`).
 */
const USER = 'urn:ietf:params:scim:schemas:core:2.0:User',
  GROUP = 'urn:ietf:params:scim:schemas:core:2.0:Group',
  UNIT = 'urn:clew:params:scim:schemas:extension:unit:2.0:Group',
  PATCH = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
function app(authenticate?: () => never) {
  const store = memoryProvisionStore();
  let seq = 0,
    tick = 0;
  const scim = scimUsecases({
    store,
    // A second on for every reading, so that a change has a later time than what it changed.
    clock: () => new Date(Date.UTC(2026, 10, 9, 6, 0, tick++)),
    ids: () => 'id-' + ++seq,
    digest: token => 'digest:' + token,
  });
  store.state.provisioners.set('digest:tok', { id: 'mk', organisationId: 'org', label: 'Metakatalogen' });
  const logged: string[] = [];
  const hono = scimRoutes(authenticate ? { ...scim, authenticate } : scim, message => void logged.push(message));
  const call = (method: string, path: string, body?: unknown, authorization = 'Bearer tok') =>
    hono.request('https://clew.test' + path, {
      method,
      headers: { authorization, ...(body !== undefined ? { 'content-type': 'application/scim+json' } : {}) },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
  const json = async (method: string, path: string, body?: unknown, authorization?: string) => {
    const response = await call(method, path, body, authorization);
    return { status: response.status, body: response.status === 204 ? undefined : await response.json() };
  };
  const person = (n: number, extra: Record<string, unknown> = {}) => ({
    schemas: [USER],
    externalId: 'e-' + n,
    userName: 'user' + n,
    displayName: 'User ' + n,
    emails: [{ value: `user${n}@x.se`, type: 'work', primary: true }],
    active: true,
    ...extra,
  });
  const create = async (n: number, extra: Record<string, unknown> = {}) =>
    (await json('POST', '/Users', person(n, extra))).body.id as string;
  const patch = (path: string, ...Operations: unknown[]) => json('PATCH', path, { schemas: [PATCH], Operations });
  const group = async (body: Record<string, unknown>) =>
    (await json('POST', '/Groups', { schemas: [GROUP], ...body })).body.id as string;
  return { call, json, store, person, create, patch, group, logged };
}
describe('optional directory photos on a SCIM user', () => {
  const photo = { type: 'photo', value: 'https://directory.example.test/staff/portrait.jpg' };
  const thumb = { type: 'thumbnail', value: 'https://directory.example.test/staff/small.jpg' };
  test('discovery, projection, retryable additions and withdrawal describe the same references', async () => {
    const { json, person, patch, store, group } = app();
    expect((await json('GET', '/Schemas/' + USER)).body.attributes).toContainEqual(
      expect.objectContaining({ name: 'photos', multiValued: true, required: false }),
    );
    const created = await json('POST', '/Users', person(1, { Photos: [{ Value: photo.value }] }));
    expect(created).toMatchObject({ status: 201, body: { photos: [photo] } });
    const path = '/Users/' + created.body.id;
    await group({ externalId: 'unit:school', displayName: 'School', members: [{ value: created.body.id }] });
    const grant = structuredClone(store.state.grants.get(created.body.id));
    expect(grant).toMatchObject({ unitId: 'school', role: 'employee' });
    for (let retry = 0; retry < 2; retry++) {
      expect((await patch(path, { op: 'Add', path: USER + ':PHOTOS', value: [thumb] })).body.photos).toEqual([
        photo,
        thumb,
      ]);
    }
    expect((await json('GET', path + '?attributes=photos.value')).body.photos).toEqual([
      { value: photo.value },
      { value: thumb.value },
    ]);
    expect((await json('GET', path + '?excludedAttributes=photos')).body).not.toHaveProperty('photos');
    expect((await patch(path, { op: 'replace', value: { Photos: [thumb] } })).body.photos).toEqual([thumb]);
    expect((await patch(path, { op: 'remove', path: 'photos' })).body).not.toHaveProperty('photos');
    expect((await json('PUT', path, person(1, { photos: [photo] }))).body.photos).toEqual([photo]);
    expect((await json('PUT', path, person(1))).body).not.toHaveProperty('photos');
    expect(store.state.grants.get(created.body.id)).toEqual(grant);
    expect(JSON.stringify(store.state.audit)).not.toContain('directory.example.test');
  });
  test('a malformed reference or unsupported edit cannot replace a portrait or prevent deactivation', async () => {
    const { json, create, patch } = app();
    const path = '/Users/' + (await create(1, { photos: [photo] }));
    for (const value of [
      'http://directory.example.test/a',
      'data:image/png;base64,aaa',
      'https://user:pass@directory.example.test/a',
      photo.value + '#part',
      photo.value + 'x'.repeat(2048),
    ]) {
      expect(await patch(path, { op: 'replace', path: 'photos', value: [{ value }] })).toMatchObject({
        status: 400,
        body: { scimType: 'invalidValue' },
      });
    }
    expect(await patch(path, { op: 'remove', path: 'photos[type eq "photo"]' })).toMatchObject({
      status: 400,
      body: { scimType: 'invalidPath' },
    });
    expect(await patch(path, { op: 'remove', path: 'photos', value: [thumb] })).toMatchObject({
      status: 400,
      body: { scimType: 'invalidValue' },
    });
    expect(
      await patch(path, { op: 'add', path: 'photos', value: [thumb, { ...photo, value: thumb.value }] }),
    ).toMatchObject({ status: 400 });
    expect((await json('GET', path)).body.photos).toEqual([photo]);
    expect(
      await patch(path, { op: 'replace', value: { photos: [{ value: 'invalid' }], active: false } }),
    ).toMatchObject({
      status: 200,
      body: { active: false, photos: [photo] },
    });
  });
});
describe('phone numbers on a SCIM user', () => {
  const work = { type: 'work', value: '010-100 00 01' };
  const mobile = { type: 'mobile', value: '070-100 00 02' };
  test('discovery, create, read and full replacement preserve every category and several numbers of one type', async () => {
    const { json, person } = app();
    const schema = (await json('GET', '/Schemas/' + USER)).body;
    expect(schema.attributes).toContainEqual(
      expect.objectContaining({ name: 'phoneNumbers', multiValued: true, required: false }),
    );
    const created = await json(
      'POST',
      '/Users',
      person(1, {
        PhoneNumbers: [
          { Type: 'HOME', Value: 'private' },
          { value: 'untyped' },
          { Type: 'MOBILE', Value: mobile.value },
          work,
          { type: 'work', value: 'second' },
        ],
      }),
    );
    const all = [
      { type: 'home', value: 'private' },
      { type: 'other', value: 'untyped' },
      mobile,
      work,
      { type: 'work', value: 'second' },
    ];
    expect(created).toMatchObject({ status: 201, body: { phoneNumbers: all } });
    const path = '/Users/' + created.body.id;
    expect((await json('GET', path)).body.phoneNumbers).toEqual(all);
    expect((await json('GET', '/Users?attributes=phoneNumbers.value')).body.Resources[0].phoneNumbers).toEqual(
      all.map(({ value }) => ({ value })),
    );
    expect((await json('PUT', path, person(1, { phoneNumbers: [mobile] }))).body.phoneNumbers).toEqual([mobile]);
    expect((await json('PUT', path, person(1))).body).not.toHaveProperty('phoneNumbers');
    expect((await json('GET', path)).body).not.toHaveProperty('phoneNumbers');
  });
  test('patches can update one type, append to the list, replace it, or clear it', async () => {
    const { create, patch, json, store } = app();
    const id = await create(1, { phoneNumbers: [work] }),
      path = '/Users/' + id;
    const added = await patch(path, { op: 'Add', value: { phoneNumbers: [mobile] } });
    expect(added.body.phoneNumbers).toEqual([work, mobile]);
    expect(store.state.audit.at(-1)?.details).toEqual({
      changed: ['phoneNumbers'],
      userName: 'user1',
      externalId: 'e-1',
    });
    const audited = store.state.audit.length;
    await patch(
      path,
      { op: 'add', path: 'phoneNumbers', value: [mobile] },
      { op: 'remove', path: 'phoneNumbers[type eq "pager"]' },
    );
    expect(store.state.audit.length).toBe(audited);
    const changed = await patch(path, {
      op: 'replace',
      path: USER + ':PhoneNumbers[Type eq "Mobile"].Value',
      value: '070-100 00 03',
    });
    expect(changed.body.phoneNumbers).toEqual([work, { type: 'mobile', value: '070-100 00 03' }]);
    const removed = await patch(path, { op: 'remove', path: 'phoneNumbers[type eq "work"]' });
    expect(removed.body.phoneNumbers).toEqual([{ type: 'mobile', value: '070-100 00 03' }]);
    expect((await patch(path, { op: 'replace', value: { phoneNumbers: [work] } })).body.phoneNumbers).toEqual([work]);
    expect(
      (await patch(path, { op: 'replace', path: 'phoneNumbers[type eq "work"].value', value: null })).body,
    ).not.toHaveProperty('phoneNumbers');
    await patch(path, { op: 'add', path: 'phoneNumbers[type eq "mobile"]', value: { Value: mobile.value } });
    await patch(path, { op: 'remove', path: 'phoneNumbers' });
    expect((await json('GET', path)).body).not.toHaveProperty('phoneNumbers');
  });
  test('two numbers with the same category can be managed independently and reused in another category', async () => {
    const { patch, create, json } = app();
    const second = { type: 'work', value: '010-100 00 03' };
    const duty = { type: 'Jour', value: work.value };
    const path = '/Users/' + (await create(1, { phoneNumbers: [work, second, duty] }));
    await patch(path, { op: 'add', path: 'phoneNumbers', value: [second, mobile] });
    const result = await patch(path, { op: 'remove', path: `phoneNumbers[value eq "${second.value}"]` });
    expect(result.body.phoneNumbers).toEqual([work, duty, mobile]);
    await patch(path, { op: 'remove', path: 'phoneNumbers[type eq "jour"]' });
    expect((await json('GET', path)).body.phoneNumbers).toEqual([work, mobile]);
  });
  test('a number Clew cannot read is left out and refuses nobody, and one that is emptied is taken away', async () => {
    const { patch, json, person } = app();
    // The fields of a directory that holds no number for somebody: empty, null, a number, only space, far too long.
    const none = [
      { type: 'mobile', value: '' },
      { type: 'mobile', value: null },
      { type: 'work', value: 46701000002 },
      { value: '   ' },
      { type: 'work', value: '1'.repeat(513) },
      null,
      7,
    ];
    const created = await json('POST', '/Users', person(1, { phoneNumbers: [...none, mobile] }));
    expect(created).toMatchObject({ status: 201, body: { phoneNumbers: [mobile] } });
    const path = '/Users/' + created.body.id;
    expect(await json('PUT', path, person(1, { displayName: 'Renamed', phoneNumbers: none }))).toMatchObject({
      status: 200,
      body: { displayName: 'Renamed' },
    });
    expect((await json('GET', path)).body).not.toHaveProperty('phoneNumbers');
    // A number is kept as sent, less the space around it; a type that cannot be read is the one for those without.
    const read = await json(
      'PUT',
      path,
      person(1, {
        phoneNumbers: [
          { type: ' Mobile ', value: ' 070-100\t00 02 ' },
          { type: 5, value: '1' },
          { type: 'x'.repeat(80), value: '2' },
          { type: 'mobile', value: '070-100 00 02' },
        ],
      }),
    );
    expect(read.body.phoneNumbers).toEqual([
      mobile,
      { type: 'other', value: '1' },
      { type: 'x'.repeat(64), value: '2' },
    ]);
    // Emptied in the source: the number is taken away, by its type or by its value.
    await json('PUT', path, person(1, { phoneNumbers: [work, mobile] }));
    expect(
      (await patch(path, { op: 'replace', path: 'phoneNumbers[type eq "mobile"].value', value: '' })).body.phoneNumbers,
    ).toEqual([work]);
    expect(
      (await patch(path, { op: 'replace', path: `phoneNumbers[value eq "${work.value}"].value`, value: '  ' })).body,
    ).not.toHaveProperty('phoneNumbers');
    // Entra sends a person's first number of a type by its filter.
    expect(
      (await patch(path, { op: 'Add', path: 'phoneNumbers[type eq "mobile"].value', value: mobile.value })).body
        .phoneNumbers,
    ).toEqual([mobile]);
    // Clew holds a type and a value. A client can include a primary predicate when only one number matches.
    expect(
      (await patch(path, { op: 'replace', path: 'phoneNumbers[type eq "mobile"].display', value: 'Shown' })).body
        .phoneNumbers,
    ).toEqual([mobile]);
    expect(
      (
        await patch(path, {
          op: 'replace',
          path: 'phoneNumbers[type eq "mobile" and primary eq true].value',
          value: '070-9',
        })
      ).body.phoneNumbers,
    ).toEqual([{ type: 'mobile', value: '070-9' }]);
    expect(
      (await patch(path, { op: 'replace', path: 'phoneNumbers[type eq "mobile"].type', value: 'Jour' })).body
        .phoneNumbers,
    ).toEqual([{ type: 'Jour', value: '070-9' }]);
  });
  test('a primary predicate cannot choose among repeated types or shared values', async () => {
    const { create, json, patch } = app();
    const second = { ...mobile, value: '070-100 00 03' };
    const shared = { ...work, value: mobile.value };
    const phoneNumbers = [mobile, second, shared];
    const path = '/Users/' + (await create(1, { phoneNumbers }));
    const byType = 'phoneNumbers[type eq "mobile" and primary eq true]';
    for (const operation of [
      { op: 'replace', path: byType + '.value', value: '070-100 00 04' },
      { op: 'add', path: byType + '.value', value: '070-100 00 04' },
      { op: 'add', path: byType, value: { value: '070-100 00 04' } },
      { op: 'replace', path: byType + '.type', value: 'work' },
      { op: 'remove', path: `phoneNumbers[value eq "${mobile.value}" and primary eq false]` },
    ]) {
      expect(await patch(path, operation)).toMatchObject({ status: 400, body: { scimType: 'invalidPath' } });
      expect((await json('GET', path)).body.phoneNumbers).toEqual(phoneNumbers);
    }
    const corrected = [mobile, { ...second, value: '070-100 00 04' }, shared];
    await patch(path, { op: 'replace', path: 'phoneNumbers', value: corrected });
    expect((await json('GET', path)).body.phoneNumbers).toEqual(corrected);
    expect(
      await patch(path, { op: 'remove', path: byType }, { op: 'replace', path: 'active', value: false }),
    ).toMatchObject({ status: 200 });
    expect((await json('GET', path)).body).toMatchObject({ active: false, phoneNumbers: corrected });
    await patch(path, { op: 'replace', path: 'phoneNumbers[type eq "mobile"].value', value: second.value });
    expect((await json('GET', path)).body.phoneNumbers).toEqual([second, shared]);
  });
  test('what a request gets wrong about the numbers is refused by name, and never beside a deactivation', async () => {
    const { create, patch, json, person } = app();
    const path = '/Users/' + (await create(1, { phoneNumbers: [mobile] }));
    const many = Array.from({ length: 51 }, (_, n) => ({ type: 'work', value: 'n' + n }));
    const wrong: Array<[unknown, string, RegExp]> = [
      [
        { op: 'replace', path: 'phoneNumbers[unsupported eq "x"].value', value: '123' },
        'invalidPath',
        /^Path 'phoneNumbers\[unsupported eq "x"\]\.value' is not supported: use 'phoneNumbers'/,
      ],
      [{ op: 'replace', path: 'phoneNumbers.value', value: '123' }, 'invalidPath', /is not supported/],
      [
        { op: 'replace', path: 'phoneNumbers[value eq "nobody"].value', value: '123' },
        'noTarget',
        /^No phone number matches the filter of /,
      ],
      [
        { op: 'add', path: 'phoneNumbers[type eq "mobile"]', value: { type: 'work', value: '1' } },
        'invalidValue',
        /^The number's type 'work' is not the one the path names, 'mobile'\.$/,
      ],
      [
        { op: 'add', path: 'phoneNumbers', value: many },
        'invalidValue',
        /^Attribute 'phoneNumbers' carries at most 50 entries\.$/,
      ],
    ];
    for (const [operation, scimType, detail] of wrong) {
      const refused = await patch(path, operation);
      expect(refused).toMatchObject({ status: 400, body: { scimType } });
      expect(refused.body.detail).toMatch(detail);
      expect((await json('GET', path)).body.phoneNumbers).toEqual([mobile]);
      // In either order, the person is deactivated and the numbers are as they were (D113).
      expect(await patch(path, operation, { op: 'replace', path: 'active', value: false })).toMatchObject({
        status: 200,
        body: { active: false, phoneNumbers: [mobile] },
      });
      await patch(path, { op: 'replace', path: 'active', value: true });
    }
    expect(await json('PUT', path, person(1, { phoneNumbers: many }))).toMatchObject({
      status: 400,
      body: { detail: "Attribute 'phoneNumbers' carries at most 50 entries." },
    });
    expect(await json('PUT', path, person(1, { active: false, phoneNumbers: many }))).toMatchObject({
      status: 200,
      body: { active: false, phoneNumbers: [mobile] },
    });
  });
});
describe('current employments on a SCIM user', () => {
  const urn = SCIM_EMPLOYMENT_SCHEMA,
    field = urn + ':employments';
  const jobs = [
    { unitId: 'school', title: 'Lärare' },
    { unitId: 'school', title: 'Samordnare' },
  ] as const;
  /** The two units the employments of these tests are on: a unit is sent before an employment names it. */
  const units = async (group: ReturnType<typeof app>['group']) => ({
    school: await group({ externalId: 'unit:school', displayName: 'Skolan' }),
    office: await group({ externalId: 'unit:office', displayName: 'Kansliet' }),
  });
  test('an add or replace without a value is refused on every user path and path-less, with one scimType, and waits beside a deactivation (Q1)', async () => {
    const { create, group, json, patch, person, store } = app();
    await units(group);
    const phoneNumbers = [{ type: 'work', value: '010-100 00 01' }];
    const stored = { title: 'Pedagog', phoneNumbers, [urn]: { employments: jobs } };
    const id = await create(1, stored),
      path = '/Users/' + id;
    const held = async () => (await json('GET', path)).body;
    const before = await held(),
      audited = store.state.audit.length;
    // Each list in every form it is named by, the title, what Clew requires, and an attribute Clew does not hold.
    const missing: Array<[Record<string, unknown>, string]> = [];
    for (const op of ['add', 'replace'])
      for (const attribute of [
        'phoneNumbers',
        USER + ':phoneNumbers',
        'phoneNumbers[type eq "work"]',
        'phoneNumbers[type eq "work"].value',
        'phoneNumbers[value eq "010-100 00 01"]',
        urn,
        field,
        'title',
        'displayName',
        'userName',
        'emails',
        'active',
        'urn:ietf:params:scim:schemas:extension:enterprise:2.0:User:manager',
      ])
        missing.push([{ op, path: attribute }, `Operation '${op}' on '${attribute}' requires a value.`]);
    for (const op of ['add', 'replace']) {
      missing.push([{ op }, `Operation '${op}' without a path requires a value.`]);
      // The extension's object says which of its attributes it sets; one that names none has no value for the list.
      missing.push([{ op, path: urn, value: {} }, `Operation '${op}' on '${urn}' requires a value for 'employments'.`]);
      missing.push([
        { op, value: { [urn]: { other: 1 } } },
        `Operation '${op}' on '${urn}' requires a value for 'employments'.`,
      ]);
    }
    missing.push([{ op: 'replace', value: 'Changed' }, 'A patch without a path needs an object value.']);
    for (const [operation, detail] of missing) {
      const answer = await patch(path, { op: 'replace', path: 'displayName', value: 'Changed' }, operation);
      expect([answer.status, answer.body.scimType, answer.body.detail]).toEqual([400, 'invalidValue', detail]);
      expect(await held()).toEqual(before);
    }
    expect(store.state.audit).toHaveLength(audited);
    // Beside a deactivation each waits: the person is deactivated, in either order and in Okta's path-less form, and
    // what the operation named is as it was. The deactivation is all the patch records, path-less forms included.
    for (const [operation] of missing)
      for (const operations of [
        [operation, { op: 'replace', path: 'active', value: false }],
        [{ op: 'replace', value: { active: false } }, operation],
      ]) {
        const left = await patch(path, ...operations);
        expect(left).toMatchObject({ status: 200, body: { ...stored, active: false, displayName: 'User 1' } });
        const row = [...store.state.audit].reverse().find(written => written.action.startsWith('scim.user.'))!;
        expect([row.action, row.subject, row.details]).toEqual([
          'scim.user.deactivated',
          'person:' + id,
          { changed: ['enabled'], via: 'scim.user.patched', userName: 'user1', externalId: 'e-1' },
        ]);
        await patch(path, { op: 'replace', path: 'active', value: true });
      }
    // The person is of the unit by their employment alone (D149), so each deactivation takes their grant away
    // and each return gives it back: a deactivated person's employment places nobody.
    expect(store.state.audit.slice(audited).map(row => row.action)).toEqual(
      Array(missing.length * 2)
        .fill(['scim.user.deactivated', 'grant.derived', 'scim.user.reactivated', 'grant.derived'])
        .flat(),
    );
    // An explicit null takes a list away, by its path and in the extension's object; so does a remove. (The URN holds
    // a dot, so the answer is read by key and not by a property path.)
    for (const [operation, gone] of [
      [{ op: 'add', path: 'phoneNumbers', value: null }, 'phoneNumbers'],
      [{ op: 'replace', path: urn, value: { Employments: null } }, urn],
      [{ op: 'add', value: { [urn]: { employments: null } } }, urn],
      [{ op: 'replace', path: field, value: null }, urn],
      [{ op: 'remove', path: 'phoneNumbers' }, 'phoneNumbers'],
      [{ op: 'remove', path: urn }, urn],
    ] as const) {
      await json('PUT', path, person(1, stored));
      const taken = await patch(path, operation);
      expect([taken.status, taken.body[gone]]).toEqual([200, undefined]);
      expect(taken.body[gone === urn ? 'phoneNumbers' : urn]).toBeDefined();
    }
  });
  test('a remove of a whole list that carries a value is refused and says how to take one entry away, and waits beside a deactivation (S6)', async () => {
    const { create, group, json, patch, store } = app();
    await units(group);
    const phoneNumbers = [
      { type: 'work', value: '010-100 00 01' },
      { type: 'mobile', value: '070-100 00 02' },
    ];
    const stored = { phoneNumbers, [urn]: { employments: jobs } };
    const path = '/Users/' + (await create(1, stored));
    const audited = store.state.audit.length;
    const phones =
        /takes no value: it takes away every number\. To take away one number, remove phoneNumbers\[value eq "<number>"\]; to set the list, replace 'phoneNumbers'\.$/,
      employments = new RegExp(
        `takes no value: it takes away every employment\\. To change the list, replace '${field}' with the employments that remain\\.$`,
      );
    for (const [operation, detail] of [
      [{ op: 'remove', path: 'phoneNumbers', value: [phoneNumbers[0]] }, phones],
      [{ op: 'Remove', path: USER + ':PhoneNumbers', value: phoneNumbers[0] }, phones],
      [{ op: 'remove', path: 'phoneNumbers', value: [] }, phones],
      [{ op: 'remove', path: urn, value: { employments: [jobs[0]] } }, employments],
      [{ op: 'remove', path: field, value: [jobs[0]] }, employments],
    ] as const) {
      const refused = await patch(path, operation);
      expect([refused.status, refused.body.scimType]).toEqual([400, 'invalidValue']);
      expect(refused.body.detail).toStartWith(`Operation 'remove' on '${operation.path}' takes no value`);
      expect(refused.body.detail).toMatch(detail);
      expect((await json('GET', path)).body).toMatchObject(stored);
      // Beside a deactivation the person is deactivated and the list stays.
      expect(await patch(path, operation, { op: 'replace', path: 'active', value: false })).toMatchObject({
        status: 200,
        body: { ...stored, active: false },
      });
      await patch(path, { op: 'replace', path: 'active', value: true });
    }
    expect(store.state.audit.slice(audited).map(row => row.action)).toEqual(
      Array(5).fill(['scim.user.deactivated', 'grant.derived', 'scim.user.reactivated', 'grant.derived']).flat(),
    );
    // A filtered remove takes what its filter names; a remove with no value, or a value of null, takes the list.
    expect((await patch(path, { op: 'remove', path: 'phoneNumbers[type eq "mobile"]' })).body.phoneNumbers).toEqual([
      phoneNumbers[0],
    ]);
    expect((await patch(path, { op: 'remove', path: 'phoneNumbers', value: null })).body).not.toHaveProperty(
      'phoneNumbers',
    );
    expect((await patch(path, { op: 'remove', path: field })).body[urn]).toBeUndefined();
  });
  test('employment type and start date belong to each job and can be withdrawn independently', async () => {
    const { create, group, json, patch, person } = app();
    await units(group);
    const base = { unitId: 'school', title: 'Lärare' };
    const first = { ...base, employmentType: 'Tillsvidare', startDate: '2024-02-29' };
    const id = await create(1, {
      [urn]: { employments: [{ ...base, EmploymentType: 'Tillsvidare', StartDate: first.startDate }] },
    });
    const path = '/Users/' + id;
    const otherType = { ...first, employmentType: 'Vikariat' };
    const otherDate = { ...first, startDate: '2025-02-28' };
    const add = { op: 'add', path: field, value: [otherType, otherDate] };
    for (let attempt = 0; attempt < 2; attempt++) {
      expect((await patch(path, add)).body[urn].employments).toEqual([first, otherType, otherDate]);
    }
    expect((await json('GET', path + '?attributes=' + field + '.startDate')).body[urn].employments).toEqual(
      [first, otherType, otherDate].map(({ startDate }) => ({ startDate })),
    );
    const schema = (await json('GET', '/Schemas/' + urn)).body;
    for (const name of ['employmentType', 'startDate']) {
      expect(schema.attributes[0].subAttributes).toContainEqual(
        expect.objectContaining({ name, type: 'string', required: false }),
      );
    }
    const typeOnly = { ...base, employmentType: 'Vikariat' };
    const dateOnly = { ...base, startDate: first.startDate };
    const changed = await patch(path, {
      op: 'replace',
      path: field,
      value: [
        { ...typeOnly, startDate: '2025-02-29' },
        { ...dateOnly, employmentType: null },
      ],
    });
    expect(changed.body[urn].employments).toEqual([typeOnly, dateOnly]);
    expect((await json('PUT', path, person(1, { [urn]: { employments: [base] } }))).body[urn].employments).toEqual([
      base,
    ]);
  });
  test('year zero is omitted on create, replacement and a patch that deactivates the person', async () => {
    const { json, group, patch, person } = app();
    await units(group);
    const job = { unitId: 'school', title: 'Lärare' };
    const sent = [
      { ...job, startDate: '0000-01-01' },
      { unitId: 'office', startDate: '0001-01-01' },
    ];
    const kept = [job, { unitId: 'office', startDate: '0001-01-01' }];
    const body = person(1, { [urn]: { employments: sent } });
    const created = await json('POST', '/Users', body);
    expect(created.status).toBe(201);
    const path = '/Users/' + created.body.id;
    const replaced = await json('PUT', path, body);
    const deactivated = await patch(
      path,
      { op: 'replace', path: field, value: sent },
      { op: 'replace', path: 'active', value: false },
    );
    expect(replaced.status).toBe(200);
    expect(deactivated).toMatchObject({ status: 200, body: { active: false } });
    for (const result of [created, replaced, deactivated, await json('GET', path)]) {
      expect(result.body[urn].employments).toEqual(kept);
    }
  });
  test('each employment carries its own optional percentage of full time', async () => {
    const { create, group, json, patch, person } = app();
    await units(group);
    const job = { unitId: 'school', title: 'Lärare' };
    const first = { ...job, employmentPercentage: 60 };
    const second = { ...job, employmentPercentage: 40 };
    const id = await create(1, { [urn]: { employments: [{ ...job, EmploymentPercentage: 60 }, second] } });
    const path = '/Users/' + id;
    expect((await json('GET', path)).body[urn].employments).toEqual([first, second]);
    expect((await json('GET', path + '?attributes=' + field + '.employmentPercentage')).body[urn].employments).toEqual([
      { employmentPercentage: 60 },
      { employmentPercentage: 40 },
    ]);
    expect((await json('GET', '/Schemas/' + urn)).body.attributes[0].subAttributes).toContainEqual(
      expect.objectContaining({ name: 'employmentPercentage', type: 'decimal', required: false }),
    );
    const changed = [{ ...job, employmentPercentage: 62.5 }, second];
    expect((await patch(path, { op: 'replace', path: field, value: changed })).body[urn].employments).toEqual(changed);
    expect((await patch(path, { op: 'add', path: field, value: second })).body[urn].employments).toEqual(changed);
    const percentages = [0, 0.5, 50, 100].map(employmentPercentage => ({ ...job, employmentPercentage }));
    const employments = [...percentages, job];
    const replaced = await json('PUT', path, person(1, { [urn]: { employments } }));
    expect(replaced.body[urn].employments).toEqual(employments);
    for (const invalid of [-1, 101, '50', '50%', '60 %', null]) {
      const result = await patch(path, {
        op: 'replace',
        path: field,
        value: [{ ...job, employmentPercentage: invalid }],
      });
      expect(result.body[urn].employments).toEqual([job]);
    }
  });
  test('each title stays with its unit through create, projection, patch, retry and full replacement', async () => {
    const { json, create, patch, person, store, group } = app();
    await units(group);
    const id = await create(1, { [urn]: { employments: jobs }, title: 'Katalogtitel' });
    const path = '/Users/' + id;
    expect((await json('GET', path)).body).toMatchObject({ schemas: [USER, urn], [urn]: { employments: jobs } });
    expect((await json('GET', path + '?attributes=' + urn + ':employments.title')).body[urn]).toEqual({
      employments: jobs.map(({ title }) => ({ title })),
    });
    expect((await json('GET', '/ResourceTypes/User')).body.schemaExtensions).toContainEqual({
      schema: urn,
      required: false,
    });
    expect((await json('GET', '/Schemas/' + urn)).body.id).toBe(urn);
    // Two entries that say the same are one, in a body and in a patch: an entry has no id to tell them apart by.
    const twins = await create(2, { [urn]: { employments: [jobs[0], jobs[0]] } });
    const kept = await patch('/Users/' + twins, { op: 'add', path: field, value: [jobs[1], jobs[1]] });
    expect(kept.body[urn].employments).toEqual(jobs);
    const job = { unitId: 'office' };
    const change = { op: 'add', path: field, value: [job] };
    expect((await patch(path, change)).body[urn].employments).toEqual([...jobs, job]);
    const count = store.state.audit.length;
    await patch(path, change);
    expect(store.state.audit).toHaveLength(count);
    // One entry by itself is a list of one, as it is for every multi-valued attribute.
    expect((await patch(path, { op: 'replace', path: field, value: job })).body[urn].employments).toEqual([job]);
    expect((await patch(path, { op: 'remove', path: field })).body.schemas).toEqual([USER]);
    await patch(path, { op: 'replace', value: { [urn]: { Employments: jobs } } });
    expect((await json('PUT', path, person(1))).body[urn]).toBeUndefined();
  });
  test('an entry with nothing in it is left out; one that names no unit, or a unit Clew does not hold, is refused with the reason', async () => {
    const { json, create, patch, person, group, store } = app();
    await units(group);
    // A serializer's empty rows say nothing, and refuse nobody.
    const empty = [{}, { unitId: null, title: null }, { unitId: '', title: '  ' }, null];
    const id = await create(1, { [urn]: { employments: [...empty, jobs[0]] } });
    const path = '/Users/' + id;
    expect((await json('GET', path)).body[urn].employments).toEqual([jobs[0]]);
    const refusals: Array<[unknown[], string, RegExp]> = [
      // A title with no unit says something Clew cannot place.
      [[{ title: 'Lärare' }], 'invalidValue', /^An employment needs a 'unitId': .* is sent as the user's 'title'\.$/],
      [
        [{ unitId: 'nowhere', title: 'Lärare' }],
        'invalidValue',
        /^An employment names 'nowhere', which is no unit of this organisation\. 'unitId' is what follows 'unit:' .*\(D114\)\. The user was not stored\.$/,
      ],
      // Written as the key is, not as the group's externalId.
      [
        [jobs[0], { unitId: 'unit:school' }, { unitId: 'School' }],
        'invalidValue',
        /^Employments name 'unit:school', 'School', which are no units of this organisation\./,
      ],
      [
        Array.from({ length: 51 }, (_, n) => ({ unitId: 'school', title: 'T' + n })),
        'invalidValue',
        /carries at most 50 entries\.$/,
      ],
    ];
    for (const [employments, scimType, detail] of refusals) {
      for (const refused of [
        await json('POST', '/Users', person(9, { [urn]: { employments } })),
        await json('PUT', path, person(1, { [urn]: { employments } })),
        await patch(path, { op: 'replace', path: field, value: employments }),
      ]) {
        expect(refused).toMatchObject({ status: 400, body: { scimType } });
        expect(refused.body.detail).toMatch(detail);
      }
      // Beside a deactivation the list is left as it was (D113), by a patch and by a full replacement.
      for (const left of [
        await patch(
          path,
          { op: 'replace', path: field, value: employments },
          { op: 'replace', path: 'active', value: false },
        ),
        await json('PUT', path, person(1, { active: false, [urn]: { employments } })),
      ]) {
        expect(left).toMatchObject({ status: 200, body: { active: false, [urn]: { employments: [jobs[0]] } } });
        await json('PUT', path, person(1, { [urn]: { employments: [jobs[0]] } }));
      }
    }
    expect((await json('GET', '/Users?filter=' + encodeURIComponent('externalId eq "e-9"'))).body.totalResults).toBe(0);
    // Another organisation's unit is no unit of this one.
    store.state.provisioners.set('digest:other', { id: 'other', organisationId: 'other-org', label: 'Other' });
    await json(
      'POST',
      '/Groups',
      { schemas: [GROUP], externalId: 'unit:theirs', displayName: 'Theirs' },
      'Bearer other',
    );
    expect((await patch(path, { op: 'add', path: field, value: [{ unitId: 'theirs' }] })).body.detail).toMatch(
      /^An employment names 'theirs', which is no unit of this organisation\./,
    );
  });
  test('an employment names its manager by the id of a user of the organisation (D147): it is told back as written and audited, and anyone else, the user themselves or a value that is no id is refused', async () => {
    const { json, create, patch, person, group, store } = app();
    await units(group);
    const manager = await create(1),
      held = [{ unitId: 'school', title: 'Lärare', managerId: manager }],
      id = await create(2, { [urn]: { employments: held } }),
      path = '/Users/' + id;
    // Told back to the provisioner as it was written, beside the other details of the employment.
    expect((await json('GET', path)).body[urn].employments).toEqual(held);
    expect(store.state.users.get(id)?.employments).toEqual(held);
    expect(
      (await json('GET', '/Schemas/' + urn)).body.attributes[0].subAttributes.map((a: { name: string }) => a.name),
    ).toContain('managerId');
    // An empty or null manager is no manager, and two entries that differ only in their manager are two.
    const none = [
      { unitId: 'school', managerId: '' },
      { unitId: 'office', managerId: null },
    ];
    expect((await patch(path, { op: 'replace', path: field, value: none })).body[urn].employments).toEqual([
      { unitId: 'school' },
      { unitId: 'office' },
    ]);
    const twice = [{ unitId: 'school', managerId: manager }, { unitId: 'school' }];
    expect((await json('PUT', path, person(2, { [urn]: { employments: twice } }))).body[urn].employments).toEqual(
      twice,
    );
    // A change of manager alone is a change of the list, audited as any other write of the user.
    const count = store.state.audit.length;
    expect((await patch(path, { op: 'replace', path: field, value: held })).body[urn].employments).toEqual(held);
    expect(store.state.audit.slice(count)).toMatchObject([
      { action: 'scim.user.patched', subject: 'person:' + id, details: { changed: ['employments'] } },
    ]);
    // The same list again changes nothing and writes no row.
    await patch(path, { op: 'replace', path: field, value: held });
    expect(store.state.audit).toHaveLength(count + 1);
    // A manager who is deactivated afterwards is still named: the directory said so, and Clew clears nothing.
    await json('DELETE', '/Users/' + manager);
    expect((await json('GET', path)).body[urn].employments).toEqual(held);
    // Another organisation's user is no user of this one.
    store.state.provisioners.set('digest:other', { id: 'other', organisationId: 'other-org', label: 'Other' });
    const theirs = (await json('POST', '/Users', person(8), 'Bearer other')).body.id as string;
    const refusals: Array<[unknown[], RegExp]> = [
      [
        [{ unitId: 'school', managerId: 'nobody' }],
        /^An employment names the manager 'nobody', which is no user of this organisation\. 'managerId' is the 'id' of the manager's User resource, .*\(D147\)\. The user was not stored\.$/,
      ],
      [[{ unitId: 'school', managerId: 'e-1' }], /^An employment names the manager 'e-1', which is no user/],
      [
        [
          { unitId: 'school', managerId: 'nobody' },
          { unitId: 'office', managerId: theirs },
        ],
        new RegExp(`^Employments name the managers 'nobody', '${theirs}', which are no users of this organisation\\.`),
      ],
      [[{ unitId: 'school', managerId: 7 }], /managerId/],
    ];
    for (const [employments, detail] of refusals)
      for (const refused of [
        await json('POST', '/Users', person(9, { [urn]: { employments } })),
        await json('PUT', path, person(2, { [urn]: { employments } })),
        await patch(path, { op: 'replace', path: field, value: employments }),
      ]) {
        expect(refused.status).toBe(400);
        expect(refused.body.detail).toMatch(detail);
      }
    // Nobody is their own manager. On a create the user has no id yet, so the id sent names nobody.
    for (const refused of [
      await json('PUT', path, person(2, { [urn]: { employments: [{ unitId: 'school', managerId: id }] } })),
      await patch(path, { op: 'add', path: field, value: [{ unitId: 'office', managerId: id }] }),
    ]) {
      expect(refused).toMatchObject({ status: 400, body: { scimType: 'invalidValue' } });
      expect(refused.body.detail).toMatch(/^An employment names the user as their own manager\./);
    }
    // A manager with no unit says something Clew cannot place, as a title with none does.
    expect((await patch(path, { op: 'replace', path: field, value: [{ managerId: manager }] })).body.detail).toMatch(
      /^An employment needs a 'unitId'/,
    );
    // Nothing of the refusals was stored, and beside a deactivation the list is left as it was (D113).
    expect((await json('GET', path)).body[urn].employments).toEqual(held);
    expect(
      await patch(
        path,
        { op: 'replace', path: field, value: [{ unitId: 'school', managerId: 'nobody' }] },
        { op: 'replace', path: 'active', value: false },
      ),
    ).toMatchObject({ status: 200, body: { active: false, [urn]: { employments: held } } });
    expect((await json('GET', '/Users?filter=' + encodeURIComponent('externalId eq "e-9"'))).body.totalResults).toBe(0);
  });
  test("the organisation's provisioners can read an employment's manager on a User and in a list", async () => {
    const { json, create, group, store } = app();
    await units(group);
    const managerId = await create(1);
    const employments = [{ unitId: 'school', managerId }];
    const id = await create(2, { [urn]: { employments } });
    store.state.provisioners.set('digest:peer', { id: 'peer', organisationId: 'org', label: 'Peer' });
    store.state.provisioners.set('digest:other', { id: 'other', organisationId: 'other-org', label: 'Other' });

    const path = '/Users/' + id;
    const list = '/Users?filter=' + encodeURIComponent('externalId eq "e-2"');
    expect((await json('GET', path, undefined, 'Bearer peer')).body[urn]?.employments).toEqual(employments);
    expect((await json('GET', list, undefined, 'Bearer peer')).body.Resources[0]?.[urn]?.employments).toEqual(
      employments,
    );
    expect((await json('GET', path, undefined, 'Bearer other')).status).toBe(404);
    expect((await json('GET', list, undefined, 'Bearer other')).body.Resources).toEqual([]);
  });
  test("an employment carries the directory's id and its mark on the main one (D159): the list is told back with the main one first, the unit the person acts as follows the mark while they belong to both, and what cannot be told apart is refused", async () => {
    const { json, create, patch, person, group, store } = app();
    await units(group);
    const teacher = { unitId: 'school', title: 'Lärare', externalId: 'job-1' },
      clerk = { unitId: 'office', title: 'Registrator', externalId: 'job-2' };
    // The directory lists the main employment second. Clew holds it first, and its unit is the one the person acts as.
    const id = await create(1, { [urn]: { employments: [teacher, { ...clerk, primary: true }] } }),
      path = '/Users/' + id,
      held = async () => (await json('GET', path)).body[urn].employments;
    expect(await held()).toEqual([{ ...clerk, primary: true }, teacher]);
    expect(store.state.users.get(id)?.employments).toEqual([{ ...clerk, primary: true }, teacher]);
    expect(store.state.grants.get(id)).toMatchObject({ unitId: 'office', role: 'employee' });
    expect(
      (await json('GET', '/Schemas/' + urn)).body.attributes[0].subAttributes.map((a: { name: string }) => a.name),
    ).toEqual(expect.arrayContaining(['externalId', 'primary']));
    // A colleague's page lists the jobs, the main one first, without the directory's id or its mark.
    const reader = { id: await create(2), organisationId: 'org', userName: 'user2', name: 'User 2' } as Parameters<
      ReturnType<typeof staffUsecases>['person']
    >[0];
    expect((await staffUsecases({ store }).person(reader, id, true))?.profile?.employments).toEqual([
      { unitId: 'office', title: 'Registrator', unitLabel: 'Kansliet' },
      { unitId: 'school', title: 'Lärare', unitLabel: 'Skolan' },
    ]);
    // The mark on the other employment, as Entra writes a boolean, is one change of the list. It moves the unit the
    // person acts as in the same write, and nothing else: they belong to both units before and after.
    const count = store.state.audit.length;
    const moved = [{ ...teacher, primary: 'True' }, clerk];
    expect((await json('PUT', path, person(1, { [urn]: { employments: moved } }))).body[urn].employments).toEqual([
      { ...teacher, primary: true },
      clerk,
    ]);
    const placements = [
      { unitId: 'office', role: 'employee' },
      { unitId: 'school', role: 'employee' },
    ];
    expect(store.state.audit.slice(count)).toMatchObject([
      { action: 'scim.user.replaced', subject: 'person:' + id, details: { changed: ['employments'] } },
      { action: 'grant.derived', subject: 'person:' + id, details: { unitId: 'school', assignments: 2, placements } },
    ]);
    // Without a mark the first one sent is the main one, as before. A mark that says no is no mark, so the same list
    // with it writes nothing.
    await json('PUT', path, person(1, { [urn]: { employments: [clerk, teacher] } }));
    expect(await held()).toEqual([clerk, teacher]);
    expect(store.state.grants.get(id)).toMatchObject({ unitId: 'office' });
    const quiet = store.state.audit.length,
      put = (employments: unknown[]) => json('PUT', path, person(1, { [urn]: { employments } })),
      modified = async () => (await json('GET', path)).body.meta.lastModified as string,
      unmarkedAt = await modified();
    for (const no of [false, null, 'False', ' false ']) {
      const answer = await put([clerk, { ...teacher, primary: no }]);
      expect([no, answer.status, answer.body[urn].employments]).toEqual([no, 200, [clerk, teacher]]);
    }
    expect([store.state.audit.length, await modified()]).toEqual([quiet, unmarkedAt]);
    // The mark alone is a change of the list. On the employment that stands first already it moves no unit: one
    // audited change, a later time of change and no row about the grant. Sent again it writes nothing.
    const marked = [{ ...clerk, primary: true }, teacher];
    expect((await put(marked)).body[urn].employments).toEqual(marked);
    expect(store.state.audit.slice(quiet)).toMatchObject([
      { action: 'scim.user.replaced', subject: 'person:' + id, details: { changed: ['employments'] } },
    ]);
    const markedAt = await modified();
    expect(markedAt > unmarkedAt).toBe(true);
    expect((await put(marked)).status).toBe(200);
    expect([store.state.audit.length, await modified()]).toEqual([quiet + 1, markedAt]);
    // So is the id alone: the same employment under another id is a list that changed, and nothing else did.
    const renamed = [{ ...clerk, externalId: 'job-9', primary: true }, teacher];
    expect((await put(renamed)).body[urn].employments).toEqual(renamed);
    expect(store.state.audit.slice(quiet + 1)).toMatchObject([
      { action: 'scim.user.replaced', subject: 'person:' + id, details: { changed: ['employments'] } },
    ]);
    expect((await modified()) > markedAt).toBe(true);
    expect((await put(renamed)).status).toBe(200);
    expect(store.state.audit).toHaveLength(quiet + 2);
    expect(store.state.grants.get(id)).toMatchObject({ unitId: 'office' });
    // An id names one employment. Two that say the same are two with two ids, and one where neither has an id; an
    // empty id is none, and an entry that holds only a mark says nothing of a job.
    const alike = { unitId: 'school', title: 'Lärare' };
    const sent = [
      { ...alike, externalId: 'a' },
      { ...alike, externalId: 'b' },
      alike,
      { ...alike, externalId: '' },
      { primary: true },
    ];
    expect((await patch(path, { op: 'replace', path: field, value: sent })).body[urn].employments).toEqual([
      { ...alike, externalId: 'a' },
      { ...alike, externalId: 'b' },
      alike,
    ]);
    // The same employment twice in one list is one, and the main one if either entry says so.
    const twice = [teacher, clerk, { ...clerk, primary: true }];
    expect((await patch(path, { op: 'replace', path: field, value: twice })).body[urn].employments).toEqual([
      { ...clerk, primary: true },
      teacher,
    ]);
    // What Clew cannot take as said is refused in every form the list is written in, and nothing of it is stored: two
    // main employments, one id on two employments that differ, a mark or an id it cannot read, an id with no unit.
    const before = await held(),
      audited = store.state.audit.length;
    const refusals: Array<[unknown[], RegExp]> = [
      [
        [
          { ...teacher, primary: true },
          { ...clerk, primary: true },
        ],
        new RegExp(
          `^Attribute '${field}' marks more than one employment as 'primary'\\. A person has one main employment: mark that one, or none and send it first\\.$`,
        ),
      ],
      [
        [teacher, { ...clerk, externalId: 'job-1' }],
        new RegExp(
          `^Attribute '${field}' carries the externalId 'job-1' on two employments that differ\\. An externalId names one employment of the person\\.$`,
        ),
      ],
      [[{ ...teacher, primary: 'yes' }], new RegExp(`^Attribute '${field}\\.primary' needs a boolean\\.$`)],
      [[{ ...teacher, externalId: 7 }], new RegExp(`^Attribute '${field}\\.externalId' needs a non-empty string`)],
      [[{ externalId: 'job-3' }], /^An employment needs a 'unitId'/],
    ];
    for (const [employments, detail] of refusals)
      for (const refused of [
        await json('POST', '/Users', person(9, { [urn]: { employments } })),
        await json('PUT', path, person(1, { [urn]: { employments } })),
        await patch(path, { op: 'replace', path: field, value: employments }),
        await patch(path, { op: 'add', path: field, value: employments }),
      ]) {
        expect([refused.status, refused.body.scimType]).toEqual([400, 'invalidValue']);
        expect(refused.body.detail).toMatch(detail);
      }
    expect(await held()).toEqual(before);
    expect(store.state.audit).toHaveLength(audited);
    expect((await json('GET', '/Users?filter=' + encodeURIComponent('externalId eq "e-9"'))).body.totalResults).toBe(0);
    // Beside a deactivation each of them waits: the person is deactivated, which is audited, and the refused
    // operation leaves the list as it was (D113). The person comes back with the same list.
    for (const [employments] of refusals) {
      const count = store.state.audit.length;
      expect(
        await patch(
          path,
          { op: 'replace', path: field, value: employments },
          { op: 'replace', path: 'active', value: false },
        ),
      ).toMatchObject({ status: 200, body: { active: false, [urn]: { employments: before } } });
      expect(await patch(path, { op: 'replace', path: 'active', value: true })).toMatchObject({
        status: 200,
        body: { active: true, [urn]: { employments: before } },
      });
      expect(store.state.audit.slice(count).map(row => row.action)).toEqual([
        'scim.user.deactivated',
        'grant.derived',
        'scim.user.reactivated',
        'grant.derived',
      ]);
    }
  });
  test('an add reads the ids (D159): an entry with an id the person holds is that employment as it reads now, whole and where it stands; one sent again adds nothing; and one added as the main one takes the mark and the unit', async () => {
    const { create, patch, group, store } = app();
    await units(group);
    const boss = await create(2, { [urn]: { employments: [{ unitId: 'office' }] } });
    const teacher = { unitId: 'school', title: 'Lärare', externalId: 'job-1' },
      clerk = { unitId: 'office', title: 'Registrator', externalId: 'job-2' },
      mentor = { unitId: 'school', title: 'Mentor', externalId: 'job-3' },
      main = { ...teacher, primary: true, managerId: boss };
    const id = await create(1, { [urn]: { employments: [main, clerk, mentor] } }),
      path = '/Users/' + id,
      add = async (...value: unknown[]) => (await patch(path, { op: 'add', path: field, value })).body[urn].employments;
    expect(store.state.grants.get(id)).toMatchObject({ unitId: 'school' });
    expect(store.state.grants.get(boss)).toMatchObject({ unitId: 'office', role: 'manager' });
    // The employment the directory knows as job-2, the middle one of three, has another title now: it is changed
    // where it stands, not taken out and added last.
    let count = store.state.audit.length;
    const archivist = { ...clerk, title: 'Arkivarie' };
    expect(await add(archivist)).toEqual([main, archivist, mentor]);
    expect(store.state.audit.slice(count)).toMatchObject([
      { action: 'scim.user.patched', subject: 'person:' + id, details: { changed: ['employments'] } },
    ]);
    // Sent again it adds nothing and writes no row, as an add that is retried must not.
    expect(await add(archivist)).toEqual([main, archivist, mentor]);
    expect(store.state.audit).toHaveLength(count + 1);
    // An entry is whole. The main employment sent with another title and nothing more keeps its place, so its unit
    // is still the one the person acts as, and holds nothing the entry leaves out: not the mark, and not the manager,
    // who is nobody's manager from that write on.
    count = store.state.audit.length;
    const senior = { ...teacher, title: 'Förstelärare' };
    expect(await add(senior)).toEqual([senior, archivist, mentor]);
    expect(store.state.users.get(id)?.employments[0]).toEqual(senior);
    expect(store.state.grants.get(id)).toMatchObject({ unitId: 'school' });
    expect(store.state.grants.get(boss)).toMatchObject({ unitId: 'office', role: 'employee' });
    expect(store.state.audit.slice(count).map(row => [row.action, row.subject])).toEqual([
      ['scim.user.patched', 'person:' + id],
      ['grant.derived', 'person:' + boss],
    ]);
    // One added as the main one takes the mark from the one that held it (RFC 7644 §3.5.2), stands first, and its
    // unit is the one the person acts as from that write on. The others keep the order they were held in.
    count = store.state.audit.length;
    const lead = { unitId: 'office', title: 'Samordnare', externalId: 'job-4', primary: true };
    expect(await add(lead)).toEqual([lead, senior, archivist, mentor]);
    expect(store.state.audit.slice(count)).toMatchObject([
      { action: 'scim.user.patched', subject: 'person:' + id, details: { changed: ['employments'] } },
      { action: 'grant.derived', subject: 'person:' + id, details: { unitId: 'office' } },
    ]);
    // Entries without an id are told apart by what they say, as before: the same again is one, another is another.
    const plain = { unitId: 'school', title: 'Vikarie' },
      other = { ...plain, title: 'Timvikarie' };
    expect(await add(plain, plain)).toEqual([lead, senior, archivist, mentor, plain]);
    expect(await add(plain, other)).toEqual([lead, senior, archivist, mentor, plain, other]);
    // An entry with an id is never the entry held without one, so a directory that begins to send ids replaces the
    // list: added, the employment would stand twice.
    expect(await add({ ...plain, externalId: 'job-5' })).toEqual([
      lead,
      senior,
      archivist,
      mentor,
      plain,
      other,
      { ...plain, externalId: 'job-5' },
    ]);
    // Without ids the same holds for the mark: the main employment added again without it gives the mark up and
    // stays first, which is one change, and added once more it is none.
    const marked = [{ unitId: 'school', title: 'Lärare', primary: true }, { unitId: 'office' }],
      unmarked = [{ unitId: 'school', title: 'Lärare' }, { unitId: 'office' }];
    const second = await create(3, { [urn]: { employments: marked } }),
      addTo = (...value: unknown[]) => patch('/Users/' + second, { op: 'add', path: field, value });
    count = store.state.audit.length;
    expect((await addTo(marked[0])).body[urn].employments).toEqual(marked);
    expect(store.state.audit).toHaveLength(count);
    expect((await addTo(unmarked[0])).body[urn].employments).toEqual(unmarked);
    expect((await addTo(unmarked[0])).body[urn].employments).toEqual(unmarked);
    expect(store.state.audit.slice(count)).toMatchObject([
      { action: 'scim.user.patched', subject: 'person:' + second, details: { changed: ['employments'] } },
    ]);
    expect(store.state.grants.get(second)).toMatchObject({ unitId: 'school' });
  });
  test('one list is read at a time, and the operations of a PATCH in order (D159): where the marked entry stands in what is sent makes no difference, the same entry twice is one even when both are marked, and a later operation moves the mark or changes the employment again', async () => {
    const { json, create, patch, person, group, store } = app();
    await units(group);
    const a = { unitId: 'school', title: 'Lärare', externalId: 'a' },
      b = { unitId: 'office', title: 'Registrator', externalId: 'b' },
      c = { unitId: 'school', title: 'Mentor', externalId: 'c' },
      top = (job: object) => ({ ...job, primary: true });
    const id = await create(1, { [urn]: { employments: [a, top(b), c] } }),
      path = '/Users/' + id,
      put = (employments: unknown[]) => json('PUT', path, person(1, { [urn]: { employments } })),
      held = async () => (await json('GET', path)).body[urn].employments;
    expect(await held()).toEqual([top(b), a, c]);
    // Clew holds the marked entry first wherever it is sent, so the same employments with it sent first are the
    // same list: nothing is written.
    const quiet = store.state.audit.length;
    expect((await put([top(b), a, c])).status).toBe(200);
    expect(store.state.audit).toHaveLength(quiet);
    // The order of the others is the list's: sent in another order they are a change, audited as one.
    expect((await put([c, top(b), a])).body[urn].employments).toEqual([top(b), c, a]);
    expect(store.state.audit.slice(quiet)).toMatchObject([
      { action: 'scim.user.replaced', subject: 'person:' + id, details: { changed: ['employments'] } },
    ]);
    await put([a, top(b), c]);
    // An add that moves the mark keeps the others in the order they were held in, and a list replaced whole says
    // their order itself: the same three employments with the same main one, in two orders.
    expect((await patch(path, { op: 'add', path: field, value: [top(c)] })).body[urn].employments).toEqual([
      top(c),
      b,
      a,
    ]);
    expect((await put([a, b, top(c)])).body[urn].employments).toEqual([top(c), a, b]);
    // The same entry twice in one list is one, whether one of the two is marked or both are.
    expect((await put([a, top(b), top(b), c])).body[urn].employments).toEqual([top(b), a, c]);
    expect((await put([a, b, top(b), c])).body[urn].employments).toEqual([top(b), a, c]);
    // Each operation of a PATCH is a list of its own, read against what the one before left. Two that each mark an
    // employment move the mark twice and the last one stands, where one list with both marks is refused. Two that
    // change one employment change it twice.
    const count = store.state.audit.length;
    const inOrder = await patch(
      path,
      { op: 'add', path: field, value: [top(a)] },
      { op: 'add', path: field, value: [top(c)] },
      { op: 'add', path: field, value: [{ ...b, title: 'Arkivarie' }] },
      { op: 'add', path: field, value: [{ ...b, title: 'Stadsarkivarie' }] },
    );
    const archivist = { ...b, title: 'Stadsarkivarie' };
    expect([inOrder.status, inOrder.body[urn].employments]).toEqual([200, [top(c), a, archivist]]);
    expect(store.state.audit.slice(count)).toMatchObject([
      { action: 'scim.user.patched', subject: 'person:' + id, details: { changed: ['employments'] } },
      { action: 'grant.derived', subject: 'person:' + id, details: { unitId: 'school' } },
    ]);
    // A refused operation fails the whole PATCH, and nothing of the one before it is stored.
    const both = [top(a), top(b)],
      promoted = { ...a, title: 'Förstelärare' };
    expect(
      await patch(path, { op: 'add', path: field, value: [promoted] }, { op: 'add', path: field, value: both }),
    ).toMatchObject({ status: 400, body: { scimType: 'invalidValue' } });
    expect(await held()).toEqual([top(c), a, archivist]);
    // Beside a deactivation the refused operation alone is left out (D113): the person is deactivated, the title of
    // the operation before it is stored, and the two marks are not.
    expect(
      await patch(
        path,
        { op: 'add', path: field, value: [promoted] },
        { op: 'add', path: field, value: both },
        { op: 'replace', path: 'active', value: false },
      ),
    ).toMatchObject({ status: 200, body: { active: false, [urn]: { employments: [top(c), promoted, archivist] } } });
  });
  test('a person holds at most fifty employments (D114, D159): a list is refused at its fifty-first without the rest being read against it, while an entry sent again or one that changes an employment held is no further one', async () => {
    const { json, create, patch, person, group, store } = app();
    await units(group);
    const job = (n: number) => ({ unitId: 'school', title: 'Uppdrag ' + n }),
      named = (n: number) => ({ ...job(n), externalId: 'job-' + n }),
      many = (count: number, of = job) => Array.from({ length: count }, (_, n) => of(n)),
      refusal = [400, 'invalidValue', `Attribute '${field}' carries at most 50 entries.`];
    const id = await create(1, { [urn]: { employments: many(50) } }),
      path = '/Users/' + id,
      keyed = '/Users/' + (await create(2, { [urn]: { employments: many(50, named) } })),
      listOf = async (at: string) => (await json('GET', at)).body[urn].employments;
    expect([(await listOf(path)).length, (await listOf(keyed)).length]).toEqual([50, 50]);
    // A list of tens of thousands of entries is refused as one of fifty-one is: Clew stops at the first entry past
    // the limit, where reading each entry against all the others would hold the process for the whole body.
    const body = many(20_000);
    for (const refused of [
      await json('PUT', path, person(1, { [urn]: { employments: many(51) } })),
      await json('PUT', path, person(1, { [urn]: { employments: body } })),
      await json('PUT', keyed, person(2, { [urn]: { employments: many(20_000, named) } })),
      await patch(path, { op: 'replace', path: field, value: body }),
      await patch(path, { op: 'add', path: field, value: body }),
      await patch(path, { op: 'add', path: field, value: [job(50)] }),
      await patch(keyed, { op: 'add', path: field, value: [named(50)] }),
    ])
      expect([refused.status, refused.body.scimType, refused.body.detail]).toEqual(refusal);
    // At fifty, an entry sent again is the one held, and an id the person holds is that employment with what it
    // says now: neither is a fifty-first.
    expect((await patch(path, { op: 'add', path: field, value: [job(7), job(7)] })).body[urn].employments).toEqual(
      many(50),
    );
    const changed = { ...named(7), title: 'Uppdrag sju' };
    expect((await patch(keyed, { op: 'add', path: field, value: [changed] })).body[urn].employments).toEqual(
      many(50, n => (n === 7 ? changed : named(n))),
    );
    // Rows from before the ids could say the same twice. An add reads such a pair as the one employment it is, as
    // it did, so a list of fifty rows that holds one still takes another employment.
    store.state.users.get(id)!.employments = [...many(49), job(0)];
    const added = await patch(path, { op: 'add', path: field, value: [job(77)] });
    expect([added.status, added.body[urn].employments]).toEqual([200, [...many(49), job(77)]]);
  });
  test('the id and the mark as they are written (D159): an id is text compared exactly and measured as every key is, the mark is a boolean or the word for one, and null or nothing is neither', async () => {
    const { json, create, person, group } = app();
    await units(group);
    const id = await create(1),
      path = '/Users/' + id,
      put = (employments: unknown[]) => json('PUT', path, person(1, { [urn]: { employments } })),
      on = (more: object) => ({ unitId: 'school', ...more });
    // Text of at most 512 UTF-16 code units, as a key is measured: a character outside the Basic Multilingual Plane
    // counts as two. Compared exactly, so two ids that differ in case are two employments.
    const longest = 'k'.repeat(512),
      astral = '\u{1D518}';
    for (const externalId of [longest, astral.repeat(256), ' job 1 ']) {
      const answer = await put([on({ externalId })]);
      expect([answer.status, answer.body[urn].employments]).toEqual([200, [on({ externalId })]]);
    }
    expect((await put([on({ externalId: 'Job-1' }), on({ externalId: 'job-1' })])).body[urn].employments).toEqual([
      on({ externalId: 'Job-1' }),
      on({ externalId: 'job-1' }),
    ]);
    for (const externalId of [longest + 'k', astral.repeat(257), '   ', 7, true, {}, ['job-1']])
      expect(await put([on({ externalId })])).toMatchObject({
        status: 400,
        body: {
          scimType: 'invalidValue',
          detail: `Attribute '${field}.externalId' needs a non-empty string of at most 512 characters.`,
        },
      });
    // No id: left out, empty or null.
    expect(
      (await put([on({ title: 'A' }), on({ title: 'B', externalId: '' }), on({ title: 'C', externalId: null })])).body[
        urn
      ].employments,
    ).toEqual([on({ title: 'A' }), on({ title: 'B' }), on({ title: 'C' })]);
    // The mark: a boolean, or the word for one in any case with or without space around it.
    for (const primary of [true, 'true', 'True', ' TRUE '])
      expect((await put([on({ title: 'A' }), on({ title: 'B', primary })])).body[urn].employments).toEqual([
        on({ title: 'B', primary: true }),
        on({ title: 'A' }),
      ]);
    for (const primary of [false, 'false', 'False', ' false ', null])
      expect((await put([on({ title: 'A' }), on({ title: 'B', primary })])).body[urn].employments).toEqual([
        on({ title: 'A' }),
        on({ title: 'B' }),
      ]);
    for (const primary of ['yes', '', 1, 0, {}, []])
      expect(await put([on({ title: 'A', primary })])).toMatchObject({
        status: 400,
        body: { scimType: 'invalidValue', detail: `Attribute '${field}.primary' needs a boolean.` },
      });
  });
  test("'employments' without the extension's URN is refused and says how it is written, where it once answered 200 and stored nothing", async () => {
    const { json, create, patch, person, group } = app();
    await units(group);
    const path = '/Users/' + (await create(1, { [urn]: { employments: [jobs[0]] } }));
    const detail = `Use '${field}' for a person's employments.`;
    // A resource body says where the list goes in a body. The name the PATCH path has is no attribute of a body: it
    // is what the refusal used to point at, and a PUT that followed it answered 200 and emptied the person's list.
    const inBody = `In a resource body a person's employments are the 'employments' attribute of the object '${urn}': {"${urn}": {"employments": [...]}}. '${field}' is the path of a PATCH operation.`;
    for (const refused of [
      await json('POST', '/Users', person(2, { employments: jobs })),
      await json('PUT', path, person(1, { Employments: jobs })),
      await json('POST', '/Users', person(2, { [field]: jobs })),
      await json('PUT', path, person(1, { [field]: jobs })),
      await json('PUT', path, person(1, { [field.toUpperCase()]: jobs })),
      await json('PUT', path, person(1, { [field + '[unitId eq "school"]']: jobs })),
    ])
      expect(refused).toMatchObject({ status: 400, body: { scimType: 'invalidSyntax', detail: inBody } });
    expect((await json('GET', path)).body[urn].employments).toEqual([jobs[0]]);
    expect((await json('GET', '/Users?filter=' + encodeURIComponent('externalId eq "e-2"'))).body.totalResults).toBe(0);
    for (const refused of [
      await patch(path, { op: 'replace', path: 'employments', value: jobs }),
      await patch(path, { op: 'replace', path: 'employments[unitId eq "school"].title', value: 'Rektor' }),
      await patch(path, { op: 'remove', path: 'employments' }),
      await patch(path, { op: 'add', value: { employments: jobs } }),
    ])
      expect(refused).toMatchObject({ status: 400, body: { scimType: 'invalidPath', detail } });
    // An entry cannot be picked: the list is sent whole.
    expect(
      await patch(path, { op: 'replace', path: field + '[unitId eq "school"].title', value: 'Rektor' }),
    ).toMatchObject({
      status: 400,
      body: {
        scimType: 'invalidPath',
        detail: expect.stringContaining(`send the whole list of employments to '${field}'`),
      },
    });
    expect((await json('GET', path)).body[urn].employments).toEqual([jobs[0]]);
    expect(
      await patch(
        path,
        { op: 'replace', path: 'employments', value: jobs },
        { op: 'replace', path: 'active', value: false },
      ),
    ).toMatchObject({
      status: 200,
      body: { active: false },
    });
  });
  test('a unit removed afterwards does not stop the person’s other changes, and the profile shows the title without it', async () => {
    const { json, create, patch, person, group, store } = app();
    const { office } = await units(group);
    const managerId = await create(2);
    const employments = [
      { ...jobs[0], managerId },
      { unitId: 'office', title: 'Registrator', managerId },
      { unitId: 'office', employmentPercentage: 0 },
      { unitId: 'office' },
    ];
    const id = await create(1, { title: 'Katalogtitel', [urn]: { employments } });
    const path = '/Users/' + id;
    expect((await json('DELETE', '/Groups/' + office)).status).toBe(204);
    // The list did not change, so it is not asked about again: a rename goes through, and so does the daily PUT.
    expect((await patch(path, { op: 'replace', path: 'displayName', value: 'Renamed' })).status).toBe(200);
    expect((await json('PUT', path, person(1, { title: 'Katalogtitel', [urn]: { employments } }))).status).toBe(200);
    const reader = {
      id: managerId,
      organisationId: 'org',
      userName: 'user2',
      name: 'User 2',
    } as Parameters<ReturnType<typeof staffUsecases>['person']>[0];
    // A person is read by their id (D122).
    const seen = await staffUsecases({ store }).person(reader, id, true);
    // The employments carry the titles, so the core one is not shown beside them. Each that names a manager names
    // the person above it, on the removed unit too, and never the id the directory sent (D147, D155).
    const above = [[{ id: managerId, name: 'User 2', userName: 'user2' }]];
    expect(seen?.profile?.title).toBeNull();
    expect(seen?.profile?.employments).toEqual([
      { ...jobs[0], unitLabel: 'Skolan', above },
      { unitId: 'office', title: 'Registrator', above },
      { unitId: 'office', employmentPercentage: 0 },
    ]);
    expect(JSON.stringify(seen?.profile)).not.toContain('managerId');
  });
});
describe('a deactivation is never refused for what stands beside it (D113)', () => {
  test('a patch that deactivates goes through although it takes a required attribute away, sets one wrongly or names a path Clew cannot read', async () => {
    const { create, patch, store } = app();
    const id = await create(1);
    const beside: unknown[][] = [
      // Entra, when the mailbox of a leaver is emptied with the account.
      [{ op: 'Remove', path: 'emails[type eq "work"].value' }],
      [{ op: 'replace', path: 'displayName', value: '' }],
      [{ op: 'replace', path: 'emails', value: [] }],
      [{ op: 'replace', path: 'emails[value eq "user1@x.se"].value', value: 'other@x.se' }],
      [{ op: 'replace', value: { displayName: null, userName: 7 } }],
    ];
    for (const operations of beside) {
      store.state.users.get(id)!.enabled = true;
      const first = await patch('/Users/' + id, { op: 'Replace', path: 'active', value: 'False' }, ...operations);
      expect(first).toMatchObject({ status: 200, body: { active: false, displayName: 'User 1', userName: 'user1' } });
      expect(first.body.emails).toEqual([{ value: 'user1@x.se', type: 'work', primary: true }]);
      // In either order.
      store.state.users.get(id)!.enabled = true;
      expect(
        (await patch('/Users/' + id, ...operations, { op: 'replace', path: 'active', value: false })).body.active,
      ).toBe(false);
    }
    expect(store.state.audit.at(-1)).toMatchObject({
      action: 'scim.user.deactivated',
      details: { changed: ['enabled'], via: 'scim.user.patched' },
    });
    // The same mistakes without a deactivation are refused, and name the attribute.
    store.state.users.get(id)!.enabled = true;
    expect(await patch('/Users/' + id, { op: 'remove', path: 'emails[type eq "work"].value' })).toMatchObject({
      status: 400,
      body: { scimType: 'mutability' },
    });
    expect(await patch('/Users/' + id, { op: 'replace', path: 'displayName', value: '' })).toMatchObject({
      status: 400,
      body: { scimType: 'invalidValue' },
    });
    // A person who is already deactivated gets no such leave: only a request that says `active: false` does.
    store.state.users.get(id)!.enabled = false;
    expect((await patch('/Users/' + id, { op: 'replace', path: 'displayName', value: '' })).status).toBe(400);
    // And what is wrong about the request itself is refused whatever it does to the person.
    expect(
      await patch(
        '/Users/' + id,
        { op: 'replace', path: 'active', value: false },
        { op: 'replace', path: 'id', value: 'x' },
      ),
    ).toMatchObject({ status: 400, body: { scimType: 'mutability' } });
  });
  test('a PUT that deactivates keeps what it does not carry or gets wrong, and a PUT without externalId keeps the stored one', async () => {
    const { create, json, person } = app();
    const id = await create(1, { title: 'Rektor' });
    // The reconciliation of a leaver whose address is gone in the source: the person is deactivated.
    const left = await json('PUT', '/Users/' + id, { ...person(1), emails: [], displayName: '   ', active: false });
    expect(left).toMatchObject({ status: 200, body: { active: false, displayName: 'User 1' } });
    expect(left.body.emails[0].value).toBe('user1@x.se');
    // The same body for a person who stays is refused: nobody is left active without an address.
    expect(await json('PUT', '/Users/' + id, { ...person(1), emails: [] })).toMatchObject({
      status: 400,
      body: { detail: "Attribute 'emails' is required." },
    });
    // Okta's update, as its guide draws it: no `externalId` and no `displayName`, a name in parts.
    const okta = {
      schemas: [USER],
      id,
      userName: 'user1',
      name: { givenName: 'Ny', middleName: 'Mellan', familyName: 'Person' },
      emails: [{ primary: true, value: 'ny@x.se', type: 'work', display: 'ny@x.se' }],
      active: true,
      groups: [],
      meta: { resourceType: 'User' },
    };
    expect(await json('PUT', '/Users/' + id, okta)).toMatchObject({
      status: 200,
      body: { externalId: 'e-1', displayName: 'Ny Person', active: true, emails: [{ value: 'ny@x.se' }] },
    });
    // A new person still needs one.
    expect((await json('POST', '/Users', { ...okta, userName: 'other' })).body.detail).toBe(
      "Attribute 'externalId' is required.",
    );
  });
});
describe('null is the same as absent (RFC 7643 §2.5)', () => {
  test('a body that writes every empty attribute as null is read as one that leaves them out', async () => {
    const { json, person, create } = app();
    const nulls = person(1, {
      title: null,
      name: null,
      nickName: null,
      addresses: null,
      emails: [{ value: 'user1@x.se', type: null, primary: null, display: null }, null],
      'urn:ietf:params:scim:schemas:extension:enterprise:2.0:User': null,
    });
    const created = await json('POST', '/Users', nulls);
    expect(created).toMatchObject({ status: 201, body: { displayName: 'User 1', emails: [{ value: 'user1@x.se' }] } });
    const id = created.body.id;
    expect(
      (
        await json('PUT', '/Users/' + id, {
          ...nulls,
          displayName: null,
          name: { formatted: 'Från namn', givenName: null },
        })
      ).body.displayName,
    ).toBe('Från namn');
    // An empty `formatted` is no name, so the parts are read.
    expect(
      (
        await json('PUT', '/Users/' + id, {
          ...person(1),
          displayName: undefined,
          name: { formatted: '', givenName: 'A', familyName: 'B' },
        })
      ).body.displayName,
    ).toBe('A B');
    // `active: null` is absent, which enables as a body without it does.
    expect((await json('PUT', '/Users/' + id, { ...person(1), active: null })).body.active).toBe(true);
    const member = await create(2);
    const plain = {
      schemas: [GROUP],
      externalId: null,
      displayName: 'Plain',
      members: [{ value: member, display: null, $ref: null }, null],
      [UNIT]: null,
    };
    // A key of null is no key, and a POST needs one (S2).
    expect(await json('POST', '/Groups', plain)).toMatchObject({
      status: 400,
      body: { scimType: 'invalidValue', detail: "Attribute 'externalId' is required." },
    });
    const group = await json('POST', '/Groups', { ...plain, externalId: 'ad:plain' });
    expect(group).toMatchObject({ status: 201, body: { displayName: 'Plain', members: [{ value: member }] } });
    expect(
      (await json('POST', '/Groups', { externalId: 'ad:empty', displayName: 'Empty', members: null })).status,
    ).toBe(201);
  });
  test('in a patch, null takes the attribute away: a title is cleared, a required one is refused, and a path of null is no path', async () => {
    const { create, patch, group } = app();
    const id = await create(1, { title: 'Rektor' });
    expect(
      (await patch('/Users/' + id, { op: 'replace', path: null, value: { title: null } })).body,
    ).not.toHaveProperty('title');
    for (const value of [null, [null], undefined])
      expect(await patch('/Users/' + id, { op: 'replace', path: 'emails', value })).toMatchObject({
        status: 400,
        body: { detail: expect.stringContaining('emails') },
      });
    expect((await patch('/Users/' + id, { op: 'replace', value: { displayName: null } })).status).toBe(400);
    expect(
      (await patch('/Users/' + id, { op: 'replace', path: null, value: { active: false, name: null } })).body.active,
    ).toBe(false);
    const g = await group({ externalId: 'ad:x', displayName: 'X', members: [{ value: id }] });
    expect((await patch('/Groups/' + g, { op: 'replace', value: { externalId: null } })).body).not.toHaveProperty(
      'externalId',
    );
    expect((await patch('/Groups/' + g, { op: 'remove', path: 'members', value: null })).body.members).toEqual([]);
  });
});
describe('names without regard to case, everywhere (RFC 7643 §2.1)', () => {
  test('the PatchOp envelope, a member object, the unit extension and a SearchRequest', async () => {
    const { create, json, group } = app();
    const [a, b] = [await create(1), await create(2)];
    const g = await group({
      externalId: 'unit-manager:u',
      displayName: 'Chefer',
      members: [{ value: a }, { value: b }],
    });
    // `Value` read as no value once emptied the group.
    const removed = await json('PATCH', '/Groups/' + g, {
      Schemas: [PATCH],
      operations: [{ Op: 'Remove', Path: 'Members', Value: [{ Value: a }] }],
    });
    expect(removed).toMatchObject({ status: 200, body: { members: [{ value: b }] } });
    expect(
      (
        await json('PATCH', '/Groups/' + g, {
          schemas: [PATCH],
          Operations: [{ op: 'add', path: 'members', value: [{ VALUE: a }] }],
        })
      ).body.members,
    ).toHaveLength(2);
    // `Parent` read as no parent once made a unit a root, with a 200.
    await group({ externalId: 'unit:root', displayName: 'Rot' });
    const leaf = await json('POST', '/Groups', {
      externalId: 'unit:leaf',
      displayName: 'Löv',
      [UNIT]: { Parent: 'unit:root' },
    });
    expect(leaf.body[UNIT]).toEqual({ parent: 'unit:root' });
    const kept = await json('PUT', '/Groups/' + leaf.body.id, {
      externalId: 'unit:leaf',
      displayName: 'Löv',
      [UNIT.toUpperCase()]: { PARENT: 'unit:root' },
    });
    expect(kept.body[UNIT]).toEqual({ parent: 'unit:root' });
    expect(
      (
        await json('PATCH', '/Groups/' + leaf.body.id, {
          schemas: [PATCH],
          Operations: [{ op: 'replace', value: { [UNIT]: { Parent: 'unit:root' } } }],
        })
      ).body[UNIT],
    ).toEqual({ parent: 'unit:root' });
    // `Filter` read as no filter once answered every user to a client that asked whether one existed.
    const found = await json('POST', '/Users/.search', { Filter: 'userName eq "nobody"', Count: 1, StartIndex: 1 });
    expect(found.body).toMatchObject({ totalResults: 0, Resources: [] });
    expect(
      (await json('POST', '/Users/.search', { FILTER: 'userName eq "user2"', Attributes: ['userName'] })).body
        .Resources,
    ).toEqual([{ schemas: [USER], id: b, userName: 'user2' }]);
  });
});
describe('an add or replace without a value on a group (Q1)', () => {
  test("is refused before anything reads it, so a unit keeps its key, its parent and its people's grants; null and remove still take them away", async () => {
    const { create, json, patch, group, store } = app();
    const person = await create(1);
    await group({ externalId: 'unit:ksk', displayName: 'Kommunstyrelsekontoret' });
    const school = await group({
      externalId: 'unit:skola',
      displayName: 'Skolan',
      members: [{ value: person }],
      [UNIT]: { parent: 'unit:ksk' },
    });
    const path = '/Groups/' + school,
      held = async () => (await json('GET', path)).body,
      before = await held(),
      audited = store.state.audit.length;
    expect(store.state.grants.get(person)).toMatchObject({ unitId: 'skola' });
    const missing: Array<[Record<string, unknown>, string]> = [];
    for (const op of ['add', 'replace']) {
      for (const attribute of ['externalId', GROUP + ':externalId', UNIT + ':parent', UNIT, 'members', 'displayName'])
        missing.push([{ op, path: attribute }, `Operation '${op}' on '${attribute}' requires a value.`]);
      missing.push([{ op }, `Operation '${op}' without a path requires a value.`]);
      // The extension's object that leaves `parent` out has no value for it, by the extension's path or path-less.
      missing.push([
        { op, path: UNIT, value: {} },
        `Operation '${op}' on '${UNIT}' requires a value for 'parent' or 'identifiers'.`,
      ]);
      missing.push([
        { op, value: { [UNIT]: { other: 'x' } } },
        `Operation '${op}' on '${UNIT}' requires a value for 'parent' or 'identifiers'.`,
      ]);
    }
    for (const [operation, detail] of missing) {
      const answer = await patch(path, { op: 'replace', path: 'displayName', value: 'Ny skola' }, operation);
      expect([answer.status, answer.body.scimType, answer.body.detail]).toEqual([400, 'invalidValue', detail]);
      expect(await held()).toEqual(before);
    }
    expect(store.state.audit).toHaveLength(audited);
    expect(store.state.grants.get(person)).toMatchObject({ unitId: 'skola' });
    // An explicit null is the way to make a unit a root, and to take a key away; the unit's people lose its grant then.
    expect((await patch(path, { op: 'replace', path: UNIT + ':parent', value: null })).body[UNIT]).toBeUndefined();
    await patch(path, { op: 'add', path: UNIT, value: { parent: 'unit:ksk' } });
    expect((await patch(path, { op: 'replace', value: { [UNIT]: { Parent: null } } })).body[UNIT]).toBeUndefined();
    const keyless = await patch(path, { op: 'replace', path: 'externalId', value: null });
    expect(keyless).toMatchObject({ status: 200, body: { displayName: 'Skolan' } });
    expect(keyless.body).not.toHaveProperty('externalId');
    expect(store.state.grants.get(person)).toBeUndefined();
  });
});
describe('a path this server cannot evaluate is refused, not accepted and ignored', () => {
  test('under members: only the list and the one filter are read, and add or replace says who', async () => {
    const { create, patch, group, store, logged } = app();
    const [a, b] = [await create(1), await create(2)];
    const g = await group({
      externalId: 'unit-manager:u',
      displayName: 'Chefer',
      members: [{ value: a }, { value: b }],
    });
    for (const path of [
      `members[value eq "${a}" or value eq "${b}"]`,
      `members[type eq "User" and value eq "${a}"]`,
      'members[display eq "User 1"]',
      `members[value eq "${a}"].value`,
      `members[value eq '${a}']`,
      `members[value co "${a}"]`,
      'members.value',
      // An escape another language writes and JSON does not read once answered 500, logged as unexpected (S11).
      `members[value eq "${a}\\x"]`,
      'members[value eq "\\u12"]',
      `members[value eq "${a}\\'"]`,
    ])
      expect(await patch('/Groups/' + g, { op: 'remove', path, value: [{ value: a }] })).toMatchObject({
        status: 400,
        body: {
          scimType: 'invalidPath',
          detail: expect.stringMatching(/is not supported: use 'members' with a list of values, or members\[value eq/),
        },
      });
    expect(logged).toEqual([]);
    for (const operation of [
      { op: 'replace', path: 'members' },
      { op: 'replace', path: 'members', value: null },
      { op: 'add', path: 'members' },
    ])
      expect(await patch('/Groups/' + g, operation)).toMatchObject({ status: 400, body: { scimType: 'invalidValue' } });
    // Nobody left the group, so both still hold the manager's grant.
    expect([a, b].map(id => store.state.grants.get(id)?.role)).toEqual(['manager', 'manager']);
    // What is read: a list, the filter, an explicit empty list, and a remove of everyone.
    expect((await patch('/Groups/' + g, { op: 'remove', path: `Members[Value EQ "${a}"]` })).body.members).toEqual([
      expect.objectContaining({ value: b }),
    ]);
    // A path-less add with the attribute under its URN adds; it once replaced everyone.
    expect(
      (await patch('/Groups/' + g, { op: 'add', value: { [GROUP + ':members']: [{ value: a }] } })).body.members,
    ).toHaveLength(2);
    expect(
      (await patch('/Groups/' + g, { op: 'add', value: { [GROUP]: { displayName: 'Nya chefer' } } })).body.displayName,
    ).toBe('Nya chefer');
    expect((await patch('/Groups/' + g, { op: 'replace', path: 'members', value: [] })).body.members).toEqual([]);
  });
  test('under emails: the one address by its filter, another type beside it left alone, and a list that replaces it taken as sent', async () => {
    const { create, patch } = app();
    const id = await create(1);
    const email = async (...operations: unknown[]) => {
      const answer = await patch('/Users/' + id, ...operations);
      return answer.status === 200 ? answer.body.emails[0].value : answer.body.scimType;
    };
    // A filter that names another type than the one address Clew holds once replaced that address.
    for (const path of [
      'emails[type eq "home" and primary eq true].value',
      'emails[type eq "home"].value',
      'emails[type eq "other"]',
    ])
      expect(await email({ op: 'replace', path, value: 'private@home.se' })).toBe('user1@x.se');
    for (const path of [
      'emails[type ne "work"].value',
      'emails[value eq "user1@x.se"].value',
      'emails[type eq "work" or type eq "home"].value',
    ])
      expect(await email({ op: 'replace', path, value: 'private@home.se' })).toBe('invalidPath');
    expect(await email({ op: 'replace', path: 'emails[type eq "work"].value', value: 'a@x.se' })).toBe('a@x.se');
    expect(
      await email({ op: 'replace', path: 'Emails[Type EQ "Work" and Primary eq True].Value', value: 'b@x.se' }),
    ).toBe('b@x.se');
    expect(await email({ op: 'replace', path: 'emails[primary eq true].value', value: 'c@x.se' })).toBe('c@x.se');
    // A filtered address with the sub-attributes in the value (RFC 7644 §3.5.2.3) once answered 200 and changed nothing.
    expect(
      await email({ op: 'replace', path: 'emails[type eq "work"]', value: { value: 'd@x.se', type: 'work' } }),
    ).toBe('d@x.se');
    expect(await email({ op: 'replace', path: 'emails[type eq "work"].display', value: 'Shown' })).toBe('d@x.se');
    // `add` appends: a home address beside the work one is an address Clew does not hold, and changes nothing.
    expect(await email({ op: 'add', path: 'emails', value: [{ value: 'h@home.se', type: 'home' }] })).toBe('d@x.se');
    // `replace` gives the whole list, and what its one address is called is the source's to answer for (D114).
    expect(await email({ op: 'replace', path: 'emails', value: [{ value: 'h@home.se', type: 'home' }] })).toBe(
      'h@home.se',
    );
    expect(await email({ op: 'replace', path: 'emails[type eq "work"].value', value: 'd@x.se' })).toBe('d@x.se');
    // What a list carries is checked as a body's is: no literal "null", no number, no empty address, no 500.
    for (const value of [
      42,
      [{ value: '' }],
      [{ value: 'x'.repeat(513) + '@x.se' }],
      [{ value: 5 }],
      'not\u0000ok@x.se',
    ])
      expect(await email({ op: 'replace', path: 'emails', value })).toBe('invalidValue');
    expect(await email({ op: 'replace', path: 'emails', value: [{ value: 'e@x.se', type: 5 }] })).toBe('e@x.se');
    expect(await email({ op: 'replace', value: { [USER]: { emails: 'f@x.se' } } })).toBe('f@x.se');
  });
});
describe('filters, pages and what a write answers', () => {
  test("a group is found by its name without regard to case, as the served schema says, and a filter's attribute may carry its URN", async () => {
    const { json, group, create } = app();
    await create(1);
    await group({ externalId: 'ad:larare', displayName: 'Lärare' });
    const names = async (filter: string) =>
      (await json('GET', '/Groups?filter=' + encodeURIComponent(filter))).body.Resources?.map(
        (g: { displayName: string }) => g.displayName,
      );
    expect(await names('displayName eq "LÄRARE"')).toEqual(['Lärare']);
    expect(await names('externalId eq "AD:larare"')).toEqual([]);
    expect(await names(`${GROUP}:displayName eq "lärare"`)).toEqual(['Lärare']);
    const users = async (filter: string) => (await json('GET', '/Users?filter=' + encodeURIComponent(filter))).body;
    expect((await users(`${USER}:userName eq "user1"`)).totalResults).toBe(1);
    // The value is a JSON string: `u` is `u`.
    expect((await users('userName eq "\\u0075ser1"')).totalResults).toBe(1);
    expect((await users('userName eq "user1\\q"')).scimType).toBe('invalidFilter');
    // A page that starts past anything PostgreSQL takes as an offset is an empty page, not a failure.
    expect(await json('GET', '/Users?startIndex=99999999999999999999999')).toMatchObject({
      status: 200,
      body: { totalResults: 1, startIndex: 2147483647, Resources: [] },
    });
  });
  test('attributes and excludedAttributes hold for POST, PUT and PATCH, and a projected extension leaves the schemas', async () => {
    const { create, json, patch, group, call } = app();
    const a = await create(1);
    const created = await call('POST', '/Users?attributes=userName', {
      schemas: [USER],
      externalId: 'e-9',
      userName: 'user9',
      displayName: 'User 9',
      emails: [{ value: 'u9@x.se' }],
    });
    expect(created.headers.get('location')).toMatch(/\/scim\/v2\/Users\/id-\d+$/);
    expect(Object.keys(await created.json())).toEqual(['schemas', 'id', 'userName']);
    await group({ externalId: 'unit:root', displayName: 'Rot' });
    const g = await group({
      externalId: 'unit:u',
      displayName: 'Enhet',
      members: [{ value: a }],
      [UNIT]: { parent: 'unit:root' },
    });
    const added = await json('PATCH', `/Groups/${g}?excludedAttributes=members`, {
      schemas: [PATCH],
      Operations: [{ op: 'replace', path: 'displayName', value: 'Enheten' }],
    });
    expect(added.body).not.toHaveProperty('members');
    expect(added.body.displayName).toBe('Enheten');
    expect(
      (await json('PUT', `/Users/${a}?attributes=active`, { ...(await json('GET', '/Users/' + a)).body })).body,
    ).toEqual({
      schemas: [USER],
      id: a,
      active: true,
    });
    const named = (await json('GET', `/Groups/${g}?attributes=displayName`)).body;
    expect(named).toEqual({ schemas: [GROUP], id: g, displayName: 'Enheten' });
    expect((await patch('/Groups/' + g, { op: 'add', path: 'members', value: [] })).body.schemas).toEqual([
      GROUP,
      UNIT,
    ]);
  });
  test('the schemas describe what is read and returned', async () => {
    const { json } = app();
    const schemas = (await json('GET', '/Schemas')).body.Resources as Array<{ id: string; attributes: any[] }>;
    const attribute = (schema: string, name: string) =>
      schemas.find(s => s.id === schema)!.attributes.find(a => a.name === name);
    expect(attribute(USER, 'name').subAttributes.map((a: { name: string }) => a.name)).toEqual([
      'formatted',
      'givenName',
      'familyName',
    ]);
    expect(attribute(USER, 'groups').subAttributes.find((a: { name: string }) => a.name === '$ref')).toMatchObject({
      referenceTypes: ['Group'],
      mutability: 'readOnly',
    });
    expect(
      attribute(GROUP, 'members').subAttributes.find((a: { name: string }) => a.name === '$ref').referenceTypes,
    ).toEqual(['User']);
    expect(attribute(GROUP, 'displayName').caseExact).toBe(false);
    expect(attribute(USER, 'externalId')).toMatchObject({ required: true, caseExact: true, uniqueness: 'server' });
    expect(attribute(GROUP, 'externalId')).toMatchObject({
      required: false,
      caseExact: true,
      uniqueness: 'server',
    });
  });
});
describe('what an outside review of the merged server found (2026-11-12)', () => {
  test("a group's time of change is the same in the answer to the change and in the next read, and a repeat leaves it", async () => {
    const { create, json, patch, group } = app();
    const [a, b] = [await create(1), await create(2)];
    const g = await group({ externalId: 'ad:g', displayName: 'G' });
    const created = (await json('GET', '/Groups/' + g)).body.meta.lastModified;
    const changed = await patch('/Groups/' + g, { op: 'add', path: 'members', value: [{ value: a }] });
    // It once answered the new time here and the old one on the next read, with the new member.
    expect(changed.body.meta.lastModified > created).toBe(true);
    const read = (await json('GET', '/Groups/' + g)).body;
    expect([read.meta.lastModified, read.members.length]).toEqual([changed.body.meta.lastModified, 1]);
    // The same change again is no change.
    const repeated = await patch('/Groups/' + g, { op: 'add', path: 'members', value: [{ value: a }] });
    expect(repeated.body.meta.lastModified).toBe(read.meta.lastModified);
    const replaced = await json('PUT', '/Groups/' + g, {
      externalId: 'ad:g',
      displayName: 'G',
      members: [{ value: b }],
    });
    expect(replaced.body.meta.lastModified > read.meta.lastModified).toBe(true);
    expect((await json('GET', '/Groups/' + g)).body.meta.lastModified).toBe(replaced.body.meta.lastModified);
  });
  test('a fallback address reads back as the published work address described by discovery', async () => {
    const { create, json } = app();
    const id = await create(1, {
      emails: [
        { value: 'first@example.org', type: 'home' },
        { value: 'selected@example.org', type: 'home', primary: true },
      ],
    });
    expect((await json('GET', '/Users/' + id)).body.emails).toEqual([
      { value: 'selected@example.org', type: 'work', primary: true },
    ]);
    const schema = await json('GET', '/Schemas/' + USER);
    expect(schema.body.attributes).toContainEqual(
      expect.objectContaining({
        name: 'emails',
        description: expect.stringContaining('returned with type "work" and primary true'),
      }),
    );
  });
  test('email lists use the same work and primary preference for filtered and unfiltered PATCH paths', async () => {
    const { create, patch } = app();
    const id = await create(1);
    const untyped = [{ value: 'first@x.se' }, { value: 'primary@x.se', primary: true }];
    for (const path of ['emails', 'emails[type eq "work"]', 'emails[primary eq true]']) {
      const write = (value: Array<{ value: string; type?: string; primary?: boolean }>) =>
        patch('/Users/' + id, { op: 'replace', path, value });
      expect((await write([...untyped, { value: 'work@x.se', type: 'Work' }])).body.emails[0].value).toBe('work@x.se');
      expect((await write(untyped)).body.emails[0].value).toBe('primary@x.se');
    }
  });
  test('a value that says home under a path that says work is not stored as the work address', async () => {
    const { create, patch } = app();
    const id = await create(1);
    const home = await patch('/Users/' + id, {
      op: 'replace',
      path: 'emails[type eq "work"]',
      value: { value: 'private@home.se', type: 'home' },
    });
    expect(home).toMatchObject({
      status: 400,
      body: {
        scimType: 'invalidValue',
        detail: expect.stringContaining('names the work address, and the value says it is of another type'),
      },
    });
    const kept = await patch('/Users/' + id, {
      op: 'replace',
      path: 'emails[primary eq true]',
      value: [{ value: 'p@home.se', type: 'Home' }],
    });
    expect(kept.status).toBe(400);
    // A value without a type, or one that says work, is the work address the path names.
    for (const value of [
      { value: 'a@x.se' },
      { value: 'b@x.se', type: 'Work' },
      [
        { value: 'h@home.se', type: 'home' },
        { value: 'c@x.se', type: 'work' },
      ],
    ]) {
      const taken = await patch('/Users/' + id, { op: 'replace', path: 'emails[type eq "work"]', value });
      expect(taken.body.emails[0].value).toBe(Array.isArray(value) ? 'c@x.se' : value.value);
    }
    // Beside a deactivation it is passed over, as every wrong value is (D113).
    const left = await patch(
      '/Users/' + id,
      { op: 'replace', path: 'emails[type eq "work"]', value: { value: 'private@home.se', type: 'home' } },
      { op: 'replace', path: 'active', value: false },
    );
    expect(left.body).toMatchObject({ active: false, emails: [{ value: 'c@x.se' }] });
  });
});
describe('the edges of the HTTP layer', () => {
  test('the scheme without regard to case, a store that does not answer, a method an address does not take, and a body too deep or too large', async () => {
    const { call, json, person } = app();
    expect((await call('GET', '/Users', undefined, 'bearer tok')).status).toBe(200);
    expect((await call('GET', '/Users', undefined, 'BEARER   tok')).status).toBe(200);
    expect((await call('GET', '/Users', undefined, 'Basic tok')).status).toBe(401);
    for (const [method, path, allow] of [
      ['PUT', '/Users', 'GET, POST'],
      ['DELETE', '/Groups', 'GET, POST'],
      ['POST', '/Users/id-1', 'GET, PUT, PATCH, DELETE'],
      ['GET', '/Groups/.search', 'POST'],
    ] as const) {
      const response = await call(method, path, method === 'GET' || method === 'DELETE' ? undefined : {});
      expect([response.status, response.headers.get('allow')]).toEqual([405, allow]);
      expect((await response.json()).schemas).toEqual(['urn:ietf:params:scim:api:messages:2.0:Error']);
    }
    // Nested past anything a resource is: a refusal, not a stack that runs out.
    const deep = (depth: number): unknown => (depth ? [deep(depth - 1)] : 'x');
    expect(await json('POST', '/Users', person(1, { emails: deep(40) }))).toMatchObject({
      status: 400,
      body: { scimType: 'invalidSyntax', detail: 'The request body is nested too deeply.' },
    });
    expect((await json('POST', '/Users', '['.repeat(200_000))).status).toBe(400);
    // A path-less patch's value is held to the same depth (ID-10): one that nests the core schema's URN two thousand
    // times once ran the stack out and answered 500, and at five hundred levels was applied.
    const created = await json('POST', '/Users', person(7));
    expect(created.status).toBe(201);
    const urn = 'urn:ietf:params:scim:schemas:core:2.0:User';
    const nested = (depth: number): unknown => (depth ? { [urn]: nested(depth - 1) } : { displayName: 'Djup' });
    for (const depth of [9, 500, 2000])
      expect(
        await json('PATCH', '/Users/' + created.body.id, {
          schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
          Operations: [{ op: 'replace', value: nested(depth) }],
        }),
      ).toMatchObject({
        status: 400,
        body: { scimType: 'invalidSyntax', detail: 'The request body is nested too deeply.' },
      });
    // A path-less value within the limit is applied, the core schema's URN nested in it as the RFC allows.
    expect(
      await json('PATCH', '/Users/' + created.body.id, {
        schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
        Operations: [{ op: 'replace', value: nested(2) }],
      }),
    ).toMatchObject({ status: 200, body: { displayName: 'Djup' } });
    // A body that declares no length is stopped at the limit as it is read.
    const big = new ReadableStream({
      start(controller) {
        const piece = new TextEncoder().encode('x'.repeat(1024 * 1024));
        for (let i = 0; i < 5; i++) controller.enqueue(piece);
        controller.close();
      },
    });
    const { call: raw } = app();
    void raw;
    const hono = scimRoutes(
      scimUsecases({
        store: (() => {
          const s = memoryProvisionStore();
          s.state.provisioners.set('digest:tok', { id: 'mk', organisationId: 'org', label: 'M' });
          return s;
        })(),
        clock: () => new Date(),
        ids: () => 'x',
        digest: t => 'digest:' + t,
      }),
      () => {},
    );
    const tooLarge = await hono.request('https://clew.test/Users', {
      method: 'POST',
      headers: { authorization: 'Bearer tok' },
      body: big,
      // @ts-expect-error a streamed request body needs this in Node and Bun
      duplex: 'half',
    });
    expect(tooLarge.status).toBe(413);
  });
  test('a token that cannot be checked is the SCIM error with a time to try again, and is logged', async () => {
    const { call, logged } = app(() => {
      throw new Error('the store is down');
    });
    const response = await call('GET', '/Users');
    expect([response.status, response.headers.get('retry-after'), response.headers.get('content-type')]).toEqual([
      503,
      '5',
      'application/scim+json; charset=utf-8',
    ]);
    expect(await response.json()).toMatchObject({
      status: '503',
      detail: 'The service cannot check the token now. Retry shortly.',
    });
    expect(logged).toEqual(['scim: a token could not be checked']);
  });
  test('a boolean is read the same in a body and in a patch, and a patch says how many operations it takes', async () => {
    const { create, json, patch, person } = app();
    const id = await create(1);
    for (const word of ['False', 'FALSE', 'false', ' false '])
      expect((await json('PUT', '/Users/' + id, person(1, { active: word }))).body.active).toBe(false);
    expect((await patch('/Users/' + id, { op: 'replace', path: 'active', value: 'TRUE' })).body.active).toBe(true);
    expect((await json('PUT', '/Users/' + id, person(1, { active: 0 }))).body).toMatchObject({
      scimType: 'invalidValue',
      detail: "Attribute 'active' needs a boolean.",
    });
    const many = Array.from({ length: 501 }, () => ({ op: 'replace', path: 'title', value: 'x' }));
    expect((await patch('/Users/' + id, ...many)).body).toMatchObject({
      scimType: 'invalidSyntax',
      detail: 'A PatchOp body carries between 1 and 500 Operations.',
    });
    expect((await patch('/Users/' + id)).status).toBe(400);
    // Only space is no value for a required attribute.
    expect((await json('POST', '/Users', person(2, { userName: '   ' }))).body.scimType).toBe('invalidValue');
  });
});
describe('what the review of users, the organisation and the guides found (2026-11-12)', () => {
  test('a blank e-mail entry is left out before the address is chosen, and a home address is published when the work entry is blank (S5, Q2)', async () => {
    const { json, patch, person, store } = app();
    const address = (answer: { body: { emails?: Array<{ value: string }> } }) => answer.body.emails?.[0]?.value;
    // A directory's empty fields beside the work address: empty, null, only space, no value at all, a null entry.
    const blanks = [
      { type: 'home', value: '' },
      { type: 'other', value: null },
      { value: '   ' },
      { type: 'home' },
      ' ',
      null,
    ];
    const created = await json('POST', '/Users', person(1, { emails: [...blanks, { type: 'work', value: 'a@x.se' }] }));
    expect([created.status, address(created)]).toEqual([201, 'a@x.se']);
    const path = '/Users/' + created.body.id;
    // The work entry emptied in the source, the home one readable: the home address is what the directory sends.
    const emptiedWork = [
      { type: 'work', value: '', primary: true },
      { type: 'home', value: 'h@home.se' },
    ];
    expect(address(await json('PUT', path, person(1, { emails: emptiedWork })))).toBe('h@home.se');
    expect(address(await json('POST', '/Users', person(2, { emails: emptiedWork })))).toBe('h@home.se');
    expect(address(await patch(path, { op: 'replace', path: 'emails', value: [...blanks, { value: 'b@x.se' }] }))).toBe(
      'b@x.se',
    );
    expect(
      address(await patch(path, { op: 'replace', value: { emails: [{ type: 'work', value: ' ' }, 'c@x.se'] } })),
    ).toBe('c@x.se');
    expect(
      address(await patch(path, { op: 'replace', path: 'emails[type eq "work"]', value: [...blanks, 'd@x.se'] })),
    ).toBe('d@x.se');
    // A value that is there and is no address is still refused by name, and so is a request left with no address.
    expect(
      await json('PUT', path, person(1, { emails: [{ value: 5 }, { type: 'work', value: 'e@x.se' }] })),
    ).toMatchObject({
      status: 400,
      body: {
        scimType: 'invalidValue',
        detail: "Attribute 'emails.value' needs a non-empty string of at most 512 characters.",
      },
    });
    for (const answer of [
      await json('POST', '/Users', person(3, { emails: blanks })),
      await json('PUT', path, person(1, { emails: blanks })),
      await patch(path, { op: 'replace', path: 'emails', value: blanks }),
    ])
      expect(answer).toMatchObject({
        status: 400,
        body: { scimType: 'invalidValue', detail: "Attribute 'emails' is required." },
      });
    expect(address(await json('GET', path))).toBe('d@x.se');
    // An `add` appends, by a path and path-less: the blank entries beside a work address are left out and the work
    // address is stored, where they once refused it. A home address added beside a blank work entry is beside the one
    // Clew holds, which stays.
    expect(
      address(await patch(path, { op: 'add', path: 'emails', value: [...blanks, { type: 'work', value: 'x@x.se' }] })),
    ).toBe('x@x.se');
    expect(
      address(await patch(path, { op: 'add', value: { emails: [...blanks, { type: 'work', value: 'y@x.se' }] } })),
    ).toBe('y@x.se');
    const homeBesideBlank = [
      { type: 'work', value: '' },
      { type: 'home', value: 'h@home.se' },
    ];
    expect(address(await patch(path, { op: 'add', path: 'emails', value: homeBesideBlank }))).toBe('y@x.se');
    // One of only blank entries carries no address, as an empty list does; beside a deactivation it waits and the
    // address stays: the deactivation is all the patch records (D113).
    for (const operation of [
      { op: 'add', path: 'emails', value: blanks },
      { op: 'add', value: { emails: blanks } },
    ]) {
      expect(await patch(path, operation)).toMatchObject({
        status: 400,
        body: { scimType: 'invalidValue', detail: "Attribute 'emails' is required." },
      });
      expect(await patch(path, operation, { op: 'replace', path: 'active', value: false })).toMatchObject({
        status: 200,
        body: { active: false, emails: [{ value: 'y@x.se' }] },
      });
      const row = store.state.audit.at(-1)!;
      expect([row.action, row.details.changed, row.details.via]).toEqual([
        'scim.user.deactivated',
        ['enabled'],
        'scim.user.patched',
      ]);
      await patch(path, { op: 'replace', path: 'active', value: true });
    }
    // Beside a deactivation the address stays, as every wrong value does (D113).
    expect(await json('PUT', path, person(1, { active: false, emails: blanks }))).toMatchObject({
      status: 200,
      body: { active: false, emails: [{ value: 'y@x.se' }] },
    });
  });
  test('among work addresses the one marked primary is taken before the first, on every way in (S8)', async () => {
    const { json, patch, person } = app();
    const work = [
      { type: 'work', value: 'alias@x.se' },
      { type: 'Work', value: 'preferred@x.se', primary: 'True' },
      { value: 'untyped@x.se', primary: true },
    ];
    const address = (answer: { body: { emails: Array<{ value: string }> } }) => answer.body.emails[0]!.value;
    const created = await json('POST', '/Users', person(1, { emails: work }));
    expect(address(created)).toBe('preferred@x.se');
    const path = '/Users/' + created.body.id;
    await patch(path, { op: 'replace', path: 'emails[type eq "work"].value', value: 'other@x.se' });
    expect(address(await json('PUT', path, person(1, { emails: work })))).toBe('preferred@x.se');
    for (const operation of [
      { op: 'replace', path: 'emails', value: work },
      { op: 'replace', value: { emails: work } },
      { op: 'replace', path: 'emails[type eq "work"]', value: work },
      { op: 'add', path: 'emails', value: work },
    ]) {
      await patch(path, { op: 'replace', path: 'emails[type eq "work"].value', value: 'other@x.se' });
      expect(address(await patch(path, operation))).toBe('preferred@x.se');
    }
    // Without a primary among them, the first work address.
    expect(
      address(await patch(path, { op: 'replace', path: 'emails', value: [work[0], { ...work[1], primary: false }] })),
    ).toBe('alias@x.se');
  });
  test('a filter on an address type Clew does not hold answers 200 and changes nothing, also for an address that arrived as that type (S9)', async () => {
    const { json, patch, person, store } = app();
    const created = await json('POST', '/Users', person(1, { emails: [{ type: 'home', value: 'h@home.se' }] }));
    expect(created.body.emails).toEqual([{ value: 'h@home.se', type: 'work', primary: true }]);
    const path = '/Users/' + created.body.id,
      audited = store.state.audit.length;
    for (const operation of [
      { op: 'replace', path: 'emails[type eq "home"].value', value: 'ny@home.se' },
      { op: 'add', path: 'emails[type eq "home"]', value: { value: 'ny@home.se' } },
      { op: 'remove', path: 'emails[type eq "home"].value' },
    ]) {
      const answer = await patch(path, operation);
      expect([answer.status, answer.body.emails, answer.body.meta.lastModified]).toEqual([
        200,
        created.body.emails,
        created.body.meta.lastModified,
      ]);
    }
    expect(store.state.audit).toHaveLength(audited);
    // The one address is changed as the work address it is answered as: by the work filter or by `primary eq true`.
    expect(
      (await patch(path, { op: 'replace', path: 'emails[type eq "work"].value', value: 'w@x.se' })).body.emails,
    ).toEqual([{ value: 'w@x.se', type: 'work', primary: true }]);
    expect(
      (await patch(path, { op: 'replace', path: 'emails[primary eq true].value', value: 'p@x.se' })).body.emails[0]
        .value,
    ).toBe('p@x.se');
  });
  test('a user name with space at either end or a control character is refused by name, beside a deactivation it waits, and a name is kept and found in NFC (L12)', async () => {
    const { create, json, patch, person } = app();
    const refused = {
      status: 400,
      body: {
        scimType: 'invalidValue',
        detail: "Attribute 'userName' cannot begin or end with space or hold a control character.",
      },
    };
    const wrong = [' anna', 'anna ', '\u00a0anna', 'an\tna', 'anna\u0085', 'anna\n'];
    for (const userName of wrong) expect(await json('POST', '/Users', person(1, { userName }))).toMatchObject(refused);
    const id = await create(1),
      path = '/Users/' + id;
    for (const userName of wrong) {
      expect(await json('PUT', path, person(1, { userName }))).toMatchObject(refused);
      expect(await patch(path, { op: 'replace', path: 'userName', value: userName })).toMatchObject(refused);
      expect(await patch(path, { op: 'replace', value: { userName } })).toMatchObject(refused);
      // Beside a deactivation the name is left as it was and the person is deactivated (D113).
      expect(
        await patch(
          path,
          { op: 'replace', path: 'userName', value: userName },
          { op: 'replace', path: 'active', value: false },
        ),
      ).toMatchObject({ status: 200, body: { active: false, userName: 'user1' } });
      expect(await json('PUT', path, person(1, { userName, active: false }))).toMatchObject({
        status: 200,
        body: { userName: 'user1' },
      });
      await patch(path, { op: 'replace', path: 'active', value: true });
    }
    // A name sent decomposed is the same name: stored composed, found by either form, and unique in either.
    const decomposed = 'a\u0308sa',
      composed = '\u00e4sa';
    const sent = await json('POST', '/Users', person(2, { userName: decomposed }));
    expect([sent.status, sent.body.userName]).toEqual([201, composed]);
    for (const value of [decomposed, composed, composed.toUpperCase()])
      expect(
        (await json('GET', '/Users?filter=' + encodeURIComponent(`userName eq "${value}"`))).body.Resources.map(
          (u: { id: string }) => u.id,
        ),
      ).toEqual([sent.body.id]);
    expect(await json('POST', '/Users', person(3, { userName: composed }))).toMatchObject({
      status: 409,
      body: { scimType: 'uniqueness' },
    });
    expect((await patch(path, { op: 'replace', path: 'userName', value: 'o\u0308la' })).body.userName).toBe('\u00f6la');
  });
  test('a parent that holds a NUL or is no text is refused by name on every way in, before the store is asked (S10)', async () => {
    const { json, patch, group, logged } = app();
    await group({ externalId: 'unit:root', displayName: 'Rot' });
    const unit = await group({ externalId: 'unit:leaf', displayName: 'Löv', [UNIT]: { parent: 'unit:root' } }),
      path = '/Groups/' + unit;
    const nul = `Attribute '${UNIT}:parent' holds a NUL character, which cannot be stored.`,
      text = `Attribute '${UNIT}:parent' needs a non-empty string of at most 512 characters.`;
    for (const [parent, detail] of [
      ['unit:root\u0000', nul],
      [7, text],
    ] as const)
      for (const answer of [
        await json('POST', '/Groups', { externalId: 'unit:ny', displayName: 'Ny', [UNIT]: { parent } }),
        await json('PUT', path, { externalId: 'unit:leaf', displayName: 'Löv', [UNIT]: { parent } }),
        await patch(path, { op: 'replace', path: UNIT + ':parent', value: parent }),
        await patch(path, { op: 'replace', path: UNIT, value: { parent } }),
        await patch(path, { op: 'replace', value: { [UNIT]: { parent } } }),
      ])
        expect(answer).toMatchObject({ status: 400, body: { scimType: 'invalidValue', detail } });
    expect((await json('GET', path)).body[UNIT]).toEqual({ parent: 'unit:root' });
    expect(logged).toEqual([]);
  });
  test('a group PUT that leaves the key out, or sends it null or empty, keeps the one Clew holds, for every group; a POST without one is refused, and only a PATCH remove or null takes it away (S2)', async () => {
    const { json, patch, create, group, store } = app();
    const person = await create(1);
    store.state.groupCapabilities.push({
      organisationId: 'org',
      groupExternalId: 'ad:admins',
      capability: 'admin.users',
    });
    const keys = ['unit:skola', 'unit-manager:skola', 'capability:admin.connectors', 'ad:admins', 'ad:audience'];
    const ids = new Map<string, string>();
    for (const externalId of keys)
      ids.set(externalId, await group({ externalId, displayName: externalId, members: [{ value: person }] }));
    const granted = structuredClone(store.state.grants.get(person));
    expect(granted).toEqual({
      unitId: 'skola',
      unitLabel: 'unit:skola',
      role: 'manager',
      capabilities: ['admin.connectors', 'admin.users'],
    });
    // A reconciliation that sends every group without its key, as Okta's update sends a user without one.
    for (const externalId of keys)
      for (const sent of [{}, { externalId: null }, { externalId: '' }]) {
        const answer = await json('PUT', '/Groups/' + ids.get(externalId), {
          schemas: [GROUP],
          ...sent,
          displayName: externalId,
          members: [{ value: person }],
        });
        expect([answer.status, answer.body.externalId]).toEqual([200, externalId]);
      }
    expect(store.state.grants.get(person)).toEqual(granted);
    expect(store.state.audit.filter(row => row.action === 'scim.group.replaced')).toEqual([]);
    // Only space is no key Clew can hold, as for a user.
    expect(
      await json('PUT', '/Groups/' + ids.get('ad:audience'), { displayName: 'ad:audience', externalId: ' ' }),
    ).toMatchObject({
      status: 400,
      body: {
        scimType: 'invalidValue',
        detail: "Attribute 'externalId' needs a non-empty string of at most 512 characters.",
      },
    });
    // Clew requires a stable source key on creation so the provisioner can retry by that key.
    const groups = store.state.groups.size,
      rows = store.state.audit.length;
    for (const sent of [{}, { externalId: null }, { externalId: '' }])
      expect(
        await json('POST', '/Groups', {
          schemas: [GROUP],
          ...sent,
          displayName: 'Utan nyckel',
          members: [{ value: person }],
        }),
      ).toMatchObject({
        status: 400,
        body: { scimType: 'invalidValue', detail: "Attribute 'externalId' is required." },
      });
    expect([store.state.groups.size, store.state.audit.length]).toEqual([groups, rows]);
    // A PATCH that sets the key empty is refused; one that removes it, or sets it to null, takes it away.
    const audience = '/Groups/' + ids.get('ad:audience');
    expect(await patch(audience, { op: 'replace', path: 'externalId', value: '' })).toMatchObject({
      status: 400,
      body: { scimType: 'invalidValue' },
    });
    expect((await json('GET', audience)).body.externalId).toBe('ad:audience');
    const removed = await patch(audience, { op: 'remove', path: 'externalId' });
    expect(removed.status).toBe(200);
    expect(removed.body).not.toHaveProperty('externalId');
    expect(await json('GET', audience)).toEqual(removed);
    // A group that has no key keeps none through a PUT that sends none.
    const kept = await json('PUT', audience, { displayName: 'ad:audience', members: [{ value: person }] });
    expect(kept.status).toBe(200);
    expect(kept.body).not.toHaveProperty('externalId');
    const cleared = await patch('/Groups/' + ids.get('ad:admins'), { op: 'replace', path: 'externalId', value: null });
    expect(cleared.body).not.toHaveProperty('externalId');
    expect(store.state.grants.get(person)?.capabilities).toEqual(['admin.connectors']);
    expect(store.state.audit.at(-1)).toMatchObject({
      action: 'grant.derived',
      subject: 'person:' + person,
      details: { capabilities: ['admin.connectors'] },
    });
  });
  test("a member's time of change moves with each group write that changes the groups the member's resource lists, and with no other (S13)", async () => {
    const { json, patch, create, store } = app();
    const [stays, comes, goes, outside] = [await create(1), await create(2), await create(3), await create(4)];
    const modified = async (id: string) => (await json('GET', '/Users/' + id)).body.meta.lastModified as string;
    const times = async () => ({
      stays: await modified(stays),
      comes: await modified(comes),
      goes: await modified(goes),
      outside: await modified(outside),
    });
    const before = await times();
    // A new group is on its members' resources from the time it was made. It once left their time where it was.
    const created = await json('POST', '/Groups', {
      schemas: [GROUP],
      externalId: 'ad:g',
      displayName: 'G',
      members: [{ value: stays }, { value: goes }],
    });
    const g = '/Groups/' + created.body.id,
      t1 = created.body.meta.lastModified;
    expect(await times()).toEqual({ ...before, stays: t1, goes: t1 });
    expect((await json('GET', '/Users/' + stays)).body.groups).toEqual([
      expect.objectContaining({ value: created.body.id, display: 'G' }),
    ]);
    // Who comes and who goes, and not who stays.
    const t2 = (
      await patch(
        g,
        { op: 'add', path: 'members', value: [{ value: comes }] },
        { op: 'remove', path: `members[value eq "${goes}"]` },
      )
    ).body.meta.lastModified;
    expect(await times()).toEqual({ ...before, stays: t1, comes: t2, goes: t2 });
    // A new name is the display every member's resource shows; the same name again is no change.
    const t3 = (await patch(g, { op: 'replace', path: 'displayName', value: 'Gruppen' })).body.meta.lastModified;
    await patch(g, { op: 'replace', path: 'displayName', value: 'Gruppen' });
    expect(await times()).toEqual({ ...before, stays: t3, comes: t3, goes: t2 });
    // A new key is no part of a member's resource.
    const t4 = (await patch(g, { op: 'replace', path: 'externalId', value: 'ad:gruppen' })).body.meta.lastModified;
    expect(t4 > t3).toBe(true);
    expect(await times()).toEqual({ ...before, stays: t3, comes: t3, goes: t2 });
    // A removed group is gone from its members' resources.
    expect((await json('DELETE', g)).status).toBe(204);
    const removed = await times();
    expect(removed.stays > t4).toBe(true);
    expect(removed).toEqual({ ...before, stays: removed.stays, comes: removed.stays, goes: t2 });
    expect((await json('GET', '/Users/' + stays)).body.groups).toEqual([]);
    // Neither is a unit's place in the tree.
    for (const externalId of ['unit:a', 'unit:b'])
      await json('POST', '/Groups', { schemas: [GROUP], externalId, displayName: externalId });
    const unit = await json('POST', '/Groups', {
      schemas: [GROUP, UNIT],
      externalId: 'unit:c',
      displayName: 'C',
      members: [{ value: outside }],
      [UNIT]: { parent: 'unit:a' },
    });
    const moved = await patch('/Groups/' + unit.body.id, { op: 'replace', path: UNIT + ':parent', value: 'unit:b' });
    expect([moved.status, moved.body[UNIT], moved.body.meta.lastModified > unit.body.meta.lastModified]).toEqual([
      200,
      { parent: 'unit:b' },
      true,
    ]);
    expect(await modified(outside)).toBe(unit.body.meta.lastModified);
    // Each was a write of a group, and none of a user.
    expect(store.state.audit.filter(row => row.action.startsWith('scim.')).map(row => row.action)).toEqual([
      ...Array(4).fill('scim.user.created'),
      'scim.group.created',
      'scim.group.patched',
      'scim.group.patched',
      'scim.group.patched',
      'scim.group.removed',
      ...Array(3).fill('scim.group.created'),
      'scim.group.patched',
    ]);
  });
  test("a group's time of change moves when a member's name changes, which the group lists as the member's display, and with no other change of the member (the mirror of S13)", async () => {
    const { json, patch, create, group, person, store } = app();
    const [anna, bo] = [await create(1), await create(2)];
    const gId = await group({ externalId: 'ad:g', displayName: 'G', members: [{ value: anna }, { value: bo }] }),
      g = '/Groups/' + gId,
      h = '/Groups/' + (await group({ externalId: 'ad:h', displayName: 'H', members: [{ value: anna }] }));
    const modified = async (path: string) => (await json('GET', path)).body.meta.lastModified as string;
    const [g0, h0] = [await modified(g), await modified(h)];
    // A new name is the member's display on every group that lists them, so each of those groups changed as `GET`
    // answers it. Its time once stayed where the group's own last write left it.
    const t1 = (await patch('/Users/' + anna, { op: 'replace', path: 'displayName', value: 'Anna Omdöpt' })).body.meta
      .lastModified as string;
    expect(t1 > g0 && t1 > h0).toBe(true);
    const read = (await json('GET', g)).body;
    expect([read.meta.lastModified, read.members.map((m: { display: string }) => m.display)]).toEqual([
      t1,
      ['Anna Omdöpt', 'User 2'],
    ]);
    expect(await modified(h)).toBe(t1);
    // The user write wrote no group: the time is read with the group, as a write of the group would take the group
    // after the person, against the order every group write takes them in.
    expect(store.state.groups.get(gId)?.updatedAt).toBe(g0);
    // The same time without the members, in a list, filtered, and in the answer to a write that changes nothing.
    expect(await modified(g + '?excludedAttributes=members')).toBe(t1);
    const filter = encodeURIComponent('externalId eq "ad:g"');
    expect(
      (await json('GET', `/Groups?filter=${filter}&excludedAttributes=members`)).body.Resources[0].meta.lastModified,
    ).toBe(t1);
    expect(
      (await json('GET', '/Groups')).body.Resources.map((r: { meta: { lastModified: string } }) => r.meta.lastModified),
    ).toEqual([t1, t1]);
    expect((await patch(g, { op: 'add', path: 'members', value: [{ value: anna }] })).body.meta.lastModified).toBe(t1);
    // A PUT that renames moves it too, on the groups that list the person and no other.
    const t2 = (await json('PUT', '/Users/' + bo, person(2, { displayName: 'Bo Omdöpt' }))).body.meta
      .lastModified as string;
    expect([await modified(g), await modified(h)]).toEqual([t2, t1]);
    // A new address, the same name again, and a new name of another group the member is in, which moves the member's
    // own time (S13), change no name a group lists.
    await patch('/Users/' + anna, { op: 'replace', path: 'emails[type eq "work"].value', value: 'anna@ny.se' });
    await patch('/Users/' + anna, { op: 'replace', path: 'displayName', value: 'Anna Omdöpt' });
    const renamedH = (await patch(h, { op: 'replace', path: 'displayName', value: 'H2' })).body.meta.lastModified;
    expect(await modified('/Users/' + anna)).toBe(renamedH);
    expect(await modified(g)).toBe(t2);
    // A member who has left is not listed, so their next name is no change of the group.
    const t3 = (await patch(g, { op: 'remove', path: `members[value eq "${bo}"]` })).body.meta.lastModified as string;
    expect(t3 > t2).toBe(true);
    await patch('/Users/' + bo, { op: 'replace', path: 'displayName', value: 'Bo Igen' });
    expect(await modified(g)).toBe(t3);
  });
});
