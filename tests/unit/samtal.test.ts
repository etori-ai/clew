import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext } from '../../packages/contracts/src/index';
import { memoryCalendar, occurrence } from '../../packages/calendar/src/memory';
import { localInstant } from '../../packages/calendar/src/dates';
import { FREE_BUSY_TARGETS } from '../../packages/calendar/src/model';
import { memoryObligations, memoryProposalStore } from '../../apps/server/src/modules/calendar/adapters/memory';
import type {
  NotifyDraft,
  PlanningRound,
  ProposalThreadPatch,
  UnitMember,
} from '../../apps/server/src/modules/calendar/model';
import {
  FOLLOW_UP,
  nextCheck,
  nextReminderAt,
  obligationPlan,
  returnAt,
} from '../../apps/server/src/modules/calendar/usecases/obligation';
import { dayLoad, unplacedReasons, planWeek } from '../../packages/calendar/src/proposals';
import { obligationStep, replySummary, TALK_PLANNING_TOPIC as TOPIC } from '../../packages/contracts/src/index';
import { calendarUsecases } from '../../apps/server/src/modules/calendar/usecases/samtal';
import { calendarDecisions, type CalendarApproval } from '../../apps/server/src/modules/calendar/usecases/decisions';
import { INVITEE_ERASED, inviteeErasure } from '../../apps/server/src/modules/calendar/usecases/erasure';
import { chunks, dueLabel, teamFromStaff } from '../../apps/server/src/modules/calendar/domain';
import { talksRound } from '../../apps/server/src/modules/calendar/adapters/talks-round';
import { memoryFollowupStore } from '../../apps/server/src/modules/calendar/adapters/followup-memory';
import { followupUsecases } from '../../apps/server/src/modules/calendar/usecases/followups';
import { followupFixture } from '../followup-contract';
import { InputError } from '../../apps/server/src/context';

/**
 * The utvecklingssamtal path end to end without Nextcloud or Postgres (D25): the real planner over a calendar in
 * memory, the proposal store in memory, a clock the test owns. From the nightly draw to the human decision, the
 * undo window and the timer that makes it final.
 */
const persona = (id: string, role: 'manager' | 'employee'): AuthenticatedContext => ({
  id,
  name: id === 'hillevi' ? 'Hillevi Berg' : 'Hassan Ali',
  unitId: 'unit-skola',
  unitLabel: 'Skönsmons skola',
  role,
  organisationId: 'sundsvall',
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  async authorize() {
    return { version: 'v1' };
  },
});
const hillevi = persona('hillevi', 'manager'),
  hassan = persona('hassan', 'employee');
const account = { ref: 'memory:account:hillevi', email: 'hillevi@clew.test', name: 'Hillevi Berg' };
const members: UnitMember[] = ['Anna Lindqvist', 'Erik Sandström', 'Maria Källström', 'Johan Byström'].map(name => {
  const first = name
    .split(' ')[0]!
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z]/g, '');
  return { personId: first, ref: 'memory:account:' + first, email: first + '@clew.test', name };
});
const T0 = '2026-11-04T07:00:00.000Z'; // a Wednesday; the next week starts 2026-11-09
const MINUTE = 60_000;
function fakeClock(start = T0) {
  let now = Date.parse(start);
  const clock = () => new Date(now);
  return Object.assign(clock, {
    advance(ms: number) {
      now += ms;
    },
  });
}
/** The round the planner works towards in these tests: the deadline the planner had before D96. */
const ROUND: PlanningRound = {
  label: 'Utvecklingssamtal 2026',
  opensOn: '2026-09-01',
  dueOn: '2026-11-28',
  held: [],
  booked: [],
};
function world(options: { round?: PlanningRound | null; team?: UnitMember[] } = {}) {
  const calendar = memoryCalendar(account),
    store = memoryProposalStore(),
    clock = fakeClock(),
    obligations = memoryObligations();
  const notified: Array<{ personId: string; draft: NotifyDraft }> = [];
  let n = 0;
  const setting = {
    round: options.round === undefined ? ROUND : options.round,
    team: options.team ?? members,
    // Another manager's own team, calendar and identity, for a person with two managers (M1).
    teams: new Map<string, UnitMember[]>(),
    calendars: new Map<string, ReturnType<typeof memoryCalendar>>(),
    personas: new Map<string, AuthenticatedContext>([['hillevi', hillevi]]),
  };
  const deps = {
    store,
    bind: (p: AuthenticatedContext) => ({ provider: setting.calendars.get(p.id) ?? calendar }),
    team: async (p: AuthenticatedContext) =>
      setting.teams.get(p.id) ?? (p.role === 'manager' && p.id === 'hillevi' ? setting.team : []),
    round: async () => setting.round,
    clock,
    ids: () => `id-${++n}`,
    people: { personaFor: async (id: string) => setting.personas.get(id) },
    notify: async (personId: string, draft: NotifyDraft) => {
      notified.push({ personId, draft });
      return 'card-' + notified.length;
    },
    obligations,
  };
  const usecases = calendarUsecases(deps);
  return { calendar, store, clock, obligations, notified, deps, setting, ...usecases };
}
/** The human decision over the same store and team as the planner; approvals are recorded, never sent. */
function deciding(w: ReturnType<typeof world>) {
  const approved: CalendarApproval[] = [];
  const decisions = calendarDecisions({
    ...w.deps,
    approve: async (_p, input) => {
      approved.push(input);
    },
    previous: async () => undefined,
  });
  return { approved, confirm: decisions.confirm };
}
async function seedConfirmed(w: ReturnType<typeof world>, threadId: string, ids: string[]) {
  const current = (await w.store.readThread(hillevi.id, threadId))!;
  for (const p of current.proposals.filter(p => ids.includes(p.id))) {
    const e = await w.calendar.create('fixture-' + p.id, {
      title: 'Utvecklingssamtal · ' + p.participant.name,
      start: p.start,
      end: p.end,
      participants: [p.participant.email],
    });
    await w.store.transaction(async tx => {
      await tx.updateProposals([p.id], {
        status: 'confirmed',
        eventRef: e.ref,
        eventUid: e.uid,
        eventRevision: e.revision,
        confirmedAt: T0,
      });
      await tx.updateThread(threadId, { waitingOn: 'svar från medarbetarna' });
    });
  }
  return (await w.store.readThread(hillevi.id, threadId))!.thread;
}
/** The two in-memory stores are separate. Reload the persisted replies at the transaction boundary, as in Postgres. */
async function checkInvitations(w: ReturnType<typeof world>, id: string) {
  const fixture = followupFixture(id);
  const load = async () => {
    const card = (await w.store.readThread(hillevi.id, id))!;
    return memoryFollowupStore({ ...fixture, ...card });
  };
  const initial = (await w.store.readThread(hillevi.id, id))!;
  Object.assign(fixture.policy!, {
    personId: hillevi.id,
    unitId: hillevi.unitId,
    proposalIds: initial.proposals.filter(p => p.status !== 'proposed').map(p => p.id),
  });
  fixture.timer!.dueAt = T0;
  let store = await load();
  const checks = followupUsecases({
    current: w.deps.people.personaFor,
    team: w.deps.team,
    clock: w.clock,
    store: { read: key => store.read(key), transaction: fn => store.transaction(fn) },
    async readReplies(key) {
      const result = await w.readReplies(key);
      store = await load();
      return result;
    },
  });
  await checks.fire(id, 1);
  await checks.fire(id, 1);
  return { ...(await store.read(id))!, delivered: store.deliveries(), audit: store.audits() };
}
const actions = (store: ReturnType<typeof memoryProposalStore>, id: string) =>
  store.audit.filter(e => e.subject === 'thread:' + id).map(e => e.action);
const held = (name: string, day: string) =>
  occurrence(
    {
      uid: 'held-' + name,
      title: 'Utvecklingssamtal · ' + name,
      start: localInstant(`${day}T13:00`),
      end: localInstant(`${day}T14:00`),
      participants: [
        {
          email:
            name
              .split(' ')[0]!
              .toLowerCase()
              .normalize('NFD')
              .replace(/[^a-z]/g, '') + '@clew.test',
          name,
          response: 'accepted',
          resource: false,
        },
      ],
    },
    account,
  );

/** The invitee answers the invitation sent to this address. */
const accept = (w: ReturnType<typeof world>, email: string, response: 'accepted' | 'declined') => {
  const event = w.calendar.events.find(e => e.participants.some(p => p.email === email))!;
  event.participants = event.participants.map(p => (p.email === email ? { ...p, response } : p));
};

describe('the nightly draw', () => {
  test('pushes one proposal thread for a manager with a slot per member, items and an audit row; nothing for an employee', async () => {
    const w = world();
    expect(await w.ensureProposalThread(hassan)).toBeUndefined();
    const t = (await w.ensureProposalThread(hillevi))!;
    expect(t).toMatchObject({
      topic: TOPIC,
      state: 'open',
      week: '2026-11-09',
      title: 'Planera utvecklingssamtal vecka 46',
      connector: 'calendar',
      area: 'utvecklingssamtal',
      createdAt: T0,
      trigger: {
        reason: '4 samtal saknar tid före 28 november',
        source: 'Nattlig genomgång 06:00',
        at: T0,
        sourceRaisedAt: T0,
      },
    });
    expect(t.proposals.map(p => p.participant.name).sort()).toEqual(members.map(m => m.name).sort());
    expect(t.items.map(i => [i.ref, i.selected])).toEqual(t.proposals.map(p => ['proposal:' + p.id, true]));
    expect(t.messages.map(m => m.body)).toEqual([t.summary]);
    expect(t.summary).toContain(
      '4 utvecklingssamtal återstår före 28 november, om 24 dagar. Jag har ritat in 4 förslag vecka 46',
    );
    expect(w.store.audit).toEqual([
      {
        actor: 'assistant:scan',
        action: 'thread.pushed',
        subject: 'thread:' + t.id,
        at: T0,
        details: { topic: TOPIC, week: '2026-11-09', proposals: 4, owner: 'hillevi' },
      },
    ]);
    expect((await w.ensureProposalThread(hillevi))!.id).toBe(t.id);
    expect(w.store.audit.length).toBe(1);
  });
  test('leaves out members the round records as held or booked, and reports the status; a meeting in the calendar is never taken for a talk (D132)', async () => {
    const w = world({ round: { ...ROUND, held: ['anna'], booked: ['erik'] } });
    // A meeting whose title reads as a talk settles nothing: only the round says who has one.
    w.calendar.events.push(held('Maria Källström', '2026-11-05'));
    const t = (await w.ensureProposalThread(hillevi))!;
    expect(t.proposals.map(p => p.participant.name).sort()).toEqual(['Johan Byström', 'Maria Källström']);
    expect(t.trigger.reason).toBe('2 samtal saknar tid före 28 november');
    expect(await w.samtalStatus(hillevi)).toEqual({ held: 1, booked: 1, members: 4, deadline: '28 november' });
  });
  test("plans around the manager's meetings and the members' busy time, and refuses when a member's calendar cannot be read", async () => {
    const w = world();
    for (const day of ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12'])
      w.calendar.events.push(
        occurrence(
          { uid: 'm-' + day, title: 'Ledning', start: localInstant(`${day}T09:00`), end: localInstant(`${day}T12:00`) },
          account,
        ),
      );
    // Anna is busy every afternoon, so with the manager's mornings taken she only fits Friday morning.
    w.calendar.options.busy['memory:account:anna'] = [
      '2026-11-09',
      '2026-11-10',
      '2026-11-11',
      '2026-11-12',
      '2026-11-13',
    ].map(day => ({ start: localInstant(`${day}T13:00`), end: localInstant(`${day}T17:00`) }));
    const t = (await w.ensureProposalThread(hillevi))!;
    expect(t.proposals).toHaveLength(4);
    for (const p of t.proposals)
      expect(
        w.calendar.events.some(e => Date.parse(e.start) < Date.parse(p.end) && Date.parse(p.start) < Date.parse(e.end)),
      ).toBe(false);
    const anna = t.proposals.find(p => p.participant.name === 'Anna Lindqvist')!;
    expect(anna.start >= localInstant('2026-11-13T09:00') && anna.end <= localInstant('2026-11-13T12:00')).toBe(true);
    const unreadable = world();
    unreadable.calendar.options.busy['memory:account:erik'] = 'unknown';
    await expect(unreadable.ensureProposalThread(hillevi)).rejects.toThrow(
      'Medarbetarnas kalendrar kunde inte läsas just nu.',
    );
    expect(unreadable.store.audit).toEqual([]);
  });
});

describe('another week', () => {
  test('supersedes the drawn proposals, redraws them and keeps the thread; a past or mid-week date is refused', async () => {
    const w = world();
    const t = (await w.ensureProposalThread(hillevi))!;
    const old = t.proposals.map(p => p.id);
    w.clock.advance(60 * MINUTE);
    const re = await w.replan(hillevi, t.id, '2026-11-16');
    expect(re).toMatchObject({
      id: t.id,
      week: '2026-11-16',
      title: 'Planera utvecklingssamtal vecka 47',
      state: 'open',
    });
    expect(re.proposals.every(p => !old.includes(p.id) && p.start.startsWith('2026-11-1'))).toBe(true);
    expect(re.items).toHaveLength(re.proposals.length);
    expect(
      (await w.store.readThread('hillevi', t.id))!.proposals
        .filter(p => old.includes(p.id))
        .every(p => p.status === 'superseded'),
    ).toBe(true);
    expect(re.messages.slice(-2).map(m => m.body)).toEqual(['Vecka 47 i stället', expect.stringContaining('vecka 47')]);
    expect(w.store.audit.at(-1)).toEqual({
      actor: 'person:hillevi',
      action: 'proposals.replanned',
      subject: 'thread:' + t.id,
      at: new Date(Date.parse(T0) + 60 * MINUTE).toISOString(),
      details: { week: '2026-11-16', proposals: 4 },
    });
    await expect(w.replan(hillevi, t.id, '2026-10-26')).rejects.toThrow('Välj en kommande vecka.');
    await expect(w.replan(hillevi, t.id, '2026-11-17')).rejects.toThrow('Välj en kommande vecka.');
    // A week whose Monday has the shape of a date and does not exist is the person's mistake (DE-L16).
    await expect(w.replan(hillevi, t.id, '2026-11-31')).rejects.toBeInstanceOf(InputError);
    await expect(w.replan(hassan, t.id, '2026-11-16')).rejects.toThrow('Ärendet är redan hanterat.');
  });
  test('a change of authority replaces an unsent draft once, with a new card and no copied history', async () => {
    const w = world({ team: members.slice(0, 1) });
    const old = (await w.ensureProposalThread(hillevi))!;
    const changed = { ...hillevi, authorizationVersion: 'v2', authorize: async () => ({ version: 'v2' }) };
    expect((await w.weekOverview(changed)).proposals).toEqual([]);
    await expect(w.replan(changed, old.id, '2026-11-16')).rejects.toThrow('Ärendet finns inte.');
    const { confirm, approved } = deciding(w);
    await expect(confirm(changed, old.id, [old.proposals[0]!.id])).rejects.toThrow('Ärendet finns inte.');
    expect(approved).toHaveLength(0);
    // Replacement and original may share a timestamp.
    w.setting.team = members.slice(1, 2);
    const [replacement, concurrent] = await Promise.all([
      w.ensureProposalThread(changed),
      w.ensureProposalThread(changed),
    ]);
    expect(replacement?.id).not.toBe(old.id);
    expect(concurrent?.id).toBe(replacement?.id);
    expect((await w.ensureProposalThread(changed))?.id).toBe(replacement?.id);
    expect(replacement).toMatchObject({ state: 'open', sourceAuthorization: 'v2' });
    expect(replacement?.items.map(i => i.label)).toEqual(['Erik Sandström']);
    expect((await w.weekOverview(changed)).proposals).toEqual(replacement!.proposals);
    const history = (await w.store.readThread(hillevi.id, old.id))!;
    expect(history.thread).toMatchObject({ state: 'handled', sourceAuthorization: 'v1', messages: old.messages });
    expect(history.proposals.map(p => p.status)).toEqual(['superseded']);
    expect(actions(w.store, old.id)).toEqual(['thread.pushed', 'thread.superseded']);
    expect(w.calendar.events).toHaveLength(0);
  });
  test('an unversioned draft is replaced without adopting its history', async () => {
    const w = world({ team: members.slice(0, 1) });
    const original = {
      id: 'old',
      personId: hillevi.id,
      topic: TOPIC,
      area: TOPIC,
      week: '2026-11-09',
      title: 'Tidigare plan',
      summary: 'Tidigare uppdrag',
      trigger: { reason: '', source: '', at: T0 },
      createdAt: T0,
      updatedAt: T0,
      sourceAuthorization: '',
    };
    await w.store.transaction(tx => tx.insertThread(original));
    const next = (await w.ensureProposalThread(hillevi))!;
    expect(next.id).not.toBe(original.id);
    expect(next.sourceAuthorization).toBe(hillevi.authorizationVersion);
    expect(actions(w.store, original.id).at(-1)).toBe('thread.superseded');
  });
  test('a new authority cannot adopt a card whose invitation has already gone out', async () => {
    const w = world({ team: members.slice(0, 1) });
    const old = (await w.ensureProposalThread(hillevi))!;
    await seedConfirmed(w, old.id, [old.proposals[0]!.id]);
    const before = await w.store.readThread(hillevi.id, old.id);
    const changed = { ...hillevi, authorizationVersion: 'v2', authorize: async () => ({ version: 'v2' }) };
    expect(await w.ensureProposalThread(changed)).toBeUndefined();
    expect((await w.weekOverview(changed, old.week!)).proposals).toEqual([]);
    const original = await w.weekOverview(hillevi, old.week!);
    expect(original.proposals.map(p => p.status)).toEqual(['confirmed']);
    expect((await w.weekOverview(changed, old.week!)).events).toEqual(original.events);
    expect(original.events).toHaveLength(1);
    expect(await w.store.readThread(hillevi.id, old.id)).toEqual(before);
    expect(w.calendar.events).toHaveLength(1);
    expect(w.store.invitations).toHaveLength(0);
  });
  test('redraws the planning card only: another card of the calendar’s, handed by its id, is left as it was (DE-L6)', async () => {
    const w = world();
    await w.ensureProposalThread(hillevi);
    // A follow-up card is the calendar's too, and the store reads it.
    const followup = {
      id: 'followup:p1:1',
      sourceAuthorization: hillevi.authorizationVersion,
      personId: hillevi.id,
      topic: 'followup:p1:1',
      title: 'Påminn om utvecklingssamtalet',
      week: '2026-11-09',
      area: 'utvecklingssamtal',
      summary: 'Inget svar än.',
      trigger: { reason: 'Inget svar på två dagar', source: 'Kalendern', at: T0 },
      createdAt: T0,
      updatedAt: T0,
    };
    await w.store.transaction(tx => tx.insertThread(followup));
    const audited = w.store.audit.length;
    await expect(w.replan(hillevi, followup.id, '2026-11-16')).rejects.toThrow('Ärendet finns inte.');
    const after = (await w.store.readThread(hillevi.id, followup.id))!;
    expect(after.thread).toMatchObject({
      topic: 'followup:p1:1',
      week: '2026-11-09',
      title: 'Påminn om utvecklingssamtalet',
    });
    expect(after.proposals).toEqual([]);
    expect(w.store.audit).toHaveLength(audited);
  });
  test('counts again who lacks a time, as the redrawn card shows', async () => {
    const w = world();
    const t = (await w.ensureProposalThread(hillevi))!;
    expect(t.trigger.reason).toBe('4 samtal saknar tid före 28 november');
    await seedConfirmed(w, t.id, [t.proposals.find(p => p.participant.name === 'Anna Lindqvist')!.id]);
    w.clock.advance(60 * MINUTE);
    const re = await w.replan(hillevi, t.id, '2026-11-16');
    expect(re.proposals.filter(p => p.status === 'proposed')).toHaveLength(3);
    expect(re.trigger).toEqual({ ...t.trigger, reason: '3 samtal saknar tid före 28 november' });
  });
});

describe('avfärda and the week', () => {
  test('declines every drawn time and dismisses the thread', async () => {
    const w = world();
    const t = (await w.ensureProposalThread(hillevi))!;
    const gone = await w.dismiss(hillevi, t.id);
    expect(gone).toMatchObject({
      state: 'dismissed',
      handledAt: T0,
      proposals: t.proposals.map(() => expect.objectContaining({ status: 'declined' })),
    });
    expect(w.store.audit.at(-1)).toEqual({
      actor: 'person:hillevi',
      action: 'thread.dismissed',
      subject: 'thread:' + t.id,
      at: T0,
    });
    await expect(w.dismiss(hillevi, t.id)).rejects.toThrow('Ärendet är redan hanterat.');
  });
  test('the week overview carries the events as names and the live proposals; today lists the day with its gaps', async () => {
    const w = world();
    w.calendar.events.push(
      occurrence(
        {
          uid: 'wed',
          title: 'APT',
          start: localInstant('2026-11-04T10:00'),
          end: localInstant('2026-11-04T11:00'),
          participants: [{ email: 'anna@clew.test', name: 'anna', response: 'accepted', resource: false }],
        },
        account,
      ),
    );
    const t = (await w.ensureProposalThread(hillevi))!;
    const week = await w.weekOverview(hillevi);
    expect(week.from).toBe('2026-11-02');
    expect(week.events.map(e => [e.title, e.mine, e.participants])).toEqual([['APT', true, ['Anna Lindqvist']]]);
    expect(week.proposals.map(p => p.id).sort()).toEqual(t.proposals.map(p => p.id).sort());
    expect((await w.weekOverview(hillevi, '2026-11-11')).events).toEqual([]);
    const today = await w.readToday(hillevi);
    expect(today.date).toBe('2026-11-04');
    expect(today.events).toHaveLength(1);
    expect(today.gaps.length).toBeGreaterThan(0);
    expect((await w.weekView(hillevi, '2026-11-12')).from).toBe('2026-11-09');
    await expect(w.weekView(hillevi, '2026-02-30')).rejects.toThrow('Ogiltigt datum.');
    await expect(w.weekOverview(hillevi, '2026-02-30')).rejects.toBeInstanceOf(InputError);
  });
});

describe('the obligation (D30)', () => {
  test('the judgement calls: whoever got no slot is a row with a reason, and the step reads from the proposals', async () => {
    const w = world();
    // Anna is busy every working hour of the week; the planner cannot place her and says why.
    const anna = members.find(m => m.name === 'Anna Lindqvist')!;
    w.calendar.options.busy[anna.ref] = ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13'].map(
      day => ({ start: localInstant(`${day}T07:00`), end: localInstant(`${day}T18:00`) }),
    );
    const t = (await w.ensureProposalThread(hillevi))!;
    expect(t.proposals.map(p => p.participant.name)).not.toContain('Anna Lindqvist');
    // The row names her by id (N3), not by an address that may change.
    expect(t.items.filter(i => i.ref.startsWith('unplaced:'))).toEqual([
      {
        ref: 'unplaced:anna',
        label: 'Anna Lindqvist',
        detail: 'upptagen hela veckan',
        selectable: false,
        selected: false,
      },
    ]);
    expect(obligationStep(t.proposals)).toBe('forslag');
  });
  test('replies are read back from the calendar: a yes becomes accepted, the sum is written, the step moves on', async () => {
    const w = world();
    const t = (await w.ensureProposalThread(hillevi))!;
    const done = await seedConfirmed(
      w,
      t.id,
      t.proposals.map(p => p.id),
    );
    expect(obligationStep(done.proposals)).toBe('inbjudningar');
    expect(await w.readReplies(t.id)).toEqual({ accepted: [], declined: [], pending: t.proposals.map(p => p.id) });
    accept(w, 'anna@clew.test', 'accepted');
    accept(w, 'erik@clew.test', 'accepted');
    const read = await w.readReplies(t.id);
    expect(read.accepted.length).toBe(2);
    const after = (await w.store.readThread('hillevi', t.id))!;
    expect(after.thread).toMatchObject({ state: 'open', waitingOn: 'svar från 2 medarbetare' });
    expect(
      after.proposals
        .filter(p => p.status === 'accepted')
        .map(p => p.participant.email)
        .sort(),
    ).toEqual(['anna@clew.test', 'erik@clew.test']);
    expect(obligationStep(after.thread.proposals)).toBe('svar');
    expect(replySummary(after.thread.proposals)).toEqual({ accepted: 2, declined: 0, waiting: 2, total: 4 });
    expect(after.thread.messages.at(-1)!.body).toBe('2 av 4 har svarat ja. 2 har inte svarat ännu.');
    expect(w.store.audit.at(-1)).toMatchObject({
      actor: 'assistant:obligation',
      action: 'proposals.replies',
      subject: 'thread:' + t.id,
      details: { accepted: read.accepted, declined: [], alternatives: [] },
    });
    expect(await w.readReplies(t.id)).toEqual({
      accepted: [],
      declined: [],
      pending: after.proposals.filter(p => p.status === 'confirmed').map(p => p.id),
    });
    // Sent and answered is booked, never held: held is the manager's mark in the round.
    expect(await w.samtalStatus(hillevi)).toEqual({ held: 0, booked: 4, members: 4, deadline: '28 november' });
    // A yes leaves the booking as it is: the talks domain is told nothing.
    expect(w.store.invitations).toEqual([]);
  });
  test('simultaneous declines reserve one choice each before alternatives, and a later no keeps both choices', async () => {
    const w = world({ team: members.slice(0, 3) });
    const t = (await w.ensureProposalThread(hillevi))!;
    await seedConfirmed(
      w,
      t.id,
      t.proposals.map(p => p.id),
    );
    const choices = async () => {
      const { thread, proposals } = (await w.store.readThread(hillevi.id, t.id))!;
      const active = proposals.filter(p => p.status === 'proposed');
      expect(thread.items.map(i => i.ref).sort()).toEqual(active.map(p => 'proposal:' + p.id).sort());
      const selected = active.filter(p => thread.items.some(i => i.ref === 'proposal:' + p.id && i.selected));
      expect(new Set(active.map(p => p.start)).size).toBe(active.length);
      return { thread, selected };
    };
    accept(w, 'anna@clew.test', 'declined');
    accept(w, 'erik@clew.test', 'declined');
    await w.readReplies(t.id);
    const first = await choices();
    expect(first.thread.summary).toContain('4');
    expect(first.thread.items).toHaveLength(4);
    expect(first.selected.map(p => p.participant.personId).sort()).toEqual(['anna', 'erik']);
    accept(w, 'maria@clew.test', 'declined');
    await w.readReplies(t.id);
    const last = await choices();
    expect(last.thread.items).toHaveLength(6);
    expect(last.selected).toHaveLength(3);
    expect(last.selected).toEqual(expect.arrayContaining(first.selected));
    expect(actions(w.store, t.id).filter(a => a === 'proposals.replies')).toHaveLength(2);
  });
  test('concurrent reads of the same decline at one timestamp offer one set of choices and end the booking once', async () => {
    const w = world({ team: members.slice(0, 1) });
    const t = (await w.ensureProposalThread(hillevi))!;
    await seedConfirmed(w, t.id, [t.proposals[0]!.id]);
    accept(w, 'anna@clew.test', 'declined');
    await Promise.all([w.readReplies(t.id), w.readReplies(t.id)]);
    const after = (await w.store.readThread(hillevi.id, t.id))!;
    expect(after.proposals.filter(p => p.status === 'proposed')).toHaveLength(2);
    expect(after.thread.items.filter(i => i.selected)).toHaveLength(1);
    expect(w.store.invitations.filter(i => i.op === 'ended')).toHaveLength(1);
    expect(actions(w.store, t.id).filter(a => a === 'proposals.replies')).toHaveLength(1);
  });
  test('the last two hours go to two people before anyone gets a second option', async () => {
    const team = members.slice(0, 2);
    const w = world({ team });
    const t = (await w.ensureProposalThread(hillevi))!;
    await seedConfirmed(
      w,
      t.id,
      t.proposals.map(p => p.id),
    );
    for (const member of team) {
      w.calendar.options.busy[member.ref] = [
        { start: localInstant('2026-11-09T08:00'), end: localInstant('2026-11-13T14:00') },
      ];
      accept(w, member.email, 'declined');
    }
    await w.readReplies(t.id);
    const after = (await w.store.readThread(hillevi.id, t.id))!;
    const slots = after.proposals.filter(p => p.status === 'proposed');
    expect(slots.map(p => p.participant.personId).sort()).toEqual(['anna', 'erik']);
    expect(slots.map(p => p.start).sort()).toEqual([
      localInstant('2026-11-13T14:00'),
      localInstant('2026-11-13T15:00'),
    ]);
    expect(after.thread.items.filter(i => i.selected)).toHaveLength(2);
    expect(w.store.audit.at(-1)).toMatchObject({
      action: 'proposals.replies',
      details: { alternatives: slots.map(p => p.id) },
    });
  });
  test('a no draws two other times for that one person and puts the thread back under Nu', async () => {
    const w = world();
    const t = (await w.ensureProposalThread(hillevi))!;
    await seedConfirmed(
      w,
      t.id,
      t.proposals.map(p => p.id),
    );
    accept(w, 'anna@clew.test', 'declined');
    // A source's revision changes with the answer, and the replacement cancels the old invitation with the new one.
    w.calendar.events.find(e => e.participants.some(p => p.email === 'anna@clew.test'))!.revision = 'answered';
    const read = await w.readReplies(t.id);
    expect(read.declined.length).toBe(1);
    const back = (await w.store.readThread('hillevi', t.id))!;
    const declined = back.proposals.find(p => p.status === 'declined-by-invitee')!;
    expect(declined.eventRevision).toBe('answered');
    // The talk this invitation booked lacks a time again: the talks domain is told in the same transaction (D132).
    expect(w.store.invitations).toEqual([
      { op: 'ended', actor: 'assistant:obligation', invitationId: declined.id, why: 'declined', at: T0 },
    ]);
    expect(back.thread).toMatchObject({ state: 'open', handledAt: null, deadline: '2026-11-04' });
    const alternatives = back.thread.proposals.filter(p => p.status === 'proposed');
    expect(alternatives.map(p => p.participant.email)).toEqual(['anna@clew.test', 'anna@clew.test']);
    expect(alternatives[0]!.start).not.toBe(alternatives[1]!.start);
    expect(back.thread.summary).toMatch(
      /^Anna Lindqvist kan inte .* Jag har ritat två andra tider som är lediga för er båda; välj en så skickar jag en ny inbjudan och tar bort den gamla\.$/,
    );
    expect(back.thread.items.filter(i => i.ref.startsWith('proposal:')).map(i => i.selected)).toEqual([true, false]);
    expect(obligationStep(back.thread.proposals)).toBe('forslag');
  });
  test('a final no ends the wait, leaving the choice and its explanation with the manager', async () => {
    const w = world({ team: members.slice(0, 1) });
    const t = (await w.ensureProposalThread(hillevi))!;
    await seedConfirmed(w, t.id, [t.proposals[0]!.id]);
    accept(w, 'anna@clew.test', 'declined');
    const result = await checkInvitations(w, t.id);
    expect(result.thread).toMatchObject({ state: 'open', handledAt: null, waitingOn: null });
    expect(result.thread.summary).toContain('två andra tider');
    expect(result.thread.items.filter(i => i.selected)).toHaveLength(1);
    expect(result.policy?.state).toBe('finished');
    expect(result.timer?.state).toBe('cancelled');
    expect(result.audit.map(e => e.action)).toEqual(['obligation.returned']);
    expect(actions(w.store, t.id).filter(a => a === 'proposals.replies')).toHaveLength(1);
  });
  test('a later yes cannot close a previous no, even when no alternative was available', async () => {
    const w = world({ team: members.slice(0, 2) });
    const t = (await w.ensureProposalThread(hillevi))!;
    await seedConfirmed(
      w,
      t.id,
      t.proposals.map(p => p.id),
    );
    accept(w, 'anna@clew.test', 'declined');
    w.setting.team = members.slice(1, 2);
    await w.readReplies(t.id);
    accept(w, 'erik@clew.test', 'accepted');
    const result = await checkInvitations(w, t.id);
    expect(result.thread.state).toBe('open');
    expect(result.thread.summary).toContain('prova en annan vecka');
    expect(result.delivered).toHaveLength(0);
    expect(result.audit.map(e => e.action)).toEqual(['obligation.returned']);
  });
  for (const [end, at] of [
    ['Friday review', '2026-11-06T05:00:00.000Z'],
    ['policy expiry', '2026-12-01T05:00:00.000Z'],
  ] as const) {
    test('a decline stays actionable when another invitee is silent at the ' + end, async () => {
      const w = world({ team: members.slice(0, 2) });
      const t = (await w.ensureProposalThread(hillevi))!;
      await seedConfirmed(
        w,
        t.id,
        t.proposals.map(p => p.id),
      );
      accept(w, 'anna@clew.test', 'declined');
      await w.readReplies(t.id);
      const before = (await w.store.readThread(hillevi.id, t.id))!.thread;
      w.clock.advance(Date.parse(at) - Date.parse(T0));
      const result = await checkInvitations(w, t.id);
      expect(result.thread).toMatchObject({ state: 'open', summary: before.summary, items: before.items });
      expect(result.policy?.state).toBe('finished');
      expect(result.timer?.state).toBe('cancelled');
      expect(result.delivered).toEqual([]);
      expect(result.audit.map(e => e.action)).toEqual(['obligation.returned']);
    });
  }
  test('only a verified outstanding reply can cause a reminder, and the next check respects Friday morning', async () => {
    const w = world({ team: members.slice(0, 3) });
    const t = (await w.ensureProposalThread(hillevi))!;
    const ids = t.proposals.map(p => p.id);
    await seedConfirmed(w, t.id, ids);
    await w.store.transaction(async tx => {
      await tx.updateProposals(ids, { confirmedAt: '2026-11-02T08:00:00.000Z' });
    });
    const lookup = w.calendar.lookup;
    w.calendar.lookup = async ref => {
      const event = await lookup(ref);
      if (event?.participants[0]?.email === 'anna@clew.test') throw new Error('unavailable');
      if (event?.participants[0]?.email === 'erik@clew.test') return null;
      return event;
    };
    w.clock.advance(Date.parse('2026-11-05T16:30:00.000Z') - Date.parse(T0));
    const result = await checkInvitations(w, t.id);
    expect(result.delivered.map(d => d.personId)).toEqual(['maria']);
    expect(result.timer).toMatchObject({ generation: 2, dueAt: '2026-11-06T05:00:00.000Z' });
    expect(result.audit.at(-1)).toMatchObject({ action: 'obligation.checked', details: { unread: ['replies'] } });
  });
  test('the follow-up policy calculates workdays, office hours, reminder limits and the Friday review', async () => {
    const w = world();
    const t = (await w.ensureProposalThread(hillevi))!;
    const sent = await seedConfirmed(
      w,
      t.id,
      t.proposals.map(p => p.id),
    );
    // Sent Wednesday 08:00: the first reminder is due Friday 06:00, the thread comes back the Friday after that (two workdays after Wednesday is Friday, so the review that Friday).
    const confirmed = (await w.store.readThread('hillevi', t.id))!.proposals;
    expect(nextReminderAt(confirmed[0]!, T0)).toBe('2026-11-06T05:00:00.000Z');
    expect(returnAt(confirmed, T0)).toBe('2026-11-06T05:00:00.000Z');
    expect(nextCheck(T0)).toBe('2026-11-04T08:00:00.000Z');
    expect(nextCheck('2026-11-04T16:30:00.000Z')).toBe('2026-11-05T07:00:00.000Z');
    expect(nextCheck('2026-11-06T16:30:00.000Z')).toBe('2026-11-09T07:00:00.000Z');
    expect(obligationPlan(T0, confirmed)).toMatchObject({
      action: 'wait',
      why: 'waiting',
      next: '2026-11-04T08:00:00.000Z',
    });
    // A late check on Thursday evening: still waiting, and the next look is the Friday review itself, not Friday 08:00.
    expect(obligationPlan('2026-11-05T16:30:00.000Z', confirmed)).toMatchObject({
      action: 'wait',
      next: '2026-11-06T05:00:00.000Z',
    });
    // Monday-sent invitations get a Friday reminder before the thread returns: reminder Wednesday 06:00, return Friday 06:00.
    const monday = confirmed.map(p => ({ ...p, confirmedAt: '2026-11-02T07:00:00.000Z' }));
    expect(obligationPlan('2026-11-04T05:00:00.000Z', monday)).toMatchObject({ action: 'remind', why: 'overdue' });
    expect(obligationPlan('2026-11-04T05:00:00.000Z', monday).due).toHaveLength(4);
    expect(obligationPlan('2026-11-06T05:00:00.000Z', monday)).toMatchObject({ action: 'return', why: 'deadline' });
    expect(
      obligationPlan(
        T0,
        confirmed.map(p => ({ ...p, status: 'accepted' as const })),
      ),
    ).toMatchObject({ action: 'return', why: 'answered' });
  });
  test('the load of a day is the busy share of 08–17, merged', () => {
    const day = '2026-11-09';
    expect(dayLoad(day, [])).toEqual({ busyMinutes: 0, share: 0 });
    expect(
      dayLoad(day, [
        { start: localInstant(`${day}T09:00`), end: localInstant(`${day}T10:00`) },
        { start: localInstant(`${day}T09:30`), end: localInstant(`${day}T11:00`) },
      ]),
    ).toEqual({ busyMinutes: 120, share: 120 / 540 });
    expect(dayLoad(day, [{ start: localInstant(`${day}T06:00`), end: localInstant(`${day}T20:00`) }])).toEqual({
      busyMinutes: 540,
      share: 1,
    });
  });
  test('the planner names why someone got no slot', () => {
    const week = '2026-11-09',
      notBefore = T0;
    const free = { email: 'a@clew.test', name: 'A' },
      busy = { email: 'b@clew.test', name: 'B' };
    const allWeek = ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13'].map(day => ({
      start: localInstant(`${day}T07:00`),
      end: localInstant(`${day}T18:00`),
    }));
    const input = {
      week,
      managerBusy: [],
      candidates: [
        { participant: free, busy: [] },
        { participant: busy, busy: allWeek },
      ],
      notBefore,
    };
    const planned = planWeek(input);
    expect(unplacedReasons(input, planned)).toEqual([{ participant: busy, reason: 'upptagen hela veckan' }]);
    const managerGone = { ...input, managerBusy: allWeek, candidates: [{ participant: free, busy: [] }] };
    expect(unplacedReasons(managerGone, planWeek(managerGone))).toEqual([
      { participant: free, reason: 'dina lediga timmar räckte inte' },
    ]);
    expect(FOLLOW_UP.maxReminders).toBe(2);
  });
});

describe('the round and the team (D96 item 3)', () => {
  test('without an open round nothing is planned: no thread, no audit row, nothing to count', async () => {
    const w = world({ round: null });
    expect(await w.ensureProposalThread(hillevi)).toBeUndefined();
    expect(await w.store.latestThread(hillevi.id, TOPIC)).toBeUndefined();
    expect(w.store.audit).toEqual([]);
    expect(await w.samtalStatus(hillevi)).toEqual({ held: 0, booked: 0, members: 0, deadline: '' });
  });
  test('a person whose talk the round records as held is not planned for and counts as held', async () => {
    const anna = members.find(m => m.name === 'Anna Lindqvist')!;
    const w = world({ round: { ...ROUND, held: [anna.personId] } });
    const t = (await w.ensureProposalThread(hillevi))!;
    expect(t.proposals.map(p => p.participant.name).sort()).toEqual([
      'Erik Sandström',
      'Johan Byström',
      'Maria Källström',
    ]);
    expect(t.trigger.reason).toBe('3 samtal saknar tid före 28 november');
    expect(await w.samtalStatus(hillevi)).toEqual({ held: 1, booked: 0, members: 4, deadline: '28 november' });
  });
  test("the deadline in every text is the round's due date, and the calendar is read for the week that is drawn, never for the round (D132)", async () => {
    const w = world({ round: { ...ROUND, dueOn: '2026-12-18' } });
    const windows: number[] = [];
    const list = w.calendar.list.bind(w.calendar);
    w.calendar.list = async (start, end) => {
      windows.push((Date.parse(end) - Date.parse(start)) / 86_400_000);
      return list(start, end);
    };
    const t = (await w.ensureProposalThread(hillevi))!;
    expect(t.trigger.reason).toBe('4 samtal saknar tid före 18 december');
    expect(t.summary).toContain('4 utvecklingssamtal återstår före 18 december, om 44 dagar.');
    expect(await w.samtalStatus(hillevi)).toMatchObject({ members: 4, deadline: '18 december' });
    // One reading, of the five working days the times are drawn in: who has a talk is not looked for in a calendar.
    expect(windows).toEqual([5]);
  });
  test('a thread handled before the round opened does not block a new one; one created since the round opened does', async () => {
    const w = world({ round: { ...ROUND, opensOn: '2026-11-01' } });
    const first = (await w.ensureProposalThread(hillevi))!;
    await w.dismiss(hillevi, first.id);
    // Created on 4 November, inside the round that opened on 1 November: handled, it still counts for this round.
    expect((await w.ensureProposalThread(hillevi))!.id).toBe(first.id);
    expect(w.store.audit.filter(e => e.action === 'thread.pushed')).toHaveLength(1);
    // The next round opens the day after: the handled thread belongs to the earlier round and a new one is drawn.
    w.clock.advance(24 * 60 * MINUTE);
    w.setting.round = { ...ROUND, label: 'Nästa omgång', opensOn: '2026-11-05', dueOn: '2026-12-04' };
    const next = (await w.ensureProposalThread(hillevi))!;
    expect(next.id).not.toBe(first.id);
    expect(next).toMatchObject({ state: 'open', trigger: { reason: '4 samtal saknar tid före 4 december' } });
    expect(w.store.audit.filter(e => e.action === 'thread.pushed')).toHaveLength(2);
    expect((await w.ensureProposalThread(hillevi))!.id).toBe(next.id);
  });
  test('a team larger than one free-busy request is asked for it in requests of at most twenty (DE-L16)', async () => {
    expect(FREE_BUSY_TARGETS).toBe(20);
    const team: UnitMember[] = Array.from({ length: 23 }, (_, i) => ({
      personId: 'p' + i,
      ref: 'mailto:p' + i + '@clew.test',
      email: 'p' + i + '@clew.test',
      name: 'Person ' + i,
    }));
    const w = world({ team });
    const asked: number[] = [];
    const freeBusy = w.calendar.freeBusy.bind(w.calendar);
    w.calendar.freeBusy = async (start, end, targets) => {
      if (targets.length > FREE_BUSY_TARGETS) throw new Error('more targets than one request takes');
      asked.push(targets.length);
      return freeBusy(start, end, targets);
    };
    const t = (await w.ensureProposalThread(hillevi))!;
    expect(asked.sort((a, b) => b - a)).toEqual([20, 3]);
    expect(t.proposals.length + t.items.filter(i => i.ref.startsWith('unplaced:')).length).toBe(23);
    expect(t.trigger.reason).toBe('23 samtal saknar tid före 28 november');
  });
});

describe('a person with two managers (M1, Q12)', () => {
  const anna = members.find(m => m.name === 'Anna Lindqvist')!;
  const sara: UnitMember = { personId: 'sara', ref: 'memory:account:sara', email: 'sara@clew.test', name: 'Sara Ek' };
  const gunnar = { ...persona('gunnar', 'manager'), name: 'Gunnar Holm' };
  /** Gunnar manages Anna too, and Sara, from his own calendar. */
  function twoManagers() {
    const w = world();
    w.setting.teams.set('gunnar', [anna, sara]);
    w.setting.personas.set('gunnar', gunnar);
    w.setting.calendars.set(
      'gunnar',
      memoryCalendar({ ref: 'memory:account:gunnar', email: 'gunnar@clew.test', name: 'Gunnar Holm' }),
    );
    return w;
  }
  test('a talk one manager booked through Clew is booked for the other: in the status, the planner and the nightly count', async () => {
    const w = twoManagers();
    const t = (await w.ensureProposalThread(hillevi))!;
    const annas = t.proposals.find(p => p.participant.name === anna.name)!;
    // Drawn, not yet booked: Gunnar sees nothing of it.
    expect(await w.samtalStatus(gunnar)).toEqual({ held: 0, booked: 0, members: 2, deadline: '28 november' });
    await seedConfirmed(w, t.id, [annas.id]);
    expect(await w.samtalStatus(gunnar)).toEqual({ held: 0, booked: 1, members: 2, deadline: '28 november' });
    // His nightly draw proposes no second talk with Anna and counts only Sara as missing.
    const his = (await w.ensureProposalThread(gunnar))!;
    expect(his.proposals.map(p => p.participant.name)).toEqual(['Sara Ek']);
    expect(his.trigger.reason).toBe('1 samtal saknar tid före 28 november');
  });
  test('an invitation counts for the other manager only while its manager manages the person, and only inside the period', async () => {
    const w = twoManagers();
    const t = (await w.ensureProposalThread(hillevi))!;
    await seedConfirmed(w, t.id, [t.proposals.find(p => p.participant.name === anna.name)!.id]);
    const booked = async () => (await w.samtalStatus(gunnar)).booked;
    expect(await booked()).toBe(1);
    w.setting.round = { ...ROUND, opensOn: '2026-12-01', dueOn: '2026-12-20' };
    expect(await booked()).toBe(0);
    w.setting.round = ROUND;
    // Hillevi no longer manages Anna: her invitation is hers, and Gunnar plans the talk himself.
    w.setting.team = members.filter(m => m.personId !== 'anna');
    expect(await w.samtalStatus(gunnar)).toEqual({ held: 0, booked: 0, members: 2, deadline: '28 november' });
    // Nor does an invitation count whose manager is gone from the directory.
    w.setting.team = members;
    w.setting.personas.delete('hillevi');
    expect(await booked()).toBe(0);
  });
  test('both cards drawn before one manager books: the other’s confirmation is refused by name with nothing approved or written, and the scan takes the time off his card', async () => {
    const w = twoManagers(),
      d = deciding(w);
    const hers = (await w.ensureProposalThread(hillevi))!;
    const his = (await w.ensureProposalThread(gunnar))!;
    // Both cards were drawn before either manager booked: each holds a time for Anna.
    const hisAnna = his.proposals.find(p => p.participant.name === anna.name)!;
    expect(his.proposals.map(p => p.participant.name).sort()).toEqual(['Anna Lindqvist', 'Sara Ek']);
    expect(his.trigger.reason).toBe('2 samtal saknar tid före 28 november');
    await seedConfirmed(w, hers.id, [hers.proposals.find(p => p.participant.name === anna.name)!.id]);
    const audited = w.store.audit.length;
    await expect(d.confirm(gunnar, his.id, [hisAnna.id])).rejects.toThrow(
      'Anna Lindqvist har redan ett utvecklingssamtal bokat med en annan chef.',
    );
    // Nothing approved, so nothing dispatched; no row written, and his card is as it was drawn.
    expect(d.approved).toEqual([]);
    expect(w.setting.calendars.get('gunnar')!.events).toEqual([]);
    expect(w.store.audit).toHaveLength(audited);
    expect((await w.store.readThread('gunnar', his.id))!.thread).toEqual(his);
    // The next scan takes Anna's time off his card as a row with the reason, and counts again who lacks a time.
    const settled = (await w.ensureProposalThread(gunnar))!;
    expect(settled.id).toBe(his.id);
    expect(settled.proposals.map(p => p.participant.name)).toEqual(['Sara Ek']);
    expect(settled.items.map(i => i.ref)).not.toContain('proposal:' + hisAnna.id);
    expect(settled.items).toContainEqual({
      ref: 'unplaced:anna',
      label: 'Anna Lindqvist',
      detail: 'bokad av en annan chef',
      selectable: false,
      selected: false,
    });
    expect(settled.trigger.reason).toBe('1 samtal saknar tid före 28 november');
    expect((await w.store.readThread('gunnar', his.id))!.proposals.find(p => p.id === hisAnna.id)?.status).toBe(
      'superseded',
    );
    expect(actions(w.store, his.id)).toEqual(['thread.pushed', 'proposals.settled_elsewhere']);
    expect(w.store.audit.at(-1)).toMatchObject({
      actor: 'assistant:scan',
      details: { proposals: [hisAnna.id], owner: 'gunnar' },
    });
    // The scan again changes nothing, and Sara's time is confirmed alone.
    expect((await w.ensureProposalThread(gunnar))!.updatedAt).toBe(settled.updatedAt);
    expect(actions(w.store, his.id)).toHaveLength(2);
    await d.confirm(gunnar, his.id, [settled.proposals[0]!.id]);
    expect(d.approved.map(a => a.payload.items.map(i => i.personId))).toEqual([['sara']]);
  });
  test('a time drawn before the round recorded the talk as held is refused and leaves the card the same way; a card with a decision on its way is left as it is', async () => {
    const w = twoManagers(),
      d = deciding(w);
    const his = (await w.ensureProposalThread(gunnar))!;
    const hisSara = his.proposals.find(p => p.participant.name === sara.name)!;
    w.setting.round = { ...ROUND, held: ['sara'] };
    await expect(d.confirm(gunnar, his.id, [hisSara.id])).rejects.toThrow(
      'Sara Ek har redan haft sitt utvecklingssamtal i den här omgången.',
    );
    expect(d.approved).toEqual([]);
    // While a decision on the card is on its way, the scan leaves it alone.
    await w.store.transaction(tx =>
      tx.updateThread(his.id, { execution: { id: 'x', state: 'pending' } } as unknown as ProposalThreadPatch),
    );
    const waiting = (await w.store.readThread('gunnar', his.id))!.thread;
    expect((await w.ensureProposalThread(gunnar))!).toEqual(waiting);
    await w.store.transaction(tx =>
      tx.updateThread(his.id, { execution: { id: 'x', state: 'failed' } } as unknown as ProposalThreadPatch),
    );
    const settled = (await w.ensureProposalThread(gunnar))!;
    expect(settled.items).toContainEqual({
      ref: 'unplaced:sara',
      label: 'Sara Ek',
      detail: 'har redan haft sitt samtal',
      selectable: false,
      selected: false,
    });
    expect(settled.proposals.map(p => p.participant.name)).toEqual(['Anna Lindqvist']);
    expect(settled.trigger.reason).toBe('1 samtal saknar tid före 28 november');
  });
  /** Busy every working hour of the drawn week, so that a planner cannot place the person. */
  const allWeek = ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13'].map(day => ({
    start: localInstant(`${day}T07:00`),
    end: localInstant(`${day}T18:00`),
  }));
  const rowsOf = (t: { items: Array<{ ref: string; detail: string }> }) =>
    t.items.filter(i => i.ref.startsWith('unplaced:')).map(i => [i.ref, i.detail]);
  test('a person an open card could not place is relabelled when another manager books her, and the count with her; the next scan writes nothing', async () => {
    const w = twoManagers();
    w.setting.calendars.get('gunnar')!.options.busy[anna.ref] = allWeek;
    const his = (await w.ensureProposalThread(gunnar))!;
    expect(his.proposals.map(p => p.participant.name)).toEqual(['Sara Ek']);
    expect(rowsOf(his)).toEqual([['unplaced:anna', 'upptagen hela veckan']]);
    expect(his.trigger.reason).toBe('2 samtal saknar tid före 28 november');
    const hers = (await w.ensureProposalThread(hillevi))!;
    await seedConfirmed(w, hers.id, [hers.proposals.find(p => p.participant.name === anna.name)!.id]);
    w.clock.advance(MINUTE);
    const settled = (await w.ensureProposalThread(gunnar))!;
    expect(rowsOf(settled)).toEqual([['unplaced:anna', 'bokad av en annan chef']]);
    expect(settled.proposals.map(p => [p.participant.name, p.status])).toEqual([['Sara Ek', 'proposed']]);
    // The card counts what the status counts.
    expect(settled.trigger.reason).toBe('1 samtal saknar tid före 28 november');
    expect(await w.samtalStatus(gunnar)).toEqual({ held: 0, booked: 1, members: 2, deadline: '28 november' });
    expect(w.store.audit.at(-1)).toEqual({
      actor: 'assistant:scan',
      action: 'proposals.settled_elsewhere',
      subject: 'thread:' + his.id,
      at: new Date(Date.parse(T0) + MINUTE).toISOString(),
      details: { proposals: [], people: ['anna'], owner: 'gunnar' },
    });
    // Nothing has changed since: the next scan writes nothing.
    const audited = w.store.audit.length;
    w.clock.advance(MINUTE);
    expect((await w.ensureProposalThread(gunnar))!.updatedAt).toBe(settled.updatedAt);
    expect(w.store.audit).toHaveLength(audited);
  });
  test('a card that could place nobody is kept in step too', async () => {
    const w = twoManagers();
    const own = w.setting.calendars.get('gunnar')!;
    own.options.busy[anna.ref] = allWeek;
    own.options.busy[sara.ref] = allWeek;
    const his = (await w.ensureProposalThread(gunnar))!;
    expect(his.proposals).toEqual([]);
    const hers = (await w.ensureProposalThread(hillevi))!;
    await seedConfirmed(w, hers.id, [hers.proposals.find(p => p.participant.name === anna.name)!.id]);
    const settled = (await w.ensureProposalThread(gunnar))!;
    expect(rowsOf(settled)).toEqual([
      ['unplaced:anna', 'bokad av en annan chef'],
      ['unplaced:sara', 'upptagen hela veckan'],
    ]);
    expect(settled.trigger.reason).toBe('1 samtal saknar tid före 28 november');
  });
  test('a person whose booking with another manager is gone needs a time again, and one write keeps the rows and the count together', async () => {
    const w = twoManagers();
    const hers = (await w.ensureProposalThread(hillevi))!;
    const his = (await w.ensureProposalThread(gunnar))!;
    const herAnna = hers.proposals.find(p => p.participant.name === anna.name)!;
    const hisSara = his.proposals.find(p => p.participant.name === sara.name)!;
    await seedConfirmed(w, hers.id, [herAnna.id]);
    w.clock.advance(MINUTE);
    expect(rowsOf((await w.ensureProposalThread(gunnar))!)).toEqual([['unplaced:anna', 'bokad av en annan chef']]);
    // Her invitation is undone: the card no longer says she is booked, and counts her again.
    await w.store.transaction(tx => tx.updateProposals([herAnna.id], { status: 'undone' }));
    w.clock.advance(MINUTE);
    const again = (await w.ensureProposalThread(gunnar))!;
    expect(rowsOf(again)).toEqual([['unplaced:anna', 'behöver en tid']]);
    expect(again.trigger.reason).toBe('2 samtal saknar tid före 28 november');
    expect(await w.samtalStatus(gunnar)).toEqual({ held: 0, booked: 0, members: 2, deadline: '28 november' });
    expect(w.store.audit.at(-1)).toMatchObject({
      action: 'proposals.settled_elsewhere',
      details: { proposals: [], people: ['anna'], owner: 'gunnar' },
    });
    // Booked again, then the manager who booked her stops managing her while the round records Sara's talk as held:
    // one write takes Sara's time off, gives Anna back to plan, and counts Anna alone.
    await w.store.transaction(tx => tx.updateProposals([herAnna.id], { status: 'confirmed' }));
    w.clock.advance(MINUTE);
    expect(rowsOf((await w.ensureProposalThread(gunnar))!)).toEqual([['unplaced:anna', 'bokad av en annan chef']]);
    w.setting.team = members.filter(m => m.personId !== 'anna');
    w.setting.round = { ...ROUND, held: ['sara'] };
    w.clock.advance(MINUTE);
    const both = (await w.ensureProposalThread(gunnar))!;
    expect(both.proposals.filter(p => p.status === 'proposed')).toEqual([]);
    expect(rowsOf(both)).toEqual([
      ['unplaced:anna', 'behöver en tid'],
      ['unplaced:sara', 'har redan haft sitt samtal'],
    ]);
    expect(both.trigger.reason).toBe('1 samtal saknar tid före 28 november');
    expect(w.store.audit.at(-1)).toMatchObject({
      action: 'proposals.settled_elsewhere',
      details: { proposals: [hisSara.id], people: ['anna', 'sara'], owner: 'gunnar' },
    });
  });
  test('a person left off a card because another manager had booked her is added to it when that booking is gone, and another week draws her', async () => {
    const w = twoManagers();
    const hers = (await w.ensureProposalThread(hillevi))!;
    const herAnna = hers.proposals.find(p => p.participant.name === anna.name)!;
    await seedConfirmed(w, hers.id, [herAnna.id]);
    const his = (await w.ensureProposalThread(gunnar))!;
    expect(his.proposals.map(p => p.participant.name)).toEqual(['Sara Ek']);
    expect(rowsOf(his)).toEqual([]);
    expect(his.trigger.reason).toBe('1 samtal saknar tid före 28 november');
    await w.store.transaction(tx => tx.updateProposals([herAnna.id], { status: 'undone' }));
    // She is on the card in no way: the next scan reads the whole team and adds her.
    w.clock.advance(MINUTE);
    const again = (await w.ensureProposalThread(gunnar))!;
    expect(again.items.at(-1)).toEqual({
      ref: 'unplaced:anna',
      label: 'Anna Lindqvist',
      detail: 'behöver en tid',
      selectable: false,
      selected: false,
    });
    expect(again.trigger.reason).toBe('2 samtal saknar tid före 28 november');
    expect(w.store.audit.at(-1)).toMatchObject({ details: { proposals: [], people: ['anna'], owner: 'gunnar' } });
    const redrawn = await w.replan(gunnar, his.id, '2026-11-16');
    expect(
      redrawn.proposals
        .filter(p => p.status === 'proposed')
        .map(p => p.participant.name)
        .sort(),
    ).toEqual(['Anna Lindqvist', 'Sara Ek']);
    expect(rowsOf(redrawn)).toEqual([]);
  });
  test('a row follows a time the round records as the count does; a meeting in the calendar changes nothing, and who joined or left the team reaches the card at the next scan (D132)', async () => {
    const w = twoManagers();
    const own = w.setting.calendars.get('gunnar')!;
    const erik = members.find(m => m.personId === 'erik')!;
    own.options.busy[anna.ref] = allWeek;
    const his = (await w.ensureProposalThread(gunnar))!;
    expect(his.proposals.map(p => p.participant.name)).toEqual(['Sara Ek']);
    expect(rowsOf(his)).toEqual([['unplaced:anna', 'upptagen hela veckan']]);
    expect(his.trigger.reason).toBe('2 samtal saknar tid före 28 november');
    // Gunnar puts a meeting with Anna in his own calendar that reads as a talk, and Erik joins his team.
    own.events.push(
      occurrence(
        {
          uid: 'by-hand',
          title: 'Utvecklingssamtal · Anna Lindqvist',
          start: localInstant('2026-11-17T10:00'),
          end: localInstant('2026-11-17T11:00'),
          participants: [{ email: anna.email, name: anna.name, response: 'accepted', resource: false }],
        },
        own.account,
      ),
    );
    w.setting.teams.set('gunnar', [anna, sara, erik]);
    // The meeting says nothing about Anna's talk; the team's change reaches the card at the next scan.
    w.clock.advance(MINUTE);
    const read = (await w.ensureProposalThread(gunnar))!;
    expect(rowsOf(read)).toEqual([
      ['unplaced:anna', 'upptagen hela veckan'],
      ['unplaced:erik', 'behöver en tid'],
    ]);
    expect(read.trigger.reason).toBe('3 samtal saknar tid före 28 november');
    expect(await w.samtalStatus(gunnar)).toEqual({ held: 0, booked: 0, members: 3, deadline: '28 november' });
    expect(w.store.audit.at(-1)).toEqual({
      actor: 'assistant:scan',
      action: 'proposals.settled_elsewhere',
      subject: 'thread:' + his.id,
      at: new Date(Date.parse(T0) + MINUTE).toISOString(),
      details: { proposals: [], people: ['erik'], owner: 'gunnar' },
    });
    // He registers the time in the round, by hand: the row and the count follow at the next scan, a minute later.
    w.setting.round = { ...ROUND, booked: ['anna'] };
    w.clock.advance(MINUTE);
    const booked = (await w.ensureProposalThread(gunnar))!;
    expect(rowsOf(booked)).toEqual([
      ['unplaced:anna', 'har redan en tid bokad'],
      ['unplaced:erik', 'behöver en tid'],
    ]);
    expect(booked.trigger.reason).toBe('2 samtal saknar tid före 28 november');
    expect(await w.samtalStatus(gunnar)).toEqual({ held: 0, booked: 1, members: 3, deadline: '28 november' });
    expect(w.store.audit.at(-1)).toMatchObject({ details: { proposals: [], people: ['anna'], owner: 'gunnar' } });
    // The time is removed from the round and Erik leaves the team: Anna needs a time, and Erik's row leaves the card.
    w.setting.round = ROUND;
    w.setting.teams.set('gunnar', [anna, sara]);
    w.clock.advance(MINUTE);
    const again = (await w.ensureProposalThread(gunnar))!;
    expect(rowsOf(again)).toEqual([['unplaced:anna', 'behöver en tid']]);
    expect(again.trigger.reason).toBe('2 samtal saknar tid före 28 november');
    expect(w.store.audit.at(-1)).toMatchObject({
      details: { proposals: [], people: ['anna', 'erik'], owner: 'gunnar' },
    });
  });
  /** How often the scan reads Gunnar's team, and a team that cannot be read while `failing`. */
  const teamReads = (w: ReturnType<typeof twoManagers>) => {
    const get = w.setting.teams.get.bind(w.setting.teams);
    const counted = { reads: 0, failing: false };
    w.setting.teams.get = id => {
      if (id !== 'gunnar') return get(id);
      counted.reads++;
      if (counted.failing) throw new Error('Katalogen svarade inte.');
      return get(id);
    };
    return counted;
  };
  test('the scan of an open card reads Clew’s own records and never the calendar: an unchanged card is left as it is, and what changed reaches it at the next scan', async () => {
    const w = twoManagers();
    const own = w.setting.calendars.get('gunnar')!;
    const his = (await w.ensureProposalThread(gunnar))!;
    own.list = async () => {
      throw new Error('The scan of an open card reads no calendar.');
    };
    own.lookup = async () => {
      throw new Error('The scan of an open card reads no calendar.');
    };
    const team = teamReads(w);
    const audited = w.store.audit.length;
    // The refresh comes back every minute: the team is read, and an unchanged card is written nothing.
    for (let i = 0; i < 3; i++) {
      w.clock.advance(MINUTE);
      expect(await w.ensureProposalThread(gunnar)).toEqual(his);
    }
    expect(team.reads).toBe(3);
    expect(w.store.audit).toHaveLength(audited);
    // Hillevi books Anna: the next scan settles the card.
    const hers = (await w.ensureProposalThread(hillevi))!;
    await seedConfirmed(w, hers.id, [hers.proposals.find(p => p.participant.name === anna.name)!.id]);
    w.clock.advance(MINUTE);
    const settled = (await w.ensureProposalThread(gunnar))!;
    expect(rowsOf(settled)).toEqual([['unplaced:anna', 'bokad av en annan chef']]);
    expect(settled.trigger.reason).toBe('1 samtal saknar tid före 28 november');
    // And the round recording Sara's talk as held does too.
    w.setting.round = { ...ROUND, held: ['sara'] };
    w.clock.advance(MINUTE);
    expect(rowsOf((await w.ensureProposalThread(gunnar))!)).toEqual([
      ['unplaced:anna', 'bokad av en annan chef'],
      ['unplaced:sara', 'har redan haft sitt samtal'],
    ]);
  });
  test('a team that cannot be read leaves the card as it is, and the next scan takes what it missed', async () => {
    const w = twoManagers();
    const his = (await w.ensureProposalThread(gunnar))!;
    const team = teamReads(w);
    w.setting.teams.set('gunnar', [anna, sara, members.find(m => m.personId === 'erik')!]);
    team.failing = true;
    w.clock.advance(MINUTE);
    expect(await w.ensureProposalThread(gunnar)).toEqual(his);
    expect(team.reads).toBe(1);
    team.failing = false;
    w.clock.advance(MINUTE);
    expect(rowsOf((await w.ensureProposalThread(gunnar))!)).toEqual([['unplaced:erik', 'behöver en tid']]);
  });
  /** The round as the server reads it (`composition/index.ts`), over a talks read that fails or times out. */
  const unreadable = (logged: string[] = []) =>
    talksRound({
      answers: () => true,
      read: async () => {
        throw new Error('Källan svarade inte inom tiden.');
      },
      failed: message => logged.push(message),
    });
  test('a confirmation is refused when the round cannot be read, since it cannot be told who is booked, and nothing is approved', async () => {
    const w = twoManagers();
    const his = (await w.ensureProposalThread(gunnar))!;
    const approved: CalendarApproval[] = [];
    const logged: string[] = [];
    const decisions = calendarDecisions({
      ...w.deps,
      round: unreadable(logged),
      approve: async (_p, input) => {
        approved.push(input);
      },
      previous: async () => undefined,
    });
    await expect(
      decisions.confirm(
        gunnar,
        his.id,
        his.proposals.map(p => p.id),
      ),
    ).rejects.toThrow(
      'Det gick inte att se om Anna Lindqvist och Sara Ek redan har ett utvecklingssamtal bokat. Försök igen om en stund.',
    );
    expect(approved).toEqual([]);
    expect(logged).toEqual(['talks: the planning round could not be read']);
    expect((await w.store.readThread('gunnar', his.id))!.thread).toEqual(his);
  });
  test('the planner plans nothing when the round cannot be read, as without a round, and the stream does not fail on it', async () => {
    const w = world();
    const { ensureProposalThread, samtalStatus, replan } = calendarUsecases({ ...w.deps, round: unreadable() });
    expect(await ensureProposalThread(hillevi)).toBeUndefined();
    expect(w.store.audit).toEqual([]);
    expect(await samtalStatus(hillevi)).toEqual({ held: 0, booked: 0, members: 0, deadline: '' });
    const drawn = (await w.ensureProposalThread(hillevi))!;
    await expect(replan(hillevi, drawn.id, '2026-11-16')).rejects.toThrow(
      'Det finns ingen omgång av utvecklingssamtal att planera just nu.',
    );
  });
  test('a time the round records for a person, registered by hand, refuses a confirmation by name and takes the drawn time off the card (D132)', async () => {
    const w = twoManagers(),
      d = deciding(w);
    const his = (await w.ensureProposalThread(gunnar))!;
    const hisAnna = his.proposals.find(p => p.participant.name === anna.name)!;
    w.setting.round = { ...ROUND, booked: ['anna'] };
    await expect(d.confirm(gunnar, his.id, [hisAnna.id])).rejects.toThrow(
      'Anna Lindqvist har redan ett utvecklingssamtal bokat.',
    );
    expect(d.approved).toEqual([]);
    w.clock.advance(MINUTE);
    const settled = (await w.ensureProposalThread(gunnar))!;
    expect(settled.proposals.map(p => p.participant.name)).toEqual(['Sara Ek']);
    expect(rowsOf(settled)).toEqual([['unplaced:anna', 'har redan en tid bokad']]);
    expect(settled.trigger.reason).toBe('1 samtal saknar tid före 28 november');
    expect(await w.samtalStatus(gunnar)).toEqual({ held: 0, booked: 1, members: 2, deadline: '28 november' });
  });
  test('an invitation of the manager’s own that the round records as booked is counted once and settles nothing on their card', async () => {
    const w = world();
    const t = (await w.ensureProposalThread(hillevi))!;
    const sent = await seedConfirmed(w, t.id, [t.proposals.find(p => p.participant.name === anna.name)!.id]);
    // Clew's own talks module answers the round: the invitation that was read back is the talk's booking.
    w.setting.round = { ...ROUND, booked: ['anna'] };
    expect(await w.samtalStatus(hillevi)).toEqual({ held: 0, booked: 1, members: 4, deadline: '28 november' });
    w.clock.advance(MINUTE);
    expect(await w.ensureProposalThread(hillevi)).toEqual(sent);
  });
});

describe('a confirmation on the card the person was shown (AM-4)', () => {
  test('a card redrawn since it was shown is refused with nothing approved, and the redrawn card is sent', async () => {
    const w = world(),
      d = deciding(w);
    const drawn = (await w.ensureProposalThread(hillevi))!;
    const shown = drawn.updatedAt;
    w.clock.advance(MINUTE);
    const redrawn = await w.replan(hillevi, drawn.id, '2026-11-16');
    expect(redrawn.updatedAt).not.toBe(shown);
    const anna = redrawn.proposals.find(p => p.participant.name === 'Anna Lindqvist')!;
    await expect(d.confirm(hillevi, drawn.id, [anna.id], shown)).rejects.toThrow(
      'Ärendet har ändrats sedan du öppnade det. Se över det och besluta igen.',
    );
    expect(d.approved).toEqual([]);
    await d.confirm(hillevi, drawn.id, [anna.id], redrawn.updatedAt);
    expect(d.approved).toHaveLength(1);
    expect(d.approved[0]?.presentation).toEqual({
      threadId: drawn.id,
      version: redrawn.updatedAt,
      actionId: 'confirm',
    });
  });
});

describe('an invitee an erasure cleared (D123, DE-M6)', () => {
  const ERASED_AT = '2026-11-05T07:00:00.000Z';
  const erase = (w: ReturnType<typeof world>, personId: string) =>
    w.store.transaction(tx => inviteeErasure(tx).invitee({ actor: 'operator:cli', personId, at: ERASED_AT }));
  /** Anna leaves: the source deactivates her, so she is no longer in the team. */
  const left = (w: ReturnType<typeof world>) => {
    w.setting.team = members.filter(m => m.personId !== 'anna');
  };
  test('her row leaves the card and her unsent time is withdrawn, so a confirmation of the card as it was shown is refused', async () => {
    const w = world(),
      d = deciding(w);
    const drawn = (await w.ensureProposalThread(hillevi))!;
    const annas = drawn.proposals.find(p => p.participant.name === 'Anna Lindqvist')!,
      rest = drawn.proposals.filter(p => p.id !== annas.id).map(p => p.id);
    left(w);
    expect(await erase(w, 'anna')).toEqual({ invitations: 1, planningRows: 1, drafts: 1 });
    const card = (await w.store.readThread(hillevi.id, drawn.id))!;
    expect(card.thread.items.map(i => i.ref)).toEqual(rest.map(id => 'proposal:' + id));
    expect(card.thread.items.map(i => i.label)).not.toContain('');
    expect(card.thread.proposals.map(p => p.id)).toEqual(rest);
    expect(card.proposals.find(p => p.id === annas.id)).toMatchObject({
      status: 'superseded',
      participant: { personId: 'anna', name: '', email: '' },
    });
    expect(card.thread.updatedAt).toBe(ERASED_AT);
    expect(w.store.audit.at(-1)).toEqual({
      actor: 'operator:cli',
      action: INVITEE_ERASED,
      subject: 'thread:' + drawn.id,
      at: ERASED_AT,
      details: { person: 'anna', rows: 1, drafts: [annas.id] },
    });
    // The card as the manager was shown it is no longer the card; her time is no longer one to send.
    await expect(d.confirm(hillevi, drawn.id, rest, drawn.updatedAt)).rejects.toThrow(
      'Ärendet har ändrats sedan du öppnade det. Se över det och besluta igen.',
    );
    await expect(d.confirm(hillevi, drawn.id, [annas.id], ERASED_AT)).rejects.toThrow(
      'Något förslag är inte längre aktuellt. Läs om sidan.',
    );
    // The colleagues' times send as drawn.
    await d.confirm(hillevi, drawn.id, rest, ERASED_AT);
    expect(d.approved).toHaveLength(1);
    // Nothing more names her: a second erasure changes nothing and writes no row.
    expect(await erase(w, 'anna')).toEqual({ invitations: 0, planningRows: 0, drafts: 0 });
    expect(actions(w.store, drawn.id).filter(a => a === INVITEE_ERASED)).toHaveLength(1);
  });
  test('a time whose name was cleared is refused without a name', async () => {
    const w = world(),
      d = deciding(w);
    const drawn = (await w.ensureProposalThread(hillevi))!;
    const annas = drawn.proposals.find(p => p.participant.name === 'Anna Lindqvist')!;
    left(w);
    // The invitations alone cleared, as a time still standing would hold it.
    expect(await w.store.transaction(tx => tx.clearInvitee('anna'))).toBe(1);
    await expect(d.confirm(hillevi, drawn.id, [annas.id])).rejects.toThrow(
      'Det går inte att bekräfta adressen för en av medarbetarna i din enhet. Ta fram nya tider.',
    );
    expect(d.approved).toEqual([]);
  });
});

describe('a work address that changes during a round (N3)', () => {
  /** Anna's address changes: the team, read from the directory, has her new one from now on. */
  const moved = (w: ReturnType<typeof world>) => {
    w.setting.team = members.map(m =>
      m.personId === 'anna' ? { ...m, email: 'anna.lindqvist@clew.test', ref: 'memory:account:anna-new' } : m,
    );
  };
  test('a drawn time with a stale address cannot be confirmed until it is redrawn for the same person', async () => {
    const w = world(),
      d = deciding(w);
    const drawn = (await w.ensureProposalThread(hillevi))!;
    const original = drawn.proposals.find(p => p.participant.name === 'Anna Lindqvist')!;
    moved(w);
    const renamed = w.setting.team;
    const replacement = { ...members[0]!, personId: 'other', name: 'Annan Person' };
    for (const team of [renamed, [...renamed, replacement], [replacement]]) {
      w.setting.team = team;
      await expect(d.confirm(hillevi, drawn.id, [original.id])).rejects.toThrow(
        'Det går inte att bekräfta adressen för Anna Lindqvist i din enhet. Ta fram nya tider.',
      );
    }
    expect(d.approved).toEqual([]);
    w.setting.team = renamed;
    const redrawn = await w.replan(hillevi, drawn.id, '2026-11-16');
    const current = redrawn.proposals.find(p => p.participant.name === 'Anna Lindqvist')!;
    await d.confirm(hillevi, drawn.id, [current.id]);
    expect(d.approved).toHaveLength(1);
    expect(d.approved[0]?.payload.items).toMatchObject([
      { personId: 'anna', input: { participants: ['anna.lindqvist@clew.test'] } },
    ]);
  });
  test('a confirmed talk stays booked and counted, and a redraw does not plan a second one', async () => {
    const w = world();
    const t = (await w.ensureProposalThread(hillevi))!;
    const annas = t.proposals.find(p => p.participant.name === 'Anna Lindqvist')!;
    expect(annas).toMatchObject({ participant: { email: 'anna@clew.test', name: 'Anna Lindqvist' } });
    expect((await w.store.readThread('hillevi', t.id))!.proposals.find(p => p.id === annas.id)?.participant).toEqual({
      personId: 'anna',
      email: 'anna@clew.test',
      name: 'Anna Lindqvist',
    });
    await seedConfirmed(w, t.id, [annas.id]);
    const before = await w.samtalStatus(hillevi);
    moved(w);
    expect(before).toEqual({ held: 0, booked: 1, members: 4, deadline: '28 november' });
    expect(await w.samtalStatus(hillevi)).toEqual(before);
    const again = await w.replan(hillevi, t.id, '2026-11-16');
    expect(again.proposals.filter(p => p.status === 'proposed').map(p => p.participant.name)).not.toContain(
      'Anna Lindqvist',
    );
    expect(again.messages.at(-1)!.body).toMatch(/^3 utvecklingssamtal återstår/);
  });
  test('a no is answered with two other times at the address she has now, read from her own calendar', async () => {
    const w = world();
    const t = (await w.ensureProposalThread(hillevi))!;
    await seedConfirmed(
      w,
      t.id,
      t.proposals.map(p => p.id),
    );
    accept(w, 'anna@clew.test', 'declined');
    moved(w);
    const asked: string[] = [];
    const freeBusy = w.calendar.freeBusy.bind(w.calendar);
    w.calendar.freeBusy = async (start, end, targets) => {
      asked.push(...targets.map(x => x.ref));
      return freeBusy(start, end, targets);
    };
    expect((await w.readReplies(t.id)).declined).toHaveLength(1);
    expect(asked).toEqual(['memory:account:anna-new']);
    const back = (await w.store.readThread('hillevi', t.id))!;
    const alternatives = back.proposals.filter(p => p.status === 'proposed');
    expect(alternatives.map(p => p.participant)).toEqual([
      { personId: 'anna', email: 'anna.lindqvist@clew.test', name: 'Anna Lindqvist' },
      { personId: 'anna', email: 'anna.lindqvist@clew.test', name: 'Anna Lindqvist' },
    ]);
    // The first alternative is the one selected on the card.
    expect(back.thread.items.filter(i => i.ref.startsWith('proposal:')).map(i => i.selected)).toEqual([true, false]);
    expect(w.store.audit.at(-1)).toMatchObject({
      action: 'proposals.replies',
      details: { alternatives: alternatives.map(p => p.id) },
    });
  });
});

describe('the team from the assignments', () => {
  const person = (id: string, email: string | null, enabled = true) => ({
    id,
    name: 'Namn ' + id,
    userName: id,
    email,
    role: 'employee' as const,
    enabled,
  });
  test('everyone on the managed units but the manager, once, active and with an address, as a mailto ref', () => {
    const team = teamFromStaff(
      {
        units: [
          {
            unitId: 'unit-a',
            unitLabel: 'A',
            people: [person('anna', 'anna@clew.test'), person('hillevi', 'hillevi@clew.test'), person('ola', null)],
          },
          {
            unitId: 'unit-b',
            unitLabel: 'B',
            people: [
              person('anna', 'anna@clew.test'),
              person('bo', 'bo@clew.test', false),
              person('eva', 'eva@clew.test'),
            ],
          },
        ],
      },
      'hillevi',
    );
    expect(team).toEqual([
      { personId: 'anna', ref: 'mailto:anna@clew.test', email: 'anna@clew.test', name: 'Namn anna' },
      { personId: 'eva', ref: 'mailto:eva@clew.test', email: 'eva@clew.test', name: 'Namn eva' },
    ]);
    expect(teamFromStaff({ units: [] }, 'hillevi')).toEqual([]);
  });
  test('a due date reads as a Swedish day and month, and lists are cut in slices', () => {
    expect(dueLabel('2026-11-28')).toBe('28 november');
    expect(dueLabel('2027-01-05')).toBe('5 januari');
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunks([], 8)).toEqual([]);
  });
});
