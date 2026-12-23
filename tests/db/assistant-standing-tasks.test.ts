import { expect, test } from 'bun:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { eq, like } from 'drizzle-orm';
import { database, schema } from '@clew/db';
import { systemContext } from '../../apps/server/src/system-context';
import { postgresThreadStore } from '../../apps/server/src/threads/adapters/postgres';
import { ownUsecases } from '../../apps/server/src/threads/usecases/own';
import { forgetTestWorkflows, testDurable } from './durable';

process.env.MASTER_KEY ??= randomBytes(32).toString('base64');

function gate() {
  let open!: () => void;
  const wait = new Promise<void>(resolve => {
    open = resolve;
  });
  return { open, wait };
}

test('two workers share a standing task lease across restarts and a superseded worker cannot deliver', async () => {
  const db = database();
  const id = randomUUID();
  await db.insert(schema.people).values({ id, organisationId: 'test', name: 'Test' });
  await db
    .insert(schema.accessGrants)
    .values({ personId: id, unitId: 'unit', unitLabel: 'Unit', role: 'employee', capabilities: [] });
  const owner = (await systemContext(id))!;
  let now = Date.parse('2026-12-14T08:00:00Z');
  const clock = () => new Date(now);
  const keys: string[] = [];
  const first = gate(),
    second = gate(),
    started = gate(),
    restarted = gate();
  const store = () => postgresThreadStore({ durable: testDurable });
  const worker = () =>
    ownUsecases({
      store: store(),
      clock,
      ids: () => id + '-' + randomUUID(),
      reaches: async () => true,
      presence: async () => ({ lastActiveAt: clock().toISOString(), persona: owner }),
      answer: async (_, input) => {
        const attempt = keys.push(input.key);
        (attempt === 1 ? started : restarted).open();
        await (attempt === 1 ? first : second).wait;
        return { conversation: 'missing', body: 'result-' + attempt, meta: {} };
      },
    });
  const a = worker();
  const task = await a.task(owner, { text: 'Sammanfatta veckan', dueAt: new Date(now + 60_000).toISOString() });
  try {
    now += 60_000;
    const old = a.due(task.id, 1);
    await started.wait;
    const b = worker();
    expect(await b.run(task.id)).toBe('skipped');
    expect(keys).toHaveLength(1);
    const lease = (await store().readTask(task.id))!.runUntil!;
    now = Date.parse(lease);
    await b.present(owner);
    const current = b.run(task.id);
    await restarted.wait;
    expect(keys).toEqual([keys[0]!, keys[0]!]);
    first.open();
    expect(await old).toBe('skipped');
    expect((await store().readTask(task.id))!.itemId).toBeNull();
    second.open();
    expect(await current).toBe('ran');
    const saved = (await store().readTask(task.id))!;
    expect(saved.state).toBe('done');
    expect((await store().readThread(id, saved.itemId!))!.messages.map(m => m.body)).toEqual(['result-2']);
    expect(await worker().run(task.id)).toBe('skipped');
  } finally {
    first.open();
    second.open();
    await db.delete(schema.audit).where(like(schema.audit.subject, '%:' + id + '-%'));
    await db.delete(schema.jobs).where(like(schema.jobs.id, 'assistant-task%:' + id + '-%'));
    await db.delete(schema.assistantTasks).where(eq(schema.assistantTasks.personId, id));
    await db.delete(schema.threads).where(eq(schema.threads.personId, id));
    await db.delete(schema.accessGrants).where(eq(schema.accessGrants.personId, id));
    await db.delete(schema.people).where(eq(schema.people.id, id));
    await forgetTestWorkflows();
  }
});
