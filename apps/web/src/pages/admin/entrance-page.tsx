import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { SessionUser } from '@clew/contracts';
import { POSITION_KEY, readScimGroupKey } from '@clew/contracts/scim-group-key';
import type {
  EntranceAdminView,
  EntranceDocument,
  EntrancePage,
  EntrancePageEntry,
  EntranceReadBlock,
} from '@clew/contracts/entrances';
import {
  AcademicCapIcon,
  AdjustmentsHorizontalIcon,
  AlertDialog,
  ArrowsRightLeftIcon,
  Badge,
  Bars3BottomLeftIcon,
  Button,
  Card,
  ClipboardDocumentIcon,
  Divider,
  EditorBlock,
  EditorCanvas,
  EditorFold,
  EditorPanel,
  EditorTabs,
  EmptyState,
  HashtagIcon,
  Heading,
  HStack,
  Icon,
  IconButton,
  InformationCircleIcon,
  List,
  ListBulletIcon,
  ListItem,
  PersonAvatar,
  QuestionMarkCircleIcon,
  Squares2X2Icon,
  StackItem,
  Text,
  ToggleButton,
  TrashIcon,
  UserIcon,
  VStack,
  focusEditorBlock,
  useAnnounce,
  useMediaQuery,
  type EditorTab,
  type EditorViewport,
} from '@clew/ui';
import { ApiError } from '../../api-error';
import { adminQueries } from '../../queries';
import { errorMessage } from '../../query-policy';
import { usePageTitle } from '../../page-title';
import { mobileQuery } from '../../media';
import { AdminShell } from './shell';
import { STOPPED, useEntranceDraft, type EntranceDraft } from './entrance-save';
import { DraftTrouble, useSaidWhenSaved } from './entrance-parts';
import { BLOCK_PARAM, ENTRANCES_PATH, entranceHref, pageEditorHref } from './entrance-address';
import { browserBytes } from './entrance-draft';
import {
  ADDABLE,
  ADD_WORDS,
  KIND_NAME,
  addEntry,
  addEntryProblem,
  changeEntry,
  changePage,
  draftPreview,
  entryProblem,
  entrySummary,
  idMaker,
  moveEntry,
  newEntry,
  pageByKey,
  pageBySlug,
  pageProblem,
  placeWords,
  removeEntry,
  removalWords,
  roleWords,
  type AddableKind,
  type FieldProblem,
} from './entrance-page-draft';
import { EntryFields, FieldsHead, PageFields, type FieldsContext, type PageCopy } from './entrance-page-fields';
import { stateOf } from './entrance-words';
// The reader's own drawing of a page's entries and its menu: the canvas and the preview draw a page with the components
// its reader's page draws it with.
import { PageEntries } from '../../components/entrances/page-entries';
import { PageMenuButton, PageMenuPanel } from '../../components/entrances/page-menu';

/**
 * The editor of one guidance page (D165 items 3 and 8, step 2; canvas boards 17 and 17b), at
 * `/admin/entrances/<entrance>/pages/<page>`, for whoever keeps the entrance: Astryx's page template `editor` in the
 * administration's frame (`editor-workspace.tsx`). The head is the page's: the way back to its entrance, its title, the
 * entrance's state, "Förhandsvisa". Beside the canvas stands the panel, whose first tab, Block, adds a part or one of
 * the nine kinds of block a draft may hold and lists the page's entries in order, moved and removed by buttons; its
 * second, Egenskaper, holds the selected entry's fields, or the page's own when none is selected. The canvas is the page
 * as its reader will meet it, drawn with the reader's components from `draftPreview`, every entry a selectable card.
 * The entry selected is in the address (`block`), so a reload and the offers' page come back to it.
 *
 * Everything is the entrance's one draft, saved through its one saving (`entrance-save.ts`): an entry added, moved or
 * removed is a change at once; a field saves when it is left, a choice when it is made, and "Spara" saves what the
 * selected entry's fields hold. A conflict stops the page as on the entrance's other pages; a refusal is said where the
 * field is, and what was written stays in the field. Publishing is the entrance's, on its page.
 */
const PAGE = '#page';
const PROPERTIES_HEAD = 'page-properties-head';
const ADD_LIST = 'page-add-list';
const blockElementId = (id: string) => `page-block-${id}`;
const rowElementId = (id: string) => `page-row-${id}`;
const ICONS: Record<AddableKind, typeof HashtagIcon> = {
  part: HashtagIcon,
  text: Bars3BottomLeftIcon,
  notice: InformationCircleIcon,
  cards: Squares2X2Icon,
  comparison: ArrowsRightLeftIcon,
  checklist: ListBulletIcon,
  chooser: QuestionMarkCircleIcon,
  questions: AcademicCapIcon,
  copy: ClipboardDocumentIcon,
  contact: UserIcon,
};
/** What an action's card in preview says when pressed: no action is started from a preview. */
const PREVIEW_ACTION =
  'I förhandsvisningen startas ingen åtgärd. Läsaren startar den från sidan när ingången är publicerad.';
const date = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' });
/** The positions the directory pushes (`position:<code>` groups, D108 item 5), by code, from the audience editor's list. */
const positionsOf = (groups: ReadonlyArray<{ id: string; label: string }> | undefined) =>
  (groups ?? []).flatMap(group => {
    const key = readScimGroupKey(group.id);
    return key?.prefix === POSITION_KEY ? [{ code: key.value, label: group.label }] : [];
  });

export function AdminEntrancePageEditor({ user }: { user: SessionUser }) {
  const { slug = '', page: pageSlug = '' } = useParams<{ slug: string; page: string }>();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const draft = useEntranceDraft(slug);
  const { view, document: doc, query } = draft;
  // The page is followed by its key once found, so a change of its address keeps the editor on it.
  const [known, setKnown] = useState<string | null>(null);
  const page = doc ? (pageByKey(doc, known) ?? pageBySlug(doc, pageSlug)) : undefined;
  useEffect(() => {
    if (page && page.key !== known) setKnown(page.key);
  }, [page?.key, known]);
  // A new address saved for the page is the editor's address too, in place of the old.
  useEffect(() => {
    if (page && page.slug !== pageSlug)
      navigate(pageEditorHref(slug, page.slug, { block: params.get(BLOCK_PARAM) }), { replace: true });
  }, [page?.slug]);
  const missing = query.isError && query.error instanceof ApiError && query.error.status === 404;
  const readError =
    query.isError && !missing && query.data === undefined
      ? errorMessage(query.error, 'Ingången kunde inte läsas. Försök igen.')
      : null;
  usePageTitle(
    missing
      ? 'Ingången finns inte'
      : doc && view && !page
        ? 'Sidan finns inte'
        : page && doc
          ? `${page.title} · ${doc.name}`
          : readError
            ? 'Ingången kunde inte läsas'
            : null,
  );
  if (missing)
    return (
      <AdminShell user={user} section="ingangar" title={null} thing={{}}>
        <EmptyState
          headingLevel={1}
          title="Ingången finns inte"
          description="Den kan ha tagits bort, eller så är du inte redaktör för den."
          actions={<Button label="Till Ingångar" href={ENTRANCES_PATH} />}
        />
      </AdminShell>
    );
  if (!view || !doc)
    return (
      <AdminShell pending={!readError} name="Sida" user={user} section="ingangar" title={null} thing={{}}>
        {readError ? (
          <>
            <Heading level={1}>Ingången kunde inte läsas</Heading>
            <Text as="p" role="alert" color="accent">
              {readError}
            </Text>
            <HStack>
              <Button
                size="sm"
                variant="secondary"
                label="Försök igen"
                isLoading={query.isFetching}
                onClick={() => void query.refetch()}
              />
            </HStack>
          </>
        ) : (
          <Text type="supporting" role="status">
            Läser sidan …
          </Text>
        )}
      </AdminShell>
    );
  if (!page)
    return (
      <AdminShell
        user={user}
        section="ingangar"
        title={null}
        thing={{ back: { label: doc.name, href: entranceHref(slug) } }}
      >
        <EmptyState
          headingLevel={1}
          title="Sidan finns inte"
          description="Den kan ha tagits bort ur ingångens utkast, eller så har den fått en annan adress."
          actions={<Button label={`Till ${doc.name}`} href={entranceHref(slug)} />}
        />
      </AdminShell>
    );
  return <Workspace user={user} slug={slug} draft={draft} view={view} doc={doc} page={page} />;
}

/** How a copy in Properties is checked, saved and known to hold nothing new. */
interface How<T> {
  problem: (value: T) => FieldProblem | undefined;
  apply: (document: EntranceDocument, value: T) => EntranceDocument;
  same: (value: T) => boolean;
}
/**
 * What the editor has written in Egenskaper and not yet saved, per entry (and the page's own fields under `PAGE`): the
 * canvas draws it at once, and it stays what was written until a save of it goes through, whatever else is saved or
 * refused meanwhile. The browser's check and a refusal are kept per entry, with the field they are about.
 */
function useEdits(draft: EntranceDraft) {
  const announce = useAnnounce();
  const [copies, setCopies] = useState<Record<string, unknown>>({});
  const [problems, setProblems] = useState<Record<string, FieldProblem>>({});
  const current = useRef<Record<string, unknown>>({});
  const put = (next: Record<string, unknown>) => {
    current.current = next;
    setCopies(next);
  };
  const forget = (id: string) => {
    const { [id]: _gone, ...rest } = current.current;
    put(rest);
  };
  const clearProblem = (id: string) =>
    setProblems(p => {
      const { [id]: _gone, ...rest } = p;
      return rest;
    });
  const { changePlaced } = draft;
  // While a conflict stops the page, a field left (the focus going to "Läs in igen") sends nothing and says nothing:
  // the page has said why, and what was written stays in the field.
  const halted = useRef(!!draft.conflict);
  halted.current = !!draft.conflict;
  const edit = useCallback((id: string, value: unknown) => put({ ...current.current, [id]: value }), []);
  const commit = useCallback(
    async <T,>(id: string, field: string, how: How<T>) => {
      if (!(id in current.current) || halted.current) return;
      const value = current.current[id] as T;
      if (how.same(value)) {
        forget(id);
        clearProblem(id);
        return;
      }
      const problem = how.problem(value);
      if (problem) {
        setProblems(p => ({ ...p, [id]: problem }));
        announce(`Inte sparat. ${problem.message}`, 'assertive');
        return;
      }
      // Its refusal is this change's alone (the saving sends a refused run of changes again one by one), so the
      // server's words go on the field that was left and are said once, here; the page's line does not say them.
      const answer = changePlaced(d => how.apply(d, value));
      if (!answer) {
        announce(STOPPED, 'assertive');
        return;
      }
      clearProblem(id);
      const { saved, refusal } = await answer;
      if (saved) {
        if (current.current[id] === value) forget(id);
        return;
      }
      if (!refusal) return;
      setProblems(p => ({ ...p, [id]: { field, message: refusal } }));
      announce(`Inte sparat. ${refusal}`, 'assertive');
    },
    [changePlaced, announce],
  );
  // A conflict read in again starts from what the server has: what was written over the old draft is not kept.
  const stopped = !!draft.conflict;
  const wasStopped = useRef(stopped);
  useEffect(() => {
    if (wasStopped.current && !stopped) {
      put({});
      setProblems({});
    }
    wasStopped.current = stopped;
  }, [stopped]);
  return {
    copy: <T,>(id: string, saved: T): T => (id in copies ? (copies[id] as T) : saved),
    unsaved: (id: string) => id in copies,
    problem: (id: string): FieldProblem | undefined => problems[id],
    edit,
    commit,
    forget: (id: string) => {
      forget(id);
      clearProblem(id);
    },
  };
}

/** Runs something once the page has drawn the change that called for it: two frames, as `useFocusLater` waits. */
function useAfterDraw() {
  const frames = useRef<number[]>([]);
  useEffect(() => () => frames.current.forEach(cancelAnimationFrame), []);
  return useCallback((run: () => void) => {
    frames.current.push(requestAnimationFrame(() => frames.current.push(requestAnimationFrame(run))));
  }, []);
}
const focusRow = (id: string) =>
  document.getElementById(rowElementId(id))?.querySelector<HTMLElement>('button, a')?.focus();

function Workspace({
  user,
  slug,
  draft,
  view,
  doc,
  page,
}: {
  user: SessionUser;
  slug: string;
  draft: EntranceDraft;
  view: EntranceAdminView;
  doc: EntranceDocument;
  page: EntrancePage;
}) {
  const [params, setParams] = useSearchParams();
  const mobile = useMediaQuery(mobileQuery);
  const announce = useAnnounce();
  const after = useAfterDraw();
  const said = useSaidWhenSaved(slug);
  const groups = useQuery(adminQueries.groups);
  const positions = useMemo(() => positionsOf(groups.data?.groups), [groups.data]);
  const positionNames = useMemo(() => Object.fromEntries(positions.map(p => [p.code, p.label])), [positions]);
  const edits = useEdits(draft);
  const stopped = !!draft.conflict;
  const selectedParam = params.get(BLOCK_PARAM);
  const [tab, setTab] = useState<EditorTab>(selectedParam ? 'properties' : 'blocks');
  const [viewport, setViewport] = useState<EditorViewport>('desktop');
  const [preview, setPreview] = useState(false);
  const [folded, setFolded] = useState(false);
  // The block whose selection on the canvas opened the fold: closing gives the focus back to the block selected then,
  // not to what a tap left it on (the column).
  const foldedFrom = useRef<string | null>(null);
  // An action's card in preview, pressed: what its card says (no action is started from a preview).
  const [previewRefusals, setPreviewRefusals] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState<{ id: string; from: 'list' | 'properties' } | null>(null);
  // The page as the editor has it now: what is saved, with what is written in Egenskaper and not yet saved.
  const working: EntrancePage = useMemo(
    () => ({ ...page, blocks: page.blocks.map(entry => edits.copy(entry.id, entry)) }),
    [page, edits],
  );
  const entries = working.blocks;
  const total = entries.length;
  const selectedIndex = entries.findIndex(e => e.id === selectedParam);
  const selected = selectedIndex >= 0 ? entries[selectedIndex]! : null;
  const newId = useMemo(() => idMaker(working, browserBytes), [working]);
  // An address that names an entry the page no longer has loses it, in place of the address before (D83 rule 8).
  useEffect(() => {
    if (selectedParam && !page.blocks.some(e => e.id === selectedParam))
      setParams(
        p => {
          const next = new URLSearchParams(p);
          next.delete(BLOCK_PARAM);
          return next;
        },
        { replace: true },
      );
  }, [selectedParam, page.blocks, setParams]);

  const select = (id: string | null, from: 'canvas' | 'list' | 'add') => {
    setParams(
      p => {
        const next = new URLSearchParams(p);
        if (id) next.set(BLOCK_PARAM, id);
        else next.delete(BLOCK_PARAM);
        return next;
      },
      { replace: true },
    );
    setTab('properties');
    // On a phone a block selected on the canvas opens its fields over it, as the template does.
    if (mobile && from === 'canvas' && id) {
      foldedFrom.current = id;
      setFolded(true);
    }
    // The row or the button pressed in the first tab is gone with it: the focus goes to what is now edited.
    if (from !== 'canvas') after(() => document.getElementById(PROPERTIES_HEAD)?.focus());
  };
  const place = (entry: EntrancePageEntry, index = entries.findIndex(e => e.id === entry.id)) =>
    placeWords(entry, index, total);

  const add = (kind: AddableKind) => {
    const full = addEntryProblem(working);
    if (full) return announce(full, 'assertive');
    const entry = newEntry(kind, newId);
    const at = selected ? selectedIndex + 1 : total;
    const answer = draft.change(d => addEntry(d, page.key, entry, selected?.id));
    if (!answer) return announce(STOPPED, 'assertive');
    announce(`Nytt på sidan: ${KIND_NAME[entry.kind]}, plats ${at + 1} av ${total + 1}.`);
    select(entry.id, 'add');
  };
  const move = (entry: EntrancePageEntry, by: -1 | 1, from: 'list' | 'properties') => {
    const index = entries.findIndex(e => e.id === entry.id);
    const to = index + by;
    if (to < 0 || to >= total) return;
    // Said as it is made, or why it is not: a move refused where it is made is never silent.
    if (!draft.change(d => moveEntry(d, page.key, entry.id, to))) return announce(STOPPED, 'assertive');
    announce(`${KIND_NAME[entry.kind]}, plats ${to + 1} av ${total}.`);
    // The row moves under the button pressed; the focus goes with it. In Egenskaper the button stays where it is.
    if (from === 'list') after(() => document.getElementById(`page-${by < 0 ? 'up' : 'down'}-${entry.id}`)?.focus());
  };
  const remove = (id: string, from: 'list' | 'properties') => {
    const index = entries.findIndex(e => e.id === id);
    const entry = entries[index];
    if (!entry) return;
    const next = entries[index + 1] ?? entries[index - 1];
    const words = place(entry, index);
    const answer = draft.change(d => removeEntry(d, page.key, id));
    if (!answer) return announce(STOPPED, 'assertive');
    edits.forget(id);
    if (selected?.id === id) select(null, 'canvas');
    said(`Borttaget ur sidan: ${words}.`, answer);
    // The focus goes to the entry after, where the removal was made: its row, or its block on the canvas. On a phone
    // the canvas lies under the dialog, so the focus stays in it.
    after(() => {
      if (from === 'list') focusRow(next ? next.id : PAGE);
      else if (mobile) document.getElementById(PROPERTIES_HEAD)?.focus();
      else if (next) focusEditorBlock(blockElementId(next.id));
      else document.getElementById(ADD_LIST)?.querySelector<HTMLElement>('button')?.focus();
    });
  };

  // Egenskaper: the selected entry's copy, saved when a field is left, at once for a choice.
  const entryHow = (id: string): How<EntrancePageEntry> => ({
    problem: entryProblem,
    apply: (d, value) => changeEntry(d, page.key, id, value),
    same: value => JSON.stringify(value) === JSON.stringify(page.blocks.find(e => e.id === id)),
  });
  const saved: PageCopy = { title: page.title, line: page.line ?? '', slug: page.slug };
  const pageCopy = edits.copy<PageCopy>(PAGE, saved);
  const pageHow: How<PageCopy> = {
    problem: value => pageProblem(doc, page.key, value),
    apply: (d, value) => changePage(d, page.key, value),
    same: value => value.title === saved.title && value.line === saved.line && value.slug === saved.slug,
  };
  const context: FieldsContext = { slug, document: doc, page: working, checks: view.items, positions };

  const moveButtons = (entry: EntrancePageEntry, index: number, from: 'list' | 'properties') => {
    const words = place(entry, index);
    const key = from === 'list' ? entry.id : 'selected';
    return (
      <HStack gap={0} vAlign="center">
        <IconButton
          id={`page-up-${key}`}
          variant="ghost"
          size="sm"
          label={`Flytta upp ${words}`}
          tooltip={stopped ? STOPPED : 'Flytta upp'}
          icon={<Icon icon="arrowUp" size="sm" />}
          isDisabled={stopped || index === 0}
          onClick={() => move(entry, -1, from)}
        />
        <IconButton
          id={`page-down-${key}`}
          variant="ghost"
          size="sm"
          label={`Flytta ned ${words}`}
          tooltip={stopped ? STOPPED : 'Flytta ned'}
          icon={<Icon icon="arrowDown" size="sm" />}
          isDisabled={stopped || index === total - 1}
          onClick={() => move(entry, 1, from)}
        />
        <IconButton
          id={`page-remove-${key}`}
          variant="ghost"
          size="sm"
          label={`Ta bort ${words}`}
          tooltip={stopped ? STOPPED : 'Ta bort'}
          icon={<Icon icon={TrashIcon} size="sm" />}
          isDisabled={stopped}
          onClick={() => setRemoving({ id: entry.id, from })}
        />
      </HStack>
    );
  };

  // A row's words wrap rather than being cut, so the whole of them is seen in a 320 px fold too (1.4.10).
  const wrapped = (words: string) => (
    <Text type="supporting" color="secondary">
      {words}
    </Text>
  );
  const blocksTab = (
    <VStack gap={5}>
      <VStack gap={1}>
        <Heading level={3} accessibilityLevel={2}>
          Lägg till
        </Heading>
        <VStack id={ADD_LIST}>
          <List aria-label="Block att lägga till" density="compact">
            {ADDABLE.map(kind => (
              <ListItem
                key={kind}
                label={<Text>{ADD_WORDS[kind].label}</Text>}
                description={wrapped(ADD_WORDS[kind].about)}
                startContent={<Icon icon={ICONS[kind]} color="secondary" />}
                isDisabled={stopped}
                onClick={() => add(kind)}
              />
            ))}
          </List>
        </VStack>
      </VStack>
      <VStack gap={1}>
        <Heading level={3} accessibilityLevel={2}>
          Sidans block
        </Heading>
        <List aria-label="Sidans block" density="compact">
          <ListItem
            id={rowElementId(PAGE)}
            label={<Text>Sidans rubrik och adress</Text>}
            description={wrapped(pageCopy.title)}
            isSelected={!selected}
            onClick={() => select(null, 'list')}
          />
          {entries.map((entry, index) => (
            <ListItem
              key={entry.id}
              id={rowElementId(entry.id)}
              label={<Text>{entry.kind === 'part' ? entry.heading : KIND_NAME[entry.kind]}</Text>}
              description={wrapped(entry.kind === 'part' ? `Del · ${entry.short}` : entrySummary(entry, positionNames))}
              isSelected={selected?.id === entry.id}
              onClick={() => select(entry.id, 'list')}
              endContent={moveButtons(entry, index, 'list')}
            />
          ))}
        </List>
      </VStack>
    </VStack>
  );

  const saveButton = (run: () => void) => (
    <Button
      size="sm"
      variant="secondary"
      label="Spara"
      isDisabled={stopped}
      {...(stopped ? { tooltip: STOPPED } : {})}
      onClick={run}
    />
  );
  const saveState = (id: string) =>
    edits.unsaved(id) ? 'Det du har skrivit är inte sparat ännu.' : draft.saving ? 'Sparar …' : 'Sparat i utkastet.';
  const problemAbove = (problem: FieldProblem | undefined) =>
    problem && !problem.field ? (
      <Text as="p" color="accent">
        {problem.message}
      </Text>
    ) : null;
  const propertiesTab = selected ? (
    <VStack gap={4}>
      <FieldsHead id={PROPERTIES_HEAD} kind={KIND_NAME[selected.kind]} place={`${selectedIndex + 1} av ${total}`} />
      {problemAbove(edits.problem(selected.id))}
      <EntryFields
        key={selected.id}
        entry={selected}
        problem={edits.problem(selected.id)}
        stopped={stopped}
        edit={next => edits.edit(selected.id, next)}
        commit={field => void edits.commit(selected.id, field, entryHow(selected.id))}
        set={(next, field, focus) => {
          edits.edit(selected.id, next);
          void edits.commit(selected.id, field, entryHow(selected.id));
          if (focus) after(() => document.getElementById(focus)?.focus());
        }}
        id={newId}
        context={context}
      />
      <Divider />
      <HStack gap={2} vAlign="center" justify="between" wrap="wrap">
        {moveButtons(selected, selectedIndex, 'properties')}
        {saveButton(() => void edits.commit(selected.id, '', entryHow(selected.id)))}
      </HStack>
      <Text type="supporting" color="secondary">
        {saveState(selected.id)}
      </Text>
    </VStack>
  ) : (
    <VStack gap={4}>
      <FieldsHead id={PROPERTIES_HEAD} kind="Sidan" place="" />
      <PageFields
        copy={pageCopy}
        entrance={slug}
        published={view.published}
        problem={edits.problem(PAGE)}
        stopped={stopped}
        edit={next => edits.edit(PAGE, next)}
        commit={field => void edits.commit(PAGE, field, pageHow)}
      />
      <HStack gap={2} vAlign="center" justify="between" wrap="wrap">
        <Text type="supporting" color="secondary">
          {saveState(PAGE)}
        </Text>
        {saveButton(() => void edits.commit(PAGE, '', pageHow))}
      </HStack>
      <Text type="supporting" color="secondary">
        Välj ett block på sidan, eller i fliken Block, för att ändra det.
      </Text>
    </VStack>
  );
  const tabs = (
    <EditorTabs label="Redigera sidan" tab={tab} onTabChange={setTab} blocks={blocksTab} properties={propertiesTab} />
  );

  const shown = draftPreview(doc, working, { entrance: slug, checks: view.items, positions: positionNames });
  const marksOf = (id: string, marks: string[]): ReactNode => {
    const problem = edits.problem(id);
    const words = [...marks, ...(edits.unsaved(id) ? ['Det som står här är inte sparat ännu.'] : [])];
    return words.length || problem ? (
      <VStack gap={1}>
        {problem && (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Badge variant="error" label="Inte sparat" />
            <Text type="supporting">{problem.message}</Text>
          </HStack>
        )}
        {words.map(word => (
          <Text key={word} type="supporting" color="secondary">
            {word}
          </Text>
        ))}
      </VStack>
    ) : undefined;
  };
  // What the canvas and the preview draw with the reader's components: every part of the page by id (a link in a text
  // to a part leads there), and where a block stands after a part (its headings start a level down, as on the page).
  const partIds = entries.flatMap(e => (e.kind === 'part' ? [e.id] : []));
  const firstPart = entries.findIndex(e => e.kind === 'part');
  const afterPart = (index: number) => firstPart >= 0 && index > firstPart;
  const roleOf = (entry: EntrancePageEntry) =>
    entry.kind === 'contact' ? <RoleContact words={roleWords(entry.role, positionNames)} line={entry.line} /> : null;
  // In preview the page is live, as its reader meets it: a card to a view leads there with the editor as its way back,
  // a card to another page of the entrance leads to that page's editor (a draft page has no reader's page yet), an
  // action's card says in the card that no action is started from a preview, the checklists' ticks are kept only while
  // it is drawn, and the page's own menu stands where the reader's page has it. A contact person stands as the role.
  const previewed = draftPreview(doc, working, {
    entrance: slug,
    checks: view.items,
    positions: positionNames,
    pagePath: pageSlug => pageEditorHref(slug, pageSlug),
  });
  const reads = previewed.flatMap(p => (p.read ? [p.read] : []));
  const runs: ReactNode[] = [];
  let run: { reads: EntranceReadBlock[]; at: number } | null = null;
  const endRun = () => {
    if (run?.reads.length) runs.push(drawn(run.reads, run.at, runs.length));
    run = null;
  };
  const drawn = (part: EntranceReadBlock[], at: number, key: number) => (
    <PageEntries
      key={`run-${key}`}
      entries={part}
      from={pageEditorHref(slug, page.slug)}
      afterPart={afterPart(at) && part[0]?.kind !== 'part'}
      partIds={partIds}
      onAction={capability => {
        setPreviewRefusals(r => ({ ...r, [capability]: PREVIEW_ACTION }));
        announce(PREVIEW_ACTION);
      }}
      actionRefusals={previewRefusals}
    />
  );
  previewed.forEach((entry, index) => {
    const stored = entries[index]!;
    if (stored.kind === 'contact') {
      endRun();
      runs.push(<VStack key={`role-${entry.id}`}>{roleOf(stored)}</VStack>);
    } else if (entry.read) {
      if (!run) run = { reads: [], at: index };
      run.reads.push(entry.read);
    }
  });
  endRun();
  const canvas = preview ? (
    <EditorCanvas viewport="desktop" label="Förhandsvisning">
      {mobile && <PageMenuButton entries={reads} />}
      <VStack gap={4}>{runs}</VStack>
    </EditorCanvas>
  ) : (
    <EditorCanvas viewport={mobile ? 'desktop' : viewport} label="Sidan">
      {total === 0 && (
        <EmptyState
          headingLevel={2}
          title="Sidan har inget innehåll ännu"
          description={
            mobile
              ? 'Välj Redigera sidan och lägg till en del eller ett block.'
              : 'Lägg till en del eller ett block i fliken Block.'
          }
        />
      )}
      {shown.map((entry, index) => {
        const stored = entries[index]!;
        const summary = entrySummary(stored, positionNames);
        // Each entry drawn alone by the reader's components, inside a card that is a picture of it (`EditorBlock`), at
        // the heading level it has on the page; a contact person as its role.
        return (
          <EditorBlock
            key={entry.id}
            id={blockElementId(entry.id)}
            label={summary ? `${place(stored, index)}. ${summary}` : place(stored, index)}
            isSelected={selected?.id === entry.id}
            onSelectedChange={on => select(on ? entry.id : null, 'canvas')}
            marks={marksOf(entry.id, entry.marks)}
          >
            {stored.kind === 'contact' ? (
              roleOf(stored)
            ) : entry.read ? (
              <PageEntries
                entries={[entry.read]}
                afterPart={afterPart(index) && stored.kind !== 'part'}
                partIds={partIds}
              />
            ) : null}
          </EditorBlock>
        );
      })}
    </EditorCanvas>
  );

  const state = stateOf(view);
  const removal = removing ? entries.find(e => e.id === removing.id) : undefined;
  const removalText = removal ? removalWords(removal, place(removal), entrySummary(removal, positionNames)) : null;
  return (
    <AdminShell
      user={user}
      section="ingangar"
      title={pageCopy.title || page.title}
      thing={{
        back: { label: doc.name, href: entranceHref(slug) },
        status: <Badge variant={state.tone} label={state.label} />,
        meta: `Sida i ingången ${doc.name}. ${
          view.publishedAt
            ? `Senast publicerad ${date.format(new Date(view.publishedAt))}.`
            : 'Ingången är inte publicerad ännu.'
        }`,
        actions: (
          <>
            <ToggleButton label="Förhandsvisa" isPressed={preview} onPressedChange={setPreview} />
            {mobile && !preview && (
              <Button
                variant="secondary"
                label="Redigera sidan"
                icon={<Icon icon={AdjustmentsHorizontalIcon} />}
                onClick={() => {
                  foldedFrom.current = null;
                  setFolded(true);
                }}
              />
            )}
          </>
        ),
      }}
      workspace={
        mobile
          ? undefined
          : preview
            ? // The page's own menu where the reader's page has it, and the page scrolls as one, as the reader's does.
              { panel: reads.some(r => r.kind === 'part') ? <PageMenuPanel entries={reads} /> : null, pinned: false }
            : {
                panel: (
                  <EditorPanel label="Redigera sidan" viewport={viewport} onViewportChange={setViewport}>
                    {tabs}
                  </EditorPanel>
                ),
                pinned: true,
              }
      }
    >
      <DraftTrouble draft={draft} />
      {canvas}
      {/* Only on a phone: elsewhere the same tabs stand in the panel, and one set of them is in the page. */}
      {mobile && (
        <EditorFold
          isOpen={folded && !preview}
          onOpenChange={open => {
            setFolded(open);
            if (open) return;
            // Opened by a block selected on the canvas, it gives the focus back to the block selected now.
            const from = foldedFrom.current;
            foldedFrom.current = null;
            const back = selected?.id ?? from;
            if (from && back) after(() => focusEditorBlock(blockElementId(back)));
          }}
          title="Redigera sidan"
        >
          {tabs}
        </EditorFold>
      )}
      <AlertDialog
        isOpen={!!removal}
        onOpenChange={open => {
          if (!open) setRemoving(null);
        }}
        title={removalText?.title ?? 'Ta bort?'}
        description={removalText?.description ?? ''}
        actionLabel="Ta bort"
        cancelLabel="Avbryt"
        onAction={() => {
          if (removing) remove(removing.id, removing.from);
          setRemoving(null);
        }}
      />
    </AdminShell>
  );
}

/**
 * A contact person on the canvas and in preview: the role in words where a person would stand (a role is no person, so
 * no initials), with Astryx's avatar for no one in particular, and the editor's line; drawn as the reader's card is
 * (`contact-block.tsx`), which shows the person who holds the role for each reader.
 */
function RoleContact({ words, line }: { words: string; line?: string | undefined }) {
  return (
    <Card padding={4}>
      <HStack gap={3} vAlign="center" wrap="wrap">
        <PersonAvatar size="lg" />
        <StackItem size="fill">
          <VStack gap={0}>
            <Text weight="bold">{words}</Text>
            {line && (
              <Text type="supporting" color="secondary">
                {line}
              </Text>
            )}
          </VStack>
        </StackItem>
      </HStack>
    </Card>
  );
}
