import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  ENTRANCE_ADDRESS_MAX,
  ENTRANCE_HEADING_MAX,
  ENTRANCE_LINE_MAX,
  ENTRANCE_LINK_NAME_MAX,
  ENTRANCE_OWNER_MAX,
  ENTRANCE_PAGE_TITLE_MAX,
  ENTRANCE_SECTIONS_MAX,
  ENTRANCE_SLUG_MAX,
  type EntranceAdminView,
  type EntranceDocument,
  type EntranceItem,
  type EntranceItemCheck,
  type EntranceItemState,
  type EntrancePage,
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
  RadioList,
  RadioListItem,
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
  PAGE_PARAM,
  PLACE_PARAM,
  SECTION_PARAM,
  VIEW_PARAM,
  entranceHref,
  itemElementId,
  offersHref,
  pageEditorHref,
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
  pageChoiceProblem,
  pageChoices,
  removeItem,
  removeSection,
  sectionOf,
  slugOf,
  isSlug,
  viewOf,
} from './entrance-draft';
import { CardTargetDialog } from './entrance-page-fields';
import {
  SLUG_WORDS,
  addPage,
  addPageProblem,
  pageByKey,
  pointerWords,
  pointersTo,
  removePage,
} from './entrance-page-draft';
import { STOPPED, type EntranceDraft } from './entrance-save';
import { OWNER_HELP, STATE_CHOICES, STATE_HELP, STATE_WORD, itemKindLine, itemName } from './entrance-words';
import { useFocusLater, useSaidWhenSaved } from './entrance-parts';

/**
 * Innehåll, an entrance's first tab (D165, board 15): one view at a time, chosen under "Vy" (`view`), its sections in
 * order, each a card with its heading, and in each the items in order. A section is added, renamed, moved and removed
 * by the buttons on its heading's line; an item is moved by its handle (Astryx's reorderable list: the handle, then
 * the arrow keys or the buttons its hint shows, or a drag, never a drag alone) and removed by its button. "Lägg till"
 * on a section offers the three things an entrance places (the system design, section 19): a guidance page, either a
 * new one, made with its title and address and opened in its editor, or one the entrance already has ("Sida i
 * ingången", chosen with the page editor's own chooser, a page the section already leads to shown and not offered
 * again); something of a connected system (a page of its own, board 30); or a link. An item's name opens its dialog,
 * where the line under it is written, except a page's, which leads to the page's editor and has its line behind its
 * pencil; an item that does not resolve for the editor says so, as does one that no reader would be offered. Under the
 * view's sections, "Sidor" lists every page of the entrance, placed in a view or not (which it says), each removed
 * behind a confirmation that says which cards go with it. Every dialog lies over the page in the address (D83 rule 8)
 * and gives the focus back to what opened it; a card added from one takes the focus to its name in the section, and a
 * removal sends it to the row after, or the heading over it.
 */
const NEW_SECTION_ID = 'entrance-new-section';
const and = new Intl.ListFormat('sv', { type: 'conjunction' });
/** The id of the pages' card's heading. */
const PAGES_ID = 'entrance-pages';
const pageRowId = (key: string) => `entrance-page-${key}`;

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
  const [removingPage, setRemovingPage] = useState<EntrancePage | null>(null);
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
  const here = (extra: { section?: string; item?: string; link?: string; page?: string; place?: string } = {}) =>
    entranceHref(slug, { view: shown?.key ?? null, ...extra });
  // Closing replaces the dialog's address, so Back never opens it again (D83 rule 8); the view shown stays.
  const close = () => navigate(here(), { replace: true });
  const sectionParam = params.get(SECTION_PARAM);
  const editingSection = sectionParam && sectionParam !== NEW ? sectionOf(doc, sectionParam) : undefined;
  const addingSection = sectionParam === NEW && !!shown;
  const editingItem = itemOf(doc, params.get(ITEM_PARAM));
  const linkTo = sectionOf(doc, params.get(LINK_PARAM));
  const pageTo = sectionOf(doc, params.get(PAGE_PARAM));
  const placeTo = sectionOf(doc, params.get(PLACE_PARAM));
  // An address that names a view, a section or an item the draft no longer has loses that part, in place of the
  // address before (D83 rule 8): the page shows what it can, and Back never returns to what is gone.
  const viewParam = params.get(VIEW_PARAM);
  const itemParam = params.get(ITEM_PARAM);
  const linkParam = params.get(LINK_PARAM);
  const pageParam = params.get(PAGE_PARAM);
  const placeParam = params.get(PLACE_PARAM);
  const gone = [
    viewParam && !viewOf(doc, viewParam) ? VIEW_PARAM : null,
    sectionParam && sectionParam !== NEW && !editingSection ? SECTION_PARAM : null,
    itemParam && !editingItem ? ITEM_PARAM : null,
    linkParam && !linkTo ? LINK_PARAM : null,
    pageParam && !pageTo ? PAGE_PARAM : null,
    placeParam && !placeTo ? PLACE_PARAM : null,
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
  // A card added from a dialog takes the focus, to its name in the section, once the dialog has closed and given the
  // focus back to what opened it (Astryx: an effect that runs once it is closed); closing waits for the address.
  const [focusAfter, setFocusAfter] = useState<string | null>(null);
  const adding = !!linkTo || !!placeTo;
  useEffect(() => {
    if (!focusAfter || adding) return;
    focusLater(focusAfter);
    setFocusAfter(null);
  }, [focusAfter, adding, focusLater]);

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
  const dropPage = (page: EntrancePage) => {
    const pages = doc.pages ?? [];
    const index = pages.findIndex(p => p.key === page.key);
    const next = pages[index + 1] ?? pages[index - 1];
    const answer = change(d => removePage(d, page.key));
    if (!answer) return announce(STOPPED, 'assertive');
    // The page after it takes the focus; with the last page the card goes, and the focus to the way to add a section.
    focusLater(next ? pageRowId(next.key) : NEW_SECTION_ID);
    said(`Sidan ${page.title} är borttagen ur utkastet.`, answer);
  };
  const row = (section: EntranceSection, item: EntranceItem) => {
    const check: EntranceItemCheck | undefined = view.items[item.key];
    // A page is the entrance's own: named by its title in the draft, and its name leads to its editor.
    const page = item.kind === 'page' ? pageByKey(doc, item.page) : undefined;
    const name = page ? page.title : itemName(item, check);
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
              <Link
                id={itemElementId(item.key)}
                href={page ? pageEditorHref(slug, page.slug) : here({ item: item.key })}
                color="primary"
                weight="semibold"
              >
                {name}
              </Link>
              {lost && <Badge variant="warning" label="Visas inte för dig" />}
              {!lost && check?.nobody && <Badge variant="neutral" label="Erbjuds ingen läsare" />}
              {item.kind !== 'figure' && item.state && <Badge variant="neutral" label={STATE_WORD[item.state]} />}
            </HStack>
          </VStack>
        }
        description={
          item.line || (item.kind !== 'figure' && item.owner) ? (
            <VStack gap={0.5}>
              {item.line && <Text type="supporting">{item.line}</Text>}
              {item.kind !== 'figure' && item.owner && (
                <Text type="supporting" color="secondary">
                  Ägs av {item.owner}
                </Text>
              )}
            </VStack>
          ) : undefined
        }
        endContent={
          <HStack gap={0} vAlign="center">
            {page && (
              <IconButton
                variant="ghost"
                size="sm"
                label={`Ändra raden under ${name}`}
                tooltip={why ?? 'Ändra raden under namnet'}
                icon={<Icon icon={PencilSquareIcon} size="sm" />}
                isDisabled={stopped}
                href={here({ item: item.key })}
              />
            )}
            <IconButton
              variant="ghost"
              size="sm"
              label={`Ta bort ${name}`}
              tooltip={why ?? 'Ta bort'}
              icon={<Icon icon={TrashIcon} size="sm" />}
              isDisabled={stopped}
              onClick={() => dropItem(section, item, name)}
            />
          </HStack>
        }
      />
    );
  };
  // A page the entrance already has, placed in the section: offered while one is not in it yet, otherwise it says why.
  const placePage = (section: EntranceSection) => {
    const none = pageChoiceProblem(pageChoices(doc, section.key));
    return none
      ? { isDisabled: true, description: none }
      : { description: 'En sida som ingången redan har', href: here({ place: section.key }) };
  };
  const sectionActions = (section: EntranceSection, index: number) => (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <DropdownMenu
        button={{ label: 'Lägg till', variant: 'secondary', size: 'sm', isDisabled: stopped, tooltip: why }}
        items={[
          { id: 'page', label: 'Ny sida', href: here({ page: section.key }) },
          { id: 'placed-page', label: 'Sida i ingången', ...placePage(section) },
          {
            id: 'existing',
            label: 'Något som redan finns',
            description: 'Från ett anslutet system',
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
      {/* Every page of the entrance, also one no view places: shown once the entrance has a page. */}
      {(doc.pages ?? []).length > 0 && (
        <PagesCard slug={slug} doc={doc} stopped={stopped} why={why} onRemove={setRemovingPage} />
      )}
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
        check={
          editingItem?.item.kind === 'page'
            ? { resolves: true, name: pageByKey(doc, editingItem.item.page)?.title ?? editingItem.item.page }
            : editingItem
              ? view.items[editingItem.item.key]
              : undefined
        }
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
          // The card is drawn at once, while it is saved: the focus goes to its name once the dialog has closed.
          setFocusAfter(itemElementId(key));
          close();
          return true;
        }}
      />
      {/* "Sida i ingången": the page editor's own chooser of a page, here for a card in a section. */}
      <CardTargetDialog
        kind={placeTo ? 'page' : null}
        document={doc}
        pages={
          placeTo
            ? pageChoices(doc, placeTo.section.key).map(({ page, placed }) =>
                placed ? { page, placed: 'Finns redan i avsnittet.' } : { page },
              )
            : []
        }
        where={placeTo ? `I avsnittet ${placeTo.section.heading}. En sida som ingången redan har.` : ''}
        none="Ingången har ingen sida ännu."
        problem={placeTo ? addProblem(doc, placeTo.section.key, 'page') : undefined}
        onClose={close}
        onAdd={item => {
          if (!placeTo || item.kind !== 'page') return 'Avsnittet finns inte längre.';
          const answer = change(d => addItem(d, placeTo.section.key, item));
          if (!answer) return STOPPED;
          said(
            `Sidan ${pageByKey(doc, item.page)?.title ?? item.page} är tillagd i ${placeTo.section.heading}.`,
            answer,
          );
          // As for a link: the card is drawn at once, while it is saved, and the focus goes to its name.
          setFocusAfter(itemElementId(item.key));
          close();
          return null;
        }}
      />
      <PageDialog
        slug={slug}
        doc={doc}
        section={pageTo?.section ?? null}
        onClose={close}
        onSave={async fields => {
          if (!pageTo) return 'Avsnittet finns inte längre.';
          const taken = keysOf(doc);
          const pageKey = newKey('page', taken, browserBytes);
          const itemKey = newKey('item', new Set([...taken, pageKey]), browserBytes);
          // A refusal is said in the dialog, where the page was made, and not again in the page's line.
          const answer = draft.changePlaced(d =>
            addPage(
              d,
              { key: pageKey, slug: fields.slug, title: fields.title },
              { section: pageTo.section.key, itemKey, line: fields.line },
            ),
          );
          if (!answer) return STOPPED;
          // The page is made in the draft only once the server holds it: then its editor opens, in place of the dialog.
          const { saved, refusal } = await answer;
          if (!saved) return refusal ?? 'Sidan kunde inte sparas.';
          said(
            `Sidan ${fields.title.trim()} är tillagd i ${pageTo.section.heading}.`,
            answer.then(a => a.saved),
          );
          navigate(pageEditorHref(slug, fields.slug.trim()), { replace: true });
          return null;
        }}
      />
      <AlertDialog
        isOpen={!!removingPage}
        onOpenChange={open => {
          if (!open) setRemovingPage(null);
        }}
        title={removingPage ? `Ta bort sidan ${removingPage.title}` : 'Ta bort sidan'}
        description={
          removingPage
            ? `Sidan tas bort ur utkastet med allt den innehåller. ${pointerWords(pointersTo(doc, removingPage.key))}`
            : ''
        }
        actionLabel="Ta bort"
        cancelLabel="Avbryt"
        onAction={() => {
          if (removingPage) dropPage(removingPage);
          setRemovingPage(null);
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
 * source declares), and for a link its own name and address. An item drawn as a card, every kind but a figure, also has
 * who owns the service and whether it is new or coming (D167 item 7), which the card says under its rule. An item that
 * does not resolve for the editor says why it may not, and one that no reader would be offered says that.
 */
function ItemDialog({
  item,
  check,
  onSave,
  onClose,
}: {
  item: EntranceItem | null;
  check: EntranceItemCheck | undefined;
  onSave: (fields: {
    line: string;
    name?: string;
    address?: string;
    owner?: string;
    state?: EntranceItemState | null;
  }) => boolean;
  onClose: () => void;
}) {
  const [line, setLine] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [owner, setOwner] = useState('');
  const [state, setState] = useState<EntranceItemState | 'none'>('none');
  const [pressed, setPressed] = useState(false);
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (!item) return;
    setLine(item.line ?? '');
    setName(item.kind === 'link' ? item.name : '');
    setAddress(item.kind === 'link' ? item.address : '');
    setOwner(item.kind === 'figure' ? '' : (item.owner ?? ''));
    setState(item.kind === 'figure' ? 'none' : (item.state ?? 'none'));
    setPressed(false);
    setRefused(false);
  }, [item?.key]);
  const link = item?.kind === 'link';
  // A figure is a tile, not a card: it has no owner and no state.
  const card = !!item && item.kind !== 'figure';
  const nameProblem = pressed && link && !name.trim() ? 'Ge länken ett namn.' : undefined;
  const addressProblem =
    pressed && link && !isAddress(address) ? 'Skriv en adress som börjar med http:// eller https://.' : undefined;
  const submit = () => {
    setPressed(true);
    if (link && (!name.trim() || !isAddress(address))) return;
    const service = card ? { owner, state: state === 'none' ? null : state } : {};
    setRefused(!onSave(link ? { line, name, address, ...service } : { line, ...service }));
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
            {card && (
              <>
                <TextInput
                  label="Ägare"
                  description={OWNER_HELP}
                  value={owner}
                  onChange={value => setOwner(value.slice(0, ENTRANCE_OWNER_MAX))}
                  isOptional
                  autoComplete="off"
                  onEnter={submit}
                />
                <RadioList
                  label="Tillstånd"
                  description={STATE_HELP}
                  value={state}
                  onChange={value => setState(value as EntranceItemState | 'none')}
                >
                  {STATE_CHOICES.map(choice => (
                    <RadioListItem key={choice.value} value={choice.value} label={choice.label} />
                  ))}
                </RadioList>
              </>
            )}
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

/**
 * "Sidor": every guidance page of the entrance, placed in a view or not, since a page can stand without a card. A page's
 * title leads to its editor; the line under it says its address and where cards lead to it. Removing one asks first,
 * and says which cards go with it.
 */
function PagesCard({
  slug,
  doc,
  stopped,
  why,
  onRemove,
}: {
  slug: string;
  doc: EntranceDocument;
  stopped: boolean;
  why: string | undefined;
  onRemove: (page: EntrancePage) => void;
}) {
  const pages = doc.pages ?? [];
  const where = (page: EntrancePage) => {
    const pointers = pointersTo(doc, page.key);
    const places = pointers.map(p => (p.kind === 'section' ? `i ${p.view} › ${p.section}` : `på sidan ${p.page}`));
    // A page no view places is reached only from here or from another page: said, since "Sida i ingången" places it.
    if (pointers.some(p => p.kind === 'section')) return `Kort till sidan finns ${and.format(places)}.`;
    return places.length
      ? `Står inte i någon vy. Kort till sidan finns ${and.format(places)}.`
      : 'Står inte i någon vy, och inget kort leder hit.';
  };
  return (
    <BoardCard id={PAGES_ID} title="Sidor" count={pages.length} list>
      <List hasDividers aria-label="Sidor">
        {pages.map(page => (
          <ListItem
            key={page.key}
            aria-label={page.title}
            label={
              <VStack gap={0.5} hAlign="start">
                <Text type="eyebrow">Sida</Text>
                <Link id={pageRowId(page.key)} href={pageEditorHref(slug, page.slug)} color="primary" weight="semibold">
                  {page.title}
                </Link>
              </VStack>
            }
            description={
              <VStack gap={0}>
                <Text type="supporting">{`/entrances/${slug}/${page.slug}`}</Text>
                <Text type="supporting">{where(page)}</Text>
              </VStack>
            }
            endContent={
              <IconButton
                variant="ghost"
                size="sm"
                label={`Ta bort sidan ${page.title}`}
                tooltip={why ?? 'Ta bort'}
                icon={<Icon icon={TrashIcon} size="sm" />}
                isDisabled={stopped}
                onClick={() => onRemove(page)}
              />
            }
          />
        ))}
      </List>
    </BoardCard>
  );
}

/**
 * "Ny sida" in a section: the page's title and its address name, offered from the title until the editor writes one of
 * their own, and the line under its card. The page and its card in the section are one change; once the server holds
 * it, the page's editor opens in place of the dialog, and a refusal stays in the dialog with what was written.
 */
function PageDialog({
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
            subtitle={section ? `En sida i ingången, med ett kort till den i avsnittet ${section.heading}.` : undefined}
            onOpenChange={open => {
              if (!open) onClose();
            }}
            hasDivider={false}
          />
        }
        error={refused}
        secondary={<Button variant="ghost" label="Avbryt" onClick={onClose} />}
        primary={<Button variant="primary" label="Skapa sidan" isLoading={busy} onClick={() => void submit()} />}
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
