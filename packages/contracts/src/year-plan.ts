import { Type, type Static, type TLiteral, type TSchema, type TUnion } from 'typebox';

/**
 * The year plan (D168): what recurs over an organisation's year, such as the salary review, the development talks or
 * the quarterly follow-up, written by an administrator as entries and shown to the managers an entry is for while it
 * is on, and from a number of days before it starts.
 *
 * An entry says what (a title, a short text and at most one link), when (`YearPlanTime`), from how many days before
 * its first day it shows (`showDaysBefore`), for whom (`YearPlanAudience`) and whether it asks the manager to do
 * something (`focus`), which lifts it on Hem while it is on. Nothing is stored about a person: who an entry reaches
 * is worked out from the directory when a page is read.
 *
 * The schemas, and pure functions with no I/O and nothing of ours imported: the page draws an entry's next occurrence
 * and checks the form with them, and the server checks every entry it is sent again with `yearPlanInputProblem`, so
 * the two can never disagree. Nothing here reads the clock; the day it is comes in as `today`, a calendar day in
 * Swedish time. A day is `YYYY-MM-DD` and is counted in UTC without a time of day, so no daylight saving moves it.
 */
const object = <T extends Record<string, TSchema>>(properties: T, description?: string) =>
  Type.Object(properties, { additionalProperties: false, ...(description ? { description } : {}) });
const literals = <const V extends string>(values: readonly V[]) =>
  Type.Union(values.map(value => Type.Literal(value))) as unknown as TUnion<[TLiteral<V>]>;
const calendarDay = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$', maxLength: 10 });
const instant = Type.String({ format: 'date-time', maxLength: 40 });

export const YEAR_PLAN_TITLE_MAX = 80;
export const YEAR_PLAN_TEXT_MAX = 400;
export const YEAR_PLAN_LINK_LABEL_MAX = 40;
export const YEAR_PLAN_LINK_MAX = 500;
/** The most days before its first day an entry may begin to show. */
export const YEAR_PLAN_LEAD_DAYS_MAX = 90;
/** The longest an occurrence may last, by how often it recurs, so that two occurrences of one entry never overlap. */
export const YEAR_PLAN_DAYS_MAX = { monthly: 28, quarterly: 89, yearly: 365 } as const;
/** The longest a period written with two dates may be. */
export const YEAR_PLAN_PERIOD_DAYS_MAX = 366;
/** The most entries one organisation may hold. */
export const YEAR_PLAN_ENTRIES_MAX = 300;
/** The export's format name (`YearPlanExport.format`). */
export const YEAR_PLAN_EXPORT_FORMAT = 'clew.yearplan/1';

const dayOfMonth = Type.Integer({ minimum: 1, maximum: 31 });
/**
 * When an entry is on. `date` is one day and `period` a span, each once. The other three recur: `monthly` from `day`
 * of every month, `quarterly` from `day` of the first month of every quarter (January, April, July, October) and
 * `yearly` from `day` of `month`, each for `days` days with the first day counted. A `day` the month does not have is
 * the month's last day: the 31st is the 30th in April and the 28th or 29th in February.
 */
export const YearPlanTimeSchema = Type.Union([
  object({ kind: Type.Literal('date'), on: calendarDay }),
  object({ kind: Type.Literal('period'), from: calendarDay, to: calendarDay }),
  object({
    kind: Type.Literal('monthly'),
    day: dayOfMonth,
    days: Type.Integer({ minimum: 1, maximum: YEAR_PLAN_DAYS_MAX.monthly }),
  }),
  object({
    kind: Type.Literal('quarterly'),
    day: dayOfMonth,
    days: Type.Integer({ minimum: 1, maximum: YEAR_PLAN_DAYS_MAX.quarterly }),
  }),
  object({
    kind: Type.Literal('yearly'),
    month: Type.Integer({ minimum: 1, maximum: 12 }),
    day: dayOfMonth,
    days: Type.Integer({ minimum: 1, maximum: YEAR_PLAN_DAYS_MAX.yearly }),
  }),
]);
export type YearPlanTime = Static<typeof YearPlanTimeSchema>;
export const YEAR_PLAN_TIME_KINDS = ['date', 'period', 'monthly', 'quarterly', 'yearly'] as const;
export type YearPlanTimeKind = (typeof YEAR_PLAN_TIME_KINDS)[number];

/**
 * For whom an entry is (D168): every manager of the organisation when `unitId` is null, otherwise the managers of that
 * unit and of every unit below it in the organisation's tree. A manager is a person whose role is `manager` (D149); they
 * are of a unit through the units they lead and the unit they are employed on.
 */
export const YearPlanAudienceSchema = object({
  unitId: Type.Union([Type.String({ minLength: 1, maxLength: 200 }), Type.Null()]),
});
export type YearPlanAudience = Static<typeof YearPlanAudienceSchema>;

export const YearPlanLinkSchema = object({
  label: Type.String({ minLength: 1, maxLength: YEAR_PLAN_LINK_LABEL_MAX }),
  /** An absolute `https://` address, or a page of Clew's own as a path from `/` (`yearPlanLinkOf`). */
  href: Type.String({ minLength: 1, maxLength: YEAR_PLAN_LINK_MAX }),
});
export type YearPlanLink = Static<typeof YearPlanLinkSchema>;

/** What an administrator writes: an entry as the form sends it and as the export file holds it. */
export const YearPlanEntryInputSchema = object({
  title: Type.String({ minLength: 1, maxLength: YEAR_PLAN_TITLE_MAX }),
  text: Type.Optional(Type.String({ maxLength: YEAR_PLAN_TEXT_MAX })),
  link: Type.Optional(YearPlanLinkSchema),
  time: YearPlanTimeSchema,
  showDaysBefore: Type.Integer({ minimum: 0, maximum: YEAR_PLAN_LEAD_DAYS_MAX }),
  audience: YearPlanAudienceSchema,
  /**
   * The entry asks the manager to do something: while it is on, Hem lifts it to its focus surface instead of listing
   * it. Absent is false, so a file exported before the field was there reads as it did.
   */
  focus: Type.Optional(Type.Boolean()),
});
export type YearPlanEntryInput = Static<typeof YearPlanEntryInputSchema>;

/** A change of an entry names the revision the form was read at; one that has moved since is refused (409). */
export const YearPlanEntryChangeSchema = object({
  revision: Type.Integer({ minimum: 1 }),
  entry: YearPlanEntryInputSchema,
});
export type YearPlanEntryChange = Static<typeof YearPlanEntryChangeSchema>;

/** One occurrence of an entry: its first and last day. */
export const YearPlanSpanSchema = object({ from: calendarDay, to: calendarDay });
export type YearPlanSpan = Static<typeof YearPlanSpanSchema>;

/** An entry as Administration › Årshjul lists it. */
export const YearPlanAdminEntrySchema = object({
  id: Type.String(),
  revision: Type.Integer(),
  updatedAt: instant,
  ...YearPlanEntryInputSchema.properties,
  /** The audience's unit by name; null for every manager, and for a unit the directory no longer holds. */
  unitLabel: Type.Union([Type.String(), Type.Null()]),
  /** The entry names a unit the directory no longer holds, so it reaches nobody. */
  unitMissing: Type.Boolean(),
  /** The occurrence that is on, or else the next to start; null for a date or a period that has passed. */
  next: Type.Union([YearPlanSpanSchema, Type.Null()]),
});
export type YearPlanAdminEntry = Static<typeof YearPlanAdminEntrySchema>;

/** A unit an entry may be for, as the form's choice lists it: its name with the units above it, outermost first. */
export const YearPlanUnitSchema = object({ id: Type.String(), label: Type.String(), path: Type.Array(Type.String()) });
export type YearPlanUnit = Static<typeof YearPlanUnitSchema>;

export const YearPlanAdminViewSchema = object({
  today: calendarDay,
  entries: Type.Array(YearPlanAdminEntrySchema),
  units: Type.Array(YearPlanUnitSchema),
});
export type YearPlanAdminView = Static<typeof YearPlanAdminViewSchema>;

export const YEAR_PLAN_STATES = ['ongoing', 'upcoming'] as const;
export type YearPlanState = (typeof YEAR_PLAN_STATES)[number];
/**
 * An entry as the person it is for reads it on a day: the occurrence that is on (`ongoing`, with `days` the days left
 * after today, 0 on its last day) or the one that comes (`upcoming`, with `days` the days until its first day).
 */
export const YearPlanItemSchema = object({
  id: Type.String(),
  title: Type.String(),
  text: Type.Optional(Type.String()),
  link: Type.Optional(YearPlanLinkSchema),
  time: YearPlanTimeSchema,
  from: calendarDay,
  to: calendarDay,
  state: literals(YEAR_PLAN_STATES),
  days: Type.Integer(),
  /** The audience's unit by name, when the entry is for a unit's managers; absent for every manager. */
  unitLabel: Type.Optional(Type.String()),
  /** The entry asks the manager to do something (`YearPlanEntryInput.focus`); absent when it does not. */
  focus: Type.Optional(Type.Literal(true)),
});
export type YearPlanItem = Static<typeof YearPlanItemSchema>;

/**
 * What Hem draws (`GET /api/year-plan/now`): the entries that are on today or have begun to show, the ones that are on
 * first, then by first day. Empty for someone the year plan is not for.
 */
export const YearPlanNowSchema = object({ today: calendarDay, items: Type.Array(YearPlanItemSchema) });
export type YearPlanNow = Static<typeof YearPlanNowSchema>;

/**
 * The person's year (`GET /api/year-plan`): every occurrence from today and twelve months on, by first day, an entry
 * once for each of its occurrences in the span. `applies` is false for someone the year plan is not for.
 */
export const YearPlanYearSchema = object({
  today: calendarDay,
  until: calendarDay,
  applies: Type.Boolean(),
  items: Type.Array(YearPlanItemSchema),
});
export type YearPlanYear = Static<typeof YearPlanYearSchema>;

/** What the administration's preview asks: the year as a manager of `unitId` (or of no unit named) reads it on `today`. */
export const YearPlanPreviewInputSchema = object({
  today: calendarDay,
  unitId: Type.Union([Type.String({ minLength: 1, maxLength: 200 }), Type.Null()]),
});
export type YearPlanPreviewInput = Static<typeof YearPlanPreviewInputSchema>;

/** The whole year plan of an organisation as a file: what an operator exports and an administrator may read in again. */
export const YearPlanExportSchema = object({
  format: Type.Literal(YEAR_PLAN_EXPORT_FORMAT),
  exportedAt: instant,
  entries: Type.Array(
    object({ id: Type.String(), revision: Type.Integer(), updatedAt: instant, ...YearPlanEntryInputSchema.properties }),
    { maxItems: YEAR_PLAN_ENTRIES_MAX },
  ),
});
export type YearPlanExport = Static<typeof YearPlanExportSchema>;

const DAY = 86_400_000;
const time = (day: string) => Date.parse(day + 'T00:00:00Z');
const iso = (at: number) => new Date(at).toISOString().slice(0, 10);
/** Whether a text is a calendar day that exists: `2027-02-30` is not. */
export const isYearPlanDay = (day: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(time(day)) && iso(time(day)) === day;
/** The day `n` days after `day`. */
export const yearPlanAddDays = (day: string, n: number) => iso(time(day) + n * DAY);
/** Whole days from `a` to `b`; negative when `b` is before `a`. */
export const yearPlanDaysBetween = (a: string, b: string) => Math.round((time(b) - time(a)) / DAY);

const QUARTERS = [1, 4, 7, 10];
const EVERY_MONTH = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
/** The occurrences of a time that start in `year`. A date and a period have their one, whatever the year. */
export function yearPlanOccurrences(when: YearPlanTime, year: number): YearPlanSpan[] {
  if (when.kind === 'date') return [{ from: when.on, to: when.on }];
  if (when.kind === 'period') return [{ from: when.from, to: when.to }];
  const months = when.kind === 'monthly' ? EVERY_MONTH : when.kind === 'quarterly' ? QUARTERS : [when.month];
  return months.map(month => {
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const from = iso(Date.UTC(year, month - 1, Math.min(when.day, last)));
    return { from, to: yearPlanAddDays(from, when.days - 1) };
  });
}
const recurs = (when: YearPlanTime) => when.kind !== 'date' && when.kind !== 'period';
/** The occurrences around a day: the year before, the year and the year after, so the turn of the year loses nothing. */
function around(when: YearPlanTime, today: string): YearPlanSpan[] {
  if (!recurs(when)) return yearPlanOccurrences(when, 0);
  const year = Number(today.slice(0, 4));
  return [year - 1, year, year + 1].flatMap(y => yearPlanOccurrences(when, y));
}
const byFrom = (a: YearPlanSpan, b: YearPlanSpan) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0);

/** What a time shows on a day (`yearPlanShows`). */
export interface YearPlanShowing extends YearPlanSpan {
  state: YearPlanState;
  /** `ongoing`: the days left after today. `upcoming`: the days until the first day. */
  days: number;
}
/**
 * What a time shows on `today`: the occurrence that is on, or else the next one when it starts within
 * `showDaysBefore` days. Undefined on every other day.
 */
export function yearPlanShows(when: YearPlanTime, showDaysBefore: number, today: string): YearPlanShowing | undefined {
  const all = around(when, today).sort(byFrom);
  const on = all.find(s => s.from <= today && today <= s.to);
  if (on) return { ...on, state: 'ongoing', days: yearPlanDaysBetween(today, on.to) };
  const next = all.find(s => s.from > today);
  if (!next) return undefined;
  const days = yearPlanDaysBetween(today, next.from);
  return days <= showDaysBefore ? { ...next, state: 'upcoming', days } : undefined;
}
/** The occurrence that is on `today`, or else the next to start; undefined for a date or a period that has passed. */
export function yearPlanNext(when: YearPlanTime, today: string): YearPlanSpan | undefined {
  return around(when, today)
    .filter(s => s.to >= today)
    .sort(byFrom)[0];
}
/** The occurrences that lie wholly or partly from `from` to `to`, by first day. */
export function yearPlanBetween(when: YearPlanTime, from: string, to: string): YearPlanSpan[] {
  const years: number[] = [];
  if (recurs(when)) for (let y = Number(from.slice(0, 4)) - 1; y <= Number(to.slice(0, 4)); y++) years.push(y);
  else years.push(0);
  return years
    .flatMap(y => yearPlanOccurrences(when, y))
    .filter(s => s.to >= from && s.from <= to)
    .sort(byFrom);
}
/** The day twelve months after `today`, the last day of the year a person reads: the same date next year, less one day. */
export function yearPlanUntil(today: string): string {
  const year = Number(today.slice(0, 4)) + 1;
  const month = Number(today.slice(5, 7));
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return yearPlanAddDays(iso(Date.UTC(year, month - 1, Math.min(Number(today.slice(8, 10)), last))), -1);
}

/** A control character or half a surrogate pair: a column cannot hold one reliably, and no text needs one. */
const UNSAFE = /[\u0000-\u001f\u007f-\u009f]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
/**
 * What a link's address says, or null when it says nothing usable: an absolute `https://` address with no user name or
 * password, which opens in a new tab, or a page of Clew's own, a path from one `/`.
 */
export function yearPlanLinkOf(href: string): { kind: 'external' | 'page'; href: string } | null {
  if (!href || /[\s\\]/.test(href) || UNSAFE.test(href)) return null;
  if (/^\/(?!\/)/.test(href)) return { kind: 'page', href };
  if (!/^https:\/\//i.test(href)) return null;
  try {
    const url = new URL(href);
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password
      ? { kind: 'external', href }
      : null;
  } catch {
    return null;
  }
}

/**
 * What is wrong with an entry that fits the schema, in Swedish as the form shows it, or undefined when it holds: a
 * title of only spaces, a day that does not exist, a period that ends before it starts or is too long, and a link's
 * address that `yearPlanLinkOf` does not read.
 */
export function yearPlanInputProblem(input: YearPlanEntryInput): string | undefined {
  if (!input.title.trim()) return 'Skriv en rubrik.';
  // A line break is allowed in the text and nowhere else.
  if ([input.title, input.link?.label ?? '', (input.text ?? '').replace(/\r?\n/g, ' ')].some(t => UNSAFE.test(t)))
    return 'Texten innehåller tecken som inte kan sparas.';
  if (input.link) {
    if (!input.link.label.trim()) return 'Skriv länkens text.';
    if (!yearPlanLinkOf(input.link.href))
      return 'Länken ska vara en adress som börjar med https:// eller en sida i Clew som börjar med /.';
  }
  const when = input.time;
  if (when.kind === 'date' && !isYearPlanDay(when.on)) return 'Datumet finns inte.';
  if (when.kind === 'period') {
    if (!isYearPlanDay(when.from) || !isYearPlanDay(when.to)) return 'Datumet finns inte.';
    if (when.to < when.from) return 'Sista dagen kan inte vara före första dagen.';
    if (yearPlanDaysBetween(when.from, when.to) >= YEAR_PLAN_PERIOD_DAYS_MAX)
      return `En period kan vara högst ${YEAR_PLAN_PERIOD_DAYS_MAX} dagar.`;
  }
  return undefined;
}
/** An entry as it is stored: the title, the text and the link's label without surrounding spaces, an empty text left out. */
export function yearPlanInputOf(input: YearPlanEntryInput): YearPlanEntryInput {
  const text = input.text?.trim();
  return {
    title: input.title.trim(),
    ...(text ? { text } : {}),
    ...(input.link ? { link: { label: input.link.label.trim(), href: input.link.href } } : {}),
    time: input.time,
    showDaysBefore: input.showDaysBefore,
    audience: { unitId: input.audience.unitId },
    ...(input.focus ? { focus: true } : {}),
  };
}

const MONTHS = [
  'januari',
  'februari',
  'mars',
  'april',
  'maj',
  'juni',
  'juli',
  'augusti',
  'september',
  'oktober',
  'november',
  'december',
];
const dayText = (day: string) => `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
/** An occurrence as a person reads it: "1–28 februari 2027", "25 januari–19 mars 2027", "15 december 2026–15 januari 2027". */
export function yearPlanSpanText({ from, to }: YearPlanSpan): string {
  const year = to.slice(0, 4);
  if (from === to) return `${dayText(from)} ${year}`;
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))}–${dayText(to)} ${year}`;
  return `${dayText(from)}${from.slice(0, 4) === year ? '' : ` ${from.slice(0, 4)}`}–${dayText(to)} ${year}`;
}
/** How often a time comes, as a person reads it: "Varje månad", "Varje kvartal", "Varje år i februari", or its dates. */
export function yearPlanWhenText(when: YearPlanTime): string {
  if (when.kind === 'monthly') return 'Varje månad';
  if (when.kind === 'quarterly') return 'Varje kvartal';
  if (when.kind === 'yearly') return `Varje år i ${MONTHS[when.month - 1]}`;
  return yearPlanSpanText(yearPlanOccurrences(when, 0)[0]!);
}
/**
 * The day a showing turns on, as a short row reads it: the last day of one that is on ("Senast 20 december"), the first
 * day of one that has not begun ("Börjar 21 december"). No year: a showing is never more than a lead's days off.
 */
export function yearPlanByText(showing: Pick<YearPlanShowing, 'state' | 'from' | 'to'>): string {
  return showing.state === 'ongoing' ? `Senast ${dayText(showing.to)}` : `Börjar ${dayText(showing.from)}`;
}
/** How far off a showing is, as a person reads it: "Sista dagen i dag", "3 dagar kvar", "Börjar i morgon", "Börjar om 12 dagar". */
export function yearPlanDaysText(showing: Pick<YearPlanShowing, 'state' | 'days'>): string {
  if (showing.state === 'ongoing')
    return showing.days === 0 ? 'Sista dagen i dag' : showing.days === 1 ? '1 dag kvar' : `${showing.days} dagar kvar`;
  return showing.days === 1 ? 'Börjar i morgon' : `Börjar om ${showing.days} dagar`;
}
