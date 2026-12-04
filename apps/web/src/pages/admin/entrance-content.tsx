import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ENTRANCE_ADDRESS_MAX,
  ENTRANCE_LINE_MAX,
  ENTRANCE_LINK_NAME_MAX,
  ENTRANCE_PAGE_TITLE_MAX,
  ENTRANCE_SLUG_MAX,
  type EntranceDocument,
  type EntrancePage,
  type EntranceSection,
  type EntranceView,
} from '@clew/contracts/entrances';
import {
  Button,
  Dialog,
  DialogHeader,
  DocumentTextIcon,
  FormLayout,
  HashtagIcon,
  Heading,
  HStack,
  Icon,
  IconButton,
  LinkIcon,
  List,
  ListItem,
  Squares2X2Icon,
  Text,
  TextInput,
  TrashIcon,
  VStack,
  createReorderable,
} from '@clew/ui';
import { DialogFrame } from '../../components/shell/dialog-frame';
import { pageEditorHref } from './entrance-address';
import { isAddress, isSlug, sectionName, slugOf } from './entrance-draft';
import { SLUG_WORDS, addPageProblem, pointersTo } from './entrance-page-draft';
import { STOPPED } from './entrance-save';
import { sectionHoldsWords } from './entrance-words';

/**
 * Innehåll, the first tab of the workspace's panel (D169, board 2): what may be added to the view on the canvas
 * ("Lägg till": a section, something of a connected system, a guidance page, a link), the view's sections in order with
 * the buttons that move and remove them, and the entrance's guidance pages, each leading to its editor. What is added
 * from here goes in the view's last section; from a section's own "Lägg till" on the canvas, in that section; a section
 * is added where it stands, its heading's field taking the focus. The sections are sorted by their rows' handles too
 * (Astryx's reorderable list). And the dialogs the workspace adds with: a link and a new guidance page. Each lies over
 * the page in the address (D83 rule 8), gives the focus back to what opened it, and adds to the workspace's draft,
 * which is held until "Spara ändringar".
 */
export type AddKind = 'section' | 'offers' | 'page' | 'link';
export const ADD_KINDS: ReadonlyArray<{ kind: AddKind; label: string; about: string; icon: typeof HashtagIcon }> = [
  { kind: 'section', label: 'Avsnitt', about: 'En rubrik och det som hör till den', icon: HashtagIcon },
  {
    kind: 'offers',
    label: 'Från anslutna system',
    about: 'Verktyg, siffror, assistenter och åtgärder',
    icon: Squares2X2Icon,
  },
  { kind: 'page', label: 'Vägledningssida', about: 'En sida du skriver här, från block', icon: DocumentTextIcon },
  { kind: 'link', label: 'Länk', about: 'En adress utanför ingången', icon: LinkIcon },
];
/** The row of "Lägg till" that adds this kind: where the focus goes back to from what it opened. */
export const addRowId = (kind: AddKind) => `entrance-add-${kind}`;
/** A section's row in the panel. */
export const sectionRowId = (key: string) => `entrance-row-${key}`;
/** A guidance page's row in the panel. */
export const pageRowId = (key: string) => `entrance-page-${key}`;
/** The id of a section's move or removal button, on the canvas or in the panel. */
export const sectionButtonId = (from: 'canvas' | 'panel', what: 'up' | 'down' | 'remove', key: string) =>
  `entrance-${from}-${what}-${key}`;
const and = new Intl.ListFormat('sv', { type: 'conjunction' });
/** A row's words wrap rather than being cut, so the whole of them is seen in a 320 px fold too (1.4.10). */
const wrapped = (words: string) => (
  <Text type="supporting" color="secondary">
    {words}
  </Text>
);

/** "Sida i ingången": a page the entrance already has, placed in a section (the boards draw no word for it). */
export const PLACE_PAGE = { label: 'Sida i ingången', about: 'En sida som ingången redan har' } as const;
/** The words of what a kind adds, the same in the panel's "Lägg till" and a section's own (board 2). */
export const addWords = (kind: AddKind) => ADD_KINDS.find(k => k.kind === kind)!;

/**
 * A section's buttons (boards 2 and 3): move it up, move it down, remove it; on the canvas at the end of its heading's
 * line, and in the panel at the end of its row. Each is named for the section it acts on ("Flytta upp avsnittet
 * Verktyg", as the board names them), so it is never taken for a card's. The canvas and the panel name theirs alike:
 * they are the same action on the same section, and each moves the section in both places. While a conflict stops the
 * page each is disabled the way Astryx disables (it keeps its focus and says why).
 */
export function SectionMoves({
  section,
  index,
  count,
  from,
  stopped,
  onMove,
  onRemove,
}: {
  section: EntranceSection;
  index: number;
  count: number;
  from: 'canvas' | 'panel';
  stopped: boolean;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const why = stopped ? STOPPED : undefined;
  return (
    <HStack gap={0} vAlign="center">
      <IconButton
        id={sectionButtonId(from, 'up', section.key)}
        variant="ghost"
        size="sm"
        label={`Flytta upp avsnittet ${sectionName(section)}`}
        tooltip={why ?? 'Flytta upp'}
        icon={<Icon icon="arrowUp" size="sm" />}
        isDisabled={stopped || index === 0}
        onClick={() => onMove(-1)}
      />
      <IconButton
        id={sectionButtonId(from, 'down', section.key)}
        variant="ghost"
        size="sm"
        label={`Flytta ned avsnittet ${sectionName(section)}`}
        tooltip={why ?? 'Flytta ned'}
        icon={<Icon icon="arrowDown" size="sm" />}
        isDisabled={stopped || index === count - 1}
        onClick={() => onMove(1)}
      />
      <IconButton
        id={sectionButtonId(from, 'remove', section.key)}
        variant="ghost"
        size="sm"
        label={`Ta bort avsnittet ${sectionName(section)}`}
        tooltip={why ?? 'Ta bort'}
        icon={<Icon icon={TrashIcon} size="sm" />}
        isDisabled={stopped}
        onClick={onRemove}
      />
    </HStack>
  );
}

/** Where a guidance page's cards stand, as its row says it: in which views and sections, or that no view places it. */
export function pageWhereWords(doc: EntranceDocument, page: EntrancePage): string {
  const pointers = pointersTo(doc, page.key);
  const places = pointers.map(p => (p.kind === 'section' ? `i ${p.view} › ${p.section}` : `på sidan ${p.page}`));
  // A page no view places is reached only from here or from another page: said, since "Sida i ingången" places it.
  if (pointers.some(p => p.kind === 'section')) return `Kort till sidan finns ${and.format(places)}.`;
  return places.length
    ? `Står inte i någon vy. Kort till sidan finns ${and.format(places)}.`
    : 'Står inte i någon vy, och inget kort leder hit.';
}

export function ContentTab({
  slug,
  doc,
  shown,
  stopped,
  onAdd,
  onFocusSection,
  onMoveSection,
  onReorderSection,
  onRemoveSection,
  onRemovePage,
}: {
  slug: string;
  doc: EntranceDocument;
  /** The view on the canvas, or none when the entrance has no view yet. */
  shown: EntranceView | undefined;
  stopped: boolean;
  onAdd: (kind: AddKind) => void;
  onFocusSection: (section: EntranceSection) => void;
  onMoveSection: (section: EntranceSection, index: number, by: -1 | 1) => void;
  /** A section moved by its row's handle (Astryx's reorderable list): dragged, or with the arrow keys. */
  onReorderSection: (key: string, to: number) => void;
  onRemoveSection: (section: EntranceSection) => void;
  onRemovePage: (page: EntrancePage) => void;
}) {
  const sections = shown?.sections ?? [];
  const pages = doc.pages ?? [];
  // The rows are sorted by their handles as Astryx's lists are: dragged, or the handle pressed and the arrow keys.
  const reorderable = useMemo(
    () =>
      createReorderable({
        onReorder: ({ key, to }) => onReorderSection(String(key), to),
        isReorderable: () => !stopped,
      }),
    [onReorderSection, stopped],
  );
  const why = stopped ? STOPPED : undefined;
  // What needs a section to go in says so while the view has none, and a section needs a view; while the page is
  // stopped, each says why it waits.
  const missing = (kind: AddKind) =>
    stopped
      ? STOPPED
      : !shown
        ? 'Lägg till en vy först.'
        : kind !== 'section' && !sections.length
          ? 'Lägg till ett avsnitt först.'
          : null;
  return (
    <VStack gap={5}>
      <VStack gap={1}>
        <Heading level={3} accessibilityLevel={2}>
          Lägg till
        </Heading>
        <List aria-label="Att lägga till" density="compact">
          {ADD_KINDS.map(k => (
            <ListItem
              key={k.kind}
              id={addRowId(k.kind)}
              label={<Text>{k.label}</Text>}
              description={wrapped(missing(k.kind) ?? k.about)}
              startContent={<Icon icon={k.icon} color="secondary" />}
              isDisabled={!!missing(k.kind)}
              onClick={() => onAdd(k.kind)}
            />
          ))}
        </List>
      </VStack>
      {shown && sections.length > 0 && (
        <VStack gap={1}>
          <Heading level={3} accessibilityLevel={2}>
            {`Avsnitt i vyn ${shown.name}`}
          </Heading>
          <List aria-label={`Avsnitt i vyn ${shown.name}`} density="compact" reorderable={reorderable}>
            {sections.map((section, index) => (
              <ListItem
                key={section.key}
                itemKey={section.key}
                id={sectionRowId(section.key)}
                aria-label={`avsnittet ${sectionName(section)}`}
                label={<Text>{sectionName(section)}</Text>}
                description={wrapped(sectionHoldsWords(section))}
                onClick={() => onFocusSection(section)}
                endContent={
                  <SectionMoves
                    section={section}
                    index={index}
                    count={sections.length}
                    from="panel"
                    stopped={stopped}
                    onMove={by => onMoveSection(section, index, by)}
                    onRemove={() => onRemoveSection(section)}
                  />
                }
              />
            ))}
          </List>
        </VStack>
      )}
      {pages.length > 0 && (
        <VStack gap={1}>
          <Heading level={3} accessibilityLevel={2}>
            Ingångens sidor
          </Heading>
          <List aria-label="Ingångens sidor" density="compact">
            {pages.map(page => (
              <ListItem
                key={page.key}
                id={pageRowId(page.key)}
                label={<Text>{page.title}</Text>}
                description={wrapped(pageWhereWords(doc, page))}
                href={pageEditorHref(slug, page.slug)}
                endContent={
                  <IconButton
                    variant="ghost"
                    size="sm"
                    label={`Ta bort sidan ${page.title}`}
                    tooltip={why ?? 'Ta bort'}
                    icon={<Icon icon={TrashIcon} size="sm" />}
                    isDisabled={stopped}
                    onClick={() => onRemovePage(page)}
                  />
                }
              />
            ))}
          </List>
        </VStack>
      )}
    </VStack>
  );
}

/** A new link in a section: its name, its address and the line under it. */
export function LinkDialog({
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
            subtitle={section ? `I avsnittet ${sectionName(section)}. Länken öppnas i en ny flik.` : undefined}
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

/**
 * "Ny sida" in a section: the page's title and its address name, offered from the title until the editor writes one of
 * their own, and the line under its card. "Lägg till" makes the page and its card in the section one change, held in
 * the workspace with the others until "Spara ändringar"; the page's editor opens from its row or its card once it is
 * saved. What cannot be added (a full section, an address taken, a page stopped by a conflict) stays in the dialog with
 * what was written.
 */
export function PageDialog({
  slug,
  doc,
  section,
  onSave,
  onClose,
}: {
  slug: string;
  doc: EntranceDocument;
  section: EntranceSection | null;
  onSave: (fields: { title: string; slug: string; line: string }) => Promise<string | null>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const [address, setAddress] = useState('');
  const [line, setLine] = useState('');
  const own = useRef(false);
  const [pressed, setPressed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  useEffect(() => {
    if (!section) return;
    setTitle('');
    setAddress('');
    setLine('');
    own.current = false;
    setPressed(false);
    setBusy(false);
    setRefused(null);
  }, [section?.key]);
  const titleProblem = pressed && !title.trim() ? 'Ge varje sida en rubrik.' : undefined;
  const slugProblem = !pressed
    ? undefined
    : !isSlug(address)
      ? SLUG_WORDS
      : (doc.pages ?? []).some(p => p.slug === address)
        ? 'Två sidor i ingången har samma adress.'
        : undefined;
  const problem = section ? addPageProblem(doc, section.key) : undefined;
  const submit = async () => {
    setPressed(true);
    if (busy || !title.trim() || !isSlug(address) || (doc.pages ?? []).some(p => p.slug === address)) return;
    if (problem) return setRefused(problem);
    setBusy(true);
    const answer = await onSave({ title, slug: address, line });
    setBusy(false);
    setRefused(answer);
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
            title="Ny sida"
            subtitle={
              section
                ? `En sida i ingången, med ett kort till den i avsnittet ${sectionName(section)}. Den sparas med dina andra ändringar.`
                : undefined
            }
            onOpenChange={open => {
              if (!open) onClose();
            }}
            hasDivider={false}
          />
        }
        error={refused}
        secondary={<Button variant="ghost" label="Avbryt" onClick={onClose} />}
        primary={<Button variant="primary" label="Lägg till" isLoading={busy} onClick={() => void submit()} />}
      >
        <FormLayout>
          <TextInput
            label="Rubrik"
            description="Sidans rubrik, till exempel Kommunicera evenemang."
            value={title}
            onChange={value => {
              const next = value.slice(0, ENTRANCE_PAGE_TITLE_MAX);
              setTitle(next);
              if (!own.current) setAddress(slugOf(next));
            }}
            isRequired
            autoComplete="off"
            status={titleProblem ? { type: 'error', message: titleProblem } : undefined}
          />
          <TextInput
            label="Adress"
            description={`Sidan nås på /entrances/${slug}/${address || '…'}.`}
            value={address}
            onChange={value => {
              own.current = true;
              setAddress(value.slice(0, ENTRANCE_SLUG_MAX));
            }}
            isRequired
            autoComplete="off"
            autoCapitalize="none"
            hasAutoCorrect={false}
            hasSpellCheck={false}
            status={slugProblem ? { type: 'error', message: slugProblem } : undefined}
          />
          <TextInput
            label="Rad under namnet"
            description="Visas under sidans namn på kortet i avsnittet. Kan lämnas tom."
            value={line}
            onChange={value => setLine(value.slice(0, ENTRANCE_LINE_MAX))}
            isOptional
            autoComplete="off"
            onEnter={() => void submit()}
          />
        </FormLayout>
      </DialogFrame>
    </Dialog>
  );
}
