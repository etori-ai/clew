import { afterAll } from 'bun:test';
import { and, inArray, eq } from 'drizzle-orm';
import { database, schema, closeDatabase } from '../../packages/db/src';
import { postgresProposalStore } from '../../apps/server/src/modules/calendar/adapters/postgres';
import { postgresFollowupStore } from '../../apps/server/src/composition/followup-store';
import { followupContract, followupFixture, followupAt } from '../followup-contract';
import { forgetTestWorkflows, testDurable } from './durable';
const created: string[] = [];
afterAll(async () => {
  if (created.length) {
    await database()
      .delete(schema.audit)
      .where(
        inArray(
          schema.audit.subject,
          created.flatMap(id => [
            `thread:${id}`,
            `thread:followup:${id}:proposal:1`,
            `thread:followup:${id}:proposal:2`,
          ]),
        ),
      );
    await database()
      .delete(schema.threads)
      .where(
        inArray(
          schema.threads.personId,
          created.flatMap(id => [id, id + ':invitee']),
        ),
      );
    await database()
      .delete(schema.people)
      .where(
        inArray(
          schema.people.id,
          created.flatMap(id => [id, id + ':invitee']),
        ),
      );
  }
  await forgetTestWorkflows();
  await closeDatabase();
});
followupContract('postgres follow-up', async ({ answered = false } = {}) => {
  const id = 'followup-test-' + crypto.randomUUID(),
    fixture = followupFixture(id);
  if (answered) fixture.proposals = fixture.proposals.map(p => ({ ...p, status: 'accepted' }));
  created.push(id);
  await database()
    .insert(schema.people)
    .values([id, id + ':invitee'].map(id => ({ id, name: 'Synthetic test', organisationId: 'test' })));
  await postgresProposalStore(testDurable).transaction(async tx => {
    await tx.insertThread({
      id,
      personId: id,
      sourceAuthorization: fixture.policy!.authorizationVersion,
      topic: id,
      title: 'Test',
      week: '2026-11-02',
      area: 'calendar',
      summary: '',
      trigger: fixture.thread.trigger,
      createdAt: followupAt,
      updatedAt: followupAt,
    });
    await tx.insertProposals(fixture.proposals);
  });
  const store = postgresFollowupStore({ durable: testDurable });
  await store.transaction(async tx => {
    await tx.save(fixture.policy!);
    await tx.schedule(fixture.policy!, followupAt, followupAt);
  });
  return {
    id,
    store,
    deliveries: async () =>
      (
        await database()
          .select()
          .from(schema.threads)
          .where(eq(schema.threads.personId, id + ':invitee'))
      ).length,
    delivered: async () =>
      (
        await database()
          .select()
          .from(schema.threads)
          .where(eq(schema.threads.personId, id + ':invitee'))
          .orderBy(schema.threads.id)
      ).map(t => ({ id: t.id, personId: t.personId, title: t.title, summary: t.summary, trigger: t.trigger })),
    async card() {
      const [t] = await database().select().from(schema.threads).where(eq(schema.threads.id, id));
      return {
        state: t!.state,
        handledAt: t!.handledAt?.toISOString() ?? null,
        waitingOn: t!.waitingOn,
        summary: t!.summary,
        updatedAt: t!.updatedAt.toISOString(),
      };
    },
    audits: async () =>
      (
        await database()
          .select()
          .from(schema.audit)
          .where(eq(schema.audit.subject, 'thread:' + id))
      ).map(a => a.action),
    details: async (action, subject = 'thread:' + id) =>
      (
        await database()
          .select()
          .from(schema.audit)
          .where(and(eq(schema.audit.subject, subject), eq(schema.audit.action, action)))
          .orderBy(schema.audit.createdAt)
      ).map(a => a.details),
  };
});
