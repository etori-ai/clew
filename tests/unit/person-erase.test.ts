import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { ProposalRecord } from '../../apps/server/src/modules/calendar/model';
import { memoryProposalStore } from '../../apps/server/src/modules/calendar/adapters/memory';
import { INVITEE_ERASED, inviteeErasure } from '../../apps/server/src/modules/calendar/usecases/erasure';
import { memoryProvisionStore } from '../../apps/server/src/modules/people/adapters/memory';
import { SCIM } from '../../apps/server/src/modules/people/contracts';
import { ERASED, IDENTIFIERS_ABOUT } from '../../apps/server/src/modules/people/domain';
import type { ProvisionStore, ProvisionTx } from '../../apps/server/src/modules/people/ports';
import { PERSON_ERASED, personErasureUsecases, scimUsecases } from '../../apps/server/src/modules/people/usecases';
import { memoryPersonKeys } from '../person-keys';
import { unitsHeld } from '../held-units';

/**
 * An operator's erasure of a deactivated person (D123, Q7 of the 2026-11-12 users review) on the memory adapter: the
 * person pushed through the SCIM use cases as a source pushes them, the sign-in's rows written as `@clew/db/auth`
 * writes them (a unit test cannot run it), and the erasure's refusals, its one transaction and its audit row. The
 * calendar's part, the invitations and the planning cards, runs on the calendar's memory store bound through the
 * erasure port as composition binds it on PostgreSQL; that store commits on its own, so that the erasure's single
 * transaction across both is `tests/db/person-erase.test.ts`, which runs the same on PostgreSQL, the sign-in's own
 * writes included.
 */
const BASE = 'https://clew.test/scim/v2';
const OPERATOR = 'operator:cli';
const ISSUER = 'https://idp.sundsvall.test',
  OTHER_ISSUER = 'https://idp2.sundsvall.test',
  THIRD_ISSUER = 'https://idp3.sundsvall.test';
const user = (externalId: string, userName: string, displayName: string, email: string) => ({
  schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
  externalId,
  userName,
  displayName,
  emails: [{ value: email, type: 'work', primary: true }],
  active: true,
});
const group = (externalId: string, displayName: string, members: string[]) => ({
  schemas: ['urn:ietf:params:scim:schemas:core:2.0:Group'],
  externalId,
  displayName,
  members: members.map(value => ({ value })),
});
const patch = (...Operations: Array<{ op: string; path?: string; value?: unknown }>) => ({
  schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
  Operations,
});
function harness() {
  const calendar = memoryProposalStore();
  const store = memoryProvisionStore({
    erasure: () => ({ invitee: input => calendar.transaction(tx => inviteeErasure(tx).invitee(input)) }),
  });
  let tick = 0,
    seq = 0;
  const clock = () => new Date(Date.UTC(2026, 10, 13, 6, 0, tick++));
  const scim = scimUsecases({ store, clock, ids: () => 'id-' + ++seq, digest: token => 'digest:' + token });
  const p = { id: 'metakatalogen', organisationId: 'sundsvall', label: 'Metakatalogen' };
  store.state.provisioners.set('digest:secret', p);
  return { store, calendar, scim, p, clock, erasure: personErasureUsecases({ store, clock }) };
}
const T0 = '2026-11-10T08:00:00.000Z';
const invite = (
  id: string,
  threadId: string,
  personId: string,
  status: ProposalRecord['status'],
  participant: ProposalRecord['participant'],
): ProposalRecord => ({
  id,
  threadId,
  personId,
  status,
  participant,
  start: '2026-11-17T09:00:00.000Z',
  end: '2026-11-17T09:45:00.000Z',
  eventUid: null,
  eventRef: null,
  eventRevision: null,
  eventIcalUid: null,
  confirmedAt: null,
  undoUntil: null,
  reminders: 0,
  remindedAt: null,
});
const row = (ref: string, label: string) => ({
  ref,
  label,
  detail: 'tis 17 nov 10:00–10:45',
  selectable: true,
  selected: true,
});
/**
 * Two managers' planning cards that name Anna (D30): Maja's, with a time sent to her, one drawn for her and never
 * sent, and one drawn for Bo, each a row; and Lars's, from a round that could not place her or Bo, a row each without
 * a proposal. Every row carries the name it was drawn with, as `samtal.ts` draws it.
 */
async function planningCards(calendar: ReturnType<typeof memoryProposalStore>, anna: string, bo: string) {
  const her = { personId: anna, name: 'Anna Berg', email: 'anna.berg@sundsvall.se' };
  await calendar.transaction(async tx => {
    for (const [id, personId] of [
      ['card-maja', 'maja'],
      ['card-lars', 'lars'],
    ] as const)
      await tx.insertThread({
        id,
        personId,
        sourceAuthorization: 'v1',
        topic: 'utvecklingssamtal',
        title: 'Planera utvecklingssamtal',
        week: '2026-W47',
        area: 'Personal',
        summary: 'Utvecklingssamtal',
        trigger: { reason: '2 samtal saknar tid', source: 'Kalendern', at: T0 },
        createdAt: T0,
        updatedAt: T0,
      });
    await tx.insertProposals([
      invite('proposal-1', 'card-maja', 'maja', 'confirmed', her),
      invite('proposal-2', 'card-maja', 'maja', 'proposed', { ...her, email: 'Anna.Berg@Sundsvall.se' }),
      invite('proposal-3', 'card-maja', 'maja', 'proposed', {
        personId: bo,
        name: 'Bo Ek',
        email: 'bo.ek@sundsvall.se',
      }),
    ]);
    await tx.updateThread('card-maja', {
      items: [
        row('proposal:proposal-1', 'Anna Berg'),
        row('proposal:proposal-2', 'Anna Berg'),
        row('proposal:proposal-3', 'Bo Ek'),
      ],
    });
    await tx.updateThread('card-lars', {
      items: [
        {
          ref: 'unplaced:' + anna,
          label: 'Anna Berg',
          detail: 'Ingen gemensam tid',
          selectable: false,
          selected: false,
        },
        { ref: 'unplaced:' + bo, label: 'Bo Ek', detail: 'Ingen gemensam tid', selectable: false, selected: false },
      ],
    });
  });
}
/**
 * Anna as a source leaves her: pushed, renamed and given a new source key, given a title, phone numbers and an
 * employment, placed on a unit and in a plain group; bound under two issuers with two sessions, refused twice, rebound
 * once, bound first and released under a third issuer, and claimed by sign-ins that bound nobody. Bo is a colleague on
 * the same unit, whose sign-in was refused because it brought the subject Anna held.
 */
async function anna() {
  const h = harness(),
    { store, scim, p } = h;
  const unit = await scim.createGroup(p, group('unit:skola', 'Bergsåkers skola', []), BASE);
  const id = (await scim.createUser(p, user('mk-anna', 'annber', 'Anna Berg', 'anna.berg@sundsvall.se'), BASE)).id;
  const bo = (await scim.createUser(p, user('mk-bo', 'bo.ek', 'Bo Ek', 'bo.ek@sundsvall.se'), BASE)).id;
  await scim.patchUser(
    p,
    id,
    patch(
      { op: 'replace', path: 'userName', value: 'anna.berg' },
      { op: 'replace', path: 'externalId', value: 'hr-anna' },
    ),
    BASE,
  );
  await scim.replaceUser(
    p,
    id,
    {
      ...user('hr-anna', 'anna.berg', 'Anna Berg', 'anna.berg@sundsvall.se'),
      schemas: ['urn:ietf:params:scim:schemas:core:2.0:User', SCIM.employment],
      title: 'Lärare',
      photos: [{ value: 'https://portraits.example.test/anna.jpg', type: 'thumbnail' }],
      phoneNumbers: [
        { type: 'work', value: '060-19 10 00' },
        { type: 'mobile', value: '070-123 45 67' },
      ],
      [SCIM.employment]: { employments: [{ unitId: 'skola', title: 'Lärare i svenska' }] },
    },
    BASE,
  );
  await scim.patchGroup(p, unit.id, patch({ op: 'add', path: 'members', value: [{ value: id }, { value: bo }] }), BASE);
  const choir = await scim.createGroup(p, group('kor', 'Kören', [id]), BASE);
  store.state.bindings.push(
    { issuer: ISSUER, subject: 'sub-anna-3', personId: id },
    { issuer: OTHER_ISSUER, subject: 'sub-anna-b', personId: id },
    { issuer: ISSUER, subject: 'sub-bo', personId: bo },
  );
  store.state.sessions.push(
    { digest: 'd1', personId: id },
    { digest: 'd2', personId: id },
    { digest: 'd3', personId: bo },
  );
  // Her managers' planning cards: invitations to her drawn with her name and address as they were then, and rows.
  await planningCards(h.calendar, id, bo);
  store.state.authenticationAudit.push(
    { actor: 'claim:annber', action: 'identity-unmatched' },
    { actor: 'claim:ANNA.BERG', action: 'identity-unmatched' },
    { actor: 'claim:Anna.Berg@Sundsvall.se', action: 'identity-unmatched' },
    { actor: 'claim:bo.ek', action: 'identity-unmatched' },
    { actor: 'person:' + id, action: 'identity-bound' },
    { actor: null, action: 'login-denied' },
  );
  const claim = { issuer: ISSUER, claim: 'preferred_username' };
  store.state.audit.push(
    { actor: 'person:' + id, action: 'identity.bound', subject: 'person:' + id, details: claim },
    {
      actor: 'person:' + bo,
      action: 'identity.conflict',
      subject: 'person:' + bo,
      details: { ...claim, value: 'bo.ek', subject: 'sub-anna', holder: 'person:' + id },
    },
    {
      actor: 'person:' + id,
      action: 'identity.conflict',
      subject: 'person:' + id,
      details: { ...claim, value: 'anna.berg', subject: 'sub-anna-2' },
    },
    {
      actor: OPERATOR,
      action: 'identity.rebound',
      subject: 'person:' + id,
      details: { issuer: ISSUER, oldSubject: 'sub-anna', newSubject: 'sub-anna-3', operator: 'Synthetic Operator' },
    },
    // A first binding has no subject before it, and a release none after it.
    {
      actor: OPERATOR,
      action: 'identity.rebound',
      subject: 'person:' + id,
      details: { issuer: THIRD_ISSUER, oldSubject: null, newSubject: 'sub-anna-c', operator: 'Synthetic Operator' },
    },
    {
      actor: OPERATOR,
      action: 'identity.rebound',
      subject: 'person:' + id,
      details: { issuer: THIRD_ISSUER, oldSubject: 'sub-anna-c', newSubject: null, operator: 'Synthetic Operator' },
    },
    // A write to a row from before provisioning names its missing source key as the empty one (`fieldsOf`).
    {
      actor: 'provisioner:' + p.id,
      action: 'scim.user.patched',
      subject: 'person:' + id,
      details: { changed: ['title'], userName: 'anna.berg', externalId: '' },
    },
  );
  return { ...h, id, bo, unit, choir };
}
/** Every value that named Anna, as each store holds it. */
const HER_VALUES = [
  'annber',
  'anna.berg',
  'mk-anna',
  'hr-anna',
  'Anna Berg',
  '060-19 10 00',
  '070-123 45 67',
  'Lärare',
  // Every subject of hers begins with it.
  'sub-anna',
];

describe('erasing a person (D123)', () => {
  test('refuses a person who is still active and an id the people table does not hold, writing nothing', async () => {
    const { store, erasure, id } = await anna();
    const before = structuredClone(store.state);
    expect(await erasure.erasePerson(OPERATOR, id)).toEqual({ refused: 'active' });
    // A person is named by their id: a user name in any case, an id nobody holds and one no id can be are nobody.
    for (const key of ['anna.berg', 'ANNA.BERG', 'nobody', '', id + '\u0000'])
      expect(await erasure.erasePerson(OPERATOR, key)).toEqual({ refused: 'unknown' });
    expect(store.state).toEqual(before);
  });

  test('clears the record and what names the person, keeps every event and the id, and audits counts only', async () => {
    const { store, calendar, scim, p, erasure, id, bo, unit, choir } = await anna();
    await scim.deleteUser(p, id);
    const held = store.state.users.get(id)!,
      events = store.state.audit.map(row => [row.action, row.subject]);
    expect(unitsHeld(store.state, id)).toHaveLength(1);
    expect(store.state.grants.has(id)).toBe(true);

    const erased = await erasure.erasePerson(OPERATOR, id);
    const counts = {
      fields: 8,
      memberships: 2,
      assignments: 1,
      grants: 1,
      bindings: 2,
      sessions: 2,
      auditRows: 10,
      signInRows: 3,
      invitations: 2,
      planningRows: 3,
      drafts: 1,
    };
    expect(erased).toEqual({ erased: counts });
    const at = store.state.users.get(id)!.updatedAt;
    expect(at > held.updatedAt).toBe(true);
    // The row keeps its id, organisation, deactivation and creation; the user name and the source key are gone.
    expect(store.state.users.get(id)).toEqual({
      ...held,
      name: '',
      email: null,
      photos: [],
      phoneNumbers: [],
      employments: [],
      title: null,
      userName: null,
      externalId: null,
      updatedAt: at,
    });
    // A provisioner reads the id where the user name was, as for any record without one, and nothing else of hers.
    expect(await scim.getUser(p, id, BASE)).toEqual({
      schemas: [SCIM.user],
      id,
      userName: id,
      displayName: '',
      name: { formatted: '' },
      emails: [],
      active: false,
      groups: [],
      meta: { resourceType: 'User', created: held.createdAt, lastModified: at, location: `${BASE}/Users/${id}` },
    });
    // No key names her now: neither her id nor a name she held resolves to her (D122), so that nothing started about
    // her can be decided or sent with her id in a user name's place.
    const keys = memoryPersonKeys(store.state);
    expect(await keys.userName(id)).toBeNull();
    expect(await keys.holders(bo, [id, 'annber', 'anna.berg'])).toEqual(new Map());
    expect([...store.state.members].filter(key => key.endsWith('\u0000' + id))).toEqual([]);
    expect([...store.state.members].filter(key => key.endsWith('\u0000' + bo))).toHaveLength(1);
    expect([store.state.groups.get(unit.id)!.updatedAt, store.state.groups.get(choir.id)!.updatedAt]).toEqual([at, at]);
    expect(unitsHeld(store.state, id) ?? []).toEqual([]);
    expect(store.state.grants.has(id)).toBe(false);
    expect(store.state.grants.has(bo)).toBe(true);
    expect(store.state.bindings).toEqual([{ issuer: ISSUER, subject: 'sub-bo', personId: bo }]);
    expect(store.state.sessions).toEqual([{ digest: 'd3', personId: bo }]);
    // Her invitations stay, the manager's history, by her id alone, the one sent as it was and the one never sent
    // withdrawn; Bo's keeps his name and address. Her rows leave both cards, which take the erasure's time as their
    // version, and Bo's stay as they were drawn.
    const maja = (await calendar.readThread('maja', 'card-maja'))!,
      lars = (await calendar.readThread('lars', 'card-lars'))!;
    expect(maja.proposals.map(p => [p.id, p.status, p.participant])).toEqual([
      ['proposal-1', 'confirmed', { personId: id, name: '', email: '' }],
      ['proposal-2', 'superseded', { personId: id, name: '', email: '' }],
      ['proposal-3', 'proposed', { personId: bo, name: 'Bo Ek', email: 'bo.ek@sundsvall.se' }],
    ]);
    expect(maja.thread.items.map(i => [i.ref, i.label])).toEqual([['proposal:proposal-3', 'Bo Ek']]);
    expect(lars.thread.items.map(i => [i.ref, i.label])).toEqual([['unplaced:' + bo, 'Bo Ek']]);
    expect([maja.thread.updatedAt, lars.thread.updatedAt]).toEqual([at, at]);
    // The card's own view leaves the withdrawn time out, so nothing of hers is drawn there.
    expect(maja.thread.proposals.map(p => p.id)).toEqual(['proposal-1', 'proposal-3']);
    // One row per card, by the erasure's actor, ids and a count only.
    expect(calendar.audit).toEqual([
      {
        actor: OPERATOR,
        action: INVITEE_ERASED,
        subject: 'thread:card-lars',
        at,
        details: { person: id, rows: 1, drafts: [] },
      },
      {
        actor: OPERATOR,
        action: INVITEE_ERASED,
        subject: 'thread:card-maja',
        at,
        details: { person: id, rows: 2, drafts: ['proposal-2'] },
      },
    ]);

    // Every event stays where it was, and the erasure's own row comes last.
    expect(store.state.audit.map(row => [row.action, row.subject])).toEqual([
      ...events,
      [PERSON_ERASED, 'person:' + id],
    ]);
    expect(store.state.audit.at(-1)).toEqual({
      actor: OPERATOR,
      action: PERSON_ERASED,
      subject: 'person:' + id,
      details: counts,
    });
    const rows = (action: string, subject = 'person:' + id) =>
      store.state.audit.filter(row => row.action === action && row.subject === subject).map(row => row.details);
    expect(rows('scim.user.created')).toEqual([{ userName: ERASED, externalId: ERASED }]);
    // An empty source key held nothing, and stays as it was.
    expect(rows('scim.user.patched')).toEqual([
      { changed: ['externalId', 'userName'], userName: ERASED, externalId: ERASED },
      { changed: ['title'], userName: ERASED, externalId: '' },
    ]);
    expect(rows('scim.user.deactivated')).toEqual([{ userName: ERASED, externalId: ERASED }]);
    expect(rows('identity.bound')).toEqual([{ issuer: ISSUER, claim: 'preferred_username' }]);
    expect(rows('identity.conflict')).toEqual([
      { issuer: ISSUER, claim: 'preferred_username', value: ERASED, subject: ERASED },
    ]);
    // A rebind from no binding and a release to none still say so: a null held nothing.
    expect(rows('identity.rebound')).toEqual([
      { issuer: ISSUER, oldSubject: ERASED, newSubject: ERASED, operator: 'Synthetic Operator' },
      { issuer: THIRD_ISSUER, oldSubject: null, newSubject: ERASED, operator: 'Synthetic Operator' },
      { issuer: THIRD_ISSUER, oldSubject: ERASED, newSubject: null, operator: 'Synthetic Operator' },
    ]);
    // Bo's refused sign-in keeps his name and who held the subject, by id; the subject was Anna's account.
    expect(rows('identity.conflict', 'person:' + bo)).toEqual([
      { issuer: ISSUER, claim: 'preferred_username', value: 'bo.ek', subject: ERASED, holder: 'person:' + id },
    ]);
    expect(store.state.authenticationAudit.map(row => row.actor)).toEqual([
      'claim:' + ERASED,
      'claim:' + ERASED,
      'claim:' + ERASED,
      'claim:bo.ek',
      'person:' + id,
      null,
    ]);
    const kept = JSON.stringify([
      [...store.state.users.values()].filter(u => u.id === id),
      store.state.audit,
      store.state.authenticationAudit,
      store.state.bindings,
      maja.proposals.filter(p => p.participant.personId === id),
      maja.thread,
      lars.thread,
      calendar.audit,
    ]).toLowerCase();
    for (const value of HER_VALUES) expect(kept).not.toContain(value.toLowerCase());

    // Run again, nothing is left: it says so with zero counts, and the record keeps its time of change.
    expect(await erasure.erasePerson(OPERATOR, id)).toEqual({
      erased: {
        fields: 0,
        memberships: 0,
        assignments: 0,
        grants: 0,
        bindings: 0,
        sessions: 0,
        auditRows: 0,
        signInRows: 0,
        invitations: 0,
        planningRows: 0,
        drafts: 0,
      },
    });
    expect(store.state.users.get(id)!.updatedAt).toBe(at);
    expect(calendar.audit).toHaveLength(2);

    // The name and the key are free: the source pushes them again as a new person, whom the name now names, and the
    // old one stays erased.
    const again = await scim.createUser(p, user('hr-anna', 'Anna.Berg', 'Anna Berg', 'anna.berg@sundsvall.se'), BASE);
    expect(again.id).not.toBe(id);
    expect((await scim.createUser(p, user('mk-anna', 'annber', 'Anna Berg', 'a@sundsvall.se'), BASE)).id).not.toBe(id);
    expect(await keys.holders(bo, ['anna.berg'])).toEqual(new Map([['anna.berg', again.id]]));
    expect(store.state.users.get(id)).toMatchObject({ userName: null, externalId: null, enabled: false });
  });

  test('a second erasure takes the person out of a group a stale push put them back in, and moves their time of change (S13)', async () => {
    const { store, scim, p, erasure, id, choir } = await anna();
    await scim.deleteUser(p, id);
    await erasure.erasePerson(OPERATOR, id);
    const first = store.state.users.get(id)!.updatedAt;
    // A push the source sent before it stopped sending her lists her in the choir again.
    await scim.patchGroup(p, choir.id, patch({ op: 'add', path: 'members', value: [{ value: id }] }), BASE);
    expect((await scim.getUser(p, id, BASE)).groups.map(g => g.value)).toEqual([choir.id]);
    expect(await erasure.erasePerson(OPERATOR, id)).toEqual({
      erased: {
        fields: 0,
        memberships: 1,
        assignments: 0,
        grants: 0,
        bindings: 0,
        sessions: 0,
        auditRows: 0,
        signInRows: 0,
        invitations: 0,
        planningRows: 0,
        drafts: 0,
      },
    });
    // Her resource no longer lists the group, so its time of change is the erasure's, as the group's is.
    const at = store.state.groups.get(choir.id)!.updatedAt;
    expect(at > first).toBe(true);
    expect([...store.state.members].filter(key => key.endsWith('\u0000' + id))).toEqual([]);
    expect(store.state.users.get(id)!.updatedAt).toBe(at);
    expect(await scim.getUser(p, id, BASE)).toMatchObject({ groups: [], meta: { lastModified: at } });
  });

  test("someone else holding the person's id as a user name, in any case, does not stop the erasure", async () => {
    const { store, scim, p, erasure, id } = await anna();
    await scim.deleteUser(p, id);
    // A user name is the source's to choose. The erased record holds none, so nothing it holds can collide.
    const other = (await scim.createUser(p, user('mk-x', id.toUpperCase(), 'X', 'x@sundsvall.se'), BASE)).id;
    expect(await erasure.erasePerson(OPERATOR, id)).toMatchObject({ erased: { fields: 8 } });
    expect(store.state.users.get(id)!.userName).toBeNull();
    expect(store.state.users.get(other)!.userName).toBe(id.toUpperCase());
  });

  test('a person whose id is their user name, as the development stack writes its sign-in personas, gives it up too', async () => {
    const { store, scim, p, erasure } = harness();
    // `scripts/auth-setup.ts` writes such a row; the provisioner then writes to it by that id.
    const T = '2026-11-01T00:00:00.000Z';
    store.state.users.set('hillevi', {
      id: 'hillevi',
      organisationId: p.organisationId,
      externalId: 'dev:hillevi',
      userName: 'hillevi',
      name: 'Hillevi Berg',
      email: 'hillevi@clew.test',
      photos: [],
      phoneNumbers: [],
      employments: [],
      title: null,
      enabled: false,
      createdAt: T,
      updatedAt: T,
    });
    // Name, e-mail, user name and source key.
    expect(await erasure.erasePerson(OPERATOR, 'hillevi')).toMatchObject({ erased: { fields: 4 } });
    expect(store.state.users.get('hillevi')).toMatchObject({ userName: null, externalId: null });
    expect(await memoryPersonKeys(store.state).userName('hillevi')).toBeNull();
    expect((await scim.getUser(p, 'hillevi', BASE)).userName).toBe('hillevi');
    const again = await scim.createUser(p, user('dev:hillevi', 'hillevi', 'Hillevi Berg', 'hillevi@clew.test'), BASE);
    expect(again.id).not.toBe('hillevi');
  });

  test('writes all of it or nothing: a write that fails last leaves everything as it was', async () => {
    const { store, scim, p, clock, id } = await anna();
    await scim.deleteUser(p, id);
    const before = structuredClone(store.state);
    // The erasure's own audit row is its last write: when it fails, every write before it goes with it.
    const failing: ProvisionStore = {
      ...store,
      transaction: <T>(work: (tx: ProvisionTx) => Promise<T>) =>
        store.transaction(tx =>
          work({
            ...tx,
            audit: async () => {
              throw new Error('the audit row could not be written');
            },
          }),
        ),
    };
    await expect(personErasureUsecases({ store: failing, clock }).erasePerson(OPERATOR, id)).rejects.toThrow(
      'the audit row could not be written',
    );
    // The calendar's memory store commits on its own; on PostgreSQL its writes are the erasure's transaction's and go
    // with it (`tests/db/person-erase.test.ts`).
    expect(store.state).toEqual(before);
  });

  test('every SCIM row about a person holds identifiers only where the erasure looks for them', async () => {
    const { store, scim, p } = harness();
    const id = (await scim.createUser(p, user('mk-1', 'cecilia', 'Cecilia', 'c@sundsvall.se'), BASE)).id;
    await scim.patchUser(p, id, patch({ op: 'replace', path: 'userName', value: 'cecilia.l' }), BASE);
    await scim.replaceUser(
      p,
      id,
      { ...user('mk-1', 'cecilia.l', 'Cecilia L', 'c@sundsvall.se'), title: 'Rektor' },
      BASE,
    );
    await scim.patchUser(p, id, patch({ op: 'replace', path: 'active', value: false }), BASE);
    await scim.patchUser(p, id, patch({ op: 'replace', path: 'active', value: true }), BASE);
    await scim.deleteUser(p, id);
    const written = store.state.audit.filter(row => row.action.startsWith('scim.user.'));
    expect(new Set(written.map(row => row.action))).toEqual(
      new Set(Object.keys(IDENTIFIERS_ABOUT).filter(action => action.startsWith('scim.user.'))),
    );
    // `changed` names attributes and `via` the verb; every other key is one the erasure replaces.
    for (const row of written)
      for (const key of Object.keys(row.details))
        expect([row.action, ['changed', 'via', ...IDENTIFIERS_ABOUT[row.action]!].includes(key)]).toEqual([
          row.action,
          true,
        ]);
  });
});

/**
 * The script's arguments: every malformed call is refused with exit code 2 and the usage line before the database is
 * asked anything, an option given twice among them, so that a copied line cannot erase the wrong person. The database
 * it is given cannot be reached, so a call that got that far would end with exit code 1 instead.
 */
const script = join(import.meta.dir, '../../scripts/person-erase.ts');
function run(...args: string[]) {
  const result = Bun.spawnSync([process.execPath, script, ...args], {
    env: { ...process.env, DATABASE_URL: 'postgres://nobody@127.0.0.1:1/nothing' },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return { code: result.exitCode, out: result.stdout.toString(), err: result.stderr.toString().trim() };
}
const usage = 'Usage: bun scripts/person-erase.ts --person <person id> --confirm';
describe('scripts/person-erase.ts refuses, asking the database nothing,', () => {
  const malformed: Array<[string, string[]]> = [
    ['no arguments', []],
    ['no person', ['--confirm']],
    ['a person given twice', ['--person', 'p1', '--person', 'p2', '--confirm']],
    ['--confirm given twice', ['--person', 'p1', '--confirm', '--confirm']],
    ['an option where a value belongs', ['--person', '--confirm']],
    ['an empty person id', ['--person', '', '--confirm']],
    ['a stray argument', ['--person', 'p1', 'p2', '--confirm']],
    ['an option it does not take', ['--person', 'p1', '--confirm', '--force']],
  ];
  for (const [name, args] of malformed)
    test(name, () => expect(run(...args)).toEqual({ code: 2, out: '', err: usage }));
  test('a call without --confirm, saying what it would erase', () => {
    expect(run('--person', 'p1')).toEqual({
      code: 2,
      out: '',
      err:
        'Erasing person "p1" clears their name, e-mail address, phone numbers, employments, title, user name and source key, removes their groups, placements, grant, sign-in bindings and sessions, clears their name and address from the invitations sent to them, takes their rows off their managers\' planning cards and withdraws the times drawn for them and never sent, and replaces their identifiers in the audit trail, and cannot be undone. Run again with --confirm to erase.\n' +
        usage,
    });
  });
});
