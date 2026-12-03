import { useId, useRef } from 'react';
import { TOOL_LIST_ENTRIES_MAX, TOOL_LONG_TEXT_MAX, type ToolDeclaration, type ToolField } from '@clew/contracts/tools';
import {
  Button,
  CheckboxList,
  CheckboxListItem,
  DateInput,
  Field,
  FormLayout,
  HStack,
  Icon,
  IconButton,
  MultiSelector,
  NumberInput,
  PlusIcon,
  RadioList,
  RadioListItem,
  Selector,
  StackItem,
  TextArea,
  TextInput,
  TrashIcon,
  VStack,
} from '@clew/ui';
import { entryErrorWords, fieldLine, type ToolDraft, type ToolDrafts } from '../../tool-run';

/** At most this many options are drawn whole, as radios or boxes; more are a list that opens, as the action dialog's. */
const OPTIONS_SHOWN = 5;
/** From this many options the list that opens can be searched. */
const OPTIONS_SEARCHED = 10;

/**
 * The control a field's problem is read from, by the field's name (`data-tool-field`): the checked radio or box, else
 * the field's own input or text area (a date field's calendar button comes before its input), else its first button.
 * The field the focus goes to when the form is refused at it.
 */
export function focusToolField(root: HTMLElement | null, name: string) {
  const field = root?.querySelector<HTMLElement>(`[data-tool-field="${CSS.escape(name)}"]`);
  const target =
    field?.querySelector<HTMLElement>('input[type="radio"]:checked, input[type="checkbox"]:checked') ??
    field?.querySelector<HTMLElement>('input:not([type="hidden"]), textarea') ??
    field?.querySelector<HTMLElement>('button');
  target?.focus();
}

const status = (problem: string | undefined) => (problem ? { type: 'error' as const, message: problem } : undefined);

/**
 * A tool's form (D166 item 3), drawn from its declaration alone with no code for any one tool: one Astryx input per kind
 * of field, in the declaration's order, each with its label, the help line its author wrote and what the profile bounds
 * (`fieldLine`), the required ones marked the form's way, and a problem at the field it is about. A line is a
 * `TextInput`, a paragraph a `TextArea` that counts its characters, a date a `DateInput`, a number a `NumberInput` held
 * to its bounds, a required choice radios (a `Selector` beyond five options) and an optional one a `Selector` that can be
 * cleared, several choices boxes (a `MultiSelector` beyond five), and a list entries a person adds and takes away
 * (`ListField`).
 *
 * A date or a number commits what is typed at Enter or blur, and keeps text it cannot read with an error of its own
 * without changing its value. That text is reported (`onEntryError`), so the page holds it as the field's problem and a
 * press never sends the value from before, which is no longer what the field shows.
 */
export function ToolForm({
  declaration,
  drafts,
  onChange,
  onEntryError,
  problems,
  mobile,
}: {
  declaration: Pick<ToolDeclaration, 'fields'>;
  drafts: ToolDrafts;
  onChange: (name: string, draft: ToolDraft) => void;
  /** A date's or a number's typed text the field did not take, in words, by the field's name; null once it is gone. */
  onEntryError: (name: string, problem: string | null) => void;
  /** Each field's problem, by its name, once the form has been sent or the source refused it. */
  problems: ReadonlyMap<string, string>;
  mobile: boolean;
}) {
  return (
    <FormLayout defaultOptionality="optional">
      {declaration.fields.map(field => (
        <VStack key={field.name} data-tool-field={field.name}>
          <FieldOf
            field={field}
            draft={drafts[field.name]}
            onChange={draft => onChange(field.name, draft)}
            onEntryError={problem => onEntryError(field.name, problem)}
            problem={problems.get(field.name)}
            mobile={mobile}
          />
        </VStack>
      ))}
    </FormLayout>
  );
}

function FieldOf({
  field,
  draft,
  onChange,
  onEntryError,
  problem,
  mobile,
}: {
  field: ToolField;
  draft: ToolDraft | undefined;
  onChange: (draft: ToolDraft) => void;
  onEntryError: (problem: string | null) => void;
  problem: string | undefined;
  mobile: boolean;
}) {
  const size = mobile ? 'lg' : 'md';
  const line = fieldLine(field);
  const common = {
    label: field.label,
    isRequired: field.required,
    ...(line ? { description: line } : {}),
    status: status(problem),
  };
  const text = typeof draft === 'string' ? draft : '';
  const chosen = Array.isArray(draft) ? draft : [];
  switch (field.kind) {
    case 'text':
      return <TextInput {...common} value={text} onChange={onChange} size={size} width="100%" />;
    case 'long-text':
      return (
        <TextArea
          {...common}
          value={text}
          onChange={value => onChange(value)}
          rows={4}
          maxLength={TOOL_LONG_TEXT_MAX}
          width="100%"
        />
      );
    case 'date':
      return (
        <DateInput
          {...common}
          value={(text || undefined) as never}
          onChange={value => onChange(value ?? '')}
          onEntryErrorChange={error => onEntryError(error ? entryErrorWords('date', error) : null)}
          weekStartsOn="mon"
          presentation="adaptive-bottom-sheet"
          hasClear={!field.required}
          size={size}
        />
      );
    case 'number':
      return (
        <NumberInput
          {...common}
          value={typeof draft === 'number' ? draft : null}
          onChange={(value: number | null) => onChange(value)}
          onEntryErrorChange={error => onEntryError(error ? entryErrorWords('number', error, field) : null)}
          {...(field.minimum !== undefined ? { min: field.minimum } : {})}
          {...(field.maximum !== undefined ? { max: field.maximum } : {})}
          {...(field.integer ? { isIntegerOnly: true } : {})}
          hasClear={!field.required}
          isWheelEnabled={false}
          size={size}
          width="100%"
        />
      );
    case 'choice':
      // A required choice is radios while they are few, and is held once made. An optional one can be taken back,
      // which a radio cannot: a `Selector` with its clear button, as Astryx documents for an optional choice.
      return field.required && field.options.length <= OPTIONS_SHOWN ? (
        <RadioList {...common} value={text} onChange={onChange}>
          {field.options.map(o => (
            <RadioListItem key={o.value} value={o.value} label={o.label} />
          ))}
        </RadioList>
      ) : (
        <Selector
          {...common}
          options={field.options}
          {...(field.required
            ? { value: text, onChange: (value: string) => onChange(value) }
            : {
                hasClear: true as const,
                value: text || null,
                onChange: (value: string | null) => onChange(value ?? ''),
              })}
          placeholder="Välj"
          presentation="adaptive"
          size={size}
          width="100%"
        />
      );
    case 'choices':
      return field.options.length <= OPTIONS_SHOWN ? (
        <CheckboxList {...common} value={[...chosen]} onChange={onChange}>
          {field.options.map(o => (
            <CheckboxListItem key={o.value} value={o.value} label={o.label} />
          ))}
        </CheckboxList>
      ) : (
        <MultiSelector
          {...common}
          options={field.options}
          value={[...chosen]}
          onChange={values => onChange(values)}
          placeholder="Välj"
          triggerDisplay="labels"
          hasSearch={field.options.length >= OPTIONS_SEARCHED}
          searchPlaceholder="Sök bland alternativen"
          hasClear={!field.required}
          presentation="adaptive"
          size={size}
          width="100%"
        />
      );
    case 'list':
      return <ListField field={field} entries={chosen} onChange={onChange} problem={problem} size={size} />;
  }
}

/**
 * A list (D166 item 3: at most 50 entries of at most 400 characters): Astryx's `Field` names the group, says its line and
 * its problem, and holds one `TextInput` per entry, each named by the list and its place in it, with a button that takes
 * it away; "Lägg till rad" under them adds one. Enter in an entry adds the next one after it. Every move is the
 * keyboard's as well as the pointer's, and the focus follows it: to the new entry, or after a removal to the entry that
 * took its place (the one before it when it was the last).
 */
function ListField({
  field,
  entries,
  onChange,
  problem,
  size,
}: {
  field: Extract<ToolField, { kind: 'list' }>;
  entries: readonly string[];
  onChange: (draft: ToolDraft) => void;
  problem: string | undefined;
  size: 'md' | 'lg';
}) {
  const base = useId();
  const labelId = `${base}-label`;
  const descriptionId = `${base}-description`;
  const messageId = `${base}-message`;
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const line = fieldLine(field);
  // An empty list still has one entry to type in.
  const shown = entries.length ? entries : [''];
  const full = shown.length >= TOOL_LIST_ENTRIES_MAX;
  // The entry the focus goes to once the list is drawn again: a frame later, when its input exists.
  const focusEntry = (index: number) => requestAnimationFrame(() => inputs.current[index]?.focus());
  const add = (at: number) => {
    if (full) return;
    onChange([...shown.slice(0, at), '', ...shown.slice(at)]);
    focusEntry(at);
  };
  const remove = (index: number) => {
    const next = shown.filter((_, i) => i !== index);
    onChange(next.length ? next : ['']);
    focusEntry(Math.min(index, Math.max(next.length - 1, 0)));
  };
  const describedBy = [line ? descriptionId : null, problem ? messageId : null].filter(Boolean).join(' ') || undefined;
  return (
    <Field
      label={field.label}
      inputID={`${base}-entry`}
      labelID={labelId}
      isGroupLabel
      isRequired={field.required}
      {...(line ? { description: line, descriptionID: descriptionId } : {})}
      {...(problem ? { status: { type: 'error' as const, message: problem, messageID: messageId } } : {})}
      statusVariant="detached"
      width="100%"
    >
      <VStack gap={2} role="group" aria-labelledby={labelId} aria-describedby={describedBy}>
        {shown.map((entry, index) => (
          <HStack key={index} gap={2} vAlign="center">
            <StackItem size="fill">
              <TextInput
                ref={element => {
                  inputs.current[index] = element;
                }}
                label={`${field.label}, rad ${index + 1}`}
                isLabelHidden
                value={entry}
                onChange={value => onChange(shown.map((e, i) => (i === index ? value : e)))}
                onEnter={() => add(index + 1)}
                size={size}
                width="100%"
                {...(problem ? { status: { type: 'error' as const } } : {})}
              />
            </StackItem>
            <IconButton
              variant="ghost"
              label={`Ta bort rad ${index + 1} i ${field.label}`}
              tooltip="Ta bort raden"
              icon={<Icon icon={TrashIcon} />}
              // One empty entry left is the list's place to type: there is nothing to take away.
              isDisabled={shown.length === 1 && !shown[0]}
              onClick={() => remove(index)}
            />
          </HStack>
        ))}
        <HStack>
          <Button
            variant="secondary"
            size="sm"
            label="Lägg till rad"
            icon={<Icon icon={PlusIcon} />}
            // Full, the line under the label says why: at most 50 entries.
            isDisabled={full}
            onClick={() => add(shown.length)}
          />
        </HStack>
      </VStack>
    </Field>
  );
}
