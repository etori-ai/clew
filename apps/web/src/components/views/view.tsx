import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  ANY_TONE,
  ViewRefSchema,
  checkContract,
  fieldTone,
  openRef,
  rowMark,
  viewRows,
  type Activity,
  type Metric,
  type Series,
  type DocumentBundle,
  type PanelViewSpec,
  type ViewField,
  type ViewChoice,
  type ViewFilter,
  type ViewInput,
  viewChoices,
  viewFilters,
  type ViewRef,
  type ViewTone,
} from '@clew/contracts';
import { displayDate, shortDayLabel, timeLabel } from '@clew/calendar/dates';
import {
  AreaChip,
  CARD_INSET,
  Divider,
  LIST_INSET,
  MetricView,
  registerTable,
  SeriesView,
  sharedSource,
  ActivityView,
  Badge,
  Button,
  Heading,
  HStack,
  Icon,
  Link,
  List,
  ListItem,
  UntrustedMarkdown,
  MetadataList,
  MetadataListItem,
  Card,
  Selector,
  StatusDot,
  Table,
  Text,
  TextInput,
  VStack,
  pixel,
  proportional,
  useAnnounce,
} from '@clew/ui';
import { counted, countedOrNone, dayText, fieldValue, statusWord, type DayLength } from './panel-labels';
import { entriesOf } from './long-text';
import { DOT } from '../../dot';
import { groupFields, rowGroups, wholeRow, type FieldGroup } from '../../view-fields';
import { useMarks } from '../../marks';
import { useConversation } from '../conversation/conversation-context';
import { AddToConversation } from '../conversation/add-to-conversation';
import { useColumnQuery } from '../shell/page-frame-context';
import { DocumentReader } from './document-reader';
import { useLocation } from 'react-router';
import { entityHref, recordSubject } from '../../person-address';
import { personLabel, useSubjectNames } from '../../subject-names';
import { withCard } from '../../panel-address';
import { ASSISTANT_PARAM } from '../../conversation-about';
import { isWebAddress } from '../../web-address';
import { useBranding } from '../../branding';

/**
 * A declared view (D38): the connector says what the output holds (a table, a list, one record, a text, and which
 * fields with which Swedish labels) and this file draws it, with Astryx components only. It is the one renderer for
 * every placement: the side panel, a tool's page and the compact embed under an answer, and every kind gets the one
 * header (D71, artboards 4 and 7): the area's chip, the source and the count in supporting, the view's own controls or
 * "Visa allt" at the end of the same line. On a tool's page (D112 item 6) the page frame draws the title, the system's
 * badge, the count and the controls (`framed`), and the view only its rows, in their card. Under
 * a section of a person's or a unit's page (D124 item 6) the section has already named the source, so the view has a
 * small heading with its own title in place of the header, and says the source no second time. A connector never sends
 * markup, so a view looks, reads and tabs the same whichever system it comes from.
 */
type Row = Record<string, unknown>;
type RowsView = Extract<PanelViewSpec, { kind: 'table' | 'list' }>;
type RecordSpec = Extract<PanelViewSpec, { kind: 'record' }>;
/**
 * A record's items as a table of their own: their title and fields, and what an item opens and names (D166), never
 * the record's own choice or subject.
 */
const itemsView = (view: RecordSpec, items: NonNullable<RecordSpec['items']>): RowsView => {
  const { input: _choice, items: _items, ...spec } = view;
  return {
    ...spec,
    kind: 'table',
    title: items.title,
    fields: items.fields,
    ...(items.open ? { open: items.open } : {}),
    ...(items.subject ? { subject: items.subject } : {}),
  } as RowsView;
};
export interface DeclaredViewProps {
  view: PanelViewSpec;
  output: unknown;
  /** The capability's current input, and how to change it: without `onInput` the view's own controls are not drawn (a card's view, an embed). */
  input?: Record<string, unknown>;
  onInput?: (next: Record<string, unknown>) => void;
  /** Where a row's own view lives; without it a row is not a link. */
  hrefFor?: (view: ViewRef) => string;
  isLoading?: boolean;
  /** Draw at most this many rows and say how many there are (the embed under an answer). */
  limit?: number;
  /**
   * Under an answer about some of a read's rows: only the rows with these marks (`rowMark`), every one of them, with the
   * count of the whole read beside them. A row that has changed since the answer was written is not one of them.
   */
  only?: readonly string[] | undefined;
  /** The outline level of a heading inside the view: 3 in the panel and under an answer, 2 on a tool's page, under its h1. */
  headingLevel?: 2 | 3;
  /**
   * From which window width a table is drawn as a table: a page beside the rail needs more than the panel does. Moved by
   * the assistant's pane while it stands beside the page (`useColumnQuery`, D141 rule 11).
   */
  tableQuery?: string;
  /**
   * A tool's page (D112 item 6, a register as Samtal is one): the page frame draws the title with the system's badge
   * beside it, the count under it and the view's controls at the end of its line (`SourceChip`, `viewCount`,
   * `Controls`), so they stand on the ground with every page's title. The view draws its rows alone, in their card, at
   * the register's measure.
   */
  framed?: boolean;
  /** Under an answer (artboard 4): "Visa allt" at the end of the header opens the whole view. */
  onShowAll?: () => void;
  /** Where "Visa allt" leads, as a link (a list's own page, D116); with it `onShowAll` is not needed. */
  showAllHref?: string | undefined;
  /**
   * Whether a row's own read is the one open beside the page (D112 item 6, board Tool: the inspector): that row is the
   * current one, marked on the row and on its name.
   */
  isOpen?: ((view: ViewRef) => boolean) | undefined;
  /**
   * The view is the fuller read under a section that already names its source (D124 item 6): `title` is the read's own
   * name, drawn as a small heading in place of the mark row, and `about` the name of the person or unit the page is
   * about, which a record under it does not repeat as its heading.
   */
  section?: { title: string; about?: string | undefined } | undefined;
  /**
   * Under an answer (D126 item 5, board SamtalVerktyg): the read's own name, which heads the card in semibold with its
   * system and its count under it and "Visa allt" as a link at the end of the line, in place of the mark row.
   */
  heading?: string | undefined;
  /**
   * In the fold of a read under "Underlag" on Start (the product owner, 2026-12-18): the fold's line has said the read's
   * name, its system and its count, so the view draws no header of its own. Unlike `framed`, its rows are not carded:
   * the fold is the card.
   */
  headless?: boolean;
  /**
   * In which other reads under the same answer a person is named, by the person key a row holds (`alsoNamed`): said on
   * the row, a fact about the two reads and nothing about who is not marked.
   */
  alsoIn?: ReadonlyMap<string, string[]> | undefined;
  /**
   * One thing on its own page (D126 rule 1, the `work-item-detail` template): the page draws the way back and the title,
   * and the view only a part of the read. `facts` is a record's or a detail's facts (the end panel); `body` is what is
   * read in the column (a record's document, its rows, its series; a text; a document); `figures` is a record's key
   * figures alone, which the page draws under its title across its whole width, as the startsidan prototype has them
   * (D130 item 9): beside the facts' panel four of them do not fit on one line. Lists and tables ignore it.
   */
  part?: 'facts' | 'body' | 'figures' | undefined;
  /** With `part="body"`: the page draws the key figures itself (`part="figures"`), so the column leaves them out. */
  figuresApart?: boolean | undefined;
}

const tone = { ok: 'success', warn: 'warning', alert: 'error', none: 'neutral' } as const;
/** The Astryx Badge variant a view's tone is drawn in: only what needs the person has a status colour. */
export const badgeVariant = (t: ViewTone) => tone[t];
/** The tone a field gives a value, by the one reading of `tones` the server shares (`fieldTone`, so `*` counts). */
const toneOf = (field: ViewField, value: unknown) => fieldTone(field, value);
/** Whether the view gives this value a tone of its own: named for it, or `*` for any value that is present (D97). */
const hasTone = (field: ViewField, value: unknown) => {
  const tones = field.tones;
  if (!tones || value === undefined || value === null) return false;
  const own = (key: string) => Object.prototype.hasOwnProperty.call(tones, key);
  return own(String(value)) || (value !== '' && own(ANY_TONE));
};
/**
 * A moment as the lists say it: the short weekday, the day, the month and the time, in Swedish time ("tors 12 nov. kl.
 * 09:00"). A calendar day without a time ("2026-11-04", a talk held that day) is the day alone ("ons 4 nov.").
 */
export function instantText(value: string): string | null {
  if (Number.isNaN(Date.parse(value))) return null;
  try {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return shortDayLabel(value);
    return `${shortDayLabel(displayDate(value))} kl. ${timeLabel(value)}`;
  } catch {
    return null;
  }
}
/** A number as Swedish digits, its unit after it when the field declares one: "12 platser", "11 200 kr". */
const amount = (field: ViewField, value: unknown) =>
  typeof value === 'number'
    ? field.unit
      ? counted(value, field.unit)
      : value.toLocaleString('sv-SE')
    : `${String(value)}${field.unit ? ` ${field.unit.other}` : ''}`;
/**
 * A status is a badge only where it is a state with a word of its own (D71): a bare yes or no, which takes the field's
 * label as its word, or a value the view gives a tone, which a source does for the value that needs the person or, with
 * the tone `none`, for a state it wants drawn as a neutral badge ("Bokat"). Any other status is supporting text.
 */
export const isBadged = (field: ViewField, value: unknown) => typeof value === 'boolean' || hasTone(field, value);
/** The one word in its tone: only the state that needs the person has a status colour, the other is neutral, and a yes carries its check. */
function StatusBadge({ field, value }: { field: ViewField; value: unknown }) {
  return (
    <Badge
      variant={tone[toneOf(field, value)]}
      label={statusWord(field.label, value)}
      {...(value === true && toneOf(field, value) === 'none' ? { icon: <Icon icon="check" size="sm" /> } : {})}
    />
  );
}
/**
 * The mark row every view kind shares (D71, artboards 4 and 7): the chip of the area that offers the capability, in the
 * system's hue, then the source and the count in supporting.
 */
function MarkRow({ view, count }: { view: PanelViewSpec; count: number | null }) {
  const mark = useMarks().ofCapability(view.capability, view.connector, view.source);
  const noun = view.kind === 'table' || view.kind === 'list' ? view.noun : undefined;
  return (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <AreaChip ordinal={mark.ordinal} label={mark.title} {...(mark.icon ? { icon: mark.icon } : {})} />
      <Text type="supporting">
        {/* A view with no area of its own has the system's word on its chip, and it is not said twice. */}
        {[mark.title === mark.source ? '' : mark.source, count === null ? '' : counted(count, noun)]
          .filter(Boolean)
          .join(DOT)}
      </Text>
    </HStack>
  );
}
/** Whose a tool's view is, beside the page's title (board Tool): the system's name in the system's hue. */
export function SourceChip({ view }: { view: PanelViewSpec }) {
  const mark = useMarks().ofCapability(view.capability, view.connector, view.source);
  return <AreaChip ordinal={mark.ordinal} label={mark.source || view.source} />;
}
/**
 * The header of a view in the panel and under an answer (D71): the mark row with the controls or "Visa allt" at the end
 * of the same line. On a tool's page the view has the page's title, and the header is the one page header instead
 * (D74): the title with the controls at the end of its line, the mark row under it.
 */
function ViewHeader({ view, count, end }: { view: PanelViewSpec; count: number | null; end?: ReactNode }) {
  return (
    <HStack justify="between" vAlign="center" gap={3} wrap="wrap">
      <MarkRow view={view} count={count} />
      {end}
    </HStack>
  );
}
/**
 * The head of a read's card under an answer (board SamtalVerktyg): the read's name in semibold, the system and the count
 * in supporting text under it, and the way to the whole read at the end of the line. `count` is the whole read's count
 * in the view's own word (`viewCount`), as the fold of the read under "Underlag" on Start says it too.
 */
function EmbedHeader({
  view,
  heading,
  count,
  end,
}: {
  view: PanelViewSpec;
  heading: string;
  count: string | null;
  end?: ReactNode;
}) {
  const mark = useMarks().ofCapability(view.capability, view.connector, view.source);
  const line = [mark.source || view.source, count ?? ''].filter(Boolean).join(DOT);
  return (
    <HStack justify="between" vAlign="center" gap={3} wrap="wrap">
      <VStack gap={0}>
        <Text weight="semibold">{heading}</Text>
        {line && (
          <Text type="supporting" color="secondary">
            {line}
          </Text>
        )}
      </VStack>
      {end}
    </HStack>
  );
}
const empty = (value: unknown) => value === undefined || value === null || value === '';
/** Free text of more than a line (`long-text`): on a record's own page it is read in the column, not among the facts. */
const isLongText = (field: ViewField) => field.format === 'long-text';
const recordOf = (output: unknown): Row =>
  output && typeof output === 'object' && !Array.isArray(output) ? (output as Row) : {};
/**
 * Whether a record's answer has anything for the panel of facts: a fact with a value, or an address that is one. A
 * record's page draws no panel for an answer with none, where it would say only that there is nothing to show. Free
 * text is read in the column, so it is no fact here.
 */
export const hasFacts = (view: Extract<PanelViewSpec, { kind: 'detail' | 'record' }>, output: unknown) => {
  const record = recordOf(output);
  return wholeRow(view.fields).some(
    f => !isLongText(f) && !empty(record[f.key]) && (f.format !== 'link' || isWebAddress(String(record[f.key]))),
  );
};
/** Whether a record or a detail declares free text, which its own page reads in the column beside its facts. */
export const hasLongText = (view: PanelViewSpec) =>
  (view.kind === 'detail' || view.kind === 'record') && view.fields.some(isLongText);
/**
 * A record's free text on its own page (`long-text`): each field a section under its label, a heading one level under
 * the page's title. The source's line breaks are kept: a blank line starts a paragraph, a single one a line of its own
 * (Astryx's `Text` keeps no line breaks of its own), and a line of only `---` ends one entry of a text that holds
 * several, such as the messages on a case, with a divider between them (D164). A field with no value is left out.
 */
function LongTexts({ fields, record, level }: { fields: ViewField[]; record: Row; level: 2 | 3 }) {
  const shown = fields.filter(f => typeof record[f.key] === 'string' && (record[f.key] as string).trim());
  if (!shown.length) return null;
  return (
    <VStack gap={6}>
      {shown.map(f => (
        <VStack key={f.key} gap={2}>
          <Heading level={3} accessibilityLevel={level}>
            {f.label}
          </Heading>
          <VStack gap={4}>
            {entriesOf(record[f.key] as string).map((entry, e) => (
              <VStack key={e} gap={4}>
                {e > 0 && <Divider />}
                <VStack gap={3}>
                  {entry.split(/\n\s*\n/).map((paragraph, i) => (
                    <Text key={i} as="p" display="block">
                      {paragraph.split('\n').map((line, j) => (
                        <Text key={j} display="block">
                          {line}
                        </Text>
                      ))}
                    </Text>
                  ))}
                </VStack>
              </VStack>
            ))}
          </VStack>
        </VStack>
      ))}
    </VStack>
  );
}
/** The systems a combined list could not reach, as the server names them. */
const unansweredIn = (output: unknown): string[] => {
  const names = output && typeof output === 'object' ? (output as Row).unanswered : undefined;
  return Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string' && n.length > 0) : [];
};
/** How many rows a read of Clew's own left out beside those it gave (`omitted`), or none. */
const omittedIn = (output: unknown): number => {
  const n = output && typeof output === 'object' ? (output as Row).omitted : undefined;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0;
};
/**
 * How many rows a list or a table holds, those a read of Clew's own left out included, said in the view's own word
 * ("10 beställningar och felanmälningar"); null for any other kind of view. The one count of a whole read: a tool's
 * page, the head of a read's card under an answer (`EmbedHeader`) and the fold of a read under "Underlag" on Start say
 * this.
 */
export function viewCount(view: PanelViewSpec, output: unknown): string | null {
  if (view.kind !== 'table' && view.kind !== 'list') return null;
  const all = viewRows(view, output) ?? [];
  return counted(all.length + (view.rowViews ? omittedIn(output) : 0), view.noun);
}
/**
 * What the line of a read's fold under "Underlag" says the read holds now: its count in the view's own word, and "Inga
 * frånvarande" where it answered and holds nothing. Null for any other kind of view, and for an empty list that some
 * system did not answer to: that it is empty is then not known, and the list itself names the system.
 */
export function heldNow(view: PanelViewSpec, output: unknown): string | null {
  if (view.kind !== 'table' && view.kind !== 'list') return null;
  const held = (viewRows(view, output) ?? []).length + (view.rowViews ? omittedIn(output) : 0);
  return !held && view.rowViews && unansweredIn(output).length ? null : countedOrNone(held, view.noun);
}
/** A number as something a phone can dial: digits and a leading plus. Too short to be a number is drawn as text. */
const dial = (value: string) => {
  const n = value.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
  return n.replace(/\D/g, '').length >= 3 ? n : null;
};
const isMail = (value: string) => /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(value);
const linked = (field: ViewField) => field.format === 'phone' || field.format === 'email' || field.format === 'link';
/** A field drawn wherever the whole row is, compact or not: the title that names a row (D97). */
const drawnWhole = ({ compact: _compact, ...field }: ViewField): ViewField => field;
/**
 * One cell of a row (D97): the field that names it, then each field beside it on the same line, a value beside another
 * in supporting text unless it is a badge or a link. `day` is how long a day is written there: short in a row, long
 * among one record's facts (`shortDay`, `longDay`). `stacked` is a cell of a table on a page of its own, whose rows
 * have the register's height (`registerTable`): the values beside the first stand under it, each on a line, as the
 * startsidan prototype sets a name with a line under it, so a row's height never depends on what happened to fit on
 * the first line; `end` ends the lines at the cell's end, under a number.
 */
function Cell({
  group,
  row,
  lead,
  day = 'short',
  stacked = false,
  end = false,
}: {
  group: FieldGroup;
  row: Row;
  lead?: ReactNode;
  day?: DayLength;
  stacked?: boolean;
  end?: boolean;
}): ReactNode {
  if (!group.beside.length) return lead ?? <Value field={group.lead} value={row[group.lead.key]} day={day} />;
  const beside = group.beside.filter(f => !empty(row[f.key]));
  const first =
    lead ?? (empty(row[group.lead.key]) ? null : <Value field={group.lead} value={row[group.lead.key]} day={day} />);
  if (!beside.length) return first ?? <Value field={group.lead} value={undefined} />;
  if (stacked)
    return (
      <VStack gap={0} hAlign={end ? 'end' : 'start'}>
        {first}
        {beside.map(f => (
          <Value key={f.key} field={f} value={row[f.key]} text="supporting" day={day} />
        ))}
      </VStack>
    );
  return (
    <HStack gap={2} vAlign="center" wrap="wrap">
      {first}
      {beside.map(f => (
        <Value key={f.key} field={f} value={row[f.key]} text="supporting" day={day} />
      ))}
    </HStack>
  );
}
export { Cell as FieldCell };

/**
 * How a value that is neither a badge nor a link reads (D97): as `ordinary` text, or in `supporting` text, as a time
 * beside a state's badge does. Left out, a value reads as a declared view has always drawn it: a status without a tone
 * in supporting text, anything else ordinary.
 */
export type ValueText = 'ordinary' | 'supporting';
/**
 * One value, drawn by its declared format. What cannot be drawn as the format says is drawn as plain text, never as a
 * broken link. Exported as `FieldValue` for a page that places one field of one row itself (Personal's columns and lens,
 * the opened person's sections, D97), with `text` saying how a value without a badge reads there.
 */
function Value({
  field,
  value,
  text,
  day = 'short',
}: {
  field: ViewField;
  value: unknown;
  text?: ValueText;
  /** How long a day is written here: short in a row, long among one record's facts. */
  day?: DayLength;
}): ReactNode {
  if (empty(value)) return <Text type="supporting">–</Text>;
  const raw = String(value);
  const words = (said: string, fallback: ValueText = 'ordinary') =>
    (text ?? fallback) === 'supporting' ? <Text type="supporting">{said}</Text> : <Text>{said}</Text>;
  switch (field.format) {
    case 'phone': {
      const number = dial(raw);
      return number ? (
        <Link href={`tel:${number}`} hasUnderline>
          {raw}
        </Link>
      ) : (
        words(raw)
      );
    }
    case 'email':
      return isMail(raw) ? (
        <Link href={`mailto:${raw}`} hasUnderline>
          {raw}
        </Link>
      ) : (
        words(raw)
      );
    case 'link':
      return isWebAddress(raw) ? (
        <Link href={raw} isExternalLink>
          {field.label}
        </Link>
      ) : (
        <Text type="supporting">–</Text>
      );
    case 'number':
      return text === 'supporting' ? (
        <Text type="supporting" hasTabularNumbers>
          {fieldText(field, value)}
        </Text>
      ) : (
        <Text hasTabularNumbers>{fieldText(field, value)}</Text>
      );
    case 'status':
      return isBadged(field, value) ? (
        <StatusBadge field={field} value={value} />
      ) : (
        words(fieldText(field, value), 'supporting')
      );
    default:
      return words(fieldText(field, value, day));
  }
}

export { Value as FieldValue };
/**
 * A value as words without its label (D97: the time beside a state, a value in a one-line summary): a date or a moment
 * in Swedish, a number with its unit, a status its word, anything else as given. A day is short unless `day` asks
 * for it long (one record's facts, a sentence; `shortDay` and `longDay` say where each belongs).
 */
export function fieldText(field: ViewField, value: unknown, day: DayLength = 'short'): string {
  const raw = String(value);
  switch (field.format) {
    case 'date':
      return dayText(raw, day);
    case 'instant':
      return instantText(raw) ?? raw;
    case 'number':
      return amount(field, value);
    case 'status':
      return statusWord(field.label, value);
    case 'phone':
    case 'email':
    case 'link':
      return raw;
    default:
      return fieldValue(value);
  }
}
/**
 * One field of a row as a line of words says it (D71): a status its word, a number with its unit ("40 platser") or its
 * label ("Perioder: 3"), a date or a moment with its label, a bare yes or no with its label, any other text as given.
 */
export function fieldWord(f: ViewField, value: unknown): string {
  if (f.format === 'status') return statusWord(f.label, value);
  if (f.format === 'number') return f.unit ? amount(f, value) : `${f.label}: ${amount(f, value)}`;
  // A list's line is a row: its day is short ("Giltigt till: 13 okt. 2026").
  if (f.format === 'date' && !Number.isNaN(Date.parse(String(value))))
    return `${f.label}: ${dayText(String(value), 'short')}`;
  if (f.format === 'instant') {
    const at = instantText(String(value));
    if (at) return `${f.label}: ${at}`;
  }
  // A bare yes or no is said with its label, never as "Ja · Ja".
  const labelled = (f.format && f.format !== 'text') || typeof value === 'boolean';
  return labelled ? `${f.label}: ${fieldValue(value)}` : fieldValue(value);
}

/** The value of the choice that sends nothing (`filter.all`): never a value a source sends, which is at least one visible character. */
const ALL = '\u0000all';
/** The view's own controls: a search field and a choice, each bound to one input of the capability. Typing asks again after a pause, Enter at once. */
export function Controls({
  controls,
  input,
  output,
  onInput,
  isLoading,
}: {
  controls: ViewInput;
  input: Record<string, unknown>;
  /** The read's answer, for a choice whose options it carries (`optionsFrom`, D156). */
  output?: unknown;
  onInput: (next: Record<string, unknown>) => void;
  isLoading: boolean;
}) {
  const { query } = controls;
  // The choices: the declared ones, or the ones the answer carries, with the choice that sends nothing first. While
  // a read is on its way its answer is the one before it, so the choice stays drawn and says what was chosen. A view
  // may declare several, side by side (D166); fewer than two options are nothing to choose between.
  const filters = viewFilters(controls)
    .map(filter => {
      const carried = viewChoices(filter, output);
      return { filter, options: filter.all ? [{ value: ALL, label: filter.all }, ...carried] : carried };
    })
    .filter(({ options }) => options.length > 1);
  // The input as it is now, for a pause that ends after it changed: a choice made while a question was still being typed keeps both.
  const latest = useRef(input);
  latest.current = input;
  const askedIn = (from: Record<string, unknown>) =>
    query && typeof from[query.key] === 'string' ? (from[query.key] as string) : '';
  const withQuestion = (from: Record<string, unknown>, value: string) => {
    if (!query) return from;
    const { [query.key]: _dropped, ...rest } = from;
    return value.trim() ? { ...rest, [query.key]: value.trim() } : rest;
  };
  const asked = askedIn(input);
  const [typed, setTyped] = useState(asked);
  const pendingSearch = useRef<number | undefined>(undefined);
  // What the address says wins when it changes under the field (back, a link, an answer's view); what is being typed is not overwritten by its own echo.
  const echoed = useRef(asked);
  useEffect(() => {
    if (asked !== echoed.current) {
      echoed.current = asked;
      setTyped(asked);
    }
  }, [asked]);
  const ask = (value: string) => {
    window.clearTimeout(pendingSearch.current);
    if (!query || value.trim() === askedIn(latest.current)) return;
    echoed.current = value.trim();
    onInput(withQuestion(latest.current, value));
  };
  // Only what is typed restarts the pause; `ask` reads the input as it is when the pause ends.
  useEffect(() => {
    pendingSearch.current = window.setTimeout(() => ask(typed), 350);
    return () => window.clearTimeout(pendingSearch.current);
  }, [typed]);
  const choose = (filter: ViewFilter, value: string) => {
    // The choice submits the text too. A pending search must not replace it before the new input is drawn.
    window.clearTimeout(pendingSearch.current);
    echoed.current = typed.trim();
    // The choice that sends nothing leaves the property out, so the read answers everything; the other choices stay.
    const { [filter.key]: _before, ...rest } = latest.current;
    onInput(withQuestion(value === ALL ? rest : { ...rest, [filter.key]: value }, query ? typed : ''));
  };
  const chosen = (filter: ViewFilter, options: ViewChoice[]) =>
    typeof input[filter.key] === 'string' && options.some(o => o.value === input[filter.key])
      ? (input[filter.key] as string)
      : options[0]!.value;
  // A view whose only control is a choice the answer gave fewer than two options for draws nothing.
  if (!query && !filters.length) return null;
  return (
    <HStack gap={2} wrap="wrap" vAlign="end">
      {query && (
        <TextInput
          type="search"
          enterKeyHint="search"
          label={query.label}
          isLabelHidden
          placeholder={query.placeholder}
          value={typed}
          onChange={setTyped}
          onEnter={() => ask(typed)}
          hasClear
          isLoading={isLoading}
          startIcon="search"
          width={240}
        />
      )}
      {/* The choice as the artboards draw it (H, I): one selector that says what is chosen. */}
      {filters.map(({ filter, options }) => (
        <Selector
          key={filter.key}
          label={filter.label}
          isLabelHidden
          variant="secondary"
          value={chosen(filter, options)}
          onChange={value => choose(filter, value)}
          options={options.map(o => ({ value: o.value, label: o.label }))}
        />
      ))}
    </HStack>
  );
}

/**
 * A record's series. One over categories compares them, so it is drawn as bars; one over time is a trend, a line. A
 * `series` view of its own says which in `chart`; a record's section has no such choice, so the axis decides.
 */
function RecordSeries({ series, said }: { series: Series; said?: string | undefined }) {
  return <SeriesView series={series} chart={series.axis === 'category' ? 'bar' : 'line'} said={said} />;
}

function Rows({
  view,
  rows,
  hrefFor,
  wide,
  isOpen,
  labelledBy,
  carded = false,
  alsoIn,
}: {
  view: RowsView;
  rows: Row[];
  hrefFor?: (view: ViewRef) => string;
  wide: boolean;
  isOpen?: ((view: ViewRef) => boolean) | undefined;
  /** The id of the small heading that names the rows under a section; the rows are then named by it, not by the source. */
  labelledBy?: string | undefined;
  /** On a page of its own the list sits in a card, as Hem's lists and every register's table do (D126). */
  carded?: boolean;
  /** In which other reads a person is named, by the person key a row holds (`alsoNamed`). */
  alsoIn?: ReadonlyMap<string, string[]> | undefined;
}) {
  const talk = useConversation();
  const titleField = view.fields.find(f => f.key === view.title)!;
  // The whole row (D97): the compact field is left out and a field beside another shares its cell; the title names the
  // row and is always drawn, in a cell of its own.
  const groups = rowGroups(
    view.fields.map(f => (f.key === view.title ? drawnWhole(f) : f)),
    { lead: view.title },
  );
  const titleGroup = groups.find(g => g.lead.key === view.title);
  const columnGroups = groups.filter(g => g !== titleGroup);
  const others = groups.flatMap(groupFields).filter(f => f.key !== view.title);
  /** The row's own read: a row of Clew's own combined list opens in the system it came from (D35 item 4); any other row opens its connector's own read. */
  const readOf = (row: Row): ViewRef | undefined => {
    const own = view.rowViews && checkContract(ViewRefSchema, row.view) ? row.view : undefined;
    return own ?? (view.open ? openRef(view.open, row, view.source) : undefined);
  };
  const opens = (row: Row) => {
    if (!hrefFor) return undefined;
    const ref = readOf(row);
    return ref ? hrefFor(ref) : undefined;
  };
  /** The row whose read is open beside the page (board Tool's inspector). */
  const current = (row: Row) => {
    if (!isOpen || !hrefFor) return false;
    const ref = readOf(row);
    return !!ref && isOpen(ref);
  };
  // The person or unit a row names (D97 item 6): the row's key for it leads to the entity, with this page as the way back;
  // on that entity's own page it leads nowhere (`entityHref`).
  const { pathname, search } = useLocation();
  const entityOf = (row: Row) => {
    const named = view.subject ? recordSubject(view, row[view.subject.key]) : undefined;
    return named ? (entityHref(named, pathname + search) ?? undefined) : undefined;
  };
  /**
   * The name in a row is the way in, and a person's name always leads to the person (the product owner's rule, the app
   * critique of 2026-11-13). A view that says what its rows name (`subject`, D97 item 6) has a title that is that
   * person's or unit's name: the name leads to them, and only to them, and where the row has no key for them, or on
   * their own page, it is text. The row's own read (`open`, or a combined list's row `view`) is then a link of its own,
   * named with the read's title for this row ("Mönster för Anna Lindqvist"): at the row's end in a list, in a column of
   * its own in a table, since one cell cannot be two links. A view that names nothing has a title that names the row's
   * own thing (an invoice, a contact card), which opens the row's own read, as it always has.
   */
  const named = !!view.subject;
  // A row that names a person shows the name as the reader may see it, read from Clew's directory as the person by the
  // key the row holds (D97 item 6, D122), so a source that knows its people by a key of its own never shows the key.
  const people = view.subject?.entity === 'person' ? view.subject.key : undefined;
  const personOf = (row: Row) => (people ? recordSubject(view, row[people]) : undefined);
  const { nameOf } = useSubjectNames(rows.flatMap(row => personOf(row) ?? []));
  const label = (row: Row) => {
    const person = personOf(row);
    const name = person ? nameOf(person) : null;
    if (empty(row[view.title])) return name ?? '–';
    const words = String(row[view.title]);
    return people ? personLabel(words, row[people], name) : words;
  };
  /**
   * A row that is one of the person's own work items (its `ref` is the item's, `thread:<id>`, as Att göra's read gives
   * it): the name leads to the item, beside a conversation or on its own page with this one as the way back.
   */
  const itemOf = (row: Row) => {
    const ref = view.ref ? row[view.ref] : undefined;
    if (typeof ref !== 'string' || !ref.startsWith('thread:')) return undefined;
    // One panel holds one thing: the item takes the place of an assistant's exchange beside a conversation.
    const q = new URLSearchParams(search);
    q.delete(ASSISTANT_PARAM);
    return withCard(pathname, q, ref.slice('thread:'.length));
  };
  /** "Finns även i ”Frånvarande i dag”": the other reads under the same answer that name the row's person. */
  const also = (row: Row) => {
    const at = people && typeof row[people] === 'string' ? alsoIn?.get(row[people] as string) : undefined;
    return at?.length ? (
      <Text type="supporting">{`Finns även i ${at.map(title => `”${title}”`).join(' och ')}`}</Text>
    ) : null;
  };
  const name = (row: Row) => {
    const href = named ? entityOf(row) : (opens(row) ?? itemOf(row));
    return href ? (
      <Link href={href} weight="semibold" hasUnderline aria-current={!named && current(row) ? 'true' : undefined}>
        {label(row)}
      </Link>
    ) : (
      <Text weight="semibold">{label(row)}</Text>
    );
  };
  /** The row's own read where the name leads to the entity it names: its own link, named for the read and the row. */
  const readLink = (row: Row) => {
    const href = named ? opens(row) : undefined;
    const ref = href ? readOf(row) : undefined;
    if (!href || !ref) return null;
    return (
      <Link
        href={href}
        isStandalone
        aria-label={empty(row[view.title]) ? ref.title : `${ref.title} för ${label(row)}`}
        aria-current={current(row) ? 'true' : undefined}
      >
        {ref.title}
      </Link>
    );
  };
  /** The heading of the column of the rows' own reads: the read's title, as each of its links says it. */
  const readsTitle = named ? rows.map(r => (opens(r) ? readOf(r)?.title : undefined)).find(Boolean) : undefined;
  // A row with a ref of a connector that can read it back can go into the box (D12), as a search hit can, where the
  // page has a box (D111 rule 6); without one neither the `@` nor its column is drawn.
  const chips = view.chip && !!view.ref && talk.hasBox;
  const chip = (row: Row) => {
    const ref =
      chips && view.ref && typeof row[view.ref] === 'string' ? `document:${view.connector}:${row[view.ref]}` : null;
    return ref ? (
      <AddToConversation
        added={talk.chipped.includes(ref)}
        onAdd={() => talk.addChip({ ref, kind: 'document', label: String(row[view.title] ?? view.source) })}
      />
    ) : null;
  };
  const key = (row: Row, i: number) =>
    view.ref && typeof row[view.ref] === 'string' ? (row[view.ref] as string) : String(i);
  if (view.kind === 'table' && wide) {
    type TableRow = { id: string; row: Row } & Record<string, unknown>;
    // A column is as wide as what it holds: a number never wraps, an address gets room, a Swedish title is one long word
    // that a narrower column would break in the middle, and the rest share what is left in proportion to their floors
    // (equal weights would give every column the widest floor, and a table wider than its panel).
    const share = (floor: number) => proportional(floor / 100, { minWidth: floor });
    // At the register's measure a heading is small capitals with room between the letters, about 9 px a letter, in a
    // cell with 24 px at its sides: a column is never narrower than its heading's longest word, which would break in
    // the middle ("PROCENTENHETE", "R").
    const headed = (label: string, floor: number) =>
      carded ? Math.max(floor, Math.max(...label.split(/\s+/).map(word => word.length)) * 9 + 26) : floor;
    // A column's heading at the register's measure is the small capitals every register's table has (Personal,
    // Samtal, Att göra, and the startsidan prototype's tables); a compact table keeps Astryx's own.
    // A heading too long for its column takes a second line: a source names its own columns, and one cut short with
    // an ellipsis says less than the column holds.
    const heading = (label: string) =>
      carded ? (
        <Text type="eyebrow" textWrap="wrap">
          {label}
        </Text>
      ) : (
        label
      );
    const columns = [
      {
        key: view.title,
        header: heading(titleField.label),
        width: share(headed(titleField.label, 130)),
        renderCell: (r: TableRow) => {
          const words = titleGroup ? (
            <Cell group={titleGroup} row={r.row} lead={name(r.row)} stacked={carded} />
          ) : (
            name(r.row)
          );
          const elsewhere = also(r.row);
          const cell = elsewhere ? (
            <VStack>
              {words}
              {elsewhere}
            </VStack>
          ) : (
            words
          );
          // Astryx's Table has no state for the row open in an inspector (D112, Astryx gaps): the row says so with
          // `aria-current` and its name with a dot that says it in words.
          return current(r.row) ? (
            <HStack gap={2} vAlign="center" wrap="wrap">
              <StatusDot variant="accent" label="Visas bredvid" tooltip="Visas bredvid" />
              {cell}
            </HStack>
          ) : (
            cell
          );
        },
      },
      ...columnGroups.map(({ lead: f, beside }) => ({
        key: f.key,
        header: heading(f.label),
        // A phone number's column is as wide as a number: 118 px in a compact table, and 8 px more at the register's
        // measure, whose cells have that much more at their end, so the number stays on one line.
        width:
          f.format === 'phone' && !beside.length
            ? pixel(carded ? 126 : 118)
            : share(headed(f.label, f.format === 'email' ? 248 : 145)),
        // Numbers are tabular and end-aligned, so the digits stand under each other (artboard 7). With a value beside
        // it a number is end-aligned only where that value stands under it.
        ...(f.format === 'number' && (!beside.length || carded) ? { align: 'end' as const } : {}),
        renderCell: (r: TableRow) => (
          <Cell group={{ lead: f, beside }} row={r.row} stacked={carded} end={f.format === 'number'} />
        ),
      })),
      ...(chips
        ? [{ key: 'clew-chip', header: heading('Samtal'), width: pixel(66), renderCell: (r: TableRow) => chip(r.row) }]
        : []),
      // One cell cannot be two links: a row whose name leads to the person or unit it names has its own read in a column
      // of its own.
      ...(readsTitle
        ? [
            {
              key: 'clew-read',
              header: heading(readsTitle),
              width: share(headed(readsTitle, 130)),
              renderCell: (r: TableRow) => readLink(r.row),
            },
          ]
        : []),
    ];
    const open = rows.map((row, i) => (current(row) ? key(row, i) : null)).find(k => k !== null) ?? null;
    // The table in a bordered card, as artboard I draws it. On a page of its own it has the register's measure, as
    // every register's table has (`registerTable`, `docs/reference/layout-measures.md`): the roomy rows of the
    // startsidan prototype's tables, and it stands inside the card's inset (`CARD_INSET`), as a register's table
    // stands under its card's heading: flush to the card, its headings and first cells stood 8 px from the card's
    // edge. Under a section, in the panel and under an answer it stays compact and reaches the card's edges. The row
    // whose read is open beside the page is the current one (`aria-current`), through the Table's documented row
    // transform, as the `table-filter` template marks it.
    return (
      <Card padding={carded ? CARD_INSET : 0}>
        <Table<TableRow>
          {...(labelledBy ? { 'aria-labelledby': labelledBy } : {})}
          data={rows.map((row, i) => ({ id: key(row, i), row }))}
          idKey="id"
          columns={columns}
          {...(carded ? registerTable : { density: 'compact' as const, hasHover: true })}
          plugins={
            open === null
              ? {}
              : {
                  current: {
                    rowModel: 'flat',
                    transformBodyRow: (props, item) =>
                      item.id === open
                        ? { ...props, htmlProps: { ...props.htmlProps, 'aria-current': 'true' } }
                        : props,
                  },
                }
          }
        />
      </Card>
    );
  }
  // The list, and a table on a narrow surface: the row is not interactive itself, so its name, its numbers and its `@` are the only stops.
  const list = (
    <List
      hasDividers
      // In a card on its own page, at Hem's rows' density; compact where rows sit under a section or an answer.
      density={carded ? 'balanced' : 'compact'}
      {...(labelledBy ? { 'aria-labelledby': labelledBy } : { 'aria-label': view.source })}
    >
      {rows.map((row, i) => {
        const shown = others.filter(f => !empty(row[f.key]));
        // The meta line holds the words, the badges stand at the row's end, the links under the line (D71: the row level).
        // Under a section a state without a tone stands at the row's end too, as ordinary words, where the states
        // with a badge are: the rows' states are then read down one edge (D124 item 6).
        const marks = shown.filter(f => f.format === 'status' && isBadged(f, row[f.key])),
          states = labelledBy ? shown.filter(f => f.format === 'status' && !marks.includes(f)) : [],
          links = shown.filter(linked),
          worded = shown.filter(f => !linked(f) && !marks.includes(f) && !states.includes(f));
        // A word beside another follows it on the line without a label of its own (D97): "Samtal: Bokat tors 12 nov".
        const words = groups
          .map(g =>
            groupFields(g)
              .filter(f => worded.includes(f))
              .map(f => (f === g.lead ? fieldWord(f, row[f.key]) : fieldText(f, row[f.key])))
              .join(' '),
          )
          .filter(Boolean);
        // The numbers and the address share a line and wrap where they must, so a long address never pushes the row sideways (1.4.10) and a person takes three lines, not five.
        return (
          <ListItem
            key={key(row, i)}
            align="start"
            isSelected={current(row)}
            label={name(row)}
            endContent={
              marks.length > 0 || states.length > 0 || readLink(row) ? (
                <HStack gap={2} vAlign="center" wrap="wrap" justify="end">
                  {states.map(f => (
                    <Text key={f.key} color="secondary" textWrap="nowrap">
                      {fieldText(f, row[f.key])}
                    </Text>
                  ))}
                  {marks.map(f => (
                    <StatusBadge key={f.key} field={f} value={row[f.key]} />
                  ))}
                  {chip(row)}
                  {readLink(row)}
                </HStack>
              ) : (
                chip(row)
              )
            }
            description={
              <VStack gap={1}>
                {view.kind === 'table' && worded.length > 2 ? (
                  // A table on a narrow surface (a month of statistics in the panel): each value under its column's
                  // name, flowing in a grid, rather than one long line of "Label: value · …" that cannot be scanned.
                  <MetadataList orientation="horizontal" label={{ position: 'top' }}>
                    {worded.map(f => (
                      <MetadataListItem key={f.key} label={f.label}>
                        <Text type="supporting" hasTabularNumbers>
                          {fieldText(f, row[f.key])}
                        </Text>
                      </MetadataListItem>
                    ))}
                  </MetadataList>
                ) : (
                  words.length > 0 && <Text type="supporting">{words.join(DOT)}</Text>
                )}
                {also(row)}
                {links.length > 0 && (
                  <HStack gap={3} wrap="wrap">
                    {links.map(f => (
                      <Text key={f.key} type="supporting">
                        {f.format !== 'link' && `${f.label} `}
                        <Value field={f} value={row[f.key]} />
                      </Text>
                    ))}
                  </HStack>
                )}
              </VStack>
            }
          />
        );
      })}
    </List>
  );
  // In its card the list's rows stand 12 px from the card's edges, as a board card's list does (`LIST_INSET`).
  return carded ? <Card padding={LIST_INSET}>{list}</Card> : list;
}

export function DeclaredView({
  view,
  output,
  input = {},
  onInput,
  hrefFor,
  isLoading = false,
  limit,
  only,
  headingLevel = 3,
  tableQuery = '(min-width: 1010px)',
  framed = false,
  onShowAll,
  showAllHref,
  isOpen,
  section,
  part,
  figuresApart = false,
  heading,
  headless = false,
  alsoIn,
}: DeclaredViewProps) {
  const sectionId = useId();
  // Where a key figure that names a read leads (D157): that read's page, opened from here. Only a read of the same
  // connector is followed, whatever the answer says, and only where the page can write an address at all.
  const figureHref = (metric: Metric) =>
    hrefFor && metric.opens?.capability.startsWith(view.connector + '.')
      ? hrefFor({
          capability: metric.opens.capability,
          input: metric.opens.input ?? {},
          title: metric.opens.title ?? metric.label,
          source: view.source,
        })
      : undefined;
  // The column's width, not the window's: while the assistant's pane stands beside the page, a table becomes its list
  // (D141 rule 11).
  const wide = useColumnQuery(tableQuery);
  const { pathname, search } = useLocation();
  const site = useBranding().name;
  // A count that changes while someone types is spoken as one message, the latest (4.1.3); the visible line says the same.
  const announce = useAnnounce({ hasReplace: true });
  const all = view.kind === 'table' || view.kind === 'list' ? (viewRows(view, output) ?? []) : null;
  // A read of Clew's own may leave rows out and say how many (`omitted`): the count is of them all.
  const omitted = all && view.rowViews ? omittedIn(output) : 0;
  const count = all ? all.length + omitted : null;
  const said = useRef<number | null>(null);
  const controls = (view.kind === 'table' || view.kind === 'list') && onInput ? view.input : undefined;
  useEffect(() => {
    if (count === null || isLoading) return;
    if (said.current !== null && said.current !== count && controls)
      announce(
        count === 0
          ? ((view.kind === 'table' || view.kind === 'list') && view.empty) || 'Inga rader'
          : counted(count, view.kind === 'table' || view.kind === 'list' ? view.noun : undefined),
      );
    said.current = count;
  }, [count, isLoading, controls, announce, view]);
  const end = controls ? (
    <Controls controls={controls} input={input} output={output} onInput={onInput!} isLoading={isLoading} />
  ) : showAllHref ? (
    <Button size="sm" variant="secondary" label="Visa allt" href={showAllHref} />
  ) : onShowAll ? (
    <Button size="sm" variant="secondary" label="Visa allt" onClick={onShowAll} />
  ) : undefined;
  // On a tool's page the frame has drawn the title, the badge, the count and the controls (`framed`), and in a read's
  // fold on Start the fold's line has said them (`headless`). Any other placement keeps the one view header (D71).
  const header =
    framed || headless ? null : section ? (
      // The section over the view has named the source: the view's own name, small, and nothing about whose it is.
      <Heading level={4} accessibilityLevel={headingLevel} id={sectionId}>
        {section.title}
      </Heading>
    ) : heading && !controls ? (
      <EmbedHeader
        view={view}
        heading={heading}
        count={viewCount(view, output)}
        end={showAllHref ? <Link href={showAllHref}>Visa allt</Link> : end}
      />
    ) : (
      <ViewHeader view={view} count={count} end={end} />
    );
  if (view.kind === 'text') {
    const body = (output as Row | null)?.[view.body];
    return (
      <VStack gap={3}>
        {!part && header}
        {/* The text's headings start one level under the surface's title (artboard 7): h3 in the panel, h2 on a page. */}
        {typeof body === 'string' && body.trim() ? (
          <UntrustedMarkdown headingLevelStart={headingLevel}>{body}</UntrustedMarkdown>
        ) : (
          <Text type="supporting">Inget att visa.</Text>
        )}
      </VStack>
    );
  }
  if (view.kind === 'document' || view.kind === 'metrics' || view.kind === 'series' || view.kind === 'activity') {
    const body = (output as Row)?.[view.body];
    return (
      <VStack gap={3}>
        {!part && header}
        {view.kind === 'document' ? (
          <DocumentReader
            bundle={body as DocumentBundle}
            capability={view.capability}
            input={input}
            compact={!!limit}
          />
        ) : view.kind === 'metrics' ? (
          <MetricView metrics={body as Metric[]} hrefFor={figureHref} />
        ) : view.kind === 'series' ? (
          <SeriesView series={body as Series} chart={view.chart} />
        ) : (
          <ActivityView activity={body as Activity} />
        )}
      </VStack>
    );
  }
  if (view.kind === 'detail' || view.kind === 'record') {
    const record = output && typeof output === 'object' && !Array.isArray(output) ? (output as Row) : {};
    // The whole record (D97): the compact field is left out, and a fact beside another shares its line and its label.
    const shown = wholeRow(view.fields).filter(
      f => !empty(record[f.key]) && (f.format !== 'link' || isWebAddress(String(record[f.key]))),
    );
    const facts = shown.filter(f => f.format !== 'link'),
      out = shown.filter(f => f.format === 'link');
    const factLines = rowGroups(view.fields).filter(g => groupFields(g).some(f => facts.includes(f)));
    // The person or unit the record names (D97 item 6): its heading leads to the entity, except on that entity's own page.
    const named = view.kind === 'detail' && view.subject ? recordSubject(view, record[view.subject.key]) : undefined;
    const entity = named ? entityHref(named, pathname + search) : undefined;
    // On the thing's own page (D126) the column holds the read and the end panel the facts.
    if (part === 'figures')
      return view.kind === 'record' && view.metrics ? (
        <MetricView metrics={record[view.metrics] as Metric[]} hrefFor={figureHref} />
      ) : null;
    if (part === 'body')
      return (
        <VStack gap={6}>
          {/* Free text is what the page is read for: it comes first in the column. */}
          <LongTexts fields={view.fields.filter(isLongText)} record={record} level={headingLevel} />
          {view.kind === 'record' && view.document && (
            <DocumentReader
              bundle={record[view.document] as DocumentBundle}
              capability={view.capability}
              input={input}
            />
          )}
          {/* The key figures and the series stand before the rows they sum up, as a reader meets them. */}
          {view.kind === 'record' && view.metrics && !figuresApart && (
            <MetricView metrics={record[view.metrics] as Metric[]} hrefFor={figureHref} />
          )}
          {view.kind === 'record' && view.series && (
            <RecordSeries
              series={record[view.series] as Series}
              // The record's key figures have said what they are about and when they were read.
              said={view.metrics ? sharedSource(record[view.metrics] as Metric[]) : undefined}
            />
          )}
          {view.kind === 'record' && view.items && (
            <Rows
              view={itemsView(view, view.items)}
              rows={(record[view.items.rows] as Row[]).slice(0, 500)}
              hrefFor={hrefFor}
              wide={wide}
              // On the record's own page its rows are a table on a page of its own.
              carded
            />
          )}
          {view.kind === 'record' && view.activity && <ActivityView activity={record[view.activity] as Activity} />}
          {view.external && (
            <Text type="supporting">
              Hämtat ur {view.source}. Inget av det sparas på {site}.
            </Text>
          )}
        </VStack>
      );
    if (part === 'facts') {
      // The free text is read in the column (`part="body"`), so the panel holds the other facts.
      const panelFacts = facts.filter(f => !isLongText(f));
      const panelLines = factLines.filter(g => panelFacts.includes(g.lead));
      return (
        <VStack gap={3}>
          {/* The person or unit the record names leads to them (D97 item 6), as its heading did beside a page. */}
          {entity && !empty(record[view.title]) && (
            <Link href={entity} hasUnderline>
              {String(record[view.title])}
            </Link>
          )}
          {panelLines.length > 0 && (
            <MetadataList>
              {panelLines.map(g => (
                <MetadataListItem key={g.lead.key} label={g.lead.label}>
                  <Cell
                    group={{ lead: g.lead, beside: g.beside.filter(f => panelFacts.includes(f)) }}
                    row={record}
                    day="long"
                  />
                </MetadataListItem>
              ))}
            </MetadataList>
          )}
          {out.length > 0 && (
            <HStack gap={3} wrap="wrap">
              {out.map(f => (
                <Value key={f.key} field={f} value={record[f.key]} />
              ))}
            </HStack>
          )}
          {panelFacts.length === 0 && out.length === 0 && <Text type="supporting">Inget att visa.</Text>}
        </VStack>
      );
    }
    return (
      <VStack gap={3}>
        {header}
        {/* The record's title is the open card's level (D71: level 2), under the surface's own heading in the outline. */}
        {/* Under a section of the page about them, the person's or unit's own name is not said once more. */}
        {!empty(record[view.title]) &&
          !(section && (entity === null || String(record[view.title]) === section.about)) && (
            <Heading
              level={section ? 5 : 2}
              accessibilityLevel={section ? (Math.min(headingLevel + 1, 6) as 3 | 4) : headingLevel}
            >
              {entity ? (
                <Link href={entity} hasUnderline>
                  {String(record[view.title])}
                </Link>
              ) : (
                String(record[view.title])
              )}
            </Heading>
          )}
        {facts.length > 0 && (
          <MetadataList>
            {factLines.map(g => (
              <MetadataListItem key={g.lead.key} label={g.lead.label}>
                {/* One record's facts are read, not scanned: a day among them is long ("13 oktober 2026"). */}
                <Cell
                  group={{ lead: g.lead, beside: g.beside.filter(f => facts.includes(f)) }}
                  row={record}
                  day="long"
                />
              </MetadataListItem>
            ))}
          </MetadataList>
        )}
        {out.length > 0 && (
          <HStack gap={3} wrap="wrap">
            {out.map(f => (
              <Value key={f.key} field={f} value={record[f.key]} />
            ))}
          </HStack>
        )}
        {shown.length === 0 && empty(record[view.title]) && <Text type="supporting">Inget att visa.</Text>}
        {view.kind === 'record' && (
          <>
            {view.document && (
              <DocumentReader
                bundle={record[view.document] as DocumentBundle}
                capability={view.capability}
                input={input}
                compact={!!limit}
              />
            )}
            {view.metrics && <MetricView metrics={record[view.metrics] as Metric[]} hrefFor={figureHref} />}
            {view.series && (
              <RecordSeries
                series={record[view.series] as Series}
                said={view.metrics ? sharedSource(record[view.metrics] as Metric[]) : undefined}
              />
            )}
            {view.items && (
              <Rows
                view={itemsView(view, view.items)}
                rows={(record[view.items.rows] as Row[]).slice(0, limit ?? 500)}
                hrefFor={hrefFor}
                wide={wide && !limit}
              />
            )}
            {view.activity && <ActivityView activity={record[view.activity] as Activity} />}
          </>
        )}
        {/* What lives in a system outside Clew is not stored here (`external`); Clew's own register is, so it says nothing. */}
        {view.external && (
          <Text type="supporting">
            Hämtat ur {view.source}. Inget av det sparas på {site}.
          </Text>
        )}
      </VStack>
    );
  }
  // The rows an answer named (`only`), every one, in the order the source gives them; else the rows, cut at `limit`.
  const picked = only ? all!.filter(row => only.includes(rowMark(view, row))) : all!;
  const rows = limit && !only ? picked.slice(0, limit) : picked;
  // A combined list names the systems that did not answer, so an empty or short list is never read as the whole truth.
  const missed = view.rowViews ? unansweredIn(output) : [];
  return (
    <VStack gap={3}>
      {header}
      {rows.length === 0 ? (
        // A sentence, not a heading: an empty list says so in the outline's flow (app critique, 2026-11-13).
        <Text as="p" type="supporting">
          {only
            ? 'Det svaret byggde på ser inte likadant ut längre.'
            : missed.length > 0
              ? 'Inget att visa från de system som svarade'
              : (view.empty ?? 'Inget att visa')}
        </Text>
      ) : (
        <Rows
          view={view}
          rows={rows}
          hrefFor={hrefFor}
          wide={wide && !limit && !only}
          isOpen={isOpen}
          labelledBy={section ? sectionId : undefined}
          carded={framed}
          alsoIn={alsoIn}
        />
      )}
      {only && rows.length > 0 && rows.length < new Set(only).size && (
        <Text as="p" type="supporting">
          Något av det svaret byggde på ser inte likadant ut längre.
        </Text>
      )}
      {/* Rows a read of Clew's own left out (`omitted`): said under the rows, so a cut list is never read as the whole. */}
      {omitted > 0 && rows.length > 0 && (
        <Text as="p" type="supporting">
          {`Visar de första ${all!.length.toLocaleString('sv-SE')}. ${omitted.toLocaleString('sv-SE')} till visas inte.`}
        </Text>
      )}
      {/* Under an answer a cut list says how much is left out (artboard 4); the rows keep the order the source gave, which
          is the answer's. What lives in a system outside Clew is not stored here (`external`); Clew's own register is. */}
      {rows.length > 0 && (all!.length > rows.length || view.external) && (
        <Text type="supporting">
          {[
            all!.length > rows.length
              ? `${rows.length} av ${all!.length} rader.`
              : `${counted(rows.length)}${DOT}${view.source}.`,
            view.external ? `Inget av det sparas på ${site}.` : '',
          ]
            .filter(Boolean)
            .join(' ')}
        </Text>
      )}
      {missed.length > 0 && <Text type="supporting">{missed.join(', ')} svarade inte.</Text>}
    </VStack>
  );
}
