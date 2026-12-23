import { afterAll, expect, test } from 'bun:test';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { eq, inArray, or, sql } from 'drizzle-orm';
import { database, schema } from '@clew/db';
import { MANDATE_KINDS } from '@clew/contracts';
import { openGovernance, type Capability } from '@clew/connectors';
import { openSecret, sealSecret } from '../../apps/server/src/auth-crypto';
import { systemContext } from '../../apps/server/src/system-context';
import { postgresMandates } from '../../apps/server/src/threads/adapters/mandates-postgres';
import { postgresThreadStore } from '../../apps/server/src/threads/adapters/postgres';
import { postgresExecutionStore } from '../../apps/server/src/modules/executions/adapters/postgres';
import {
  checkExecutionMandate,
  executionIntent,
  executionUsecases,
} from '../../apps/server/src/modules/executions/usecases';
import { Registry } from '../registry';
import { forgetTestWorkflows, testDurable } from './durable';

process.env.MASTER_KEY ??= randomBytes(32).toString('base64');
const owners: string[] = [];
const db = database();
const digest = (input: unknown) => createHash('sha256').update(JSON.stringify(input)).digest('hex');

async function world(onDispatch?: () => void) {
  const connector = 'desk' + randomBytes(5).toString('hex');
  const personId = connector;
  owners.push(personId);
  const operation = connector + '.send';
  const undo = connector + '.undo';
  const registrationId = randomUUID();
  const mandateRevision = 'revision-1';
  const scope = { connector, capability: operation, registrationId, mandateRevision };
  const capability = (name: string): Capability =>
    ({
      name,
      title: 'Felanmälan',
      description: 'Felanmälan.',
      kind: 'execute',
      scope: {},
      model: false,
      input: { type: 'object' },
      output: { type: 'object' },
      run: async () => ({}),
    }) as unknown as Capability;
  const registry = new Registry();
  registry.register({
    id: connector,
    source: 'Test',
    kind: 'passthrough',
    areas: [],
    capabilities: [{ ...capability(operation), undo: { capability: undo, minutes: 30 } }, capability(undo)],
  });
  const rule = { alone: true as const, mandateKinds: [...MANDATE_KINDS], mandateRevision };
  registry.govern(connector, { ...openGovernance(), capabilities: { [operation]: rule } });
  await db.insert(schema.connectors).values({
    id: connector,
    registrationId,
    bundled: true,
    state: 'enabled',
    capabilities: { [operation]: rule },
    createdBy: 'test',
    updatedBy: 'test',
  });
  await db.insert(schema.people).values({ id: personId, organisationId: 'test', name: 'Test' });
  await db
    .insert(schema.accessGrants)
    .values({ personId, unitId: 'unit', unitLabel: 'Unit', role: 'employee', capabilities: [] });
  const owner = (await systemContext(personId))!;
  let now = Date.parse('2026-12-14T08:00:00.000Z');
  const clock = () => new Date(now);
  const conversation = randomUUID();
  const standing = randomUUID();
  for (const id of [conversation, standing])
    await db.insert(schema.threads).values({
      id,
      personId,
      kind: 'question',
      topic: id,
      title: 'Test',
      trigger: {
        reason: 'Test',
        source: 'Test',
        at: clock().toISOString(),
        ...(id === standing ? { standing: true as const } : {}),
      },
    });
  const mandates = postgresMandates(registry, clock, randomUUID);
  const adapter = () =>
    postgresExecutionStore({ seal: sealSecret, open: openSecret }, testDurable, {
      checkMandate: async (tx, e, phase, conversation) => {
        if (phase === 'dispatch') onDispatch?.();
        return mandates.check(tx, e, phase, conversation);
      },
    });
  const sent: string[] = [];
  const worker = (store = adapter(), pause?: (point: 'before' | 'after') => Promise<void>) =>
    executionUsecases({
      store,
      clock,
      ids: randomUUID,
      digest,
      assistantMandate: checkExecutionMandate,
      source: {
        current: async () => {
          await pause?.('before');
          return owner;
        },
        authorize: async () => ({
          connector,
          safety: { strategy: 'deduplicated', retentionSeconds: 86400, lookup: connector + '.lookup' },
          needsSession: false,
        }),
        execute: async (_, e) => {
          sent.push(e.id);
          await pause?.('after');
          return { headline: 'Klart', rows: [{ ref: 'test', label: 'Test', outcome: 'done', detail: 'Klart' }] };
        },
        lookup: async () => {
          throw new Error('Verification unavailable');
        },
      },
    });
  const store = adapter();
  const ledger = worker(store);
  const input = {
    operation,
    payload: { place: 'Sal 12' },
    presentation: { threadId: randomUUID(), actionId: 'send', version: '1', by: 'assistant' as const },
    by: { rule: connector + '/' + operation, conversation },
  };
  const approve = (chat = conversation, place = 'Sal 12') =>
    ledger.approve(owner, {
      ...input,
      decisionId: randomUUID(),
      payload: { place },
      by: { ...input.by, conversation: chat },
    });
  return {
    owner,
    scope,
    mandates,
    store,
    ledger,
    worker,
    sent,
    approve,
    conversation,
    standing,
    rule,
    requestId: digest(executionIntent(input)),
    advance: (ms = 1000) => (now += ms),
  };
}

test('a concurrent consent retry cannot leave a hidden duplicate after revocation', async () => {
  const w = await world();
  const submit = () => w.mandates.grant(w.owner, { ...w.scope, kind: 'ongoing' });
  const [first, second] = await Promise.all([submit(), submit()]);
  expect(second.id).toBe(first.id);
  expect(await w.mandates.revoke(w.owner, first.id)).toBe(true);
  expect(await w.mandates.list(w.owner)).toEqual([]);
});

test('one shot matches the exact request and only one of two concurrent approvals can reserve it', async () => {
  const w = await world();
  expect(await w.mandates.offers(w.owner)).toMatchObject([{ ...w.scope, kinds: [...MANDATE_KINDS] }]);
  const grant = await w.mandates.grant(w.owner, { ...w.scope, kind: 'once', requestId: w.requestId });
  await expect(w.approve(w.conversation, 'Sal 13')).rejects.toThrow('saknar mandat');
  const results = await Promise.allSettled([w.approve(), w.approve()]);
  const approved = results.flatMap(r => (r.status === 'fulfilled' ? [r.value] : []));
  expect(approved).toHaveLength(1);
  expect(await w.mandates.list(w.owner)).toEqual([{ ...grant, reserved: true }]);
  await w.ledger.progress(approved[0]!.id);
  expect(w.sent).toEqual([approved[0]!.id]);
  expect(await db.select().from(schema.executions).where(eq(schema.executions.personId, w.owner.id))).toHaveLength(1);
});

test('a one-off grant keeps its work item, an older one without it still lists, and only a one-off grant may carry one', async () => {
  const w = await world();
  const item = randomUUID();
  const grant = await w.mandates.grant(w.owner, { ...w.scope, kind: 'once', requestId: w.requestId, threadId: item });
  expect(grant).toMatchObject({ kind: 'once', requestId: w.requestId, threadId: item });
  // The same request asked again is the same grant, with the same item.
  expect(await w.mandates.grant(w.owner, { ...w.scope, kind: 'once', requestId: w.requestId, threadId: item })).toEqual(
    grant,
  );
  // A grant saved before the item was kept (0014) has none, and is listed all the same.
  const older = await w.mandates.grant(w.owner, { ...w.scope, kind: 'once', requestId: digest('older') });
  expect(older).not.toHaveProperty('threadId');
  expect(
    (await db.select().from(schema.assistantMandates).where(eq(schema.assistantMandates.id, older.id)))[0],
  ).toMatchObject({ threadId: null });
  const listed = await w.mandates.list(w.owner);
  expect(listed.map(g => g.id).sort()).toEqual([grant.id, older.id].sort());
  expect(listed.find(g => g.id === grant.id)).toEqual(grant);
  expect(listed.find(g => g.id === older.id)).toEqual(older);
  // Only a one-off grant names a work item: the table refuses one on any other kind, whatever the store is asked.
  await expect(
    Promise.resolve(
      db.insert(schema.assistantMandates).values({
        id: randomUUID(),
        personId: w.owner.id,
        connector: w.scope.connector,
        registrationId: w.scope.registrationId,
        capability: w.scope.capability,
        mandateRevision: w.scope.mandateRevision,
        kind: 'ongoing',
        threadId: item,
        createdAt: new Date(),
      }),
    ),
  ).rejects.toThrow();
  const ongoing = await w.mandates.grant(w.owner, { ...w.scope, kind: 'ongoing' });
  expect(ongoing).not.toHaveProperty('threadId');
});

for (const point of ['before', 'after'] as const) {
  test('a restarted worker recovers ' + point + ' the dispatch marker without a second write', async () => {
    const w = await world();
    await w.mandates.grant(w.owner, { ...w.scope, kind: 'once', requestId: w.requestId });
    const e = await w.approve();
    let resume!: () => void, paused!: () => void;
    const barrier = new Promise<void>(resolve => {
      paused = resolve;
    });
    const stall = new Promise<void>(resolve => {
      resume = resolve;
    });
    const first = w
      .worker(undefined, async position => {
        if (position === point) {
          paused();
          await stall;
        }
      })
      .progress(e.id);
    await barrier;
    try {
      const row = (await w.store.read(e.id))!;
      expect(!!row.dispatchedAt).toBe(point === 'after');
      const restarted = w.worker();
      expect(await restarted.progress(e.id)).toBe('busy');
      w.advance(121_000);
      expect(await restarted.progress(e.id)).toBe('done');
    } finally {
      resume();
      await first;
    }
    expect(w.sent).toEqual([e.id]);
    expect(await w.store.read(e.id)).toMatchObject(
      point === 'before'
        ? { state: 'succeeded', attempt: 2 }
        : { state: 'unknown', reason: 'source-unavailable', attempt: 2 },
    );
  });
}

test('a concurrent revocation holding the grant lock wins before dispatch', async () => {
  let arrived!: () => void;
  const dispatching = new Promise<void>(resolve => {
    arrived = resolve;
  });
  const w = await world(arrived);
  const grant = await w.mandates.grant(w.owner, { ...w.scope, kind: 'ongoing' });
  const e = await w.approve();
  let work!: ReturnType<typeof w.ledger.progress>;
  await db.transaction(async tx => {
    // Hold the update uncommitted as a second connection enters the ledger's dispatch transaction.
    await tx
      .update(schema.assistantMandates)
      .set({ revokedAt: new Date() })
      .where(eq(schema.assistantMandates.id, grant.id));
    work = w.ledger.progress(e.id);
    await dispatching;
  });
  await work;
  expect(w.sent).toEqual([]);
  expect(await w.store.read(e.id)).toMatchObject({ state: 'failed', dispatchedAt: null });
});

test('a revoked grant cannot be replaced under an already approved action', async () => {
  const w = await world();
  const other = await world();
  const grant = await w.mandates.grant(w.owner, { ...w.scope, kind: 'ongoing' });
  expect(await w.mandates.revoke(other.owner, grant.id)).toBe(false);
  await expect(w.approve(w.standing)).rejects.toThrow('saknar mandat');
  const e = await w.approve();
  expect(await w.mandates.revoke(w.owner, grant.id)).toBe(true);
  expect(await w.mandates.revoke(w.owner, grant.id)).toBe(false);
  expect(await w.mandates.list(w.owner)).toEqual([]);
  await w.mandates.grant(w.owner, { ...w.scope, kind: 'ongoing' });
  await w.ledger.progress(e.id);
  expect(w.sent).toEqual([]);
  expect(await w.store.read(e.id)).toMatchObject({
    state: 'failed',
    reason: 'assistant-mandate-missing',
    dispatchedAt: null,
  });
  const audit = await db
    .select()
    .from(schema.audit)
    .where(eq(schema.audit.subject, 'mandate:' + grant.id));
  expect(audit.map(a => a.action).sort()).toEqual(['assistant.mandate.granted', 'assistant.mandate.revoked']);
});

test('only an owned interactive conversation qualifies; erasing personal data removes grants and bindings', async () => {
  const w = await world();
  const other = await world();
  for (const conversationId of [w.standing, other.conversation])
    await expect(w.mandates.grant(w.owner, { ...w.scope, kind: 'conversation', conversationId })).rejects.toThrow(
      'eget samtal',
    );
  await w.mandates.grant(w.owner, { ...w.scope, kind: 'conversation', conversationId: w.conversation });
  const e = await w.approve();
  expect(await postgresThreadStore({ durable: testDurable }).transaction(tx => tx.eraseOwn(w.owner.id))).toMatchObject({
    mandates: 1,
  });
  expect(await w.mandates.list(w.owner)).toEqual([]);
  expect(
    await db.select().from(schema.assistantMandateUses).where(eq(schema.assistantMandateUses.executionId, e.id)),
  ).toEqual([]);
  await w.ledger.progress(e.id);
  expect(w.sent).toEqual([]);
});

test('a period can expire between approval and dispatch', async () => {
  const w = await world();
  const from = Date.parse('2026-12-14T08:00:00.000Z');
  await w.mandates.grant(w.owner, { ...w.scope, kind: 'period', from, until: from + 1000 });
  const e = await w.approve();
  w.advance();
  await w.ledger.progress(e.id);
  expect(w.sent).toEqual([]);
});

test('a stale registry cannot offer, grant, approve or dispatch after the connector tools were switched off', async () => {
  const w = await world();
  const grant = () => w.mandates.grant(w.owner, { ...w.scope, kind: 'ongoing' });
  await grant();
  const e = await w.approve();
  // Change only the locked policy, leaving the registry and the recorded revision as they were at approval.
  await db.update(schema.connectors).set({ toolsEnabled: false }).where(eq(schema.connectors.id, w.scope.connector));
  expect(await w.mandates.offers(w.owner)).toEqual([]);
  await expect(grant()).rejects.toThrow('Åtgärden kan inte delegeras');
  await expect(w.approve(w.conversation, 'Sal 13')).rejects.toThrow('saknar mandat');
  await w.ledger.progress(e.id);
  expect(w.sent).toEqual([]);
  expect(await w.store.read(e.id)).toMatchObject({ state: 'failed', dispatchedAt: null });
});

for (const change of ['registration', 'rule', 'authority'])
  test('a change of ' + change + ' stops dispatch', async () => {
    const w = await world();
    await w.mandates.grant(w.owner, { ...w.scope, kind: 'ongoing' });
    const e = await w.approve();
    if (change === 'authority')
      await db.update(schema.accessGrants).set({ version: 2 }).where(eq(schema.accessGrants.personId, w.owner.id));
    else
      await db
        .update(schema.connectors)
        .set(
          change === 'registration'
            ? { registrationId: randomUUID() }
            : { capabilities: { [w.scope.capability]: { ...w.rule, mandateRevision: 'revision-2' } } },
        )
        .where(eq(schema.connectors.id, w.scope.connector));
    await w.ledger.progress(e.id);
    expect(w.sent).toEqual([]);
    expect(await w.store.read(e.id)).toMatchObject({ state: 'failed', dispatchedAt: null });
  });

afterAll(async () => {
  await forgetTestWorkflows();
  await db.delete(schema.audit).where(
    or(
      inArray(
        schema.audit.actor,
        owners.map(id => 'person:' + id),
      ),
      inArray(
        schema.audit.subject,
        db
          .select({ id: sql<string>`'execution:' || ${schema.executions.id}` })
          .from(schema.executions)
          .where(inArray(schema.executions.personId, owners)),
      ),
    ),
  );
  await db.delete(schema.executions).where(inArray(schema.executions.personId, owners));
  await db.delete(schema.connectors).where(inArray(schema.connectors.id, owners));
  await db.delete(schema.threads).where(inArray(schema.threads.personId, owners));
  await db.delete(schema.accessGrants).where(inArray(schema.accessGrants.personId, owners));
  await db.delete(schema.people).where(inArray(schema.people.id, owners));
});
