import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  YEAR_PLAN_DAYS_MAX,
  YEAR_PLAN_LEAD_DAYS_MAX,
  YEAR_PLAN_LINK_LABEL_MAX,
  YEAR_PLAN_LINK_MAX,
  YEAR_PLAN_TEXT_MAX,
  YEAR_PLAN_TIME_KINDS,
  YEAR_PLAN_TITLE_MAX,
  yearPlanAddDays,
  yearPlanDaysText,
  yearPlanInputProblem,
  yearPlanLinkOf,
  yearPlanNext,
  yearPlanSpanText,
  yearPlanWhenText,
  type SessionUser,
  type YearPlanAdminEntry,
  type YearPlanEntryInput,
  type YearPlanItem,
  type YearPlanTime,
  type YearPlanTimeKind,
  type YearPlanUnit,
} from '@clew/contracts';
import {
  Badge,
  Button,
  Card,
  DateInput,
  Dialog,
  DialogHeader,
  EmptyState,
  FormLayout,
  HStack,
  Link,
  List,
  ListItem,
  NumberInput,
  Selector,
  Table,
  Text,
  TextArea,
  TextInput,
  Toolbar,
  Typeahead,
  TypeaheadItem,
  VStack,
  createStaticSource,
  pixel,
  proportional,
  useMediaQuery,
  type SearchableItem,
} from '@clew/ui';
import { api } from '../../api';
import { ApiError } from '../../api-error';
import { adminQueries } from '../../queries';
import { keys } from '../../query-keys';
import { errorMessage } from '../../query-policy';
import { useAdminAction } from '../../mutations';
import { usePageTitle } from '../../page-title';
import { DialogFrame } from '../../components/shell/dialog-frame';
import { mobileQuery } from '../../components/shell/shell';
import { DOT } from '../../dot';
import { AdminShell } from './shell';

/** The entry whose dialog is open over the list (D43, D83 rule 8): an entry's id, or `new`. */
const ENTRY_PARAM = 'entry';
const NEW = 'new';
export const YEAR_PLAN_ADMIN_PATH = '/admin/year-plan';
const entryHref = (id: string) => `${YEAR_PLAN_ADMIN_PATH}?${ENTRY_PARAM}=${encodeURIComponent(id)}`;

const kindLabel: Record<YearPlanTimeKind, string> = {
  date: 'Ett datum',
  period: 'En period',
  monthly: 'Varje månad',
  quarterly: 'Varje kvartal',
  yearly: 'Varje år',
};
const MONTHS = [
  'Januari',
  'Februari',
  'Mars',
  'April',
  'Maj',
  'Juni',
  'Juli',
  'Augusti',
  'September',
  'Oktober',
  'November',
  'December',
];
type Unit = SearchableItem<{ path: string }>;
type Scope = 'all' | 'unit';
/** For whom an entry is, in the list's words. */
const audienceWords = (entry: Pick<YearPlanAdminEntry, 'audience' | 'unitLabel' | 'unitMissing'>) =>
  entry.audience.unitId === null
    ? 'Alla chefer'
    : entry.unitMissing
      ? 'En enhet som inte finns kvar'
      : `Chefer i ${entry.unitLabel}`;
/** When an entry comes next, in the list's words: how often, and the next occurrence. */
const nextWords = (entry: Pick<YearPlanAdminEntry, 'time' | 'next'>) => {
  const recurring = entry.time.kind !== 'date' && entry.time.kind !== 'period';
  if (!entry.next) return 'Har passerat';
  return recurring ? `Nästa: ${yearPlanSpanText(entry.next)}` : '';
};
const leadWords = (days: number) =>
  days === 0 ? 'Från första dagen' : days === 1 ? '1 dag före start' : `${days} dagar före start`;
/** What an entry is to the manager: something to know of, in Hem's list, or something to do, which Hem lifts. */
type Weight = 'list' | 'focus';
/** Said of an entry Hem lifts, in the list's column and in a phone's line of facts. */
const FOCUS_WORDS = 'Lyfts överst medan den pågår';
const wholeNumber = (value: number | null, min: number, max: number) =>
  value !== null && Number.isInteger(value) && value >= min && value <= max;

/**
 * Adding or changing one entry (D168). `entry` is undefined for a new one. The fields are filled from the entry each
 * time another one is opened; what the form holds is checked field by field here and whole by `yearPlanInputProblem`,
 * which the server runs again. Under the fields one line says when the entry comes next and from which day Hem shows
 * it, worked out with the arithmetic the server uses.
 */
function EntryDialog({
  entry,
  isNew,
  units,
  today,
  onClose,
}: {
  entry: YearPlanAdminEntry | undefined;
  isNew: boolean;
  units: readonly YearPlanUnit[];
  today: string;
  onClose: () => void;
}) {
  const mobile = useMediaQuery(mobileQuery);
  const open = isNew || !!entry;
  const save = useAdminAction({ invalidate: [keys.admin.yearPlan, keys.yearPlanAll], toastId: 'year-plan:entry' });
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkHref, setLinkHref] = useState('');
  const [kind, setKind] = useState<YearPlanTimeKind>('yearly');
  const [on, setOn] = useState<string | undefined>(undefined);
  const [from, setFrom] = useState<string | undefined>(undefined);
  const [to, setTo] = useState<string | undefined>(undefined);
  const [month, setMonth] = useState(1);
  const [day, setDay] = useState<number | null>(1);
  const [days, setDays] = useState<number | null>(14);
  const [lead, setLead] = useState<number | null>(14);
  const [weight, setWeight] = useState<Weight>('list');
  const [scope, setScope] = useState<Scope>('all');
  const [unit, setUnit] = useState<Unit | null>(null);
  const [tried, setTried] = useState(false);
  const [removing, setRemoving] = useState(false);
  // The revision the fields were filled from: what a change and a removal name. The list is read again while the
  // dialog is open (the window gets the focus back, somebody else changes the year plan), and naming its newer
  // revision would write what was typed over a change the fields never showed.
  const readAt = useRef(0);
  const titleField = useRef<HTMLInputElement>(null);
  const textField = useRef<HTMLTextAreaElement>(null);
  const linkLabelField = useRef<HTMLInputElement>(null);
  const linkHrefField = useRef<HTMLInputElement>(null);
  const onField = useRef<HTMLInputElement>(null);
  const fromField = useRef<HTMLInputElement>(null);
  const toField = useRef<HTMLInputElement>(null);
  const dayField = useRef<HTMLInputElement>(null);
  const daysField = useRef<HTMLInputElement>(null);
  const leadField = useRef<HTMLInputElement>(null);
  const unitField = useRef<HTMLInputElement>(null);
  const source = useMemo(
    () =>
      createStaticSource<Unit>(
        units.map(u => ({ id: u.id, label: u.label, auxiliaryData: { path: u.path.join(' › ') } })),
      ),
    [units],
  );
  const key = isNew ? NEW : (entry?.id ?? null);
  useEffect(() => {
    const when = entry?.time;
    setTitle(entry?.title ?? '');
    setText(entry?.text ?? '');
    setLinkLabel(entry?.link?.label ?? '');
    setLinkHref(entry?.link?.href ?? '');
    setKind(when?.kind ?? 'yearly');
    setOn(when?.kind === 'date' ? when.on : undefined);
    setFrom(when?.kind === 'period' ? when.from : undefined);
    setTo(when?.kind === 'period' ? when.to : undefined);
    setMonth(when?.kind === 'yearly' ? when.month : 1);
    setDay(when && 'day' in when ? when.day : 1);
    setDays(when && 'days' in when ? when.days : 14);
    setLead(entry?.showDaysBefore ?? 14);
    setWeight(entry?.focus ? 'focus' : 'list');
    setScope(entry && entry.audience.unitId !== null ? 'unit' : 'all');
    const held = entry?.audience.unitId ? units.find(u => u.id === entry.audience.unitId) : undefined;
    setUnit(held ? { id: held.id, label: held.label, auxiliaryData: { path: held.path.join(' › ') } } : null);
    readAt.current = entry?.revision ?? 0;
    setTried(false);
    setRemoving(false);
    save.reset();
    // The frame stays mounted between entries and keeps where its fields were scrolled to: an opened entry starts at
    // its first field.
    if (key) titleField.current?.scrollIntoView({ block: 'center' });
    // Filled once per opened entry: a refetch of the list while the dialog is open must not undo what is being typed.
  }, [key]);
  const recurring = kind === 'monthly' || kind === 'quarterly' || kind === 'yearly';
  const daysMax = recurring ? YEAR_PLAN_DAYS_MAX[kind] : 0;
  const trimmedTitle = title.trim();
  const trimmedLabel = linkLabel.trim();
  const trimmedHref = linkHref.trim();
  const titleProblem = !trimmedTitle
    ? 'Skriv en rubrik.'
    : trimmedTitle.length > YEAR_PLAN_TITLE_MAX
      ? `Högst ${YEAR_PLAN_TITLE_MAX} tecken.`
      : null;
  const textProblem = text.trim().length > YEAR_PLAN_TEXT_MAX ? `Högst ${YEAR_PLAN_TEXT_MAX} tecken.` : null;
  const linkLabelProblem =
    trimmedHref && !trimmedLabel
      ? 'Skriv länkens text.'
      : trimmedLabel.length > YEAR_PLAN_LINK_LABEL_MAX
        ? `Högst ${YEAR_PLAN_LINK_LABEL_MAX} tecken.`
        : null;
  const linkHrefProblem =
    trimmedLabel && !trimmedHref
      ? 'Skriv länkens adress.'
      : trimmedHref.length > YEAR_PLAN_LINK_MAX
        ? `Högst ${YEAR_PLAN_LINK_MAX} tecken.`
        : trimmedHref && !yearPlanLinkOf(trimmedHref)
          ? 'Adressen ska börja med https:// eller, för en sida i Clew, med /.'
          : null;
  const onProblem = kind === 'date' && !on ? 'Välj ett datum.' : null;
  const fromProblem = kind === 'period' && !from ? 'Välj första dagen.' : null;
  const toProblem =
    kind !== 'period'
      ? null
      : !to
        ? 'Välj sista dagen.'
        : from && to < from
          ? 'Sista dagen kan inte vara före första dagen.'
          : null;
  const dayProblem = recurring && !wholeNumber(day, 1, 31) ? 'Ange en dag i månaden, 1 till 31.' : null;
  const daysProblem = recurring && !wholeNumber(days, 1, daysMax) ? `Ange antal hela dagar, 1 till ${daysMax}.` : null;
  const leadProblem = !wholeNumber(lead, 0, YEAR_PLAN_LEAD_DAYS_MAX)
    ? `Ange antal hela dagar, 0 till ${YEAR_PLAN_LEAD_DAYS_MAX}.`
    : null;
  const unitProblem = scope === 'unit' && !unit ? 'Välj en enhet.' : null;
  const problems: Array<[string | null, { current: HTMLElement | null }]> = [
    [titleProblem, titleField],
    [textProblem, textField],
    [linkLabelProblem, linkLabelField],
    [linkHrefProblem, linkHrefField],
    [onProblem, onField],
    [fromProblem, fromField],
    [toProblem, toField],
    [dayProblem, dayField],
    [daysProblem, daysField],
    [leadProblem, leadField],
    [unitProblem, unitField],
  ];
  const firstProblem = problems.find(([problem]) => problem);
  /** When the form says the entry is on, or null while a field of it does not hold. */
  const when: YearPlanTime | null =
    kind === 'date'
      ? on
        ? { kind, on }
        : null
      : kind === 'period'
        ? from && to && !toProblem
          ? { kind, from, to }
          : null
        : dayProblem || daysProblem
          ? null
          : kind === 'yearly'
            ? { kind, month, day: day!, days: days! }
            : { kind, day: day!, days: days! };
  const input: YearPlanEntryInput | null =
    !firstProblem && when
      ? {
          title: trimmedTitle,
          ...(text.trim() ? { text: text.trim() } : {}),
          ...(trimmedHref ? { link: { label: trimmedLabel, href: trimmedHref } } : {}),
          time: when,
          showDaysBefore: lead!,
          audience: { unitId: scope === 'unit' ? unit!.id : null },
          ...(weight === 'focus' ? { focus: true } : {}),
        }
      : null;
  // What only the whole entry can say (a day that does not exist, a period that is too long): said under the fields.
  const wholeProblem = input ? (yearPlanInputProblem(input) ?? null) : null;
  // Nothing is said until the list, and with it the server's day, has been read.
  const next = when && today ? yearPlanNext(when, today) : undefined;
  const nextLine =
    !when || !today
      ? ''
      : !next
        ? 'Dagen har passerat, så posten visas inte för någon.'
        : `Nästa tillfälle: ${yearPlanSpanText(next)}.${
            leadProblem
              ? ''
              : ` Hem visar posten från ${yearPlanSpanText({ from: yearPlanAddDays(next.from, -lead!), to: yearPlanAddDays(next.from, -lead!) })}.`
          }${weight === 'focus' ? ' Medan den pågår lyfts den överst på Hem.' : ''}`;
  const status = (problem: string | null) =>
    tried && problem ? { status: { type: 'error' as const, message: problem } } : {};
  const onOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) onClose();
  };
  const submit = async () => {
    if (save.busy) return;
    if (firstProblem || !input || wholeProblem) {
      setTried(true);
      firstProblem?.[1].current?.focus();
      return;
    }
    await save.run(async () => {
      if (entry) await api.admin.changeYearPlanEntry(entry.id, readAt.current, input);
      else await api.admin.createYearPlanEntry(input);
      onClose();
      return entry ? `${input.title} är ändrad.` : `${input.title} finns nu i årshjulet.`;
    });
  };
  const remove = async () => {
    if (save.busy || !entry) return;
    if (!removing) {
      setRemoving(true);
      return;
    }
    await save.run(async () => {
      await api.admin.removeYearPlanEntry(entry.id, readAt.current);
      onClose();
      return `${entry.title} är borttagen ur årshjulet.`;
    });
  };
  return (
    <Dialog
      isOpen={open}
      onOpenChange={onOpenChange}
      width={560}
      purpose="form"
      variant={mobile ? 'fullscreen' : 'standard'}
    >
      <DialogFrame
        header={
          <DialogHeader
            title={isNew ? 'Lägg till post' : 'Ändra post'}
            subtitle={entry?.title}
            onOpenChange={onOpenChange}
          />
        }
        error={save.error ?? (tried ? wholeProblem : null)}
        secondary={
          entry ? (
            <HStack gap={2}>
              <Button
                size="sm"
                variant="secondary"
                label={removing ? 'Ja, ta bort' : 'Ta bort'}
                isDisabled={save.busy}
                onClick={() => void remove()}
              />
              {removing && <Button size="sm" variant="ghost" label="Behåll" onClick={() => setRemoving(false)} />}
            </HStack>
          ) : undefined
        }
        primary={
          <>
            <Button size="sm" variant="ghost" label="Avbryt" onClick={onClose} />
            <Button size="sm" variant="primary" label="Spara" isLoading={save.busy} onClick={() => void submit()} />
          </>
        }
      >
        <VStack gap={3}>
          <FormLayout direction="vertical" defaultOptionality="required">
            <TextInput
              ref={titleField}
              label="Rubrik"
              description="Som chefen läser den på Hem, till exempel Löneöversyn."
              value={title}
              onChange={setTitle}
              autoComplete="off"
              {...status(titleProblem)}
            />
            <TextArea
              ref={textField}
              label="Text"
              description="En eller två meningar om vad som ska göras."
              isOptional
              rows={3}
              value={text}
              onChange={setText}
              {...status(textProblem)}
            />
            <TextInput
              ref={linkLabelField}
              label="Länkens text"
              description="Till exempel Öppna löneöversynen. Lämna tomt om posten inte har någon länk."
              isOptional
              value={linkLabel}
              onChange={setLinkLabel}
              autoComplete="off"
              {...status(linkLabelProblem)}
            />
            <TextInput
              ref={linkHrefField}
              label="Länkens adress"
              description="En adress som börjar med https://, eller en sida i Clew som börjar med /."
              isOptional
              type="url"
              value={linkHref}
              onChange={setLinkHref}
              autoComplete="off"
              {...status(linkHrefProblem)}
            />
            <Selector
              label="När"
              options={YEAR_PLAN_TIME_KINDS.map(k => ({ value: k, label: kindLabel[k] }))}
              value={kind}
              onChange={value => {
                if (value) setKind(value as YearPlanTimeKind);
              }}
              presentation="adaptive"
            />
            {kind === 'date' && (
              <DateInput ref={onField} label="Datum" value={on as never} onChange={setOn} {...status(onProblem)} />
            )}
            {kind === 'period' && (
              <DateInput
                ref={fromField}
                label="Första dagen"
                value={from as never}
                onChange={setFrom}
                {...status(fromProblem)}
              />
            )}
            {kind === 'period' && (
              <DateInput
                ref={toField}
                label="Sista dagen"
                value={to as never}
                onChange={setTo}
                {...(from ? { min: from as never } : {})}
                {...status(toProblem)}
              />
            )}
            {kind === 'yearly' && (
              <Selector
                label="Månad"
                options={MONTHS.map((label, i) => ({ value: String(i + 1), label }))}
                value={String(month)}
                onChange={value => {
                  if (value) setMonth(Number(value));
                }}
                presentation="adaptive"
              />
            )}
            {recurring && (
              <NumberInput
                ref={dayField}
                label={kind === 'quarterly' ? 'Dag i kvartalets första månad' : 'Dag i månaden'}
                description="Har månaden inte dagen räknas dess sista dag: den 31:a blir den 30:e i april."
                value={day}
                onChange={setDay}
                min={1}
                max={31}
                isIntegerOnly
                isWheelEnabled={false}
                {...status(dayProblem)}
              />
            )}
            {recurring && (
              <NumberInput
                ref={daysField}
                label="Pågår i"
                units="dagar"
                description="Första dagen räknas."
                value={days}
                onChange={setDays}
                min={1}
                max={daysMax}
                isIntegerOnly
                isWheelEnabled={false}
                {...status(daysProblem)}
              />
            )}
            <NumberInput
              ref={leadField}
              label="Visas på Hem"
              units="dagar före start"
              description="0 visar posten från dess första dag."
              value={lead}
              onChange={setLead}
              min={0}
              max={YEAR_PLAN_LEAD_DAYS_MAX}
              isIntegerOnly
              isWheelEnabled={false}
              {...status(leadProblem)}
            />
            <Selector
              label="Posten är"
              options={[
                { value: 'list', label: 'Något att känna till' },
                { value: 'focus', label: 'Något chefen ska göra' },
              ]}
              value={weight}
              onChange={value => {
                if (value) setWeight(value as Weight);
              }}
              presentation="adaptive"
            />
            <Selector
              label="Gäller"
              options={[
                { value: 'all', label: 'Alla chefer' },
                { value: 'unit', label: 'Chefer i en förvaltning eller enhet' },
              ]}
              value={scope}
              onChange={value => {
                if (value) setScope(value as Scope);
              }}
              presentation="adaptive"
            />
            {scope === 'unit' && (
              <Typeahead<Unit>
                ref={unitField}
                label="Enhet"
                description="Posten gäller cheferna i enheten och i alla enheter under den."
                placeholder="Sök enhet"
                searchSource={source}
                value={unit}
                onChange={setUnit}
                hasEntriesOnFocus
                debounceMs={0}
                emptySearchText="Ingen enhet heter så"
                renderItem={item => <TypeaheadItem item={item} description={item.auxiliaryData?.path} />}
                {...status(unitProblem)}
              />
            )}
          </FormLayout>
          {entry?.unitMissing && (
            <Text as="p" type="supporting">
              Enheten som posten gällde finns inte kvar i organisationen, så posten visas inte för någon. Välj en annan
              enhet eller Alla chefer.
            </Text>
          )}
          {/* One region, there from the start, so the line is spoken when the fields give it (4.1.3). */}
          <Text as="p" role="status">
            {removing ? `Posten tas bort för alla den gäller. Tryck Ja, ta bort för att ta bort den.` : nextLine}
          </Text>
        </VStack>
      </DialogFrame>
    </Dialog>
  );
}

/** One entry of the preview as its row reads: when, how far off, for whom, and that Hem lifts it while it is on. */
const previewLine = (item: YearPlanItem) =>
  [
    yearPlanSpanText(item),
    yearPlanDaysText(item),
    item.unitLabel ? `Chefer i ${item.unitLabel}` : 'Alla chefer',
    ...(item.focus && item.state === 'ongoing' ? ['Lyfts överst'] : []),
  ].join(DOT);

/**
 * What a manager reads on a day the administrator names (D168): Hem that day, as a manager of the chosen unit, or of
 * no unit an entry names. Asked of the server, which answers with the rules a manager's own read runs.
 */
function Preview({ units, today }: { units: readonly YearPlanUnit[]; today: string }) {
  const [day, setDay] = useState<string | undefined>(today);
  const [unit, setUnit] = useState<Unit | null>(null);
  const source = useMemo(
    () =>
      createStaticSource<Unit>(
        units.map(u => ({ id: u.id, label: u.label, auxiliaryData: { path: u.path.join(' › ') } })),
      ),
    [units],
  );
  const read = useQuery({
    ...adminQueries.yearPlanPreview({ today: day ?? today, unitId: unit?.id ?? null }),
    enabled: !!day,
  });
  const items = read.data?.now.items ?? [];
  const who = unit ? `en chef i ${unit.label}` : 'en chef';
  return (
    <Card padding={0}>
      <Toolbar
        label="Förhandsgranska"
        size="sm"
        dividers={['bottom']}
        startContent={
          <VStack gap={0}>
            <Text weight="semibold">Förhandsgranska</Text>
            <Text type="supporting">Vad Hem visar en chef en viss dag</Text>
          </VStack>
        }
      />
      <VStack gap={3} padding={3}>
        <FormLayout direction="horizontal">
          <DateInput label="Dag" value={day as never} onChange={setDay} />
          <Typeahead<Unit>
            label="Chef i"
            description="Lämna tomt för en chef som bara nås av det som gäller alla."
            placeholder="Sök enhet"
            searchSource={source}
            value={unit}
            onChange={setUnit}
            hasEntriesOnFocus
            hasClear
            debounceMs={0}
            emptySearchText="Ingen enhet heter så"
            renderItem={item => <TypeaheadItem item={item} description={item.auxiliaryData?.path} />}
          />
        </FormLayout>
        <Text as="p" role="status" type="supporting">
          {!day
            ? 'Välj en dag.'
            : read.isError
              ? errorMessage(read.error, 'Förhandsgranskningen kunde inte läsas.')
              : !read.data
                ? 'Hämtar …'
                : items.length === 0
                  ? `Hem visar inget ur årshjulet för ${who} den dagen.`
                  : `Hem visar ${items.length === 1 ? '1 post' : `${items.length} poster`} för ${who} den dagen.`}
        </Text>
      </VStack>
      {items.length > 0 && (
        <List aria-label="Vad Hem visar den dagen" hasDividers>
          {items.map(item => (
            <ListItem
              key={item.id}
              label={<Text weight="semibold">{item.title}</Text>}
              description={<Text type="supporting">{previewLine(item)}</Text>}
            />
          ))}
        </List>
      )}
    </Card>
  );
}

interface Row extends Record<string, unknown> {
  id: string;
  entry: YearPlanAdminEntry;
}

/**
 * Administration › Årshjul (D168): the entries of the year plan, each with when it is on, from when Hem shows it and
 * whose managers it is for, by the next occurrence. An entry's title is its way in: a link to its dialog over the list
 * (`?entry=<id>`, `new` for a new one), where it is changed or removed. Under the list, what Hem shows a manager on a
 * day the administrator names. Refused to an administrator without `admin.yearplan`; the administration's menu draws
 * this page's row only for one who holds it.
 */
export function AdminYearPlanPage({ user }: { user: SessionUser }) {
  usePageTitle('Årshjul');
  const mobile = useMediaQuery(mobileQuery);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const query = useQuery(adminQueries.yearPlan);
  const entries = query.data?.entries ?? [];
  const units = query.data?.units ?? [];
  const opened = params.get(ENTRY_PARAM);
  const editing = opened && opened !== NEW ? entries.find(e => e.id === opened) : undefined;
  const refused = query.error instanceof ApiError && query.error.status === 403;
  const error = query.isError && !refused ? errorMessage(query.error, 'Årshjulet kunde inte läsas.') : null;
  // Closing replaces the dialog's address, so Back never opens an entry's dialog again (D83 rule 8).
  const close = () => navigate(YEAR_PLAN_ADMIN_PATH, { replace: true });
  const name = (e: YearPlanAdminEntry) => (
    <Link href={entryHref(e.id)} weight="semibold" hasUnderline>
      {e.title}
    </Link>
  );
  const whenCell = (e: YearPlanAdminEntry) => (
    <VStack gap={0} hAlign="start">
      <Text>{yearPlanWhenText(e.time)}</Text>
      {nextWords(e) && (
        <Text type="supporting" color="secondary">
          {nextWords(e)}
        </Text>
      )}
    </VStack>
  );
  const columns = [
    {
      key: 'title',
      header: 'Post',
      width: proportional(3, { minWidth: 200 }),
      renderCell: (r: Row) => name(r.entry),
    },
    {
      key: 'when',
      header: 'När',
      width: proportional(3, { minWidth: 220 }),
      renderCell: (r: Row) => whenCell(r.entry),
    },
    {
      key: 'lead',
      header: 'Visas på Hem',
      width: pixel(170),
      renderCell: (r: Row) => (
        <VStack gap={0}>
          <Text>{leadWords(r.entry.showDaysBefore)}</Text>
          {r.entry.focus && (
            <Text type="supporting" color="secondary">
              {FOCUS_WORDS}
            </Text>
          )}
        </VStack>
      ),
    },
    {
      key: 'audience',
      header: 'Gäller',
      width: proportional(2, { minWidth: 180 }),
      renderCell: (r: Row) =>
        r.entry.unitMissing ? (
          <Badge variant="warning" label={audienceWords(r.entry)} />
        ) : (
          <Text>{audienceWords(r.entry)}</Text>
        ),
    },
  ];
  return (
    <AdminShell
      user={user}
      section="arshjul"
      title="Årshjul"
      meta={
        <Text as="p" type="supporting" color="secondary">
          Det som återkommer under året, till exempel löneöversyn och utvecklingssamtal. En post visas på Hem för de
          chefer den gäller medan den pågår, och från det antal dagar före start som du anger.
        </Text>
      }
      action={
        !refused && query.data ? <Button variant="primary" label="Lägg till post" href={entryHref(NEW)} /> : undefined
      }
      pending={query.isPending}
    >
      {error && (
        <Text as="p" role="alert" color="accent">
          {error}
        </Text>
      )}
      {refused && (
        <Card>
          <EmptyState
            headingLevel={2}
            title="Årshjulet är inte tillgängligt för dig"
            description={`${errorMessage(query.error, 'Du saknar behörighet för åtgärden.')} Årshjulet kräver behörigheten Administrera årshjulet.`}
          />
        </Card>
      )}
      {query.data && (
        <Card padding={0}>
          <Toolbar
            label="Poster"
            size="sm"
            dividers={['bottom']}
            startContent={
              <VStack gap={0}>
                <Text weight="semibold">Poster</Text>
                <Text type="supporting" role="status">
                  {entries.length === 0
                    ? 'Inga poster ännu'
                    : entries.length === 1
                      ? '1 post'
                      : `${entries.length} poster`}
                </Text>
              </VStack>
            }
          />
          {entries.length === 0 ? (
            <EmptyState
              isCompact
              headingLevel={2}
              title="Årshjulet är tomt"
              description="Lägg till det första som återkommer under året, så visas det på Hem för de chefer det gäller."
              actions={<Button label="Lägg till post" href={entryHref(NEW)} />}
            />
          ) : mobile ? (
            <List aria-label="Årshjulets poster" hasDividers>
              {entries.map(e => (
                <ListItem
                  key={e.id}
                  label={name(e)}
                  description={
                    <Text type="supporting">
                      {[
                        yearPlanWhenText(e.time),
                        nextWords(e),
                        leadWords(e.showDaysBefore),
                        e.focus ? FOCUS_WORDS : '',
                        audienceWords(e),
                      ]
                        .filter(Boolean)
                        .join(DOT)}
                    </Text>
                  }
                />
              ))}
            </List>
          ) : (
            <Table<Row>
              aria-label="Årshjulets poster"
              data={entries.map(e => ({ id: e.id, entry: e }))}
              idKey="id"
              columns={columns}
              density="balanced"
            />
          )}
        </Card>
      )}
      {query.data && entries.length > 0 && <Preview units={units} today={query.data.today} />}
      <EntryDialog
        entry={editing}
        isNew={opened === NEW}
        units={units}
        today={query.data?.today ?? ''}
        onClose={close}
      />
    </AdminShell>
  );
}
