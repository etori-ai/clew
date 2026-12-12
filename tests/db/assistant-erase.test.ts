import { afterAll, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { eq, inArray, like } from 'drizzle-orm';
import { closeDatabase, database, schema } from '../../packages/db/src/index';
import type { AuthenticatedContext } from '../../packages/contracts/src/index';
import { personStanding, postgresThreadStore } from '../../apps/server/src/threads/adapters/postgres';
import { ownUsecases } from '../../apps/server/src/threads/usecases/own';
import { forgetTestWorkflows, testDurable } from './durable';

/**
 * The operator's erasure of a leaver's own data of the assistant's (D176 item 9), run as a script as the runbook would
 * run it, against the database the test is given: refused for an id the people table does not hold and for a person
 * who is still active, writing nothing; once the source has deactivated the person, every reminder and note of theirs
 * erased with one audit row that holds the counts alone, another person's kept. `person-erase.ts` keeps the person's
 * row, so the rows' `ON DELETE CASCADE` never takes them in an erasure: this script does. The cascade itself is what
 * removes them when a person's row is deleted, as the store contract's clean-up does. Run with `bun run test:db`
 * inside the devcontainer.
 */
if (!process.env.DATABASE_URL)
  throw new Error('DATABASE_URL is not set. Run `bun run test:db` inside the devcontainer.');

const tag = Math.random().toString(36).slice(2, 8);
const ORG = `assistant-erase-${tag}`,
  leaver = `${ORG}-leaver`,
  kept = `${ORG}-kept`;
let now = Date.parse('2026-12-12T08:00:00.000Z'),
  n = 0;
const own = ownUsecases({
  store: postgresThreadStore({ durable: testDurable }),
  clock: () => new Date(now),
  ids: () => `${ORG}-${++n}`,
  standing: personStanding,
});
const persona = (id: string): AuthenticatedContext => ({
  id,
  name: id,
  unitId: 'unit',
  unitLabel: 'Enheten',
  role: 'employee',
  organisationId: ORG,
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v1' }),
});
function run(...args: string[]) {
  const result = Bun.spawnSync([process.execPath, join(import.meta.dir, '../../scripts/assistant-erase.ts'), ...args], {
    env: { ...process.env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return { code: result.exitCode, out: result.stdout.toString().trim(), err: result.stderr.toString().trim() };
}
const auditAbout = (subject: string) =>
  database()
    .select({ actor: schema.audit.actor, action: schema.audit.action, details: schema.audit.details })
    .from(schema.audit)
    .where(eq(schema.audit.subject, subject));
const held = async (personId: string) => ({
  tasks: (await database().select().from(schema.assistantTasks).where(eq(schema.assistantTasks.personId, personId)))
    .length,
  notes: (await database().select().from(schema.assistantNotes).where(eq(schema.assistantNotes.personId, personId)))
    .length,
});

afterAll(async () => {
  const db = database();
  await db.delete(schema.audit).where(like(schema.audit.subject, `assistant-%:${ORG}-%`));
  await db.delete(schema.audit).where(inArray(schema.audit.subject, [`person:${leaver}`, `person:${kept}`]));
  await db.delete(schema.jobs).where(like(schema.jobs.id, `assistant-task:${ORG}-%`));
  // The reminders and notes go with their people.
  await db.delete(schema.people).where(inArray(schema.people.id, [leaver, kept]));
  await forgetTestWorkflows();
  await closeDatabase();
});

describe('scripts/assistant-erase.ts on PostgreSQL (D176 item 9)', () => {
  test('refuses an unknown id and an active person, then erases a deactivated one with the counts audited', async () => {
    await database()
      .insert(schema.people)
      .values([leaver, kept].map(id => ({ id, organisationId: ORG, name: id })));
    const dueAt = '2026-12-14T08:00:00.000Z';
    const task = await own.remind(persona(leaver), { text: 'Ring Bo', dueAt, every: 'week' });
    await own.remind(persona(leaver), { text: 'Lämna nyckeln', dueAt });
    await own.removeReminder(persona(leaver), task.id);
    await own.note(persona(leaver), { text: 'Föredrar möten före lunch.' });
    await own.note(persona(kept), { text: 'Gillar te.' });
    expect(await held(leaver)).toEqual({ tasks: 2, notes: 1 });

    expect(run('--person', `${ORG}-nobody`, '--confirm')).toEqual({
      code: 1,
      out: '',
      err: `No person has the id "${ORG}-nobody": nothing was erased and nothing was audited. A person is named by their id, never by a user name.`,
    });
    expect(run('--person', leaver, '--confirm')).toEqual({
      code: 1,
      out: '',
      err: `Person "${leaver}" is still active: only a person the source has deactivated is erased (D68 item 1). Nothing was erased and nothing was audited.`,
    });
    expect(await auditAbout(`person:${leaver}`)).toEqual([]);
    expect(await held(leaver)).toEqual({ tasks: 2, notes: 1 });

    await database().update(schema.people).set({ enabled: false }).where(eq(schema.people.id, leaver));
    expect(run('--person', leaver, '--confirm')).toEqual({
      code: 0,
      out: `Erased person "${leaver}" from the assistant's own data: 2 reminders and 1 notes removed. Audited as person:${leaver}.`,
      err: '',
    });
    expect(await held(leaver)).toEqual({ tasks: 0, notes: 0 });
    expect(await held(kept)).toEqual({ tasks: 0, notes: 1 });
    expect(await auditAbout(`person:${leaver}`)).toEqual([
      { actor: 'operator:cli', action: 'assistant.person_erased', details: { tasks: 2, notes: 1 } },
    ]);
    // Again: nothing left, still audited.
    now += 1000;
    expect(run('--person', leaver, '--confirm')).toEqual({
      code: 0,
      out: `Person "${leaver}" has no reminder or note of the assistant's: nothing was changed. Audited as person:${leaver}.`,
      err: '',
    });
  }, 60_000);

  test('a person row deleted takes their reminders and notes with it (ON DELETE CASCADE)', async () => {
    const gone = `${ORG}-gone`;
    await database().insert(schema.people).values({ id: gone, organisationId: ORG, name: gone });
    await own.remind(persona(gone), { text: 'Ring Bo', dueAt: '2026-12-14T08:00:00.000Z' });
    await own.note(persona(gone), { text: 'Gillar te.' });
    expect(await held(gone)).toEqual({ tasks: 1, notes: 1 });
    await database().delete(schema.people).where(eq(schema.people.id, gone));
    expect(await held(gone)).toEqual({ tasks: 0, notes: 0 });
  });
});
