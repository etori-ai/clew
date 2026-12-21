import {
  YEAR_PLAN_ENTRIES_MAX,
  YEAR_PLAN_EXPORT_FORMAT,
  isYearPlanDay,
  stockholmDate,
  yearPlanInputOf,
  yearPlanInputProblem,
  yearPlanUntil,
  type AuthenticatedContext,
  type Capability,
  type YearPlanAdminView,
  type YearPlanEntryInput,
  type YearPlanExport,
  type YearPlanItem,
  type YearPlanNow,
  type YearPlanPreviewInput,
  type YearPlanYear,
} from '@clew/contracts';
import { ForbiddenError, InputError } from '../../context';
import {
  adminEntries,
  itemsNow,
  itemsOfYear,
  readerOf,
  tasksNow,
  unitChoices,
  unitsUpward,
  type Reader,
} from './domain';
import type { EntryRecord, YearPlanDeps } from './model';

/**
 * The year plan (D168): what recurs over the organisation's year, written by an administrator and read by the
 * managers an entry is for.
 *
 * `now` and `year` are what a person reads: the entries that reach them, worked out on every read from their session
 * and the organisation's tree, with nothing stored about them. Someone whose role is not `manager` gets an empty answer,
 * never a refusal, so Hem asks the same of everyone. The administration (`adminRead`, `preview`, `create`, `change`,
 * `remove`) needs the grant capability `admin.yearplan`; a change also takes the step-up `authorize()` and writes its
 * audit row in the same transaction (`yearplan.entry.created`, `yearplan.entry.changed`, `yearplan.entry.removed`). An
 * audit row carries the entry's id, when it is on, the unit it is for and its revision, never its title or text.
 */
export const YEAR_PLAN_CAPABILITY: Capability = 'admin.yearplan';
export const yearPlanSubject = (entryId: string) => 'yearplan:entry:' + entryId;
const STALE = 'Posten har ändrats sedan sidan lästes. Läs in sidan igen och gör ändringen på nytt.';
const GONE = 'Posten finns inte längre.';
const UNKNOWN_UNIT = 'Enheten finns inte i organisationen.';

/** Who a change is recorded as, and the organisation it is in. */
interface Author {
  actor: string;
  organisationId: string;
}
const auditDetails = (entry: EntryRecord) => ({
  revision: entry.revision,
  time: { ...entry.time },
  showDaysBefore: entry.showDaysBefore,
  unitId: entry.unitId,
  focus: entry.focus,
  hasText: entry.text !== null,
  hasLink: entry.link !== null,
});

export function yearPlanUsecases(deps: YearPlanDeps) {
  /** The calendar day it is in Sweden. */
  const dayNow = () => stockholmDate(deps.clock().toISOString());
  const require = (persona: AuthenticatedContext) => {
    if (!persona.capabilities.includes(YEAR_PLAN_CAPABILITY)) throw new ForbiddenError();
  };
  /** The input as it is stored, or a refusal in Swedish: what the schema cannot say, and a unit the organisation lacks. */
  async function checked(organisationId: string, input: YearPlanEntryInput): Promise<YearPlanEntryInput> {
    const problem = yearPlanInputProblem(input);
    if (problem) throw new InputError(problem);
    const { unitId } = input.audience;
    if (unitId !== null && !(await deps.directory.units(organisationId)).some(u => u.id === unitId))
      throw new InputError(UNKNOWN_UNIT);
    return yearPlanInputOf(input);
  }
  const fields = (input: YearPlanEntryInput) => ({
    title: input.title,
    text: input.text ?? null,
    link: input.link ?? null,
    time: input.time,
    showDaysBefore: input.showDaysBefore,
    unitId: input.audience.unitId,
    focus: input.focus === true,
  });
  async function adminView(organisationId: string): Promise<YearPlanAdminView> {
    const [entries, tree] = await Promise.all([
      deps.store.entries(organisationId),
      deps.directory.units(organisationId),
    ]);
    const day = dayNow();
    return { today: day, entries: adminEntries(entries, tree, day), units: unitChoices(tree) };
  }
  /** The three changes for one author. `allowed` refuses before anything is read; `author` is asked once the input holds. */
  function changes(allowed: () => void, author: () => Promise<Author>, organisation: () => string) {
    return {
      async create(input: YearPlanEntryInput): Promise<YearPlanAdminView> {
        allowed();
        const entry = await checked(organisation(), input);
        const by = await author();
        await deps.store.transaction(async tx => {
          await tx.lock(by.organisationId);
          if ((await tx.entries(by.organisationId)).length >= YEAR_PLAN_ENTRIES_MAX)
            throw new InputError(`Årshjulet kan ha högst ${YEAR_PLAN_ENTRIES_MAX} poster.`);
          const at = deps.clock().toISOString();
          const record: EntryRecord = {
            id: deps.ids(),
            organisationId: by.organisationId,
            revision: 1,
            ...fields(entry),
            createdAt: at,
            updatedAt: at,
          };
          await tx.insert(record);
          await tx.audit({
            actor: by.actor,
            action: 'yearplan.entry.created',
            subject: yearPlanSubject(record.id),
            details: auditDetails(record),
          });
        });
        return adminView(by.organisationId);
      },
      /** Replaces what an entry says. One that says what it already said is no change and writes nothing. */
      async change(id: string, revision: number, input: YearPlanEntryInput): Promise<YearPlanAdminView> {
        allowed();
        const entry = await checked(organisation(), input);
        const by = await author();
        await deps.store.transaction(async tx => {
          await tx.lock(by.organisationId);
          const current = await tx.entry(by.organisationId, id);
          if (!current) throw new InputError(GONE);
          if (current.revision !== revision) throw new InputError(STALE);
          const next: EntryRecord = { ...current, ...fields(entry) };
          if (stable(fields(inputOf(current))) === stable(fields(entry))) return;
          next.revision = current.revision + 1;
          next.updatedAt = deps.clock().toISOString();
          await tx.update(next);
          await tx.audit({
            actor: by.actor,
            action: 'yearplan.entry.changed',
            subject: yearPlanSubject(id),
            details: { ...auditDetails(next), titleChanged: current.title !== next.title },
          });
        });
        return adminView(by.organisationId);
      },
      async remove(id: string, revision: number): Promise<YearPlanAdminView> {
        allowed();
        const by = await author();
        await deps.store.transaction(async tx => {
          await tx.lock(by.organisationId);
          const current = await tx.entry(by.organisationId, id);
          // Already gone is what was asked for.
          if (!current) return;
          if (current.revision !== revision) throw new InputError(STALE);
          await tx.remove(by.organisationId, id);
          await tx.audit({
            actor: by.actor,
            action: 'yearplan.entry.removed',
            subject: yearPlanSubject(id),
            details: auditDetails(current),
          });
        });
        return adminView(by.organisationId);
      },
    };
  }
  const by = (persona: AuthenticatedContext) =>
    changes(
      () => require(persona),
      async () => {
        await persona.authorize();
        return { actor: 'person:' + persona.id, organisationId: persona.organisationId };
      },
      () => persona.organisationId,
    );
  async function read(organisationId: string) {
    const [entries, tree] = await Promise.all([
      deps.store.entries(organisationId),
      deps.directory.units(organisationId),
    ]);
    return { entries, tree };
  }
  async function exportOrganisation(organisationId: string): Promise<YearPlanExport> {
    const entries = await deps.store.entries(organisationId);
    return {
      format: YEAR_PLAN_EXPORT_FORMAT,
      exportedAt: deps.clock().toISOString(),
      entries: entries.map(e => ({ id: e.id, revision: e.revision, updatedAt: e.updatedAt, ...inputOf(e) })),
    };
  }
  return {
    /** What Hem shows the person today: empty for someone the year plan is not for. */
    async now(persona: AuthenticatedContext): Promise<YearPlanNow> {
      const day = dayNow();
      if (persona.role !== 'manager') return { today: day, items: [] };
      const { entries, tree } = await read(persona.organisationId);
      return { today: day, items: itemsNow(entries, readerOf(persona, tree), tree, day) };
    },
    /** The person's year: every occurrence from today and twelve months on. */
    async year(persona: AuthenticatedContext): Promise<YearPlanYear> {
      const day = dayNow();
      const until = yearPlanUntil(day);
      if (persona.role !== 'manager') return { today: day, until, applies: false, items: [] };
      const { entries, tree } = await read(persona.organisationId);
      return {
        today: day,
        until,
        applies: true,
        items: itemsOfYear(entries, readerOf(persona, tree), tree, day, until),
      };
    },
    /**
     * What the year plan asks the person to do today (D168 item 14), for the scan that makes a work item of each: the
     * entries marked `focus` that are on. Read whole and now, so the scan's observation is complete, and a read that
     * fails throws, so it is never a complete observation of nothing. Empty for someone the year plan is not for.
     */
    async tasks(persona: AuthenticatedContext): Promise<{ observedAt: string; items: YearPlanItem[] }> {
      const observedAt = deps.clock().toISOString();
      if (persona.role !== 'manager') return { observedAt, items: [] };
      const { entries, tree } = await read(persona.organisationId);
      return { observedAt, items: tasksNow(entries, readerOf(persona, tree), tree, stockholmDate(observedAt)) };
    },
    async adminRead(persona: AuthenticatedContext): Promise<YearPlanAdminView> {
      require(persona);
      return adminView(persona.organisationId);
    },
    /**
     * The year as a manager of a unit reads it on a day the administrator names: what the entries give before anybody
     * is shown them. `unitId` null is a manager of no unit an entry names, who is reached by the entries for everyone.
     */
    async preview(
      persona: AuthenticatedContext,
      input: YearPlanPreviewInput,
    ): Promise<YearPlanYear & { now: YearPlanNow }> {
      require(persona);
      if (!isYearPlanDay(input.today)) throw new InputError('Datumet finns inte.');
      const { entries, tree } = await read(persona.organisationId);
      if (input.unitId !== null && !tree.some(u => u.id === input.unitId)) throw new InputError(UNKNOWN_UNIT);
      const reader: Reader = { applies: true, units: unitsUpward(tree, input.unitId === null ? [] : [input.unitId]) };
      const until = yearPlanUntil(input.today);
      return {
        today: input.today,
        until,
        applies: true,
        items: itemsOfYear(entries, reader, tree, input.today, until),
        now: { today: input.today, items: itemsNow(entries, reader, tree, input.today) },
      };
    },
    create: (persona: AuthenticatedContext, input: YearPlanEntryInput) => by(persona).create(input),
    change: (persona: AuthenticatedContext, id: string, revision: number, input: YearPlanEntryInput) =>
      by(persona).change(id, revision, input),
    remove: (persona: AuthenticatedContext, id: string, revision: number) => by(persona).remove(id, revision),
    /**
     * The whole year plan of an organisation as a file (`clew.yearplan/1`), for the operator at the command line
     * (`scripts/year-plan-export.ts`) and for an administrator on the page. Template text only: it names nobody.
     */
    exportOrganisation,
    async adminExport(persona: AuthenticatedContext): Promise<YearPlanExport> {
      require(persona);
      return exportOrganisation(persona.organisationId);
    },
    /**
     * The same three changes for the operator at the command line (`scripts/year-plan-seed.ts`), who has the database
     * and no session: the same checks and the same audit rows, with `bootstrap:yearplan` as the actor. No route reaches this.
     */
    operator: (organisationId: string) =>
      changes(
        () => undefined,
        async () => ({ actor: 'bootstrap:yearplan', organisationId }),
        () => organisationId,
      ),
  };
}
/** A value as text with every object's keys in order, so what a JSON column gives back compares equal to what was sent. */
const stable = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
/** A stored entry as the form and the export write one. */
function inputOf(entry: EntryRecord): YearPlanEntryInput {
  return {
    title: entry.title,
    ...(entry.text ? { text: entry.text } : {}),
    ...(entry.link ? { link: entry.link } : {}),
    time: entry.time,
    showDaysBefore: entry.showDaysBefore,
    audience: { unitId: entry.unitId },
    ...(entry.focus ? { focus: true } : {}),
  };
}
export type YearPlanUsecases = ReturnType<typeof yearPlanUsecases>;
