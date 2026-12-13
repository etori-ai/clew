import {
  acceptsEmptyInput,
  answerCards,
  personThreads,
  bundledIds,
  holdingsReader,
  internalIds,
  CONNECTOR_CALL_MS,
  offAtFirstBoot,
  registry,
  runCapability,
} from '../connectors/registry';
import {
  assertionFor,
  installationAssertionFor,
  registerConnector,
  secretPurpose,
  settingPurpose,
  unregisterConnector,
} from '../connectors/remote';
import { postgresConnectorStore, postgresUnits, postgresGroups } from '../connectors/adapters/postgres';
import { serviceTransport } from '../connectors/adapters/transport';
import { connectorUsecases } from '../connectors/usecases/admin';
import type { LiveRegistration, Secrets } from '../connectors/model';
import type { ReconcileDeps as ConnectorReconcileDeps } from '../connectors/reconcile';
import { applyAllRows } from '../connectors/reconcile';
import { entrancePlacements, entrances } from './entrances';
import { openSecret, sealSecret } from '../auth-crypto';
import { SignJWT } from 'jose';
import { openAICompatibleWire } from '../assistant/adapters/openai-compatible';
import { postgresModelStore } from '../assistant/adapters/postgres';
import { memoryModelHealth } from '../assistant/adapters/memory';
import { modelUsecases } from '../assistant/usecases/models';
import type { KeySealer } from '../assistant/ports';
import { assistantUsecases } from '../assistant';
import { assistantFunctions, workbenchPort } from '../assistant/functions';
import { workingSet } from '../assistant/workingset';
import { assistantUnits, personKey } from '../modules/entities/domain';
import { staff } from './people';
import { postgresJobQueue, postgresPeople } from '../scheduler/adapters/postgres';
import { createScheduler } from '../scheduler/usecases';
import { signInData } from './sign-ins';
import { readInviteePhotos } from '../modules/calendar/adapters/postgres';
import { personStanding, postgresThreadStore } from '../threads/adapters/postgres';
import { ownUsecases } from '../threads/usecases/own';
import { OWN_CONNECTOR } from '../threads/own-connector';
import { cancelDurable, moveToRunningVersion } from '../dbos/start';
import { ledger } from './durable';
import {
  audiencedActorOf,
  BOARDING_CONNECTOR,
  COMPETENCE_CONNECTOR,
  DIALOGUE_CONNECTOR,
  inAudience,
} from '@clew/connectors';
import { organisationInAudiences, readAudienceFacts } from '@clew/db/auth';
import { reminderUsecases } from '../threads/usecases/reminders';
import { threadUsecases } from '../threads/usecases/cards';
import { clock, ids } from './ambient';
import {
  calendar as calendarCore,
  events as eventsCore,
  notifier,
  calendarAuthority,
  followups,
  planningRound,
} from './calendar';
import { talksRound } from '../modules/calendar/adapters/talks-round';
import { talks } from './talks';
import { boarding, boardingSwitch } from './boarding';
import { holdingsPort } from './competence';
import { dialogue } from './dialogue';
import { TALKS_CAPABILITY } from '../modules/talk-seam/capabilities';
import type { AuthenticatedContext, DayView, TalksResult } from '@clew/contracts';
import { systemContext } from '../system-context';
import { cardDecisions } from '../threads/usecases/decisions';
import { aloneUsecase } from '../threads/usecases/alone';
import { entityActionUsecases } from '../modules/entities/actions';
import { startedCards } from '../threads/usecases/started';
import { askUsecases } from '../threads/usecases/asks';
import { createHash } from 'node:crypto';
import { executions } from './executions';
import { reviewDocuments } from './documents';
import { answeredAsRead, sentAsRead, threadAccess, visibleThread } from '../threads/access';
import { refresh, scanning } from './refresh';
import { executionStore } from './executions';
import { standingSession } from '../auth';
import { latestSession } from '@clew/db/auth';
import { personKeys } from './person-keys';
import { postgresAttention } from '../threads/adapters/attention-postgres';
import { logPort } from '../logging';
import { currentTraceId, telemetry } from '../telemetry';
export { refresh } from './refresh';

/**
 * The composition root (D25): the one place that pairs use cases with their live adapters. Routes, the scheduler and
 * the assistant import the built use cases from here; nothing below this folder chooses an adapter, reads the clock
 * or draws an id on its own. The tests build the same use cases over the memory adapters. The calendar is wired in
 * `calendar.ts`, before the registry, because the registry's calendar connector is built over it.
 */
// The store starts every timer's workflow inside its own transaction and cancels an ended wait after the commit (D86).
const store = postgresThreadStore({ durable: ledger, cancel: cancelDurable });
/**
 * The calendar's use cases as the routes and the assistant reach them (D150). Each request that answers with a thread
 * answers with it as the person may read it now: the calendar reads the planning card from its own store, where a
 * reply about somebody is kept as it was written.
 */
const asRead = answeredAsRead(registry);
export const calendar = {
  ...calendarCore,
  replan: asRead(calendarCore.replan),
  dismiss: asRead(calendarCore.dismiss),
  confirm: asRead(calendarCore.confirm),
  undo: asRead(calendarCore.undo),
  remindInvitees: async (...[id, actor, only]: Parameters<typeof calendarCore.remindInvitees>) => {
    const thread = await calendarCore.remindInvitees(id, actor, only);
    return thread && actor !== 'assistant:obligation' ? sentAsRead(registry, actor, thread) : thread;
  },
};
export const events = {
  ...eventsCore,
  moveProposal: asRead(eventsCore.moveProposal),
  createEvent: asRead(eventsCore.createEvent),
  rescheduleEvent: asRead(eventsCore.rescheduleEvent),
  cancelEvent: asRead(eventsCore.cancelEvent),
};
const threadCore = threadUsecases({
  doneOnCards: executions.doneOnCards,
  store,
  registry,
  run: runCapability,
  clock,
  ids,
  calendar: {
    replan: calendar.replan,
    dismiss: calendar.dismiss,
    inviteePhotos: readInviteePhotos,
    todayEvents: persona =>
      calendar
        .readToday(persona)
        .then(v => v.events.filter(e => !e.allDay).map(e => ({ title: e.title, end: e.end })))
        .catch(() => []),
  },
});
const attentionStore = postgresAttention();
export const threads = {
  ...threadCore,
  // The person's own ask for their work items: their sources' refresh, and whether a standing task of theirs is set off
  // or waits for them to be here (D176 item 9, `own.present`), which never fails the ask.
  ensureThreads: async (persona: AuthenticatedContext) => {
    await refresh.request(persona);
    await own.present(persona).catch(error => ownFailed('assistant: standing tasks not looked at', error));
  },
  attentionFor: async (p: Parameters<typeof threadCore.attentionFor>[0]) => ({
    ...(await threadCore.attentionFor(p)),
    ...(await attentionStore.day(p.id, clock().toISOString())),
  }),
  ...cardDecisions({
    read: threadCore.threadFor,
    registry,
    run: runCapability,
    approve: executions.approve,
    clock,
    documentPreview: reviewDocuments.preview,
    people: personKeys,
    done: executions.doneOn,
  }),
  // A card the person starts without the model (D8, D97): a propose's draft, or an execute behind its decision.
  ...startedCards({
    store,
    registry,
    run: runCapability,
    digest: value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32),
    clock,
    ids,
    people: personKeys,
  }),
};
const meetingFailed = logPort('asks', 'warn');
/**
 * What a write's dialog draws for a meeting ask (D112): the calendar module's reads of the person's own calendar, through
 * the registry as the person (D20), so its audience, switch and scope hold. A person without the calendar, or a calendar
 * that does not answer, gets no suggestions and no day; the dialog still offers "Annan tid".
 */
export const asks = askUsecases({
  registry,
  run: runCapability,
  calendar: {
    free: async (persona, input) => {
      if (!registry.allowed(audiencedActorOf(persona), 'calendar.freeTimes')) return [];
      try {
        return (
          await runCapability<{ gaps: Array<{ start: string; end: string }> }>(persona, 'calendar.freeTimes', input)
        ).gaps;
      } catch (error) {
        meetingFailed('asks: free times could not be read', error);
        return [];
      }
    },
    day: async (persona, date) => {
      if (!registry.allowed(audiencedActorOf(persona), 'calendar.day')) return undefined;
      try {
        return await runCapability<DayView>(persona, 'calendar.day', { date });
      } catch (error) {
        meetingFailed('asks: the day could not be read', error);
        return undefined;
      }
    },
  },
});
export const attention = {
  /** `read` is the person's list when the request has it already, so it is read once (D150: a read asks the directory). */
  pending: async (
    p: Parameters<typeof threadCore.threadFor>[0],
    read?: Awaited<ReturnType<typeof threadCore.listThreadsFor>>,
  ) => {
    const visible = (read ?? (await threads.listThreadsFor(p)))
      .filter(t => t.state === 'open' && !t.waitingOn && !t.snoozedUntil)
      .map(t => t.id);
    return (await attentionStore.pending(p.id, clock().toISOString())).filter(d => visible.includes(d.threadId));
  },
  claim: async (p: Parameters<typeof threadCore.threadFor>[0], id: string) => {
    await p.authorize();
    const visible = (await threads.listThreadsFor(p))
      .filter(t => t.state === 'open' && !t.waitingOn && !t.snoozedUntil)
      .map(t => t.id);
    return attentionStore.claim(p.id, id, visible, clock().toISOString());
  },
  release: (batch: string) => attentionStore.release(batch, clock().toISOString()),
};
export const reminders = reminderUsecases({
  store,
  clock,
  // D150: the thread a reminder's request answers with, as the person may read it now.
  shown: (persona, thread) => sentAsRead(registry, persona, thread),
  authorized: async timer => {
    const persona = await systemContext(timer.personId, 'system:reminder');
    if (!persona || persona.unitId !== timer.unitId || persona.authorizationVersion !== timer.authorizationVersion)
      return false;
    await refreshConnectors();
    const thread = await store.readThread(persona.id, timer.threadId);
    return !!thread && visibleThread(registry, persona, thread);
  },
});
calendarAuthority.current = async id => {
  await refreshConnectors();
  const p = await systemContext(id, 'system:obligation');
  return p && registry.visible(p, 'calendar') ? p : undefined;
};
/**
 * A fired timer goes to the module that owns its kind (D47, D85): the obligation to the calendar's follow-ups (D30), an
 * action point's `due` to the talks module, which brings the card back while the action point is open and checks no
 * authority on the owner's version (D96: the card stays with its owner), a dated activity's `dialogue-due` to the
 * follow-up dialogue on the same terms (D118), a plan's item's `boarding` to the boarding module, which does the same
 * while the item and its plan are open (D124), and the person's own reminder and snooze to the reminders, which do.
 */
export async function fireTimer(id: string, generation: number) {
  const timer = await store.readTimer(id);
  if (timer?.kind === 'obligation') return followups.fire(timer.threadId, generation);
  if (timer?.kind === 'due') return talks.commitmentDue(timer.threadId, generation);
  if (timer?.kind === 'dialogue-due') return dialogue.activityDue(timer.threadId, generation);
  // While the module is switched off the use case drops it: no card back, no delivery, no audit row (D124 item 5).
  if (timer?.kind === 'boarding') return boarding.itemDue(timer.threadId, generation);
  return reminders.fire(id, generation);
}
/**
 * The round (`talksRound`, D96 items 1-3), read as the person through the registry. The built-in round answers from its
 * own record, the booking included (D132), and never asks the calendar, so the two do not call each other.
 */
planningRound.read = talksRound({
  answers: persona => !!registry.allowed(audiencedActorOf(persona), TALKS_CAPABILITY),
  read: persona => runCapability<TalksResult>(persona, TALKS_CAPABILITY, {}),
  failed: logPort('talks', 'error'),
});
/**
 * Clew writes its own talk records only while the built-in module answers the talks profile for this person (D96 item
 * 9): not when an administrator has switched it off, nor for someone outside its audience. The rows are read first, as
 * every API request does, so a change made on another instance counts at once.
 */
export async function talksWritable(persona: AuthenticatedContext) {
  await refreshConnectors();
  return registry.talkSource(audiencedActorOf(persona))?.builtIn === true;
}
/**
 * Clew writes competence records only while the built-in module is switched on and visible to this person (D108 item
 * 13). The rows are read first, as every API request does, so a change made on another instance counts at once.
 */
export async function competenceWritable(persona: AuthenticatedContext) {
  await refreshConnectors();
  return registry.visible(audiencedActorOf(persona), COMPETENCE_CONNECTOR);
}
/**
 * Clew writes the follow-up dialogue only while its built-in module is switched on and visible to this person (D118).
 * The rows are read first, as every API request does, so a change made on another instance counts at once.
 */
export async function dialogueWritable(persona: AuthenticatedContext) {
  await refreshConnectors();
  return registry.visible(audiencedActorOf(persona), DIALOGUE_CONNECTOR);
}
/**
 * Clew reads and writes introduction and leaving plans only while the built-in module is switched on and visible to
 * this person (D124), read fresh as above.
 */
export async function boardingWritable(persona: AuthenticatedContext) {
  await refreshConnectors();
  return registry.visible(audiencedActorOf(persona), BOARDING_CONNECTOR);
}
/**
 * A boarding timer fires only while the module is switched on for the installation (D124 item 5), the administrator's
 * choice on Anslutna system, read fresh as above. While it is off the timer is dropped by the use case: no card comes
 * back, no delivery and no audit row are written, and the card stays open and overdue for when the module returns.
 */
boardingSwitch.on = async () => {
  await refreshConnectors();
  return registry.governance(BOARDING_CONNECTOR).state === 'enabled';
};
/**
 * The copy of what sources hold (D108 item 9) reads only while the module is switched on for the installation, the
 * administrator's choice on Anslutna system, read fresh as above. Filled here because the registry is built over the
 * competence module (`composition/competence.ts`).
 */
holdingsPort.switchedOn = async () => {
  await refreshConnectors();
  return registry.governance(COMPETENCE_CONNECTOR).state === 'enabled';
};
// The installation's own read of the holdings profile (D119): the enabled connectors that answer `<id>.holdings`, and
// one page of one of them, read with no person behind the call.
holdingsPort.holdingsSources = () => holdingsReader.holdingsSources();
holdingsPort.readHoldings = (connectorId, cursor, options) => holdingsReader.readHoldings(connectorId, cursor, options);
/**
 * Who a source's rows may be kept for (D23): the installation's read has no person behind it, so the audiences are
 * applied to the people its rows are about. A row is kept only for an active person with access who is inside both the
 * source connector's audience and the competence module's own, by the registry's own rule (`inAudience`) over what the
 * audience is decided on; and the sources page shows a source only to an organisation that has such a person.
 */
const copyAudiences = (connectorId: string) => [
  registry.governance(connectorId).audience,
  registry.governance(COMPETENCE_CONNECTOR).audience,
];
holdingsPort.admitted = async (connectorId, personIds) => {
  const audiences = copyAudiences(connectorId);
  const facts = await readAudienceFacts(personIds);
  return new Set(
    facts
      .filter(f => {
        // With every unit the person belongs to or leads: an audience by unit is decided on all of them (D160).
        const actor = {
          id: f.personId,
          name: '',
          unitId: f.unitId,
          unitLabel: '',
          role: f.role,
          groups: f.groups,
          assignments: f.assignments,
        };
        return audiences.every(audience => inAudience(audience, actor));
      })
      .map(f => f.personId),
  );
};
holdingsPort.reaches = (connectorId, organisationId) =>
  organisationInAudiences(organisationId, copyAudiences(connectorId));
// A person's own threads for the reads over them (`clew.work`, `clew.conversations`): what the stream's read boundary
// lets them see today, their own and nobody else's. A capability's actor does not carry the version of the person's
// authority, which an item from a source is checked against, so the person is read again with their current grant, as
// for an answer's card below.
personThreads.list = async (actor, now) => {
  const persona = await systemContext(actor.id, 'system:work-list');
  return persona ? threadAccess(store, registry).list(persona, now) : [];
};
// A cited answer becomes a card (D26) through the search connector's propose; the stream owns the card, so the slot is filled here.
answerCards.create = async (actorId, input) => {
  const persona = await systemContext(actorId, 'system:answer-card');
  if (!persona) throw new Error('Person no longer authorized.');
  return threads.cardFromAnswer(persona, input);
};
// The obligation's follow-up cards (D30) land in the invitee's stream like any pushed card.
notifier.push = (personId, draft) =>
  threads.pushDraft({ id: personId }, { ...draft, connector: 'calendar' }, 'assistant:obligation');
/**
 * The models behind the box (D24): providers and models in Postgres, keys sealed with the master key under
 * `provider:key:<id>`, the OpenAI-compatible wire, and which endpoints answer kept in this process (it is in-process by
 * nature, so the memory adapter is the live one). No environment variable names a model.
 */
const modelSealer: KeySealer = {
  seal: (value, id) => sealSecret(value, 'provider:key:' + id),
  open: (sealed, id) => openSecret(sealed, 'provider:key:' + id),
};
const modelHealth = memoryModelHealth();
export const models = modelUsecases({
  store: postgresModelStore(),
  sealer: modelSealer,
  wire: openAICompatibleWire(fetch, { recordModelContent: telemetry.recordModelContent }),
  health: modelHealth,
  clock,
});
/**
 * The assistant's own data, which is the person's (D176 item 9): its reminders and notes, over the thread store, each
 * reminder's scheduled job committed with it. A reminder come due is brought to a person Clew still reaches: enabled,
 * with a grant, and able to see the assistant's own work items, read fresh as a timer's authority is. An operator's
 * erasure asks whether the person is held and still active.
 */
const ownFailed = logPort('assistant', 'warn');
export const own = ownUsecases({
  store,
  clock,
  ids,
  reaches: async personId => {
    const persona = await systemContext(personId, 'system:assistant-task');
    if (!persona) return false;
    await refreshConnectors();
    return registry.visible(audiencedActorOf(persona), OWN_CONNECTOR);
  },
  standing: personStanding,
  // What a standing task may be set off by (D176 item 9): the sources the person's refresh scans, by their names.
  sources: persona => scanning.sources(persona),
  system: connector => scanning.system(connector),
  // Whether the person is here (D103 item 4): their most recently active session, and the person as Clew acts for them
  // behind it, their current grant with that session's delegate, so a delegated connector is read as them. Nothing of
  // the session is kept with the task.
  presence: async personId => {
    const digest = await latestSession(personId, clock());
    const session = digest ? await standingSession(digest) : undefined;
    if (!session || session.personId !== personId) return undefined;
    const persona = await systemContext(personId, 'system:assistant-task');
    if (!persona) return undefined;
    return { lastActiveAt: session.lastActiveAt, persona: { ...persona, delegate: session.delegate } };
  },
  // The assistant's answer, asked as the person in a conversation of theirs under the run's own key, so a run asked
  // twice asks once (WD-L3). The answer's record of whom it is about is the stored answer's, found by when it was saved
  // and what it said, as a reply's copy is; where it cannot be found, it is about more than Clew can tell (D150).
  answer: async (persona, { task, text, key }) => {
    const answered = await assistant.converse(persona, { text, turn: key }, {}, { standing: { task } });
    const saved = ((await store.readThread(persona.id, answered.conversationId))?.messages ?? []).find(
      m => m.role === 'assistant' && m.createdAt === answered.answer.at && m.body === answered.answer.body,
    );
    return {
      conversation: answered.conversationId,
      body: answered.answer.body,
      meta: saved
        ? saved.meta
        : {
            access: {
              connectors: [],
              capabilities: [],
              authorizationVersion: persona.authorizationVersion,
              aboutMore: true,
            },
          },
    };
  },
  wait: ms =>
    new Promise<void>(resolve => {
      setTimeout(resolve, ms).unref();
    }),
  // The activity's joins (D176 items 8 and 9): a work item as the person may read it now, the item an action was
  // decided on (the execution's own record, which its approval row names), and the rule's names as they stand.
  item: async (persona, id) => {
    const thread = await threads.threadFor(persona, id);
    return thread ? { id: thread.id, title: thread.title } : undefined;
  },
  actionItem: async (personId, executionId) => {
    const execution = await executionStore.read(executionId);
    return execution?.personId === personId ? execution.presentation?.threadId : undefined;
  },
  rule: (connector, capability) => {
    const found = registry.find(capability);
    const source = registry.connector(connector);
    return found && source && found.connector === source
      ? { system: source.source || connector, action: found.capability.title || capability }
      : undefined;
  },
  log: ownFailed,
});
/**
 * The actions that stand by themselves as Clew's assistant starts them for the person (D176 item 3): the same use case
 * and bindings as an entrance's card and the actions dialog (`entities.ts`), built here because that file reads
 * `threads` from this one. Only the actions about nobody are used: no entity is opened from here.
 */
const standaloneActions = entityActionUsecases({
  open: async () => undefined,
  standalone: async persona => {
    await registry.refreshGovernance();
    return registry.standaloneActions(audiencedActorOf(persona));
  },
  start: (persona, capability, input, context) => threads.startCard(persona, capability, input, context),
  effect: (persona, capability, input, connector) => threads.effectFor(persona, capability, input, connector),
  clock,
});
export const assistant = assistantUsecases({
  store,
  registry,
  calendar,
  models: { resolve: models.resolve, health: modelHealth },
  // Its reminders and notes for the person (D176 item 9), what its own tools write.
  own,
  // An action carried out for the person under an administrator's rule (D176 item 8): decided by the server as the
  // person, through the human decision path and the execution ledger, never by the model.
  alone: aloneUsecase({
    read: threadCore.threadFor,
    registry,
    rule: (connector, capability) => registry.aloneRule(connector, capability),
    act: threads.act,
    clock,
    pause: ms => new Promise(resolve => setTimeout(resolve, ms)),
  }),
  // The actions that stand by themselves the person may start (D176 item 3): found and prepared by the assistant as
  // data, started through the person's own start with the assistant named, and nothing sent.
  actions: {
    list: async persona => (await standaloneActions.standalone(persona)).actions,
    start: (persona, capability, values, by) => standaloneActions.startAlone(persona, capability, values, { by }),
  },
  clock,
  ids,
  log: logPort('assistant', 'error'),
  trace: currentTraceId,
  // The model writes the title of a conversation a question starts, beside the turn's own call.
  titles: true,
  // `run`, `handover`, `people` and `start` as the unit suite binds them too (`assistantFunctions`, AM-13).
  units: async persona => assistantUnits(await staff.reach(persona)),
  // What a page that holds several things shows the asker, by its kind (D136 item 1): an entrance at its view and a
  // guidance page (`entrance-page:<entrance>/<page>`), read by the entrances module as the asker, by name only.
  pages: {
    entrance: (persona, key, part) => entrances.shown(persona, key, part),
    'entrance-page': async (persona, key) => {
      const [slug, page, ...rest] = key.split('/');
      return slug && page && !rest.length ? entrances.shownPage(persona, slug, page) : undefined;
    },
  },
  ...assistantFunctions({
    registry,
    people: { reach: staff.reach, userNameOf: personKey },
    start: (persona, capability, input, context) => threads.startCard(persona, capability, input, context),
  }),
});
/**
 * A conversation's working material outside a turn (D176 item 5): a file handed in, what a space or a conversation
 * holds, an item removed, through the person's workbench as the assistant reaches it.
 */
export const conversationMaterial = workingSet({ store, registry, workbench: workbenchPort(registry), clock, ids });
/** The models' health probe (D8), started by main.ts beside the server: once at boot, then every minute. */
export const startAssistantProbe = (intervalMs = 60_000) => {
  const probeFailed = logPort('models', 'error');
  const tick = () => void models.probe().catch(error => probeFailed('models: probe failed', error));
  tick();
  setInterval(tick, intervalMs).unref?.();
};
/** Connector administration (D23): sealing with the master key, the live registry's remote side, and the conformance check with a real signer. */
const connectorSecrets: Secrets = {
  seal: (value, id) => sealSecret(value, secretPurpose(id)),
  open: (sealed, id) => openSecret(sealed, secretPurpose(id)),
  sealSetting: (value, id, key) => sealSecret(value, settingPurpose(id, key)),
  openSetting: (sealed, id, key) => openSecret(sealed, settingPurpose(id, key)),
};
const connectorLive: LiveRegistration = {
  register: (source, manifest) =>
    registerConnector(registry, source, manifest, undefined, undefined, CONNECTOR_CALL_MS),
  unregister: id => unregisterConnector(registry, id),
};
const sign = (secret: string, audience: string) => (actor: { id: string }) =>
  new SignJWT({ actor })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer('clew')
    .setAudience(audience)
    .setSubject(actor.id)
    .setIssuedAt()
    .setExpirationTime('2m')
    .sign(new TextEncoder().encode(secret));
const connectorStore = postgresConnectorStore();
export const connectorAdmin = connectorUsecases({
  internal: internalIds,
  store: connectorStore,
  registry,
  secrets: connectorSecrets,
  live: connectorLive,
  units: postgresUnits(),
  groups: postgresGroups(),
  clock,
  // Audience entrances (D178): what an offered manifest would break of their items, and who keeps one, who may read the
  // units and groups to choose an audience and editors. The connectors' administration imports no module.
  placements: entrancePlacements,
  readsAudiences: persona => entrances.keeps(persona),
  transport: serviceTransport({
    assert: (id, uses) => assertionFor(id, uses),
    assertForeign: id => sign('wrong-secret-wrong-secret-' + id, id),
    // The reads the manifest declares for the installation (D119) are read as Clew reads them; the administrator's
    // report counts what came back and shows none of it (D23).
    assertInstallation: id => installationAssertionFor(id),
    acceptsEmptyInput,
    log: logPort('connectors', 'warn'),
  }),
});
export const connectorReconcile: ConnectorReconcileDeps = {
  registry,
  store: connectorStore,
  secrets: connectorSecrets,
  live: connectorLive,
  bundled: bundledIds,
  internal: internalIds,
  offAtFirstBoot,
  clock,
  log: logPort('connectors'),
};
// Refresh from the authoritative rows, including across server instances, before releasing protected data.
export const refreshConnectors = () => applyAllRows(connectorReconcile);
registry.setRefresh(refreshConnectors);
export const scheduler = createScheduler({
  jobs: postgresJobQueue({ durable: ledger, move: moveToRunningVersion }),
  people: postgresPeople(),
  // The nightly scan is no sign that the person is here: it asks for the refresh alone, never a standing task's run.
  threads: { ...threads, ensureThreads: refresh.request },
  calendar,
  // The nightly clean-up of sign-in machinery (D123).
  signIns: signInData,
  // A reminder or a standing task of the assistant's come due, and a standing task's run (D176 item 9).
  own,
  clock,
  log: logPort('scheduler', 'error'),
});
