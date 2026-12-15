import { afterAll, describe, expect, test } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { eq, inArray, or } from 'drizzle-orm';
import { closeDatabase, database, schema } from '../../packages/db/src/index';
import type { AuthenticatedContext, StaffOverview } from '../../packages/contracts/src/index';
import { COMPETENCE_CONNECTOR } from '../../packages/connectors/src/index';
import { boardingStoreWithCards } from '../../apps/server/src/composition/boarding';
import { boardingTimerId } from '../../apps/server/src/composition/boarding-work-items';
import { talkStoreWithCards } from '../../apps/server/src/composition/talks';
import { dueTimerId } from '../../apps/server/src/composition/talk-work-items';
import { talkUsecases } from '../../apps/server/src/modules/talks/usecases';
import { enqueuedWorkflows, forgetTestWorkflows, testDurable } from './durable';

/**
 * The operator's erasures of a leaver's cards, talks, competence, follow-up dialogue and introduction and leaving (D122
 * item 7, D123 item 3), each run as a script as the runbook runs it, against the database the test is given. Each refuses an id the people table does not hold and a
 * person who is still active, with exit code 1, writing nothing and no audit row. A deactivated person is erased with
 * the script's own answer alone on standard output, also when a removed card has a timer still waiting: the timer goes
 * with its card, and the script sends no cancel to the durable engine, which a script never starts, so no "durable
 * cancel failed" line comes before the answer. The card's workflow stays queued, for the generation fence (D86). A query
 * that fails is answered, by each of them and by person-erase, with the database's own message and that nothing was
 * written, never with the statement the ORM wraps it in. Each test that runs scripts gives them a minute, since every
 * script loads the server's composition and a busy machine takes seconds for each. Run with `bun run test:db` inside
 * the devcontainer. The runbook's sixth erasure of step 4, `entrances-erase.ts` (a leaver's stars on things of audience
 * entrances, D170), is not run here yet: its use case is held by `tests/unit/entrance-favourites.test.ts` and its
 * stores by `tests/entrance-store-contract.ts`.
 */
if (!process.env.DATABASE_URL)
  throw new Error('DATABASE_URL is not set. Run `bun run test:db` inside the devcontainer.');
process.env.MASTER_KEY ??= randomBytes(32).toString('base64');

const tag = Math.random().toString(36).slice(2, 8);
const ORG = `erase-scripts-${tag}`,
  unitId = `${ORG}-unit`;
const manager = `${ORG}-manager`,
  leaver = `${ORG}-leaver`,
  active = `${ORG}-active`,
  leaverName = `Leaver.${tag}`;
const typeId = `${ORG}-type`,
  card = `${ORG}-card`,
  reminder = `reminder:${card}`,
  // The item the leaver owns as the colleague's buddy, and its card in the leaver's stream.
  boardingItem = `${ORG}-boarding-item`,
  boardingCard = `${ORG}-boarding-card`;
const at = new Date('2026-11-13T08:00:00.000Z');
let n = 0;
const ids = () => `${ORG}-${++n}`;
const persona = (id: string): AuthenticatedContext => ({
  id,
  name: id,
  unitId,
  unitLabel: 'Enheten',
  role: 'manager',
  organisationId: ORG,
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v1' }),
});
const staffPerson = (id: string, userName: string) => ({
  id,
  name: 'Synthetic ' + id,
  userName,
  email: null,
  role: 'employee' as const,
  enabled: true,
});
const overview: StaffOverview = {
  units: [
    {
      unitId,
      unitLabel: 'Enheten',
      people: [staffPerson(leaver, leaverName), staffPerson(active, `Active.${tag}`)],
    },
  ],
};
// The test's own engine queue: the action points' workflows are enqueued where no runner dequeues them.
const talks = talkUsecases({
  store: talkStoreWithCards({ durable: testDurable, cancel: async () => {} }, { clock: () => at }),
  staff: async p => (p.id === manager ? overview : { units: [] }),
  reports: async managerId =>
    new Set(
      managerId === manager ? overview.units.flatMap(u => u.people.map(p => p.id)).filter(id => id !== manager) : [],
    ),
  siteName: async () => 'Medarbetarwebben',
  clock: () => at,
  ids,
});
const threadIds: string[] = [];
const commitmentIds: string[] = [];

/** One script as the runbook runs it, with the environment the test was given and the database it names. */
function runOn(databaseUrl: string, script: string, ...args: string[]) {
  const result = Bun.spawnSync([process.execPath, join(import.meta.dir, '../../scripts', script), ...args], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return { code: result.exitCode, out: result.stdout.toString().trim(), err: result.stderr.toString().trim() };
}
const run = (script: string, ...args: string[]) => runOn(process.env.DATABASE_URL!, script, ...args);
const auditAbout = (...subjects: string[]) =>
  database()
    .select({ actor: schema.audit.actor, action: schema.audit.action, details: schema.audit.details })
    .from(schema.audit)
    .where(inArray(schema.audit.subject, subjects))
    .orderBy(schema.audit.id);
const unknown = (id: string) =>
  `No person has the id "${id}": nothing was erased and nothing was audited. A person is named by their id, never by a user name.`;
const stillActive = (id: string) =>
  `Person "${id}" is still active: only a person the source has deactivated is erased (D68 item 1). Nothing was erased and nothing was audited.`;

afterAll(async () => {
  const db = database();
  await db
    .delete(schema.audit)
    .where(
      or(
        inArray(schema.audit.subject, [
          `person:${leaver}`,
          `person:${active}`,
          `person:${leaverName}`,
          `organisation:${ORG}`,
          `thread:${card}`,
          `thread:${boardingCard}`,
          `timer:${boardingTimerId(boardingCard)}`,
          ...threadIds.map(id => `thread:${id}`),
          ...commitmentIds.map(id => `commitment:${id}`),
        ]),
        eq(schema.audit.actor, `person:${manager}`),
      ),
    );
  const rounds = (
    await db
      .select({ id: schema.talkRounds.id })
      .from(schema.talkRounds)
      .where(eq(schema.talkRounds.organisationId, ORG))
  ).map(r => r.id);
  if (rounds.length) {
    await db.delete(schema.audit).where(
      inArray(
        schema.audit.subject,
        rounds.map(id => `round:${id}`),
      ),
    );
    await db.delete(schema.talkCommitments).where(inArray(schema.talkCommitments.roundId, rounds));
    await db.delete(schema.talks).where(inArray(schema.talks.roundId, rounds));
    await db.delete(schema.talkRounds).where(inArray(schema.talkRounds.id, rounds));
  }
  await db.delete(schema.workOccurrences).where(inArray(schema.workOccurrences.personId, [manager, leaver, active]));
  await db.delete(schema.threads).where(inArray(schema.threads.personId, [manager, leaver, active]));
  await db.delete(schema.competenceHoldings).where(eq(schema.competenceHoldings.typeId, typeId));
  await db.delete(schema.competenceTypes).where(eq(schema.competenceTypes.id, typeId));
  await db.delete(schema.dialogueAssessments).where(eq(schema.dialogueAssessments.organisationId, ORG));
  // A plan's items go with it.
  await db.delete(schema.boardingPlans).where(eq(schema.boardingPlans.organisationId, ORG));
  await db.delete(schema.people).where(inArray(schema.people.id, [manager, leaver, active]));
  await forgetTestWorkflows();
  await closeDatabase();
});

describe('the erase scripts on PostgreSQL (D122 item 7, D123 item 3)', () => {
  test('setup: a leaver still active, with an action point, a competence card and a buddy item whose cards each have a timer waiting, and plans', async () => {
    const db = database();
    await db.insert(schema.people).values([
      { id: manager, organisationId: ORG, name: 'Synthetic Chef' },
      { id: leaver, organisationId: ORG, name: 'Synthetic Leaver', userName: leaverName },
      { id: active, organisationId: ORG, name: 'Synthetic Active', userName: `Active.${tag}` },
    ]);
    await db.insert(schema.dialogueAssessments).values({
      id: ORG + '-assessment',
      organisationId: ORG,
      unitId,
      areaKey: 'ops',
      dimension: '',
      tone: 'ok',
      authorId: leaver,
      at,
    });
    // Their leaving plan, which the manager started, and a colleague's introduction plan with the leaver as buddy.
    await db.insert(schema.boardingPlans).values([
      {
        id: ORG + '-leaving',
        organisationId: ORG,
        personId: leaver,
        event: 'leaving',
        anchorOn: '2026-12-31',
        startedBy: manager,
        startedAt: at,
      },
      {
        id: ORG + '-introduction',
        organisationId: ORG,
        personId: active,
        event: 'introduction',
        anchorOn: '2026-12-01',
        buddyId: leaver,
        startedBy: manager,
        startedAt: at,
      },
    ]);
    // An item of the colleague's introduction that the leaver owns as buddy, its card opened in the leaver's stream by
    // the module's own work items, with the timer that brings it back the morning after its due day.
    await boardingStoreWithCards({ durable: testDurable, cancel: async () => {} }, { clock: () => at }).transaction(
      async tx => {
        await tx.workItems.open({
          threadId: boardingCard,
          personId: leaver,
          itemId: boardingItem,
          planId: ORG + '-introduction',
          event: 'introduction',
          title: 'Visa arbetsplatsen',
          dueOn: '2026-12-01',
          at: at.toISOString(),
          subject: { entity: 'person', key: active },
        });
        await tx.insertItem({
          id: boardingItem,
          planId: ORG + '-introduction',
          position: 0,
          title: 'Visa arbetsplatsen',
          added: false,
          kind: 'todo',
          ownerRole: 'buddy',
          ownerId: leaver,
          dueOn: '2026-12-01',
          doneAt: null,
          doneBy: null,
          threadId: boardingCard,
          sourceLayerId: null,
          tiedTo: null,
          createdAt: at.toISOString(),
        });
      },
    );
    await talks.openRound('operator:cli', {
      organisationId: ORG,
      label: 'Omgång',
      opensOn: '2026-09-01',
      dueOn: '2026-12-31',
    });
    for (const employee of [leaver, active]) {
      const id = await talks.addCommitment(persona(manager), employee, {
        owner: 'employee',
        text: 'Gå kursen',
        dueOn: '2026-12-15',
      });
      commitmentIds.push(id);
      const [row] = await db.select().from(schema.talkCommitments).where(eq(schema.talkCommitments.id, id));
      threadIds.push(row!.threadId!);
    }
    await db.insert(schema.competenceTypes).values({
      id: typeId,
      organisationId: ORG,
      name: `HLR ${tag}`,
      area: 'Säkerhet',
      kind: 'certificate',
      createdBy: 'operator:cli',
    });
    await db.insert(schema.competenceHoldings).values({
      id: `${ORG}-holding`,
      personId: leaver,
      typeId,
      issuedOn: '2024-06-01',
      expiresOn: '2026-06-01',
      evidence: 'manager',
      state: 'valid',
      registeredBy: manager,
    });
    // The competence scan's card in the leaver's stream, with a reminder they asked for and that has not fired.
    await db.insert(schema.threads).values({
      id: card,
      personId: leaver,
      kind: 'pushed',
      topic: `${COMPETENCE_CONNECTOR}:${card}`,
      title: 'HLR gick ut 1 juni',
      state: 'open',
      connector: COMPETENCE_CONNECTOR,
      area: COMPETENCE_CONNECTOR,
      trigger: { reason: 'Behörigheten har gått ut', source: 'Kompetens', at: at.toISOString() },
      createdAt: at,
      updatedAt: at,
    });
    await db.insert(schema.timerIntents).values({
      id: reminder,
      personId: leaver,
      threadId: card,
      kind: 'reminder',
      generation: 1,
      unitId,
      authorizationVersion: 'v1',
      dueAt: new Date('2026-12-01T07:00:00.000Z'),
      requestedAt: at,
      state: 'active',
      nextAt: at,
    });
    const [leaversCard] = threadIds;
    expect(
      (
        await db
          .select()
          .from(schema.timerIntents)
          .where(eq(schema.timerIntents.id, dueTimerId(leaversCard!)))
      ).map(t => t.state),
    ).toEqual(['active']);
    expect((await enqueuedWorkflows(dueTimerId(leaversCard!))).map(w => w.status)).toEqual(['ENQUEUED']);
    expect(
      (
        await db
          .select()
          .from(schema.timerIntents)
          .where(eq(schema.timerIntents.id, boardingTimerId(boardingCard)))
      ).map(t => [t.threadId, t.state]),
    ).toEqual([[boardingCard, 'active']]);
  });

  test('an id the people table does not hold, such as the user name, is refused by each, and nothing is written', () => {
    expect(run('subject-erase.ts', 'person', leaverName, '--confirm')).toEqual({
      code: 1,
      out: '',
      err: unknown(leaverName),
    });
    for (const script of ['talks-erase.ts', 'competence-erase.ts', 'dialogue-erase.ts', 'boarding-erase.ts'])
      expect([script, run(script, '--person', leaverName, '--confirm')]).toEqual([
        script,
        { code: 1, out: '', err: unknown(leaverName) },
      ]);
  }, 60_000);

  test('a person who is still active is refused by each, and nothing is written', async () => {
    expect(run('subject-erase.ts', 'person', leaver, '--confirm')).toEqual({
      code: 1,
      out: '',
      err: stillActive(leaver),
    });
    for (const script of ['talks-erase.ts', 'competence-erase.ts', 'dialogue-erase.ts', 'boarding-erase.ts'])
      expect([script, run(script, '--person', leaver, '--confirm')]).toEqual([
        script,
        { code: 1, out: '', err: stillActive(leaver) },
      ]);
    expect(await auditAbout(`person:${leaver}`, `person:${leaverName}`, `thread:${card}`)).toEqual([]);
    const db = database();
    expect(
      (await db.select({ id: schema.threads.id }).from(schema.threads).where(eq(schema.threads.personId, leaver)))
        .map(t => t.id)
        .sort(),
    ).toEqual([card, threadIds[0]!, boardingCard].sort());
    // Their action point card still names them.
    expect(
      await db
        .select({ threadId: schema.threadSubjects.threadId })
        .from(schema.threadSubjects)
        .where(eq(schema.threadSubjects.key, leaver)),
    ).toEqual([{ threadId: threadIds[0]! }]);
    expect(
      await db
        .select({ id: schema.competenceHoldings.id })
        .from(schema.competenceHoldings)
        .where(eq(schema.competenceHoldings.personId, leaver)),
    ).toEqual([{ id: `${ORG}-holding` }]);
    expect(
      await db
        .select({ id: schema.boardingPlans.id, buddyId: schema.boardingPlans.buddyId })
        .from(schema.boardingPlans)
        .where(eq(schema.boardingPlans.organisationId, ORG))
        .orderBy(schema.boardingPlans.id),
    ).toEqual([
      { id: ORG + '-introduction', buddyId: leaver },
      { id: ORG + '-leaving', buddyId: null },
    ]);
  }, 60_000);

  test("a query that fails is answered by each with the database's own message and that nothing was written", () => {
    // The same server's maintenance database holds none of Clew's tables, so each script's first query fails there
    // and its driver's error comes inside the ORM's, whose message is the statement and a line of its parameters.
    const elsewhere = new URL(process.env.DATABASE_URL!);
    elsewhere.pathname = '/postgres';
    const calls: Array<[string, string[]]> = [
      ['subject-erase.ts', ['person', leaver, '--confirm']],
      ['talks-erase.ts', ['--person', leaver, '--confirm']],
      ['competence-erase.ts', ['--person', leaver, '--confirm']],
      ['dialogue-erase.ts', ['--person', leaver, '--confirm']],
      ['boarding-erase.ts', ['--person', leaver, '--confirm']],
      ['person-erase.ts', ['--person', leaver, '--confirm']],
    ];
    expect(calls.map(([script, args]) => [script, runOn(elsewhere.href, script, ...args)])).toEqual(
      calls.map(([script]) => [
        script,
        {
          code: 1,
          out: '',
          err: expect.stringMatching(/^Could not erase: relation "[a-z_]+" does not exist\. Nothing was written\.$/),
        },
      ]),
    );
  }, 60_000);

  test('once the source has deactivated the person, each erases them and prints its answer alone, with no line from the engine', async () => {
    const db = database();
    await db.update(schema.people).set({ enabled: false }).where(eq(schema.people.id, leaver));
    // The leaver's own action point card names them as its subject (D122 item 1).
    expect(run('subject-erase.ts', 'person', leaver, '--confirm')).toEqual({
      code: 0,
      out: `Erased person "${leaver}" from 1 cards: 0 rows and 1 card subjects no longer name it. Audited as person:${leaver}.`,
      err: '',
    });
    expect(run('talks-erase.ts', '--person', leaver, '--confirm')).toEqual({
      code: 0,
      out: `Erased person "${leaver}" from the talks domain: 0 talks and 1 action points removed, 0 other records cleared, 1 cards removed. Audited as person:${leaver}.`,
      err: '',
    });
    expect(run('competence-erase.ts', '--person', leaver, '--confirm')).toEqual({
      code: 0,
      out: `Erased person "${leaver}" from the competence domain: 1 holdings and 0 requirements removed, 0 other holdings cleared of their id, the cards of 0 approvals and 1 cards of their own removed. Audited as person:${leaver}.`,
      err: '',
    });
    expect(run('dialogue-erase.ts', '--person', leaver, '--confirm')).toEqual({
      code: 0,
      out: `Erased person "${leaver}" from the follow-up dialogue: 1 records cleared, 0 cards removed. Audited as person:${leaver}.`,
      err: '',
    });
    const [assessment] = await db
      .select({ authorId: schema.dialogueAssessments.authorId })
      .from(schema.dialogueAssessments)
      .where(eq(schema.dialogueAssessments.id, ORG + '-assessment'));
    expect(assessment?.authorId).toBeNull();
    expect(run('boarding-erase.ts', '--person', leaver, '--confirm')).toEqual({
      code: 0,
      out: `Erased person "${leaver}" from introduction and leaving: 1 plans and 0 items removed, 2 other records cleared, 1 cards removed. Audited as person:${leaver}.`,
      err: '',
    });
    // The buddy item stays on the colleague's plan and falls to its manager; its card went, as an erasure, with its
    // timer, and the script sent the engine nothing (no line on standard error, above).
    expect(
      await db
        .select({ ownerId: schema.boardingItems.ownerId, threadId: schema.boardingItems.threadId })
        .from(schema.boardingItems)
        .where(eq(schema.boardingItems.id, boardingItem)),
    ).toEqual([{ ownerId: null, threadId: null }]);
    expect((await auditAbout(`thread:${boardingCard}`)).map(a => [a.actor, a.action, a.details])).toEqual([
      ['boarding:item', 'thread.pushed', expect.objectContaining({ item: boardingItem, owner: leaver })],
      ['boarding:item', 'thread.removed', { reason: 'erasure' }],
    ]);
    expect(
      await db
        .select({ id: schema.timerIntents.id })
        .from(schema.timerIntents)
        .where(eq(schema.timerIntents.id, boardingTimerId(boardingCard))),
    ).toEqual([]);
    // Their plan is gone; the colleague's stays, with no buddy.
    expect(
      await db
        .select({ id: schema.boardingPlans.id, buddyId: schema.boardingPlans.buddyId })
        .from(schema.boardingPlans)
        .where(eq(schema.boardingPlans.organisationId, ORG)),
    ).toEqual([{ id: ORG + '-introduction', buddyId: null }]);
    // The cards went with their timers; the action point's workflow is left queued, and the fence covers it.
    const [leaversCard, activesCard] = threadIds;
    expect(await db.select().from(schema.threads).where(eq(schema.threads.personId, leaver))).toEqual([]);
    expect(
      await db
        .select({ id: schema.timerIntents.id })
        .from(schema.timerIntents)
        .where(inArray(schema.timerIntents.id, [reminder, dueTimerId(leaversCard!)])),
    ).toEqual([]);
    expect((await enqueuedWorkflows(dueTimerId(leaversCard!))).map(w => w.status)).toEqual(['ENQUEUED']);
    expect((await auditAbout(`person:${leaver}`)).map(a => [a.actor, a.action])).toEqual([
      ['operator:cli', 'thread.subject_erased'],
      // What stood open about the person in a conversation goes with their cards (D136).
      ['operator:cli', 'conversation.person_erased'],
      ['operator:cli', 'talks.person_erased'],
      ['operator:cli', 'competence.person_erased'],
      ['operator:cli', 'dialogue.person_erased'],
      ['operator:cli', 'boarding.person_erased'],
    ]);
    // The colleague who is still active keeps their action point, its card and its timer.
    expect(
      (
        await db
          .select()
          .from(schema.timerIntents)
          .where(eq(schema.timerIntents.id, dueTimerId(activesCard!)))
      ).map(t => t.state),
    ).toEqual(['active']);
  }, 60_000);
});
