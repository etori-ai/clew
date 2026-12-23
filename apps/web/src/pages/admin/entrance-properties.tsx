import { useEffect, useState } from 'react';
import type { ConnectorAudience } from '@clew/contracts';
import {
  ENTRANCE_ADDRESS_MAX,
  ENTRANCE_LINE_MAX,
  ENTRANCE_LINK_NAME_MAX,
  ENTRANCE_NAME_MAX,
  ENTRANCE_VIEW_NAME_MAX,
  ENTRANCE_VIEWS_MAX,
  type EntranceAdminView,
  type EntranceDocument,
  type EntranceItem,
  type EntranceItemCheck,
  type EntranceNames,
  type EntranceOffered,
  type EntranceSection,
  type EntranceView,
} from '@clew/contracts/entrances';
import {
  Button,
  Dialog,
  DialogHeader,
  Divider,
  FormLayout,
  Heading,
  HStack,
  Icon,
  IconButton,
  Link,
  List,
  ListItem,
  PlusIcon,
  Selector,
  Text,
  TextInput,
  TrashIcon,
  VStack,
} from '@clew/ui';
import { DialogFrame } from '../../components/shell/dialog-frame';
import { kindLine, type EntranceCard } from '../../entrance-address';
import { AudienceEditor, type GroupsRead, type UnitsRead } from './audience';
import { ENTRANCES_PATH, fieldIdOf, pageEditorHref } from './entrance-address';
import type { ItemField } from './entrance-draft';
import { STOPPED } from './entrance-save';
import { cardPlaceWords, editorsWords, opensFirstWords, reachWords } from './entrance-words';

/**
 * Egenskaper, the second tab of the workspace's panel (D169). With a card selected (board 3): its kind and where it is
 * from, its name and that it is its source's, the line under its name, the section of the view it stands in (choosing
 * another moves it there), to how many of the entrance's readers Clew would offer it, and where it stands with the
 * buttons that move it earlier or later and remove it; a link's name and address are written here too. With nothing
 * selected (board 6): the entrance's own name and line, who reads it, its views in order (each opened in its dialog,
 * moved and removed; "Ny vy"), and its editors, shown and not changed here. What is written or chosen is the workspace's
 * draft at once, held until "Spara ändringar" (D169, the product owner, 2026-12-04); what cannot be saved stands under
 * the field it is about.
 */
/** Egenskaper's heading, where the focus goes when what it held is gone (a card removed on a phone). */
export const PROPERTIES_HEAD = 'entrance-properties-head';
/** The id of a card's move or removal button in Egenskaper, which keeps the focus after a move. */
export const cardButtonId = (what: 'up' | 'down' | 'remove') => `entrance-card-${what}`;
/** A view's row in Egenskaper, and its buttons. */
export const viewRowId = (key: string) => `entrance-view-${key}`;
export const viewButtonId = (what: 'up' | 'down' | 'remove', key: string) => `entrance-view-${what}-${key}`;
export const NEW_VIEW_ID = 'entrance-new-view';
const wrapped = (words: string) => (
  <Text type="supporting" color="secondary">
    {words}
  </Text>
);
const error = (message: string | undefined) => (message ? { type: 'error' as const, message } : undefined);
const disabled = (stopped: boolean) => (stopped ? { isDisabled: true, disabledMessage: STOPPED } : {});
const MAX: Record<ItemField, number> = {
  line: ENTRANCE_LINE_MAX,
  name: ENTRANCE_LINK_NAME_MAX,
  address: ENTRANCE_ADDRESS_MAX,
};

export function CardProperties({
  slug,
  item,
  card,
  check,
  offered,
  view,
  section,
  index,
  problems,
  stopped,
  onField,
  onMove,
  onMoveTo,
  onRemove,
}: {
  slug: string;
  /** The item as the workspace holds it. */
  item: EntranceItem;
  /** The item as its reader's card draws it. */
  card: EntranceCard;
  check: EntranceItemCheck | undefined;
  /** The offers' answer for the thing: how many readers it is offered to; null where the editor is not offered it. */
  offered: EntranceOffered | undefined | null;
  view: EntranceView;
  section: EntranceSection;
  index: number;
  /** What cannot be saved, by its field (`problemId`). */
  problems: Readonly<Record<string, string>>;
  stopped: boolean;
  onField: (field: ItemField, value: string) => void;
  onMove: (by: -1 | 1) => void;
  onMoveTo: (section: string) => void;
  onRemove: () => void;
}) {
  const total = section.items.length;
  const source = card.kind === 'link' || card.kind === 'page' ? '' : card.source;
  const reach = reachWords(item, check, offered, source);
  const field = (name: ItemField, value: string) => {
    const id = `item:${item.key}:${name}`;
    return {
      value,
      onChange: (next: string) => onField(name, next.slice(0, MAX[name])),
      status: error(problems[id]),
      id: fieldIdOf(id),
      autoComplete: 'off' as const,
      ...disabled(stopped),
    };
  };
  const page = item.kind === 'page' ? card : null;
  return (
    <VStack gap={4}>
      <VStack gap={1}>
        <Text type="eyebrow">{kindLine(card)}</Text>
        <Heading level={3} accessibilityLevel={2} id={PROPERTIES_HEAD} tabIndex={-1}>
          {card.name}
        </Heading>
        {item.kind === 'page'
          ? wrapped('Namnet är sidans rubrik och ändras i sidans redigerare.')
          : item.kind !== 'link'
            ? wrapped(
                // While its system does not answer the card has no name of its own, only its kind and system.
                check?.silent && check.source
                  ? `Namnet visas när ${check.source} svarar.`
                  : source
                    ? `Namnet kommer från ${source} och ändras där.`
                    : 'Namnet kommer från systemet det hör till och ändras där.',
              )
            : null}
      </VStack>
      <FormLayout>
        {item.kind === 'link' && (
          <>
            <TextInput label="Namn" isRequired {...field('name', item.name)} />
            <TextInput label="Adress" type="url" isRequired {...field('address', item.address)} />
          </>
        )}
        <TextInput
          label="Rad under namnet"
          description="Det läsaren ser under kortets namn."
          isOptional
          {...field('line', item.line ?? '')}
        />
        <Selector
          label="Avsnitt"
          description="Kortet flyttas sist i avsnittet du väljer."
          options={view.sections.map(s => ({ value: s.key, label: s.heading }))}
          // A long heading wraps in the field rather than being cut (1.4.10).
          renderValue={option => <Text>{option.label}</Text>}
          value={section.key}
          onChange={key => {
            if (key && key !== section.key) onMoveTo(key);
          }}
          {...disabled(stopped)}
        />
      </FormLayout>
      {page && page.kind === 'page' && (
        <HStack>
          <Button
            size="sm"
            variant="secondary"
            label="Öppna sidan"
            aria-label={`Öppna sidan ${page.name} i redigeraren`}
            href={pageEditorHref(slug, page.slug)}
          />
        </HStack>
      )}
      {reach && (
        <VStack gap={0}>
          <Text weight="semibold">{reach.title}</Text>
          {wrapped(reach.about)}
        </VStack>
      )}
      <Divider />
      <HStack gap={2} vAlign="center" justify="between" wrap="wrap">
        <Text type="supporting" color="secondary">
          {cardPlaceWords(index, total, section.heading)}
        </Text>
        <HStack gap={0} vAlign="center">
          <IconButton
            id={cardButtonId('up')}
            variant="ghost"
            size="sm"
            label={`Flytta ${card.name} tidigare`}
            tooltip={stopped ? STOPPED : 'Flytta tidigare'}
            icon={<Icon icon="arrowUp" size="sm" />}
            isDisabled={stopped || index === 0}
            onClick={() => onMove(-1)}
          />
          <IconButton
            id={cardButtonId('down')}
            variant="ghost"
            size="sm"
            label={`Flytta ${card.name} senare`}
            tooltip={stopped ? STOPPED : 'Flytta senare'}
            icon={<Icon icon="arrowDown" size="sm" />}
            isDisabled={stopped || index === total - 1}
            onClick={() => onMove(1)}
          />
          <IconButton
            id={cardButtonId('remove')}
            variant="ghost"
            size="sm"
            label={`Ta bort ${card.name}`}
            tooltip={stopped ? STOPPED : 'Ta bort'}
            icon={<Icon icon={TrashIcon} size="sm" />}
            isDisabled={stopped}
            onClick={onRemove}
          />
        </HStack>
      </HStack>
    </VStack>
  );
}

export function EntranceProperties({
  view,
  doc,
  names,
  units,
  groups,
  problems,
  stopped,
  onField,
  onAudience,
  onOpenView,
  onNewView,
  onMoveView,
  onRemoveView,
}: {
  view: EntranceAdminView;
  doc: EntranceDocument;
  names: EntranceNames;
  units: UnitsRead;
  groups: GroupsRead;
  /** What cannot be saved, by its field (`problemId`). */
  problems: Readonly<Record<string, string>>;
  stopped: boolean;
  onField: (field: 'name' | 'line', value: string) => void;
  onAudience: (audience: ConnectorAudience) => void;
  onOpenView: (view: EntranceView) => void;
  onNewView: () => void;
  onMoveView: (view: EntranceView, index: number, by: -1 | 1) => void;
  onRemoveView: (view: EntranceView) => void;
}) {
  const why = stopped ? STOPPED : undefined;
  const field = (name: 'name' | 'line', value: string, max: number) => {
    const id = `entrance:${name}`;
    return {
      value,
      onChange: (next: string) => onField(name, next.slice(0, max)),
      status: error(problems[id]),
      id: fieldIdOf(id),
      autoComplete: 'off' as const,
      ...disabled(stopped),
    };
  };
  const count = doc.views.length;
  return (
    <VStack gap={6}>
      <VStack gap={3}>
        <Heading level={3} accessibilityLevel={2} id={PROPERTIES_HEAD} tabIndex={-1}>
          Ingången
        </Heading>
        <FormLayout>
          <TextInput label="Namn" isRequired {...field('name', doc.name, ENTRANCE_NAME_MAX)} />
          <TextInput
            label="Beskrivning"
            description="Raden under ingångens namn."
            isOptional
            {...field('line', doc.line ?? '', ENTRANCE_LINE_MAX)}
          />
        </FormLayout>
      </VStack>
      {/* Who reads it, saved as each choice is made. */}
      <AudienceEditor
        of="entrance"
        value={doc.audience}
        onChange={onAudience}
        units={units}
        groups={groups}
        waiting={why}
      />
      <VStack gap={1}>
        <HStack gap={2} justify="between" vAlign="center" wrap="wrap">
          <Heading level={3} accessibilityLevel={2}>
            Vyer
          </Heading>
          <Button
            id={NEW_VIEW_ID}
            size="sm"
            variant="ghost"
            label="Ny vy"
            icon={<Icon icon={PlusIcon} size="sm" />}
            isDisabled={stopped}
            tooltip={why}
            onClick={onNewView}
          />
        </HStack>
        {count ? (
          <List aria-label="Vyer" density="compact">
            {doc.views.map((v, index) => (
              <ListItem
                key={v.key}
                id={viewRowId(v.key)}
                label={<Text>{v.name}</Text>}
                // Opened in its dialog to be changed: while the page is stopped it waits, and says why.
                description={
                  <VStack gap={0}>
                    {wrapped(opensFirstWords(v, names))}
                    {why && wrapped(why)}
                  </VStack>
                }
                isDisabled={stopped}
                onClick={() => onOpenView(v)}
                endContent={
                  <HStack gap={0} vAlign="center">
                    <IconButton
                      id={viewButtonId('up', v.key)}
                      variant="ghost"
                      size="sm"
                      label={`Flytta upp vyn ${v.name}`}
                      tooltip={why ?? 'Flytta upp'}
                      icon={<Icon icon="arrowUp" size="sm" />}
                      isDisabled={stopped || index === 0}
                      onClick={() => onMoveView(v, index, -1)}
                    />
                    <IconButton
                      id={viewButtonId('down', v.key)}
                      variant="ghost"
                      size="sm"
                      label={`Flytta ned vyn ${v.name}`}
                      tooltip={why ?? 'Flytta ned'}
                      icon={<Icon icon="arrowDown" size="sm" />}
                      isDisabled={stopped || index === count - 1}
                      onClick={() => onMoveView(v, index, 1)}
                    />
                    <IconButton
                      id={viewButtonId('remove', v.key)}
                      variant="ghost"
                      size="sm"
                      label={`Ta bort vyn ${v.name}`}
                      tooltip={why ?? 'Ta bort'}
                      icon={<Icon icon={TrashIcon} size="sm" />}
                      isDisabled={stopped}
                      onClick={() => onRemoveView(v)}
                    />
                  </HStack>
                }
              />
            ))}
          </List>
        ) : (
          wrapped('Ingången har ingen vy ännu. Den behöver minst en för att kunna publiceras.')
        )}
      </VStack>
      {/* Who keeps it is shown, and changed by an administrator in the list of entrances (board 9). */}
      <VStack gap={1}>
        <Heading level={3} accessibilityLevel={2}>
          Redaktörer
        </Heading>
        <Text>{editorsWords(view.editors, names)}</Text>
        <Text type="supporting" color="secondary">
          Vilka som håller ingången ändras av en administratör, under{' '}
          <Link href={ENTRANCES_PATH}>Administration › Ingångar</Link>.
        </Text>
      </VStack>
    </VStack>
  );
}

/** A view's name and whom it opens first for, for a new view or one that is there. */
export function ViewDialog({
  isOpen,
  target,
  isFull,
  units,
  groups,
  onSave,
  onClose,
}: {
  isOpen: boolean;
  target: EntranceView | null;
  isFull: boolean;
  units: UnitsRead;
  groups: GroupsRead;
  onSave: (fields: { name: string; opensFirstFor: ConnectorAudience }) => boolean;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [audience, setAudience] = useState<ConnectorAudience>({ mode: 'all' });
  const [pressed, setPressed] = useState(false);
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    setName(target?.name ?? '');
    setAudience(target?.opensFirstFor ?? { mode: 'all' });
    setPressed(false);
    setRefused(false);
  }, [isOpen, target?.key]);
  const problem = pressed && !name.trim() ? 'Ge vyn ett namn.' : undefined;
  const full = isFull ? `En ingång har högst ${ENTRANCE_VIEWS_MAX} vyer.` : null;
  const submit = () => {
    setPressed(true);
    if (!name.trim() || full) return;
    // Refused where it is made: the dialog stays, with what was written and why.
    setRefused(!onSave({ name, opensFirstFor: audience }));
  };
  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={open => {
        if (!open) onClose();
      }}
      width={560}
      purpose="form"
    >
      <DialogFrame
        header={
          <DialogHeader
            title={target ? 'Ändra vyn' : 'Ny vy'}
            subtitle="En vy är det en yrkesgrupp ser först. Alla som får läsa ingången kan välja de andra vyerna."
            onOpenChange={open => {
              if (!open) onClose();
            }}
            hasDivider={false}
          />
        }
        error={refused ? STOPPED : full}
        secondary={<Button variant="ghost" label="Avbryt" onClick={onClose} />}
        primary={<Button variant="primary" label={target ? 'Spara' : 'Lägg till'} onClick={submit} />}
      >
        <VStack gap={4}>
          <FormLayout>
            <TextInput
              label="Namn"
              description="Vyns namn i ingångens val Visa som, till exempel Kommunikatör."
              value={name}
              onChange={value => setName(value.slice(0, ENTRANCE_VIEW_NAME_MAX))}
              isRequired
              autoComplete="off"
              status={problem ? { type: 'error', message: problem } : undefined}
            />
          </FormLayout>
          <AudienceEditor of="view" value={audience} onChange={setAudience} units={units} groups={groups} />
        </VStack>
      </DialogFrame>
    </Dialog>
  );
}
