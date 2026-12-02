import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  ENTRANCE_ADDRESS_MAX,
  ENTRANCE_HEADING_MAX,
  ENTRANCE_LINE_MAX,
  ENTRANCE_LINK_NAME_MAX,
  ENTRANCE_SECTIONS_MAX,
  type EntranceAdminView,
  type EntranceDocument,
  type EntranceItem,
  type EntranceItemCheck,
  type EntranceSection,
} from '@clew/contracts/entrances';
import {
  AlertDialog,
  Badge,
  Banner,
  BoardCard,
  Button,
  Card,
  Dialog,
  DialogHeader,
  DropdownMenu,
  EmptyState,
  FormLayout,
  HStack,
  Icon,
  IconButton,
  Link,
  List,
  ListItem,
  PencilSquareIcon,
  PlusIcon,
  Selector,
  Text,
  TextInput,
  TrashIcon,
  VStack,
  createReorderable,
  useAnnounce,
} from '@clew/ui';
import { DialogFrame } from '../../components/shell/dialog-frame';
import {
  NEW,
  ITEM_PARAM,
  LINK_PARAM,
  SECTION_PARAM,
  VIEW_PARAM,
  entranceHref,
  itemElementId,
  offersHref,
  sectionElementId,
  settingsHref,
} from './entrance-address';
import {
  addItem,
  addProblem,
  addSection,
  browserBytes,
  changeItem,
  changeSection,
  isAddress,
  itemOf,
  keysOf,
  linkItem,
  mayAddSection,
  moveItem,
  moveSection,
  newKey,
  removeItem,
  removeSection,
  sectionOf,
  viewOf,
} from './entrance-draft';
import { STOPPED, type EntranceDraft } from './entrance-save';
import { itemKindLine, itemName } from './entrance-words';
import { useFocusLater, useSaidWhenSaved } from './entrance-parts';

/**
 * Innehåll, an entrance's first tab (D165, board 15): one view at a time, chosen under "Vy" (`view`), its sections in
 * order, each a card with its heading, and in each the items in order. A section is added, renamed, moved and removed
 * by the buttons on its heading's line; an item is moved by its handle (Astryx's reorderable list: the handle, then
 * the arrow keys or the buttons its hint shows, or a drag, never a drag alone) and removed by its button. "Lägg till"
 * on a section offers something of a connected system (a page of its own, board 30) or a link. An item's name opens its
 * dialog, where the line under it is written; an item that does not resolve for the editor says so, as does one that
 * no reader would be offered. Every dialog lies over the page in the address (D83 rule 8) and gives the focus back to
 * what opened it; a removal sends it to the row after, or the heading over it.
 */
const NEW_SECTION_ID = 'entrance-new-section';

export function EntranceContent({
  slug,
  draft,
  view,
  doc,
}: {
  slug: string;
  draft: EntranceDraft;
  view: EntranceAdminView;
  doc: EntranceDocument;
}) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const announce = useAnnounce();
  const focusLater = useFocusLater();
  const said = useSaidWhenSaved(slug);
  const [removing, setRemoving] = useState<EntranceSection | null>(null);
  const shown = viewOf(doc, params.get(VIEW_PARAM)) ?? doc.views[0];
  const { change } = draft;
  // While a conflict stops the page, nothing that changes the draft looks usable: each control is disabled the way
  // Astryx disables (it keeps its focus and says why on hover and focus), and the handles are gone.
  const stopped = !!draft.conflict;
  const why = stopped ? STOPPED : undefined;
  // One reorder behaviour for every section's list: a move names its item, which says the section it stays in.
  const reorderable = useMemo(
    () =>
      createReorderable({
        onReorder: ({ key, to }) => {
          if (!change(d => moveItem(d, String(key), to))) announce(STOPPED, 'assertive');
        },
        isReorderable: () => !stopped,
      }),
    [change, stopped, announce],
  );
  const here = (extra: { section?: string; item?: string; link?: string } = {}) =>
    entranceHref(slug, { view: shown?.key ?? null, ...extra });
  // Closing replaces the dialog's address, so Back never opens it again (D83 rule 8); the view shown stays.
  const close = () => navigate(here(), { replace: true });
  const sectionParam = params.get(SECTION_PARAM);
  const editingSection = sectionParam && sectionParam !== NEW ? sectionOf(doc, sectionParam) : undefined;
  const addingSection = sectionParam === NEW && !!shown;
  const editingItem = itemOf(doc, params.get(ITEM_PARAM));
  const linkTo = sectionOf(doc, params.get(LINK_PARAM));
  // An address that names a view, a section or an item the draft no longer has loses that part, in place of the
  // address before (D83 rule 8): the page shows what it can, and Back never returns to what is gone.
  const viewParam = params.get(VIEW_PARAM);
  const itemParam = params.get(ITEM_PARAM);
  const linkParam = params.get(LINK_PARAM);
  const gone = [
    viewParam && !viewOf(doc, viewParam) ? VIEW_PARAM : null,
    sectionParam && sectionParam !== NEW && !editingSection ? SECTION_PARAM : null,
    itemParam && !editingItem ? ITEM_PARAM : null,
    linkParam && !linkTo ? LINK_PARAM : null,
  ].filter((name): name is string => !!name);
  useEffect(() => {
    if (!gone.length) return;
    setParams(
      current => {
        const next = new URLSearchParams(current);
        for (const name of gone) next.delete(name);
        return next;
      },
      { replace: true },
    );
  }, [gone.join(), setParams]);

  if (!shown)
    return (
      <Card>
        <EmptyState
          headingLevel={2}
          title="Ingången har ingen vy ännu"
          description="En vy är det en yrkesgrupp ser först när den öppnar ingången. Ingången behöver minst en vy för att kunna publiceras."
          actions={<Button label="Ny vy" href={settingsHref(slug, { view: NEW })} />}
        />
      </Card>
    );
  const count = shown.sections.length;
  const moveSectionBy = (section: EntranceSection, index: number, by: -1 | 1) => {
    const to = index + by;
    if (to < 0 || to >= count) return;
    // Said as it is made, or why it is not: a move refused where it is made is never silent.
    if (!change(d => moveSection(d, section.key, to))) {
      announce(`${section.heading} flyttades inte. ${STOPPED}`, 'assertive');
      return;
    }
    announce(`${section.heading}, plats ${to + 1} av ${count}.`);
    // The section's card moves under the button pressed; the focus stays on it.
    focusLater(`entrance-${by < 0 ? 'up' : 'down'}-${section.key}`);
  };
  const dropSection = (section: EntranceSection) => {
    const index = shown.sections.findIndex(s => s.key === section.key);
    const next = shown.sections[index + 1] ?? shown.sections[index - 1];
    const answer = change(d => removeSection(d, section.key));
    if (!answer) return announce(STOPPED, 'assertive');
    focusLater(next ? sectionElementId(next.key) : NEW_SECTION_ID);
    said(`Avsnittet ${section.heading} är borttaget ur utkastet.`, answer);
  };
  const dropItem = (section: EntranceSection, item: EntranceItem, name: string) => {
    const index = section.items.findIndex(i => i.key === item.key);
    const next = section.items[index + 1] ?? section.items[index - 1];
    const answer = change(d => removeItem(d, item.key));
    if (!answer) return announce(STOPPED, 'assertive');
    focusLater(next ? itemElementId(next.key) : sectionElementId(section.key));
    said(`${name} är borttagen ur ${section.heading}.`, answer);
  };
  const row = (section: EntranceSection, item: EntranceItem) => {
    const check: EntranceItemCheck | undefined = view.items[item.key];
    const name = itemName(item, check);
    // A link always resolves; an item the draft's answer has not checked yet (one just added) is not marked.
    const lost = item.kind !== 'link' && check?.resolves === false;
    return (
      <ListItem
        key={item.key}
        itemKey={item.key}
        aria-label={name}
        label={
          <VStack gap={0.5} hAlign="start">
            <Text type="eyebrow">{itemKindLine(item, check)}</Text>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Link id={itemElementId(item.key)} href={here({ item: item.key })} color="primary" weight="semibold">
                {name}
              </Link>
              {lost && <Badge variant="warning" label="Visas inte för dig" />}
              {!lost && check?.nobody && <Badge variant="neutral" label="Erbjuds ingen läsare" />}
            </HStack>
          </VStack>
        }
        description={item.line ? <Text type="supporting">{item.line}</Text> : undefined}
        endContent={
          <IconButton
            variant="ghost"
            size="sm"
            label={`Ta bort ${name}`}
            tooltip={why ?? 'Ta bort'}
            icon={<Icon icon={TrashIcon} size="sm" />}
            isDisabled={stopped}
            onClick={() => dropItem(section, item, name)}
          />
        }
      />
    );
  };
  const sectionActions = (section: EntranceSection, index: number) => (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <DropdownMenu
        button={{ label: 'Lägg till', variant: 'secondary', size: 'sm', isDisabled: stopped, tooltip: why }}
        items={[
          {
            id: 'existing',
            label: 'Något som redan finns',
            href: offersHref(slug, { view: shown.key, section: section.key }),
          },
          { id: 'link', label: 'Länk', href: here({ link: section.key }) },
        ]}
      />
      <HStack gap={0} vAlign="center">
        <IconButton
          id={`entrance-up-${section.key}`}
          variant="ghost"
          size="sm"
          label={`Flytta upp ${section.heading}`}
          tooltip={why ?? 'Flytta upp'}
          icon={<Icon icon="arrowUp" size="sm" />}
          isDisabled={stopped || index === 0}
          onClick={() => moveSectionBy(section, index, -1)}
        />
        <IconButton
          id={`entrance-down-${section.key}`}
          variant="ghost"
          size="sm"
          label={`Flytta ned ${section.heading}`}
          tooltip={why ?? 'Flytta ned'}
          icon={<Icon icon="arrowDown" size="sm" />}
          isDisabled={stopped || index === count - 1}
          onClick={() => moveSectionBy(section, index, 1)}
        />
        <IconButton
          variant="ghost"
          size="sm"
          label={`Ändra ${section.heading}`}
          tooltip={why ?? 'Ändra rubriken'}
          icon={<Icon icon={PencilSquareIcon} size="sm" />}
          isDisabled={stopped}
          href={here({ section: section.key })}
        />
        <IconButton
          variant="ghost"
          size="sm"
          label={`Ta bort ${section.heading}`}
          tooltip={why ?? 'Ta bort'}
          icon={<Icon icon={TrashIcon} size="sm" />}
          isDisabled={stopped}
          // A section that holds something is asked for first: what is in it goes with it.
          onClick={() => (section.items.length ? setRemoving(section) : dropSection(section))}
        />
      </HStack>
    </HStack>
  );
  return (
    <>
      <HStack justify="between" vAlign="end" gap={3} wrap="wrap">
        <Selector
          label="Vy"
          options={doc.views.map(v => ({ value: v.key, label: v.name }))}
          value={shown.key}
          onChange={key => {
            const next = new URLSearchParams();
            next.set(VIEW_PARAM, key);
            setParams(next);
          }}
        />
        <Button
          id={NEW_SECTION_ID}
          variant="secondary"
          label="Nytt avsnitt"
          icon={<Icon icon={PlusIcon} />}
          href={here({ section: NEW })}
          isDisabled={stopped}
          tooltip={why}
        />
      </HStack>
      {count === 0 && (
        <Card>
          <EmptyState
            headingLevel={2}
            title="Vyn har inga avsnitt ännu"
            description="Ett avsnitt har en rubrik och det som hör till den, i den ordning läsaren ser det."
          />
        </Card>
      )}
      {shown.sections.map((section, index) => (
        <BoardCard
          key={section.key}
          id={sectionElementId(section.key)}
          title={section.heading}
          // Rows inset themselves; the words of an empty section stand on the heading's line.
          list={section.items.length > 0}
          action={sectionActions(section, index)}
          tools={
            section.line ? (
              <Text type="supporting" color="secondary">
                {section.line}
              </Text>
            ) : undefined
          }
        >
          {section.items.length ? (
            <List hasDividers aria-label={section.heading} reorderable={reorderable}>
              {section.items.map(item => row(section, item))}
            </List>
          ) : (
            <Text type="supporting" color="secondary">
              Inget i avsnittet ännu.
            </Text>
          )}
        </BoardCard>
      ))}
      <SectionDialog
        isOpen={addingSection || !!editingSection}
        section={editingSection?.section ?? null}
        isFull={addingSection && !mayAddSection(shown)}
        onClose={close}
        onSave={fields => {
          if (editingSection) {
            if (!change(d => changeSection(d, editingSection.section.key, fields))) return false;
          } else {
            const key = newKey('section', keysOf(doc), browserBytes);
            const answer = change(d => addSection(d, shown.key, { key, ...fields }));
            if (!answer) return false;
            said(`Avsnittet ${fields.heading.trim()} är tillagt.`, answer);
          }
          close();
          return true;
        }}
      />
      <ItemDialog
        item={editingItem?.item ?? null}
        check={editingItem ? view.items[editingItem.item.key] : undefined}
        onClose={close}
        onSave={fields => {
          if (editingItem && !change(d => changeItem(d, editingItem.item.key, fields))) return false;
          close();
          return true;
        }}
      />
      <LinkDialog
        section={linkTo?.section ?? null}
        problem={linkTo ? addProblem(doc, linkTo.section.key, 'link') : undefined}
        onClose={close}
        onSave={fields => {
          if (!linkTo) return false;
          const key = newKey('item', keysOf(doc), browserBytes);
          const answer = change(d => addItem(d, linkTo.section.key, linkItem(key, fields)));
          if (!answer) return false;
          said(`Länken ${fields.name.trim()} är tillagd i ${linkTo.section.heading}.`, answer);
          close();
          return true;
        }}
      />
      <AlertDialog
        isOpen={!!removing}
        onOpenChange={open => {
          if (!open) setRemoving(null);
        }}
        title={removing ? `Ta bort ${removing.heading}` : 'Ta bort avsnittet'}
        description={
          removing
            ? `Avsnittet och ${removing.items.length === 1 ? 'kortet' : `de ${removing.items.length} korten`} i det tas bort ur utkastet.`
            : ''
        }
        actionLabel="Ta bort"
        cancelLabel="Avbryt"
        onAction={() => {
          if (removing) dropSection(removing);
          setRemoving(null);
        }}
      />
    </>
  );
}

/** A section's heading and the line under it, for a new section or one that is there. */
function SectionDialog({
  isOpen,
  section,
  isFull,
  onSave,
  onClose,
}: {
  isOpen: boolean;
  section: EntranceSection | null;
  isFull: boolean;
  onSave: (fields: { heading: string; line: string }) => boolean;
  onClose: () => void;
}) {
  const [heading, setHeading] = useState('');
  const [line, setLine] = useState('');
  const [pressed, setPressed] = useState(false);
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    setHeading(section?.heading ?? '');
    setLine(section?.line ?? '');
    setPressed(false);
    setRefused(false);
  }, [isOpen, section?.key]);
  const problem = pressed && !heading.trim() ? 'Ge avsnittet en rubrik.' : undefined;
  const full = isFull ? `En vy rymmer högst ${ENTRANCE_SECTIONS_MAX} avsnitt.` : null;
  const submit = () => {
    setPressed(true);
    if (!heading.trim() || full) return;
    // Refused where it is made: the dialog stays, with what was written and why.
    setRefused(!onSave({ heading, line }));
  };
  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={open => {
        if (!open) onClose();
      }}
      width={520}
      purpose="form"
    >
      <DialogFrame
        header={
          <DialogHeader
            title={section ? 'Ändra avsnittet' : 'Nytt avsnitt'}
            onOpenChange={open => {
              if (!open) onClose();
            }}
            hasDivider={false}
          />
        }
        error={refused ? STOPPED : full}
        secondary={<Button variant="ghost" label="Avbryt" onClick={onClose} />}
        primary={<Button variant="primary" label={section ? 'Spara' : 'Lägg till'} onClick={submit} />}
      >
        <FormLayout>
          <TextInput
            label="Rubrik"
            value={heading}
            onChange={value => setHeading(value.slice(0, ENTRANCE_HEADING_MAX))}
            isRequired
            autoComplete="off"
            onEnter={submit}
            status={problem ? { type: 'error', message: problem } : undefined}
          />
          <TextInput
            label="Rad under rubriken"
            description="Visas under rubriken. Kan lämnas tom."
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

/**
 * An item's dialog, opened by its name: the line under the name, which the editor writes (first filled with what the
 * source declares), and for a link its own name and address. An item that does not resolve for the editor says why it
 * may not, and one that no reader would be offered says that.
 */
function ItemDialog({
  item,
  check,
  onSave,
  onClose,
}: {
  item: EntranceItem | null;
  check: EntranceItemCheck | undefined;
  onSave: (fields: { line: string; name?: string; address?: string }) => boolean;
  onClose: () => void;
}) {
  const [line, setLine] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [pressed, setPressed] = useState(false);
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (!item) return;
    setLine(item.line ?? '');
    setName(item.kind === 'link' ? item.name : '');
    setAddress(item.kind === 'link' ? item.address : '');
    setPressed(false);
    setRefused(false);
  }, [item?.key]);
  const link = item?.kind === 'link';
  const nameProblem = pressed && link && !name.trim() ? 'Ge länken ett namn.' : undefined;
  const addressProblem =
    pressed && link && !isAddress(address) ? 'Skriv en adress som börjar med http:// eller https://.' : undefined;
  const submit = () => {
    setPressed(true);
    if (link && (!name.trim() || !isAddress(address))) return;
    setRefused(!onSave(link ? { line, name, address } : { line }));
  };
  const lost = !!item && item.kind !== 'link' && check?.resolves === false;
  return (
    <Dialog
      isOpen={!!item}
      onOpenChange={open => {
        if (!open) onClose();
      }}
      width={560}
      purpose="form"
    >
      <DialogFrame
        header={
          <DialogHeader
            title={item ? itemName(item, check) : 'Kort'}
            subtitle={item ? itemKindLine(item, check) : undefined}
            onOpenChange={open => {
              if (!open) onClose();
            }}
            hasDivider={false}
          />
        }
        error={refused ? STOPPED : null}
        secondary={<Button variant="ghost" label="Avbryt" onClick={onClose} />}
        primary={<Button variant="primary" label="Spara" onClick={submit} />}
      >
        <VStack gap={4}>
          {lost && (
            <Banner
              status="warning"
              container="card"
              collapsible={false}
              title="Det här visas inte för dig"
              description="Det kan vara avstängt eller borttaget i sitt system, eller något du själv inte får använda. Den som får använda det ser det fortfarande, och den som inte får det ser aldrig kortet."
            />
          )}
          {!lost && check?.nobody && (
            <Banner
              status="info"
              container="card"
              collapsible={false}
              title="Erbjuds ingen av ingångens läsare"
              description="Ingen som får läsa ingången får använda det här just nu, så kortet visas inte för någon av dem."
            />
          )}
          <FormLayout>
            {link && (
              <>
                <TextInput
                  label="Namn"
                  value={name}
                  onChange={value => setName(value.slice(0, ENTRANCE_LINK_NAME_MAX))}
                  isRequired
                  autoComplete="off"
                  status={nameProblem ? { type: 'error', message: nameProblem } : undefined}
                />
                <TextInput
                  label="Adress"
                  type="url"
                  value={address}
                  onChange={value => setAddress(value.slice(0, ENTRANCE_ADDRESS_MAX))}
                  isRequired
                  autoComplete="off"
                  status={addressProblem ? { type: 'error', message: addressProblem } : undefined}
                />
              </>
            )}
            <TextInput
              label="Rad under namnet"
              description={
                link
                  ? 'Visas under namnet. Kan lämnas tom.'
                  : 'Visas under namnet. Från början står systemets egen beskrivning här. Kan lämnas tom.'
              }
              value={line}
              onChange={value => setLine(value.slice(0, ENTRANCE_LINE_MAX))}
              isOptional
              autoComplete="off"
              onEnter={submit}
            />
          </FormLayout>
        </VStack>
      </DialogFrame>
    </Dialog>
  );
}

/** A new link in a section: its name, its address and the line under it. */
function LinkDialog({
  section,
  problem,
  onSave,
  onClose,
}: {
  section: EntranceSection | null;
  problem: string | undefined;
  onSave: (fields: { name: string; address: string; line: string }) => boolean;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [line, setLine] = useState('');
  const [refused, setRefused] = useState(false);
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    if (!section) return;
    setName('');
    setAddress('');
    setLine('');
    setPressed(false);
    setRefused(false);
  }, [section?.key]);
  const nameProblem = pressed && !name.trim() ? 'Ge länken ett namn.' : undefined;
  const addressProblem =
    pressed && !isAddress(address) ? 'Skriv en adress som börjar med http:// eller https://.' : undefined;
  const submit = () => {
    setPressed(true);
    if (!name.trim() || !isAddress(address) || problem) return;
    setRefused(!onSave({ name, address, line }));
  };
  return (
    <Dialog
      isOpen={!!section}
      onOpenChange={open => {
        if (!open) onClose();
      }}
      width={560}
      purpose="form"
    >
      <DialogFrame
        header={
          <DialogHeader
            title="Ny länk"
            subtitle={section ? `I avsnittet ${section.heading}. Länken öppnas i en ny flik.` : undefined}
            onOpenChange={open => {
              if (!open) onClose();
            }}
            hasDivider={false}
          />
        }
        error={refused ? STOPPED : pressed ? (problem ?? null) : null}
        secondary={<Button variant="ghost" label="Avbryt" onClick={onClose} />}
        primary={<Button variant="primary" label="Lägg till" onClick={submit} />}
      >
        <FormLayout>
          <TextInput
            label="Namn"
            value={name}
            onChange={value => setName(value.slice(0, ENTRANCE_LINK_NAME_MAX))}
            isRequired
            autoComplete="off"
            status={nameProblem ? { type: 'error', message: nameProblem } : undefined}
          />
          <TextInput
            label="Adress"
            type="url"
            placeholder="https://"
            value={address}
            onChange={value => setAddress(value.slice(0, ENTRANCE_ADDRESS_MAX))}
            isRequired
            autoComplete="off"
            status={addressProblem ? { type: 'error', message: addressProblem } : undefined}
          />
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
