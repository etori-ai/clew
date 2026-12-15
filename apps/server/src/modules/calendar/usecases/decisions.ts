import type {
  AuthenticatedContext,
  CancelEventInput,
  CreateEventInput,
  RescheduleEventInput,
  Thread,
} from '@clew/contracts';
import type { ExecuteResult } from '@clew/connectors';
import { instantBefore, sameInstant } from '@clew/calendar/dates';
import { CalendarError, type EventOccurrence, type MeetingInput } from '@clew/calendar/model';
import { InputError } from '../../../context';
import type { CalendarBinder, People, ProposalStore, RoundReader, Team, UnitMember } from '../model';
import { currentPlan } from '../domain';
import { SAMTAL_TITLE } from './reads';
import {
  alreadyBookedSentence,
  bookedElsewhere,
  bookedSentence,
  heldSentence,
  uncertainSentence,
  type BookedElsewhere,
  type Period,
} from './booked';

/**
 * One change of an approved calendar command. A proposal's items name the invitee by Clew's key, `personId` (N3): the
 * proposal's address in `input.participants` may receive the invitation only while it belongs to that person.
 */
export type CalendarItem = { id: string; proposalId?: string; personId?: string; label: string } & (
  | { action: 'create'; input: MeetingInput }
  | {
      action: 'move';
      ref: string;
      revision: string;
      start: string;
      end: string;
      before: { start: string; end: string };
    }
  | { action: 'cancel'; ref: string; revision: string }
);
export interface CalendarCommand {
  items: CalendarItem[];
  request?: CreateEventInput | RescheduleEventInput | CancelEventInput;
  threadId?: string;
  followup?: { afterWorkdays: number; maxReminders: number; expiresAt: string };
  /**
   * The period of the round a confirmation of drawn times was approved in (M1): another manager's invitation on its way
   * holds the person against this one only when it falls inside it, and right before the invitation is sent the person's
   * other managers' bookings are asked about inside it, without reading the round again. Absent without an open round.
   */
  round?: Period;
}
export interface CalendarApproval {
  decisionId: string;
  operation: string;
  payload: CalendarCommand;
  compensates?: string;
  presentation: { threadId: string; version: string; actionId: string; newTitle?: string };
}
export interface CalendarDecisionDeps {
  store: ProposalStore;
  bind: CalendarBinder;
  /** Whom a booking may invite: the manager's team (D96 item 3). */
  team: Team;
  /** The open round: one talk a person in it (M1, Q12), so a confirmation never sends a second one. */
  round: RoundReader;
  /** The owners of other managers' bookings, to ask whether they still manage the person (M1). */
  people: People;
  clock: () => Date;
  ids: () => string;
  approve(persona: AuthenticatedContext, input: CalendarApproval): Promise<unknown>;
  previous(
    persona: AuthenticatedContext,
    decisionId: string,
  ): Promise<{ operation: string; payload: CalendarCommand } | undefined>;
}
export const calendarOperations = [
  'calendar.createEvent',
  'calendar.rescheduleEvent',
  'calendar.cancelEvent',
  'calendar.confirmProposals',
  'calendar.undoProposals',
] as const;
const window = (start: string, end: string) => {
  const a = Date.parse(start),
    b = Date.parse(end);
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw new InputError('Ogiltig tid.');
  if (b <= a) throw new InputError('Sluttiden måste vara efter starttiden.');
  if (b - a > 86_400_000) throw new InputError('Ett möte kan vara högst ett dygn.');
};
const active = (t: Thread) => t.execution && ['pending', 'running', 'unknown'].includes(t.execution.state);
const recipientIsCurrent = (members: readonly UnitMember[], personId: string, address: string | undefined) => {
  const email = address?.toLowerCase();
  const holders = members.filter(m => m.email.toLowerCase() === email);
  return holders.length === 1 && holders[0]?.personId === personId;
};
/** An invitee whose name an erasure cleared (D123) is named by nobody: the sentence says one of the unit's people. */
const recipientChanged = (name: string) =>
  `Det går inte att bekräfta adressen för ${name || 'en av medarbetarna'} i din enhet. Ta fram nya tider.`;

/** Human routes prepare immutable commands. No calendar write is reachable through a model tool. */
export function calendarDecisions({
  store,
  bind,
  team,
  round,
  people,
  clock,
  approve,
  previous,
}: CalendarDecisionDeps) {
  const elsewhereOf = bookedElsewhere({ store, team, people });
  const required = async (p: AuthenticatedContext, id: string) => {
    const t = await store.readThread(p.id, id);
    // Planning cards are snapshots of a team. Standalone calendar events have no planning proposals.
    if (!t || (t.proposals.length > 0 && !currentPlan(p, t.thread))) throw new InputError('Ärendet finns inte.');
    return t;
  };
  async function existing(
    p: AuthenticatedContext,
    operation: string,
    input: CreateEventInput | RescheduleEventInput | CancelEventInput,
  ) {
    const old = await previous(p, input.decisionId!);
    if (!old) return;
    const canonical = (v: object) => JSON.stringify(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)));
    if (old.operation !== operation || !old.payload.request || canonical(old.payload.request) !== canonical(input))
      throw new InputError('Beslutet gäller redan ett annat innehåll.');
    return (await required(p, `calendar:${p.id}:${input.decisionId}`)).thread;
  }
  async function ownEvent(p: AuthenticatedContext, input: { ref: string; revision: string }) {
    const e = await (await bind(p)).provider.lookup(input.ref);
    if (!e) throw new InputError('Mötet finns inte längre.');
    if (!e.canCancel || e.recurring || e.allDay)
      throw new CalendarError('Du kan bara ändra egna enstaka möten med klockslag.');
    if (e.revision !== input.revision)
      throw new CalendarError('Mötet har ändrats sedan sidan lästes. Läs om och försök igen.');
    return e;
  }
  async function queue(
    p: AuthenticatedContext,
    operation: string,
    request: CreateEventInput | RescheduleEventInput | CancelEventInput,
    title: string,
    items: CalendarItem[],
  ) {
    const decisionId = request.decisionId!;
    const threadId = `calendar:${p.id}:${decisionId}`;
    await approve(p, {
      decisionId,
      operation,
      payload: { items, request },
      presentation: { threadId, version: '', actionId: operation, newTitle: title },
    });
    return (await required(p, threadId)).thread;
  }
  async function createEvent(p: AuthenticatedContext, input: CreateEventInput) {
    await p.authorize();
    const prior = await existing(p, 'calendar.createEvent', input);
    if (prior) return prior;
    window(input.start, input.end);
    const title = input.title.trim();
    if (!title) throw new InputError('Ge mötet en rubrik.');
    const b = await bind(p);
    if (!b.provider.capabilities.create) throw new CalendarError('Din kalender tar inte emot bokningar härifrån.');
    const participants = [...new Set(input.participants.map(e => e.toLowerCase()))];
    const members = await team(p);
    if (participants.some(e => !members.some(m => m.email.toLowerCase() === e)))
      throw new InputError('Deltagarna måste tillhöra din enhet.');
    if (input.room && !(await b.provider.resources()).some(r => r.ref === input.room))
      throw new CalendarError('Du får inte boka det valda rummet.');
    return queue(p, 'calendar.createEvent', input, `Boka: ${title}`, [
      {
        id: 'event',
        label: title,
        action: 'create',
        input: { title, start: input.start, end: input.end, participants, ...(input.room ? { room: input.room } : {}) },
      },
    ]);
  }
  async function rescheduleEvent(p: AuthenticatedContext, input: RescheduleEventInput) {
    await p.authorize();
    window(input.start, input.end);
    const prior = await existing(p, 'calendar.rescheduleEvent', input);
    if (prior) return prior;
    const e = await ownEvent(p, input);
    return queue(p, 'calendar.rescheduleEvent', input, `Flytta: ${e.title}`, [
      {
        id: 'event',
        label: e.title,
        action: 'move',
        ref: e.ref,
        revision: input.revision,
        start: input.start,
        end: input.end,
        before: { start: e.start, end: e.end },
      },
    ]);
  }
  async function cancelEvent(p: AuthenticatedContext, input: CancelEventInput) {
    await p.authorize();
    const prior = await existing(p, 'calendar.cancelEvent', input);
    if (prior) return prior;
    const e = await ownEvent(p, input);
    return queue(p, 'calendar.cancelEvent', input, `Ställ in: ${e.title}`, [
      { id: 'event', label: e.title, action: 'cancel', ref: e.ref, revision: input.revision },
    ]);
  }
  /**
   * Send the chosen times (D45, D47). `version` is the planning card's `updatedAt` as the person was shown it (AM-4), as
   * on a work item's action: a card redrawn since is refused, so the times sent are the ones the person saw. A decision
   * already on its way is replayed whatever the version. Optional only for the use case's own tests; the route requires it.
   */
  async function confirm(p: AuthenticatedContext, threadId: string, proposalIds: string[], version?: string) {
    await p.authorize();
    const current = await required(p, threadId),
      t = current.thread;
    if (active(t)) return t;
    if (t.state !== 'open') throw new InputError('Ärendet är redan hanterat.');
    if (version !== undefined && version !== t.updatedAt)
      throw new InputError('Ärendet har ändrats sedan du öppnade det. Se över det och besluta igen.');
    if (!proposalIds.length) throw new InputError('Välj minst en tid.');
    const selected = current.proposals.filter(x => proposalIds.includes(x.id) && x.status === 'proposed');
    if (selected.length !== new Set(proposalIds).size)
      throw new InputError('Något förslag är inte längre aktuellt. Läs om sidan.');
    if (new Set(selected.map(x => x.participant.personId)).size !== selected.length)
      throw new InputError('Välj bara en tid per medarbetare.');
    const members = await team(p);
    for (const { participant } of selected) {
      if (!recipientIsCurrent(members, participant.personId, participant.email))
        throw new InputError(recipientChanged(participant.name));
    }
    // One talk a round (M1, Q12): a card drawn before the person's talk was held, or booked by another of their current
    // managers, sends no second one. Named, never when or with whom; refused while the round cannot be read.
    let open: Awaited<ReturnType<typeof round>>;
    try {
      open = await round(p);
    } catch {
      throw new InputError(uncertainSentence(selected.map(x => x.participant.name)));
    }
    if (open) {
      const held = selected.filter(x => open.held.includes(x.participant.personId));
      if (held.length) throw new InputError(heldSentence(held.map(x => x.participant.name)));
      const elsewhere = await elsewhereOf(
        p.id,
        selected.map(x => x.participant.personId),
        open,
      );
      const taken = selected.filter(x => elsewhere.has(x.participant.personId));
      if (taken.length) throw new InputError(bookedSentence(taken.map(x => x.participant.name)));
      // The round's own record (D132): a time registered by hand, whoever of the person's managers registered it.
      const booked = selected.filter(x => open.booked.includes(x.participant.personId));
      if (booked.length) throw new InputError(alreadyBookedSentence(booked.map(x => x.participant.name)));
    }
    const items: CalendarItem[] = selected.map(x => ({
      id: x.id,
      proposalId: x.id,
      personId: x.participant.personId,
      label: x.participant.name,
      action: 'create',
      input: {
        title: `${SAMTAL_TITLE} · ${x.participant.name}`,
        start: x.start,
        end: x.end,
        participants: [x.participant.email],
      },
    }));
    // Replacing a declined invitation is part of this exact approval, with the revision last observed by Clew.
    for (const old of current.proposals.filter(
      x => x.status === 'declined-by-invitee' && selected.some(s => s.participant.personId === x.participant.personId),
    )) {
      if (!old.eventRef || !old.eventRevision)
        throw new InputError('Den tidigare inbjudan behöver kontrolleras först.');
      items.push({
        id: `replace:${old.id}`,
        proposalId: old.id,
        personId: old.participant.personId,
        label: old.participant.name,
        action: 'cancel',
        ref: old.eventRef,
        revision: old.eventRevision,
      });
    }
    await approve(p, {
      // A send after one that ended refused, in part or let go (DE-M1, DE-M2) names it, so it is a new decision whatever
      // the card's version.
      decisionId: `calendar:${threadId}:${t.updatedAt}${t.execution ? `:after:${t.execution.id}` : ''}`,
      operation: 'calendar.confirmProposals',
      payload: {
        items,
        threadId,
        followup: {
          afterWorkdays: 2,
          maxReminders: 2,
          expiresAt: new Date(Date.parse(t.updatedAt) + 30 * 86_400_000).toISOString(),
        },
        ...(open ? { round: { opensOn: open.opensOn, dueOn: open.dueOn } } : {}),
      },
      presentation: { threadId, version: t.updatedAt, actionId: 'confirm' },
    });
    return (await required(p, threadId)).thread;
  }
  async function undo(p: AuthenticatedContext, threadId: string) {
    await p.authorize();
    const { thread: t } = await required(p, threadId),
      r = t.receipt;
    if (!r?.undoInput || !r.undoCapability || !r.undoUntil || r.undoUntil < clock().toISOString() || !t.execution)
      throw new InputError('Ångerfönstret har gått ut.');
    const original = t.execution.compensates ?? t.execution.id;
    await approve(p, {
      decisionId: `undo:${original}`,
      operation: r.undoCapability,
      payload: r.undoInput as unknown as CalendarCommand,
      compensates: original,
      presentation: { threadId, version: t.updatedAt, actionId: 'undo' },
    });
    return (await required(p, threadId)).thread;
  }
  return { createEvent, rescheduleEvent, cancelEvent, confirm, undo };
}

/**
 * Conditional source boundary: stable UID per approved item, exact revisions, and readback before evidence. A proposal's
 * invitation is checked once more right before it is sent (M1, Q12): a person another of their current managers booked
 * inside the round the confirmation was approved in (`CalendarCommand.round`), after it was approved, is not invited a
 * second time, and the row says so. The round is not read again for it. With the approval of one manager's invitation
 * refused while another's to the same person may still be sent (`threads/usecases/projection.ts`), two managers
 * can never both send one.
 */
export function calendarExecutionSource(bind: CalendarBinder, team: Team, elsewhere: BookedElsewhere) {
  /**
   * Why Clew does not send this invitation, checked right before it would be: the manager has another meeting then, an
   * invitee is not known to be free, the room is not, or one of them cannot be read now. Undefined when it may be sent.
   * Nothing has been written when this answers, so the invitation is reported unsent, never left for a read-back.
   */
  async function unsendable(
    p: AuthenticatedContext,
    b: Awaited<ReturnType<CalendarBinder>>,
    item: Extract<CalendarItem, { action: 'create' }>,
    uid: string,
  ): Promise<string | undefined> {
    const { start, end, room: wanted } = item.input;
    try {
      const members = await team(p);
      if (
        item.personId !== undefined &&
        (item.input.participants.length !== 1 ||
          !recipientIsCurrent(members, item.personId, item.input.participants[0]))
      )
        return `Inget skickades. ${recipientChanged(item.label)}`;
      const targets = members
        .filter(m => item.input.participants.some(email => email.toLowerCase() === m.email.toLowerCase()))
        .map(m => ({ ref: m.ref, email: m.email }));
      const [own, busy] = await Promise.all([b.provider.list(start, end), b.provider.freeBusy(start, end, targets)]);
      if (
        own.some(x => x.uid !== uid && !x.allDay && instantBefore(x.start, end) && instantBefore(start, x.end)) ||
        targets.some(target => !busy.some(x => x.ref === target.ref && x.state === 'known' && !x.busy.length))
      )
        return 'Inget skickades: tiden kunde inte bekräftas som ledig.';
    } catch {
      return 'Inget skickades: det gick inte att kontrollera att tiden är ledig.';
    }
    if (!wanted) return undefined;
    try {
      const room = (await b.provider.resources()).find(r => r.ref === wanted);
      const free =
        !!room &&
        (await b.provider.availability(start, end, [room])).some(r => r.ref === room.ref && r.state === 'free');
      return free ? undefined : 'Inget skickades: rummet kunde inte bekräftas som ledigt.';
    } catch {
      return 'Inget skickades: det gick inte att kontrollera att rummet är ledigt.';
    }
  }
  async function authorize(p: AuthenticatedContext, operation: string, value: unknown) {
    if (!calendarOperations.includes(operation as (typeof calendarOperations)[number]))
      throw new InputError('Okänd kalenderåtgärd.');
    const command = value as CalendarCommand;
    if (!Array.isArray(command?.items) || !command.items.length || command.items.length > 32)
      throw new InputError('Ogiltigt kalenderbeslut.');
    const b = await bind(p),
      members = command.items.some(i => i.action === 'create') ? await team(p) : [];
    for (const item of command.items) {
      if (!item.id || !['create', 'move', 'cancel'].includes(item.action))
        throw new InputError('Ogiltigt kalenderbeslut.');
      if (item.action === 'create') {
        window(item.input.start, item.input.end);
        // This also gates access to past executions. The approved address is checked separately before a new invitation.
        const invited =
          item.personId !== undefined
            ? item.input.participants.length === 1 && members.some(m => m.personId === item.personId)
            : item.input.participants.every(e => members.some(m => m.email.toLowerCase() === e.toLowerCase()));
        if (!b.provider.capabilities.create || !invited) throw new InputError('Deltagarna måste tillhöra din enhet.');
      } else if (!item.ref || !item.revision) throw new InputError('Ogiltig kalenderrevision.');
    }
    return {
      connector: 'calendar',
      safety: { strategy: 'conditional' as const, lookup: 'calendar.internalReadback' },
      needsSession: false,
    };
  }
  async function perform(
    p: AuthenticatedContext,
    e: { id: string; operation: string; payload: unknown; result?: ExecuteResult | null },
    write: boolean,
  ): Promise<ExecuteResult> {
    const b = await bind(p),
      command = e.payload as CalendarCommand;
    const rows: ExecuteResult['rows'] = [],
      undo: CalendarItem[] = [];
    const established = new Set<string>();
    // Asked once, for every proposal this command invites, and only when something is about to be sent: inside the round
    // the confirmation was approved in, and nobody without one (no round was open then).
    let booked: Promise<ReadonlySet<string>> | undefined;
    const bookedNow = () =>
      (booked ??= command.round
        ? elsewhere(
            p.id,
            command.items.flatMap(i => (i.action === 'create' && i.personId !== undefined ? [i.personId] : [])),
            command.round,
          )
        : Promise.resolve(new Set<string>()));
    for (const item of command.items) {
      // A done row is the source's evidence; a skipped invitation was never sent, so a later check keeps it as it was.
      const prior = e.result?.rows.find(
        r => r.ref === item.id && (r.outcome === 'done' || (r.outcome === 'skipped' && item.action === 'create')),
      );
      if (prior) {
        rows.push(prior);
        const priorUndo = (e.result?.undoInput as unknown as CalendarCommand | undefined)?.items.find(
          i => i.id === item.id,
        );
        if (priorUndo) undo.push(priorUndo);
        if (item.action === 'create' && prior.outcome === 'done') established.add(item.personId ?? item.label);
        continue;
      }
      if (write && item.action === 'create' && item.personId !== undefined) {
        // Not sent when another manager booked the person meanwhile, nor when that cannot be told: the card stays open.
        const taken = await bookedNow().then(
          booked => booked.has(item.personId!),
          () => undefined,
        );
        if (taken !== false) {
          rows.push({
            ref: item.id,
            label: item.label,
            outcome: 'skipped',
            detail: taken
              ? bookedSentence([item.label])
              : `Inbjudan skickades inte: det gick inte att se om ${item.label} redan har ett utvecklingssamtal bokat.`,
          });
          continue;
        }
      }
      const uid = `clew-exec-${e.id}-${item.id}`;
      if (write && item.action === 'create') {
        // Clew's own check right before sending: when it refuses, nothing was written, so the row says so and the
        // execution settles without waiting on a read-back of an invitation that does not exist (M1).
        const refused = await unsendable(p, b, item, uid);
        if (refused) {
          rows.push({ ref: item.id, label: item.label, outcome: 'skipped', detail: refused });
          continue;
        }
      }
      let ref = item.action === 'create' ? await b.provider.eventRef(uid) : item.ref;
      let found: EventOccurrence | null | undefined,
        outcome: 'done' | 'unknown' | 'skipped' = 'unknown';
      // Never retire an old invitation until this attempt established its replacement.
      if (item.id.startsWith('replace:') && !established.has(item.personId ?? item.label)) {
        rows.push({
          ref: item.id,
          label: item.label,
          outcome: 'skipped',
          detail: 'Den nya inbjudan är ännu inte bekräftad.',
        });
        continue;
      }
      try {
        if (write) {
          if (item.action === 'create') await b.provider.create(uid, item.input);
          else if (item.action === 'move') await b.provider.reschedule(ref, item.revision, item.start, item.end);
          else await b.provider.cancel(ref, item.revision);
        }
      } catch {
        /* A refusal and a lost response both require readback; neither grants a replay. */
      }
      try {
        found = await b.provider.lookup(ref);
        const matches =
          item.action === 'cancel'
            ? found === null
            : !!found &&
              (item.action === 'create'
                ? found.uid === uid &&
                  found.title === item.input.title &&
                  sameInstant(found.start, item.input.start) &&
                  sameInstant(found.end, item.input.end) &&
                  item.input.participants.every(email =>
                    found!.participants.some(x => x.email.toLowerCase() === email.toLowerCase()),
                  )
                : sameInstant(found.start, item.start) &&
                  sameInstant(found.end, item.end) &&
                  found.revision !== item.revision);
        if (matches) outcome = 'done';
      } catch {
        /* Evidence stays unknown when the source cannot be read. */
      }
      rows.push({
        ref: item.id,
        label: item.label,
        outcome,
        ...(found && outcome === 'done'
          ? { source: { ref: found.ref, revision: found.revision, uid: found.uid, icalUid: found.icalUid } }
          : {}),
        // The receipt is the read-back (D45), so it says what the calendar holds about the room too: an answer that is
        // still to come leaves the booking without an undo (D69), and a no means the meeting has no room.
        detail:
          outcome !== 'done'
            ? 'Kalendern har inte bekräftat resultatet. Kontrollera status innan du försöker igen.'
            : found?.roomResponse === 'pending'
              ? 'Kontrollerat i kalendern. Rummet har inte svarat än, så bokningen kan inte ångras härifrån.'
              : found?.roomResponse === 'declined'
                ? 'Kontrollerat i kalendern. Rummet tackade nej, så mötet saknar rum.'
                : 'Kontrollerat i kalendern.',
      });
      // An undo carries this exact revision, and a room that has yet to answer will change it (D69).
      const undoable = found?.roomResponse !== 'pending';
      if (outcome === 'done' && item.action === 'create' && found) {
        established.add(item.personId ?? item.label);
        if (undoable)
          undo.push({
            id: item.id,
            ...(item.proposalId ? { proposalId: item.proposalId } : {}),
            ...(item.personId ? { personId: item.personId } : {}),
            label: item.label,
            action: 'cancel',
            ref: found.ref,
            revision: found.revision,
          });
      } else if (outcome === 'done' && item.action === 'move' && found && undoable)
        undo.push({
          ...item,
          revision: found.revision,
          start: item.before.start,
          end: item.before.end,
          before: { start: item.start, end: item.end },
        });
    }
    const done = rows.filter(r => r.outcome === 'done').length;
    return {
      headline: `${done} av ${rows.length} kalenderändringar är bekräftade.`,
      rows,
      ...(undo.length && !command.items.some(i => i.action === 'cancel')
        ? {
            undoCapability:
              e.operation === 'calendar.rescheduleEvent' ? 'calendar.rescheduleEvent' : 'calendar.undoProposals',
            undoMinutes: 10,
            undoInput: { items: undo, ...(command.threadId ? { threadId: command.threadId } : {}) },
          }
        : {}),
    };
  }
  return {
    authorize,
    execute: (
      p: AuthenticatedContext,
      e: { id: string; operation: string; payload: unknown; result?: ExecuteResult | null },
    ) => perform(p, e, true),
    lookup: (
      p: AuthenticatedContext,
      e: { id: string; operation: string; payload: unknown; result?: ExecuteResult | null },
    ) => perform(p, e, false),
  };
}
