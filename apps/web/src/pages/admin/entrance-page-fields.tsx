import { useEffect, useState, type ReactNode } from 'react';
import {
  ENTRANCE_ANSWERS_MAX,
  ENTRANCE_BLOCK_TEXT_MAX,
  ENTRANCE_BLOCK_TITLE_MAX,
  ENTRANCE_CARD_FIGURE_MAX,
  ENTRANCE_CARDS_MAX,
  ENTRANCE_CHECKLIST_GROUPS_MAX,
  ENTRANCE_CHECKLIST_ITEMS_MAX,
  ENTRANCE_CHOICES_MAX,
  ENTRANCE_COPY_MAX,
  ENTRANCE_HEADING_MAX,
  ENTRANCE_LINE_MAX,
  ENTRANCE_LINK_NAME_MAX,
  ENTRANCE_ADDRESS_MAX,
  ENTRANCE_OUTCOMES_MAX,
  ENTRANCE_OWNER_MAX,
  ENTRANCE_PAGE_TITLE_MAX,
  ENTRANCE_PART_SHORT_MAX,
  ENTRANCE_QUESTIONS_MAX,
  ENTRANCE_SLUG_MAX,
  ENTRANCE_TEXT_MAX,
  type EntranceDocument,
  type EntranceItemCheck,
  type EntranceItemState,
  type EntrancePage,
  type EntrancePageCard,
  type EntrancePageEntry,
} from '@clew/contracts/entrances';
import {
  Badge,
  Banner,
  Button,
  CheckboxInput,
  Dialog,
  DialogHeader,
  Divider,
  DropdownMenu,
  FormLayout,
  HStack,
  Icon,
  IconButton,
  NumberInput,
  PlusIcon,
  RadioList,
  RadioListItem,
  Selector,
  StackItem,
  Text,
  TextArea,
  TextInput,
  TrashIcon,
  VStack,
} from '@clew/ui';
import { DialogFrame } from '../../components/shell/dialog-frame';
import { cardOffersHref } from './entrance-address';
import { browserBytes, isAddress, keysOf, lineOf, newKey, pageItem } from './entrance-draft';
import {
  ADDRESS_WORDS,
  KIND_NAME,
  LAYOUT_WORDS,
  SLUG_WORDS,
  TONE_WORDS,
  cardName,
  moveById,
  newOutcome,
  outcomeReachWords,
  withScoring,
  type Entry,
  type FieldProblem,
} from './entrance-page-draft';
import { STOPPED } from './entrance-save';
import { KIND_WORD, OWNER_HELP, STATE_CHOICES, STATE_HELP } from './entrance-words';

/**
 * The second tab of the page editor, Egenskaper (D165 step 2; canvas board 17): the selected entry's fields, written per
 * kind with Astryx inputs, and the page's own when nothing is selected. A field edits the editor's copy of the entry,
 * which the canvas draws at once; typing saves nothing. The copy is saved, as one change of the entrance's draft, when
 * the field is left (`commit`), or at once for a choice (a tone, a layout, a right answer, a move of a row: `set`). The
 * browser's check and the server's refusal are placed on the field they are about (`problem`), and the copy stays
 * what was written until it is saved.
 */

/** What every kind's fields are given: the copy, its problem, and the three ways a field changes it. */
export interface FieldsProps<E extends EntrancePageEntry = EntrancePageEntry> {
  entry: E;
  problem: FieldProblem | undefined;
  /** A conflict stopped the page: every field is disabled as Astryx disables, and says why. */
  stopped: boolean;
  /** The copy changed by typing; nothing is saved. */
  edit: (next: E, field: string) => void;
  /** The field is left: the copy is checked and saved. */
  commit: (field: string) => void;
  /** A choice: the copy changed and saved at once, and the focus sent to the element named when it is drawn. */
  set: (next: E, field: string, focus?: string) => void;
  /** A new id within the page, for a new row. */
  id: (prefix: string) => string;
}
/** What the fields of a group of cards and of a contact person need of the page and the entrance. */
export interface FieldsContext {
  slug: string;
  document: EntranceDocument;
  page: EntrancePage;
  checks: Readonly<Record<string, EntranceItemCheck>>;
  /** The directory's positions by code, from its `position:` groups, for a contact person's role. */
  positions: ReadonlyArray<{ code: string; label: string }>;
}

/** The Markdown rule, said briefly under every field that takes Markdown. */
export const MARKDOWN_RULE =
  'Skrivs i Markdown. Länkar får gå till https://, http://, mailto: eller en sida i Clew. Inga bilder, ingen HTML, inga listor med rutor att kryssa i (de görs med en checklista) och inga rubriker på nivå 1 och 2 (de görs med en ny del).';
const status = (problem: FieldProblem | undefined, field: string) =>
  problem?.field === field ? { type: 'error' as const, message: problem.message } : undefined;
const disabled = (stopped: boolean) => (stopped ? { isDisabled: true, disabledMessage: STOPPED } : {});
/** An id an element of the fields has, for the focus to go to: a row's button, a new row's first field. */
export const fieldId = (...parts: string[]) => `page-field-${parts.join('-')}`;

/** A line of text: a title, a label, a name. */
function Line({
  label,
  value,
  max,
  field,
  props,
  description,
  optional = false,
  id,
  onChange,
}: {
  label: string;
  value: string;
  max: number;
  field: string;
  props: Pick<FieldsProps, 'problem' | 'stopped' | 'commit'>;
  description?: string;
  optional?: boolean;
  id?: string;
  onChange: (value: string) => void;
}) {
  return (
    <TextInput
      label={label}
      value={value}
      onChange={v => onChange(v.slice(0, max))}
      onBlur={() => props.commit(field)}
      onEnter={() => props.commit(field)}
      {...(description ? { description } : {})}
      {...(optional ? { isOptional: true } : { isRequired: true })}
      {...(id ? { id } : {})}
      autoComplete="off"
      status={status(props.problem, field)}
      {...disabled(props.stopped)}
    />
  );
}
/** Text of several lines: Markdown with its rule under it, or plain text. */
function Prose({
  label,
  value,
  max,
  field,
  props,
  markdown = true,
  description,
  optional = false,
  rows = 4,
  onChange,
}: {
  label: string;
  value: string;
  max: number;
  field: string;
  props: Pick<FieldsProps, 'problem' | 'stopped' | 'commit'>;
  markdown?: boolean;
  description?: string;
  optional?: boolean;
  rows?: number;
  onChange: (value: string) => void;
}) {
  const said = description ?? (markdown ? MARKDOWN_RULE : undefined);
  return (
    <TextArea
      label={label}
      value={value}
      rows={rows}
      onChange={v => onChange(v.slice(0, max))}
      onBlur={() => props.commit(field)}
      {...(said ? { description: said } : {})}
      {...(optional ? { isOptional: true } : { isRequired: true })}
      {...(max > ENTRANCE_BLOCK_TEXT_MAX ? { maxLength: max } : {})}
      status={status(props.problem, field)}
      {...disabled(props.stopped)}
    />
  );
}
/** A problem about a group of rows rather than one field: said under the group, where its rows are. */
function GroupProblem({ problem, field }: { problem: FieldProblem | undefined; field: string }) {
  return problem?.field === field ? (
    <Text as="p" color="accent">
      {problem.message}
    </Text>
  ) : null;
}

/**
 * Rows of a block's own (cards, a checklist's groups and points, a chooser's choices, questions, answers, outcomes):
 * each with its name over its fields, moved up and down and removed by its buttons, never by dragging, and one added
 * last with the button under them. A move keeps the focus on the button pressed, which moves with its row; a removal
 * gives it to the row after, or the button that adds.
 */
function Rows<T extends { id: string }>({
  label,
  rows,
  name,
  min,
  max,
  add,
  stopped,
  onChange,
  children,
}: {
  /** The group's name: "Kort", "Val". */
  label: string;
  rows: readonly T[];
  /** A row's name, for its heading and its buttons: "Kort 2". */
  name: (row: T, index: number) => string;
  min: number;
  max: number;
  /** The words of the button that adds a row, and the row it adds; or a control of the caller's own. */
  add?: { label: string; row: () => T } | { control: ReactNode };
  stopped: boolean;
  onChange: (rows: T[], focus?: string) => void;
  children: (row: T, index: number) => ReactNode;
}) {
  const addId = fieldId(label, 'add');
  return (
    <VStack gap={3} role="group" aria-label={label}>
      {rows.map((row, i) => {
        const named = name(row, i);
        const move = (to: number, button: 'up' | 'down') =>
          onChange(moveById(rows, row.id, to), fieldId(row.id, button));
        return (
          <VStack key={row.id} gap={3}>
            {i > 0 && <Divider />}
            <HStack gap={2} vAlign="center" justify="between">
              <Text weight="semibold">{named}</Text>
              <HStack gap={0} vAlign="center">
                <IconButton
                  id={fieldId(row.id, 'up')}
                  variant="ghost"
                  size="sm"
                  label={`Flytta upp ${named}`}
                  tooltip={stopped ? STOPPED : 'Flytta upp'}
                  icon={<Icon icon="arrowUp" size="sm" />}
                  isDisabled={stopped || i === 0}
                  onClick={() => move(i - 1, 'up')}
                />
                <IconButton
                  id={fieldId(row.id, 'down')}
                  variant="ghost"
                  size="sm"
                  label={`Flytta ned ${named}`}
                  tooltip={stopped ? STOPPED : 'Flytta ned'}
                  icon={<Icon icon="arrowDown" size="sm" />}
                  isDisabled={stopped || i === rows.length - 1}
                  onClick={() => move(i + 1, 'down')}
                />
                <IconButton
                  id={fieldId(row.id, 'remove')}
                  variant="ghost"
                  size="sm"
                  label={`Ta bort ${named}`}
                  tooltip={stopped ? STOPPED : rows.length <= min ? `Det behövs minst ${min}.` : 'Ta bort'}
                  icon={<Icon icon={TrashIcon} size="sm" />}
                  isDisabled={stopped || rows.length <= min}
                  onClick={() => {
                    const next = rows[i + 1] ?? rows[i - 1];
                    onChange(
                      rows.filter(r => r.id !== row.id),
                      next ? fieldId(next.id, 'remove') : addId,
                    );
                  }}
                />
              </HStack>
            </HStack>
            {children(row, i)}
          </VStack>
        );
      })}
      {add && 'control' in add
        ? add.control
        : add &&
          rows.length < max && (
            <HStack>
              <Button
                id={addId}
                size="sm"
                variant="secondary"
                label={add.label}
                icon={<Icon icon={PlusIcon} size="sm" />}
                isDisabled={stopped}
                {...(stopped ? { tooltip: STOPPED } : {})}
                onClick={() => {
                  const row = add.row();
                  onChange([...rows, row], fieldId(row.id, 'first'));
                }}
              />
            </HStack>
          )}
    </VStack>
  );
}

// --- The page's own fields -----------------------------------------------------------------------------------------

export interface PageCopy {
  title: string;
  line: string;
  slug: string;
}
/**
 * The page's title, the line under it and its address, when no block is selected. The address may be changed, as the
 * contract and the server allow; once the entrance is published, a change of a published page's address leaves the
 * old address answering as one nobody made, and the field says so.
 */
export function PageFields({
  copy,
  entrance,
  published,
  problem,
  stopped,
  edit,
  commit,
}: {
  copy: PageCopy;
  entrance: string;
  published: boolean;
  problem: FieldProblem | undefined;
  stopped: boolean;
  edit: (next: PageCopy, field: string) => void;
  commit: (field: string) => void;
}) {
  const props = { problem, stopped, commit };
  return (
    <FormLayout>
      <Line
        label="Rubrik"
        value={copy.title}
        max={ENTRANCE_PAGE_TITLE_MAX}
        field="title"
        props={props}
        id={fieldId('page', 'first')}
        onChange={title => edit({ ...copy, title }, 'title')}
      />
      <Line
        label="Rad under rubriken"
        description="Visas under sidans rubrik och på kortet som leder till sidan."
        value={copy.line}
        max={ENTRANCE_LINE_MAX}
        field="line"
        optional
        props={props}
        onChange={line => edit({ ...copy, line }, 'line')}
      />
      <TextInput
        label="Adress"
        description={`Sidan nås på /entrances/${entrance}/${copy.slug || '…'}. ${SLUG_WORDS}${published ? ' Ändrar du adressen på en sida som är publicerad slutar den gamla adressen att fungera när du publicerar.' : ''}`}
        value={copy.slug}
        onChange={slug => edit({ ...copy, slug: slug.slice(0, ENTRANCE_SLUG_MAX) }, 'slug')}
        onBlur={() => commit('slug')}
        onEnter={() => commit('slug')}
        isRequired
        autoComplete="off"
        autoCapitalize="none"
        hasAutoCorrect={false}
        hasSpellCheck={false}
        status={status(problem, 'slug')}
        {...disabled(stopped)}
      />
    </FormLayout>
  );
}

// --- One entry's fields --------------------------------------------------------------------------------------------

/** The selected entry's fields, by its kind. */
export function EntryFields({ context, ...props }: FieldsProps & { context: FieldsContext }) {
  const { entry } = props;
  switch (entry.kind) {
    case 'part':
      return <PartFields {...(props as FieldsProps<Entry<'part'>>)} />;
    case 'text':
      return <TextFields {...(props as FieldsProps<Entry<'text'>>)} />;
    case 'notice':
      return <NoticeFields {...(props as FieldsProps<Entry<'notice'>>)} />;
    case 'cards':
      return <CardsFields {...(props as FieldsProps<Entry<'cards'>>)} context={context} />;
    case 'comparison':
      return <ComparisonFields {...(props as FieldsProps<Entry<'comparison'>>)} />;
    case 'checklist':
      return <ChecklistFields {...(props as FieldsProps<Entry<'checklist'>>)} />;
    case 'chooser':
      return <ChooserFields {...(props as FieldsProps<Entry<'chooser'>>)} />;
    case 'questions':
      return <QuestionsFields {...(props as FieldsProps<Entry<'questions'>>)} />;
    case 'copy':
      return <CopyFields {...(props as FieldsProps<Entry<'copy'>>)} />;
    case 'contact':
      return <ContactFields {...(props as FieldsProps<Entry<'contact'>>)} context={context} />;
    case 'files':
    case 'assistant':
      return (
        <Text as="p" color="accent">
          {props.problem?.message ?? `${KIND_NAME[entry.kind]} kan inte läggas på en sida ännu.`}
        </Text>
      );
  }
}

function PartFields(props: FieldsProps<Entry<'part'>>) {
  const { entry, edit } = props;
  return (
    <FormLayout>
      <Line
        label="Rubrik"
        value={entry.heading}
        max={ENTRANCE_HEADING_MAX}
        field="heading"
        props={props}
        id={fieldId(entry.id, 'first')}
        onChange={heading => edit({ ...entry, heading }, 'heading')}
      />
      <Line
        label="Kort namn"
        description={`Namnet i sidans egen meny, högst ${ENTRANCE_PART_SHORT_MAX} tecken.`}
        value={entry.short}
        max={ENTRANCE_PART_SHORT_MAX}
        field="short"
        props={props}
        onChange={short => edit({ ...entry, short }, 'short')}
      />
    </FormLayout>
  );
}

function TextFields(props: FieldsProps<Entry<'text'>>) {
  const { entry, edit } = props;
  return (
    <FormLayout>
      <Prose
        label="Text"
        value={entry.text}
        max={ENTRANCE_TEXT_MAX}
        rows={12}
        field="text"
        props={props}
        onChange={text => edit({ ...entry, text }, 'text')}
      />
    </FormLayout>
  );
}

function NoticeFields(props: FieldsProps<Entry<'notice'>>) {
  const { entry, edit, set } = props;
  return (
    <FormLayout>
      <Selector
        label="Ton"
        options={(Object.keys(TONE_WORDS) as Array<keyof typeof TONE_WORDS>).map(value => ({
          value,
          label: TONE_WORDS[value],
        }))}
        value={entry.tone}
        onChange={tone => tone && set({ ...entry, tone: tone as keyof typeof TONE_WORDS }, 'tone')}
        {...disabled(props.stopped)}
      />
      <Line
        label="Rubrik"
        value={entry.title}
        max={ENTRANCE_BLOCK_TITLE_MAX}
        field="title"
        props={props}
        id={fieldId(entry.id, 'first')}
        onChange={title => edit({ ...entry, title }, 'title')}
      />
      <Prose
        label="Text"
        value={entry.text ?? ''}
        max={ENTRANCE_BLOCK_TEXT_MAX}
        field="text"
        optional
        props={props}
        onChange={text => edit({ ...entry, text }, 'text')}
      />
    </FormLayout>
  );
}

function ComparisonFields(props: FieldsProps<Entry<'comparison'>>) {
  const { entry, edit, set } = props;
  const column = (i: number, change: Partial<Entry<'comparison'>['columns'][number]>) =>
    ({ ...entry, columns: entry.columns.map((c, j) => (j === i ? { ...c, ...change } : c)) }) as Entry<'comparison'>;
  return (
    <VStack gap={4}>
      {entry.columns.map((c, i) => (
        <VStack key={i} gap={3} role="group" aria-label={`Kolumn ${i + 1}`}>
          {i > 0 && <Divider />}
          <Text weight="semibold">{`Kolumn ${i + 1}`}</Text>
          <FormLayout>
            <Line
              label="Rubrik"
              value={c.title}
              max={80}
              field={`columns.${i}.title`}
              props={props}
              {...(i === 0 ? { id: fieldId(entry.id, 'first') } : {})}
              onChange={title => edit(column(i, { title }), `columns.${i}.title`)}
            />
            <Selector
              label="Markering"
              options={[
                { value: 'none', label: 'Ingen' },
                // The reader's own words for the marks (`comparison-block.tsx`), which never name a colour.
                { value: 'good', label: 'Bra' },
                { value: 'bad', label: 'Inte bra' },
              ]}
              value={c.mark ?? 'none'}
              onChange={mark => {
                const { mark: _m, ...rest } = c;
                set(
                  {
                    ...entry,
                    columns: entry.columns.map((x, j) =>
                      j === i ? (mark === 'good' || mark === 'bad' ? { ...rest, mark } : rest) : x,
                    ),
                  } as Entry<'comparison'>,
                  `columns.${i}.mark`,
                );
              }}
              {...disabled(props.stopped)}
            />
            <Prose
              label="Text"
              value={c.text}
              max={ENTRANCE_BLOCK_TEXT_MAX}
              field={`columns.${i}.text`}
              props={props}
              onChange={text => edit(column(i, { text }), `columns.${i}.text`)}
            />
          </FormLayout>
        </VStack>
      ))}
    </VStack>
  );
}

function ChecklistFields(props: FieldsProps<Entry<'checklist'>>) {
  const { entry, edit, set, id, stopped } = props;
  type Group = Entry<'checklist'>['groups'][number];
  const group = (g: Group, change: Partial<Group>) =>
    ({ ...entry, groups: entry.groups.map(x => (x.id === g.id ? { ...x, ...change } : x)) }) as Entry<'checklist'>;
  return (
    <Rows<Group>
      label="Grupper"
      rows={entry.groups}
      name={(_, i) => `Grupp ${i + 1}`}
      min={1}
      max={ENTRANCE_CHECKLIST_GROUPS_MAX}
      stopped={stopped}
      add={{
        label: 'Ny grupp',
        row: () => ({ id: id('group'), title: 'Ny grupp', items: [{ id: id('point'), label: 'Ny punkt' }] }),
      }}
      onChange={(groups, focus) => set({ ...entry, groups }, 'groups', focus)}
    >
      {(g, gi) => (
        <VStack gap={3}>
          <FormLayout>
            <Line
              label="Rubrik"
              value={g.title}
              max={ENTRANCE_BLOCK_TITLE_MAX}
              field={`groups.${g.id}.title`}
              props={props}
              id={fieldId(gi === 0 ? entry.id : g.id, 'first')}
              onChange={title => edit(group(g, { title }), `groups.${g.id}.title`)}
            />
          </FormLayout>
          <Rows<Group['items'][number]>
            label={`Punkter i grupp ${gi + 1}`}
            rows={g.items}
            name={(_, i) => `Punkt ${i + 1} i grupp ${gi + 1}`}
            min={1}
            max={ENTRANCE_CHECKLIST_ITEMS_MAX}
            stopped={stopped}
            add={{ label: 'Ny punkt', row: () => ({ id: id('point'), label: 'Ny punkt' }) }}
            onChange={(items, focus) => set(group(g, { items }), `groups.${g.id}.items`, focus)}
          >
            {item => (
              <FormLayout>
                <Line
                  label="Punkt"
                  value={item.label}
                  max={ENTRANCE_BLOCK_TITLE_MAX}
                  field={`groups.${g.id}.items.${item.id}.label`}
                  props={props}
                  id={fieldId(item.id, 'first')}
                  onChange={label =>
                    edit(
                      group(g, { items: g.items.map(x => (x.id === item.id ? { ...x, label } : x)) }),
                      `groups.${g.id}.items.${item.id}.label`,
                    )
                  }
                />
                <Line
                  label="Rad under punkten"
                  value={item.description ?? ''}
                  max={500}
                  field={`groups.${g.id}.items.${item.id}.description`}
                  optional
                  props={props}
                  onChange={description =>
                    edit(
                      group(g, { items: g.items.map(x => (x.id === item.id ? { ...x, description } : x)) }),
                      `groups.${g.id}.items.${item.id}.description`,
                    )
                  }
                />
              </FormLayout>
            )}
          </Rows>
        </VStack>
      )}
    </Rows>
  );
}

function ChooserFields(props: FieldsProps<Entry<'chooser'>>) {
  const { entry, edit, set, id, stopped } = props;
  type Option = Entry<'chooser'>['options'][number];
  const option = (o: Option, change: Partial<Option>) =>
    ({ ...entry, options: entry.options.map(x => (x.id === o.id ? { ...x, ...change } : x)) }) as Entry<'chooser'>;
  return (
    <VStack gap={4}>
      <FormLayout>
        <Line
          label="Vad läsaren väljer"
          value={entry.question}
          max={ENTRANCE_BLOCK_TITLE_MAX}
          field="question"
          props={props}
          id={fieldId(entry.id, 'first')}
          onChange={question => edit({ ...entry, question }, 'question')}
        />
        <Selector
          label="Visas som"
          options={[
            { value: 'list', label: 'En lista att välja i' },
            { value: 'tabs', label: 'Flikar' },
          ]}
          value={entry.as ?? 'list'}
          onChange={as => {
            const { as: _a, ...rest } = entry;
            set(as === 'tabs' ? { ...rest, as } : rest, 'as');
          }}
          {...disabled(stopped)}
        />
      </FormLayout>
      <Rows<Option>
        label="Val"
        rows={entry.options}
        name={(_, i) => `Val ${i + 1}`}
        min={2}
        max={ENTRANCE_CHOICES_MAX}
        stopped={stopped}
        add={{
          label: 'Nytt val',
          row: () => ({ id: id('option'), label: 'Nytt val', text: 'Det här gäller för valet.' }),
        }}
        onChange={(options, focus) => set({ ...entry, options }, 'options', focus)}
      >
        {o => (
          <FormLayout>
            <Line
              label="Namn"
              value={o.label}
              max={ENTRANCE_BLOCK_TITLE_MAX}
              field={`options.${o.id}.label`}
              props={props}
              id={fieldId(o.id, 'first')}
              onChange={label => edit(option(o, { label }), `options.${o.id}.label`)}
            />
            <Line
              label="Rubrik över det som gäller"
              value={o.title ?? ''}
              max={ENTRANCE_BLOCK_TITLE_MAX}
              field={`options.${o.id}.title`}
              optional
              props={props}
              onChange={title => edit(option(o, { title }), `options.${o.id}.title`)}
            />
            <Prose
              label="Det som gäller"
              value={o.text}
              max={ENTRANCE_BLOCK_TEXT_MAX}
              field={`options.${o.id}.text`}
              props={props}
              onChange={text => edit(option(o, { text }), `options.${o.id}.text`)}
            />
          </FormLayout>
        )}
      </Rows>
    </VStack>
  );
}

function QuestionsFields(props: FieldsProps<Entry<'questions'>>) {
  const { entry, edit, set, id, stopped, problem } = props;
  type Question = Entry<'questions'>['questions'][number];
  type Answer = Question['answers'][number];
  type Outcome = Entry<'questions'>['outcomes'][number];
  const test = entry.scoring === 'correct';
  const reach = outcomeReachWords(entry);
  const question = (q: Question, change: Partial<Question>) =>
    ({
      ...entry,
      questions: entry.questions.map(x => (x.id === q.id ? { ...x, ...change } : x)),
    }) as Entry<'questions'>;
  const answer = (q: Question, a: Answer, next: Answer) =>
    question(q, { answers: q.answers.map(x => (x.id === a.id ? next : x)) });
  const outcome = (o: Outcome, next: Outcome) =>
    ({ ...entry, outcomes: entry.outcomes.map(x => (x.id === o.id ? next : x)) }) as Entry<'questions'>;
  const outcomeOptions = [
    { value: 'sum', label: 'Summan avgör' },
    ...entry.outcomes.map((o, i) => ({ value: o.id, label: o.title || `Utfall ${i + 1}` })),
  ];
  return (
    <VStack gap={4}>
      <FormLayout>
        <Line
          label="Rubrik"
          value={entry.title ?? ''}
          max={ENTRANCE_BLOCK_TITLE_MAX}
          field="title"
          optional
          props={props}
          id={fieldId(entry.id, 'first')}
          onChange={title => edit({ ...entry, title }, 'title')}
        />
        <Selector
          label="Hur svaren räknas"
          description={
            test
              ? 'Ett test: varje fråga har ett rätt svar, och resultatet är hur många som är rätt.'
              : 'En bedömning: varje svar ger poäng, och utfallet är det vars intervall summan hamnar i, om inte ett svar leder till ett eget utfall.'
          }
          options={[
            { value: 'correct', label: 'Rätt svar, ett test' },
            { value: 'points', label: 'Poäng, en bedömning' },
          ]}
          value={entry.scoring}
          onChange={scoring => scoring && set(withScoring(entry, scoring as 'correct' | 'points', id), 'scoring')}
          {...disabled(stopped)}
        />
      </FormLayout>
      <Rows<Question>
        label="Frågor"
        rows={entry.questions}
        name={(_, i) => `Fråga ${i + 1}`}
        min={1}
        max={ENTRANCE_QUESTIONS_MAX}
        stopped={stopped}
        add={{
          label: 'Ny fråga',
          row: () => ({
            id: id('question'),
            text: 'Ny fråga',
            answers: test
              ? [
                  { id: id('answer'), label: 'Rätt svar', correct: true },
                  { id: id('answer'), label: 'Fel svar' },
                ]
              : [
                  { id: id('answer'), label: 'Ja', points: 1 },
                  { id: id('answer'), label: 'Nej', points: 0 },
                ],
          }),
        }}
        onChange={(questions, focus) => set({ ...entry, questions }, 'questions', focus)}
      >
        {(q, qi) => (
          <VStack gap={3}>
            <FormLayout>
              <Line
                label="Fråga"
                value={q.text}
                max={500}
                field={`questions.${q.id}.text`}
                props={props}
                id={fieldId(q.id, 'first')}
                onChange={text => edit(question(q, { text }), `questions.${q.id}.text`)}
              />
            </FormLayout>
            <Rows<Answer>
              label={`Svar på fråga ${qi + 1}`}
              rows={q.answers}
              name={(_, i) => `Svar ${i + 1} på fråga ${qi + 1}`}
              min={2}
              max={ENTRANCE_ANSWERS_MAX}
              stopped={stopped}
              add={{
                label: 'Nytt svar',
                row: () =>
                  test ? { id: id('answer'), label: 'Nytt svar' } : { id: id('answer'), label: 'Nytt svar', points: 0 },
              }}
              onChange={(answers, focus) => set(question(q, { answers }), `questions.${q.id}.answers`, focus)}
            >
              {a => (
                <FormLayout>
                  <Line
                    label="Svar"
                    value={a.label}
                    max={ENTRANCE_BLOCK_TITLE_MAX}
                    field={`questions.${q.id}.answers.${a.id}.label`}
                    props={props}
                    id={fieldId(a.id, 'first')}
                    onChange={label => edit(answer(q, a, { ...a, label }), `questions.${q.id}.answers.${a.id}.label`)}
                  />
                  {test ? (
                    <CheckboxInput
                      label="Rätt svar"
                      value={!!a.correct}
                      onChange={correct => {
                        const { correct: _c, ...rest } = a;
                        set(answer(q, a, correct ? { ...rest, correct: true } : rest), `questions.${q.id}.answers`);
                      }}
                      {...disabled(stopped)}
                    />
                  ) : (
                    <>
                      <NumberInput
                        label="Poäng"
                        value={a.points ?? 0}
                        min={-100}
                        max={100}
                        isIntegerOnly
                        onChange={points =>
                          set(answer(q, a, { ...a, points }), `questions.${q.id}.answers.${a.id}.points`)
                        }
                        status={status(problem, `questions.${q.id}.answers.${a.id}.points`)}
                        {...disabled(stopped)}
                      />
                      <Selector
                        label="Utfall"
                        description="Svaret kan leda till ett eget utfall, vad summan än blir."
                        options={outcomeOptions}
                        value={a.outcome ?? 'sum'}
                        onChange={value => {
                          const { outcome: _o, ...rest } = a;
                          set(
                            answer(q, a, value && value !== 'sum' ? { ...rest, outcome: value } : rest),
                            `questions.${q.id}.answers.${a.id}.outcome`,
                          );
                        }}
                        status={status(problem, `questions.${q.id}.answers.${a.id}.outcome`)}
                        {...disabled(stopped)}
                      />
                    </>
                  )}
                  <Prose
                    label="Förklaring"
                    description={`Visas när frågan är besvarad. ${MARKDOWN_RULE}`}
                    value={a.explanation ?? ''}
                    max={ENTRANCE_BLOCK_TEXT_MAX}
                    rows={2}
                    field={`questions.${q.id}.answers.${a.id}.explanation`}
                    optional
                    props={props}
                    onChange={explanation =>
                      edit(answer(q, a, { ...a, explanation }), `questions.${q.id}.answers.${a.id}.explanation`)
                    }
                  />
                </FormLayout>
              )}
            </Rows>
            <GroupProblem problem={problem} field={`questions.${q.id}.answers`} />
          </VStack>
        )}
      </Rows>
      <Divider />
      <Rows<Outcome>
        label="Utfall"
        rows={entry.outcomes}
        name={(o, i) => o.title || `Utfall ${i + 1}`}
        min={test ? 0 : 1}
        max={ENTRANCE_OUTCOMES_MAX}
        stopped={stopped}
        add={{ label: 'Nytt utfall', row: () => newOutcome(entry, id) }}
        onChange={(outcomes, focus) => {
          const kept = new Set(outcomes.map(o => o.id));
          // An answer that led to an outcome now gone leads nowhere of its own: the sum decides.
          const questions = entry.questions.map(q => ({
            ...q,
            answers: q.answers.map(({ outcome: o, ...a }) => (o && kept.has(o) ? { ...a, outcome: o } : a)),
          }));
          set({ ...entry, outcomes, questions }, 'outcomes', focus);
        }}
      >
        {o => (
          <FormLayout>
            <Line
              label="Rubrik"
              value={o.title}
              max={ENTRANCE_BLOCK_TITLE_MAX}
              field={`outcomes.${o.id}.title`}
              props={props}
              id={fieldId(o.id, 'first')}
              onChange={title => edit(outcome(o, { ...o, title }), `outcomes.${o.id}.title`)}
            />
            <Prose
              label="Vad det betyder"
              value={o.text ?? ''}
              max={ENTRANCE_BLOCK_TEXT_MAX}
              rows={2}
              field={`outcomes.${o.id}.text`}
              optional
              props={props}
              onChange={text => edit(outcome(o, { ...o, text }), `outcomes.${o.id}.text`)}
            />
            <NumberInput
              label={test ? 'Från antal rätt' : 'Från summan'}
              value={o.min ?? null}
              isIntegerOnly
              hasClear
              isOptional
              onChange={(min: number | null) => {
                const { min: _m, ...rest } = o;
                set(outcome(o, min === null ? rest : { ...rest, min }), `outcomes.${o.id}.min`);
              }}
              status={status(problem, `outcomes.${o.id}.min`)}
              {...disabled(stopped)}
            />
            <NumberInput
              label={test ? 'Till antal rätt' : 'Till summan'}
              value={o.max ?? null}
              isIntegerOnly
              hasClear
              isOptional
              onChange={(max: number | null) => {
                const { max: _m, ...rest } = o;
                set(outcome(o, max === null ? rest : { ...rest, max }), `outcomes.${o.id}.max`);
              }}
              status={status(problem, `outcomes.${o.id}.max`)}
              {...disabled(stopped)}
            />
          </FormLayout>
        )}
      </Rows>
      <GroupProblem problem={problem} field="outcomes" />
      {/* What the answers come to that no outcome holds, and an outcome nothing reaches: seen before it is saved. */}
      {reach.length > 0 && (
        <Banner
          status="warning"
          container="card"
          collapsible={false}
          title={reach[0]!}
          {...(reach.length > 1 ? { description: reach.slice(1).join(' ') } : {})}
        />
      )}
    </VStack>
  );
}

function CopyFields(props: FieldsProps<Entry<'copy'>>) {
  const { entry, edit } = props;
  return (
    <FormLayout>
      <Line
        label="Vad texten är"
        value={entry.title ?? ''}
        max={ENTRANCE_BLOCK_TITLE_MAX}
        field="title"
        optional
        props={props}
        id={fieldId(entry.id, 'first')}
        onChange={title => edit({ ...entry, title }, 'title')}
      />
      <Prose
        label="Text att kopiera"
        description="Vanlig text, som kopieras precis som den står."
        markdown={false}
        value={entry.text}
        max={ENTRANCE_COPY_MAX}
        field="text"
        props={props}
        onChange={text => edit({ ...entry, text }, 'text')}
      />
    </FormLayout>
  );
}

/**
 * A contact person by role (D165 item 9): the reader's manager, or the holder of a position the directory pushes, named
 * as the directory names it (`GET /api/admin/groups`, its `position:` groups). A position the draft names that the
 * directory no longer has stays chosen and says so.
 */
function ContactFields({ context, ...props }: FieldsProps<Entry<'contact'>> & { context: FieldsContext }) {
  const { entry, edit, set, stopped, problem } = props;
  const known =
    entry.role.kind === 'position'
      ? context.positions.some(p => p.code === (entry.role as { code: string }).code)
      : true;
  const options = [
    { value: 'manager', label: 'Läsarens chef' },
    ...context.positions.map(p => ({ value: `position:${p.code}`, label: p.label })),
    ...(entry.role.kind === 'position' && !known
      ? [{ value: `position:${entry.role.code}`, label: `${entry.role.code} (finns inte i katalogen)` }]
      : []),
  ];
  return (
    <FormLayout>
      <Selector
        label="Roll"
        description={
          context.positions.length
            ? 'Läsaren ser den som har rollen närmast sig i organisationen: sin egen chef, eller den närmaste med befattningen.'
            : 'Läsaren ser sin egen chef. Katalogen har inga befattningar att välja bland ännu.'
        }
        options={options}
        value={entry.role.kind === 'manager' ? 'manager' : `position:${entry.role.code}`}
        onChange={value =>
          value &&
          set(
            {
              ...entry,
              role:
                value === 'manager' ? { kind: 'manager' } : { kind: 'position', code: value.slice('position:'.length) },
            },
            'role',
          )
        }
        status={status(problem, 'role')}
        {...disabled(stopped)}
      />
      <Line
        label="Vad personen är för läsaren"
        description="Till exempel Kommunikationsansvarig för din förvaltning."
        value={entry.line ?? ''}
        max={ENTRANCE_LINE_MAX}
        field="line"
        optional
        props={props}
        id={fieldId(entry.id, 'first')}
        onChange={line => edit({ ...entry, line }, 'line')}
      />
    </FormLayout>
  );
}

// --- A group of cards ----------------------------------------------------------------------------------------------

type LeadingCard = Extract<EntrancePageCard, { item: unknown }>;
/**
 * A group of cards: how they are drawn, and the cards, each written here (a title, a figure, a text) or leading to
 * something the entrance may place: a page of the entrance, a link, or a view or an action of a connected system,
 * chosen on the page that places them in a section ("Något som redan finns", board 30), which places in this group
 * when it is opened from here. A card that does not resolve for the editor, or that no reader would be offered, says
 * so, as an item on Innehåll does.
 */
function CardsFields({ context, ...props }: FieldsProps<Entry<'cards'>> & { context: FieldsContext }) {
  const { entry, edit, set, id, stopped } = props;
  const [adding, setAdding] = useState<'page' | 'link' | null>(null);
  type Card = EntrancePageCard;
  const card = (c: Card, next: Card) =>
    ({ ...entry, cards: entry.cards.map(x => (x.id === c.id ? next : x)) }) as Entry<'cards'>;
  const full = entry.cards.length >= ENTRANCE_CARDS_MAX;
  const others = (context.document.pages ?? []).filter(p => p.key !== context.page.key);
  const addCard = (next: Card) => set({ ...entry, cards: [...entry.cards, next] }, 'cards', fieldId(next.id, 'first'));
  const menu = (
    <HStack>
      <DropdownMenu
        button={{
          label: 'Lägg till kort',
          variant: 'secondary',
          size: 'sm',
          isDisabled: stopped || full,
          ...(stopped
            ? { tooltip: STOPPED }
            : full
              ? { tooltip: `En grupp rymmer högst ${ENTRANCE_CARDS_MAX} kort.` }
              : {}),
        }}
        items={[
          {
            id: 'written',
            label: 'Skrivet kort',
            onClick: () => addCard({ id: id('card'), title: 'Nytt kort' }),
          },
          // Offered only where there is another page to lead to; otherwise it says why, and does nothing.
          {
            id: 'page',
            label: 'Sida i ingången',
            ...(others.length
              ? { onClick: () => setAdding('page') }
              : { isDisabled: true, description: 'Ingången har ingen annan sida ännu.' }),
          },
          { id: 'link', label: 'Länk', onClick: () => setAdding('link') },
          {
            id: 'existing',
            label: 'Något som redan finns',
            href: cardOffersHref(context.slug, { page: context.page.key, block: entry.id }),
          },
        ]}
      />
    </HStack>
  );
  return (
    <VStack gap={4}>
      <FormLayout>
        <Selector
          label="Hur korten visas"
          options={(Object.keys(LAYOUT_WORDS) as Array<keyof typeof LAYOUT_WORDS>).map(value => ({
            value,
            label: LAYOUT_WORDS[value],
          }))}
          value={entry.layout ?? 'grid'}
          onChange={layout => {
            const { layout: _l, ...rest } = entry;
            set(layout && layout !== 'grid' ? { ...rest, layout: layout as 'steps' | 'folds' } : rest, 'layout');
          }}
          {...disabled(stopped)}
        />
      </FormLayout>
      <Rows<Card>
        label="Kort"
        rows={entry.cards}
        name={(c, i) => `Kort ${i + 1}`}
        min={1}
        max={ENTRANCE_CARDS_MAX}
        stopped={stopped}
        add={{ control: menu }}
        onChange={(cards, focus) => set({ ...entry, cards }, 'cards', focus)}
      >
        {c =>
          'item' in c ? (
            <LeadingCardFields
              c={c}
              props={props}
              context={context}
              onEdit={(next, field) => edit(card(c, next), field)}
              onSet={(next, field) => set(card(c, next), field)}
            />
          ) : (
            <FormLayout>
              <Line
                label="Rubrik"
                value={c.title}
                max={ENTRANCE_BLOCK_TITLE_MAX}
                field={`cards.${c.id}.title`}
                props={props}
                id={fieldId(c.id, 'first')}
                onChange={title => edit(card(c, { ...c, title }), `cards.${c.id}.title`)}
              />
              <Line
                label="Siffra"
                description={`Visas stort ovanför texten, till exempel 70 %. Högst ${ENTRANCE_CARD_FIGURE_MAX} tecken.`}
                value={c.figure ?? ''}
                max={ENTRANCE_CARD_FIGURE_MAX}
                field={`cards.${c.id}.figure`}
                optional
                props={props}
                onChange={figure => edit(card(c, { ...c, figure }), `cards.${c.id}.figure`)}
              />
              <Prose
                label="Text"
                value={c.text ?? ''}
                max={ENTRANCE_BLOCK_TEXT_MAX}
                field={`cards.${c.id}.text`}
                optional
                props={props}
                onChange={text => edit(card(c, { ...c, text }), `cards.${c.id}.text`)}
              />
            </FormLayout>
          )
        }
      </Rows>
      <CardTargetDialog
        kind={adding}
        document={context.document}
        pages={others.map(page => ({ page }))}
        where="En annan sida i den här ingången."
        none="Ingången har ingen annan sida ännu."
        onClose={() => setAdding(null)}
        onAdd={item => {
          setAdding(null);
          addCard({ id: id('card'), item });
          return null;
        }}
      />
    </VStack>
  );
}

/**
 * A card that leads somewhere: what it leads to and whether that resolves, the line under its name, a link's own name
 * and address, and who owns the service and whether it is new or coming (D167 item 7), as on Innehåll.
 */
function LeadingCardFields({
  c,
  props,
  context,
  onEdit,
  onSet,
}: {
  c: LeadingCard;
  props: FieldsProps<Entry<'cards'>>;
  context: FieldsContext;
  onEdit: (next: LeadingCard, field: string) => void;
  /** A choice: the card changed and saved at once. */
  onSet: (next: LeadingCard, field: string) => void;
}) {
  const item = c.item;
  const check = context.checks[item.key];
  const name = cardName(context.document, item, check);
  const lost = (item.kind === 'view' || item.kind === 'action') && check?.resolves === false;
  const from = item.kind === 'link' ? undefined : item.kind === 'page' ? 'den här ingången' : check?.source;
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Text type="eyebrow">{from ? `${KIND_WORD[item.kind]} · ${from}` : KIND_WORD[item.kind]}</Text>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Text weight="semibold">{name}</Text>
          {lost && <Badge variant="warning" label="Visas inte för dig" />}
          {!lost && check?.nobody && <Badge variant="neutral" label="Erbjuds ingen läsare" />}
        </HStack>
      </VStack>
      <FormLayout>
        {item.kind === 'link' && (
          <>
            <Line
              label="Namn"
              value={item.name}
              max={ENTRANCE_LINK_NAME_MAX}
              field={`cards.${c.id}.name`}
              props={props}
              id={fieldId(c.id, 'first')}
              onChange={value => onEdit({ ...c, item: { ...item, name: value } }, `cards.${c.id}.name`)}
            />
            <Line
              label="Adress"
              value={item.address}
              max={ENTRANCE_ADDRESS_MAX}
              field={`cards.${c.id}.address`}
              props={props}
              onChange={address => onEdit({ ...c, item: { ...item, address } }, `cards.${c.id}.address`)}
            />
          </>
        )}
        <Line
          label="Rad under namnet"
          value={item.line ?? ''}
          max={ENTRANCE_LINE_MAX}
          field={`cards.${c.id}.line`}
          optional
          props={props}
          {...(item.kind === 'link' ? {} : { id: fieldId(c.id, 'first') })}
          onChange={line => onEdit({ ...c, item: { ...item, line } } as LeadingCard, `cards.${c.id}.line`)}
        />
        <Line
          label="Ägare"
          description={OWNER_HELP}
          value={item.owner ?? ''}
          max={ENTRANCE_OWNER_MAX}
          field={`cards.${c.id}.owner`}
          optional
          props={props}
          onChange={owner => onEdit({ ...c, item: { ...item, owner } } as LeadingCard, `cards.${c.id}.owner`)}
        />
        <RadioList
          label="Tillstånd"
          description={STATE_HELP}
          value={item.state ?? 'none'}
          onChange={value => {
            const { state: _state, ...rest } = item;
            onSet(
              { ...c, item: value === 'none' ? rest : { ...rest, state: value as EntranceItemState } } as LeadingCard,
              `cards.${c.id}.state`,
            );
          }}
          {...disabled(props.stopped)}
        >
          {STATE_CHOICES.map(choice => (
            <RadioListItem key={choice.value} value={choice.value} label={choice.label} />
          ))}
        </RadioList>
      </FormLayout>
    </VStack>
  );
}

/** A page a new card may lead to; `placed`, when given, says where a card to it already stands, and it is not offered. */
export interface PageChoice {
  page: EntrancePage;
  placed?: string;
}
/**
 * A new card that leads to a page of the entrance or to a link: what it leads to, and the line under its name. Its
 * item's key is unique in the whole document, as every item's is. A group of cards on a page adds both kinds with it;
 * a section on Innehåll adds a card to a page the entrance already has ("Sida i ingången"), where a page the section
 * already leads to is shown and not offered again. Why nothing more fits where the card goes, and a refusal, are said
 * in the dialog, which keeps what was chosen.
 */
export function CardTargetDialog({
  kind,
  document,
  pages,
  where,
  none,
  problem,
  onClose,
  onAdd,
}: {
  kind: 'page' | 'link' | null;
  /** The entrance's draft: the new item's key is unlike every key it holds. */
  document: EntranceDocument;
  /** The pages a card may lead to, in the entrance's order. */
  pages: readonly PageChoice[];
  /** Under the title of a card to a page: what the page is and where its card goes. */
  where: string;
  /** Said in place of the choice when there is no page to lead to. */
  none: string;
  /** Why nothing more fits where the card goes, said when it is added. */
  problem?: string | undefined;
  onClose: () => void;
  /** Adds the card's item: null once it is added, or why it was not, which the dialog says. */
  onAdd: (item: LeadingCard['item']) => string | null;
}) {
  const [page, setPage] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [line, setLine] = useState('');
  const [pressed, setPressed] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  useEffect(() => {
    if (!kind) return;
    setPage(null);
    setName('');
    setAddress('');
    setLine('');
    setPressed(false);
    setRefused(null);
  }, [kind]);
  const problems = {
    page: pressed && kind === 'page' && !page ? 'Välj sidan kortet leder till.' : undefined,
    name: pressed && kind === 'link' && !name.trim() ? 'Ge länken ett namn.' : undefined,
    address: pressed && kind === 'link' && !isAddress(address) ? ADDRESS_WORDS : undefined,
  };
  const submit = () => {
    setPressed(true);
    if (problem) return;
    const key = newKey('item', keysOf(document), browserBytes);
    if (kind === 'page' && page) setRefused(onAdd(pageItem(key, { page, line })));
    if (kind === 'link' && name.trim() && isAddress(address))
      setRefused(onAdd({ kind: 'link', key, name: name.trim(), address: address.trim(), ...lineOf(line) }));
  };
  const close = (open: boolean) => {
    if (!open) onClose();
  };
  return (
    <Dialog isOpen={!!kind} onOpenChange={close} width={520} purpose="form">
      <DialogFrame
        header={
          <DialogHeader
            title={kind === 'page' ? 'Kort till en sida' : 'Kort med en länk'}
            subtitle={kind === 'link' ? 'Länken öppnas i en ny flik.' : where}
            onOpenChange={close}
            hasDivider={false}
          />
        }
        error={refused ?? (pressed && problem ? problem : null)}
        secondary={<Button variant="ghost" label="Avbryt" onClick={onClose} />}
        primary={<Button variant="primary" label="Lägg till" onClick={submit} />}
      >
        <FormLayout>
          {kind === 'page' &&
            (pages.length ? (
              <Selector
                label="Sida"
                // A page the card would stand beside is shown, said, and not chosen again.
                options={pages.map(({ page: p, placed }) => ({
                  value: p.key,
                  label: p.title,
                  ...(placed ? { description: placed, disabled: true } : {}),
                }))}
                value={page}
                hasClear
                placeholder="Välj en sida"
                onChange={setPage}
                isRequired
                status={problems.page ? { type: 'error', message: problems.page } : undefined}
              />
            ) : (
              <Text as="p">{none}</Text>
            ))}
          {kind === 'link' && (
            <>
              <TextInput
                label="Namn"
                value={name}
                onChange={value => setName(value.slice(0, ENTRANCE_LINK_NAME_MAX))}
                isRequired
                autoComplete="off"
                status={problems.name ? { type: 'error', message: problems.name } : undefined}
              />
              <TextInput
                label="Adress"
                type="url"
                placeholder="https://"
                value={address}
                onChange={value => setAddress(value.slice(0, ENTRANCE_ADDRESS_MAX))}
                isRequired
                autoComplete="off"
                status={problems.address ? { type: 'error', message: problems.address } : undefined}
              />
            </>
          )}
          <TextInput
            label="Rad under namnet"
            description="Visas under namnet. Kan lämnas tom."
            value={line}
            onChange={value => setLine(value.slice(0, ENTRANCE_LINE_MAX))}
            isOptional
            autoComplete="off"
            onEnter={submit}
          />
        </FormLayout>
      </DialogFrame>
    </Dialog>
  );
}

/** A spacer-free head over an entry's fields: what it is, as board 17 says it in small capitals, and where it stands. */
export function FieldsHead({ id, kind, place }: { id: string; kind: string; place: string }) {
  return (
    <HStack gap={2} vAlign="center" justify="between" wrap="wrap">
      <StackItem size="fill">
        <Text as="h2" type="eyebrow" id={id} tabIndex={-1}>
          {kind}
        </Text>
      </StackItem>
      <Text type="supporting" color="secondary">
        {place}
      </Text>
    </HStack>
  );
}
