import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
import { useAfterDraw, useHeldEditing } from './entrance-parts';
import { BLOCK_PARAM, ENTRANCES_PATH, entranceHref, pageEditorHref } from './entrance-address';
import { browserBytes, entryProblemPrefix, onAPage, type ProblemAt } from './entrance-draft';
import {
  ADDABLE,
  ADD_WORDS,
  KIND_NAME,
  addEntry,
  addEntryProblem,
  changeEntry,
  changePage,
  draftPreview,
  entrySummary,
  idMaker,
  moveEntry,
  newEntry,
  pageByKey,
  pageBySlug,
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
 * The editor of one guidance page (D178 items 3 and 8, step 2; canvas boards 17 and 17b), at
 * `/admin/entrances/<entrance>/pages/<page>`, for whoever keeps the entrance: Astryx's page template `editor` in the
 * administration's frame (`editor-workspace.tsx`). The head is the page's: the way back to its entrance, its title, the
 * entrance's state, "Förhandsvisa". Beside the canvas stands the panel, whose first tab, Block, adds a part or one of
 * the nine kinds of block a draft may hold and lists the page's entries in order, moved and removed by buttons; its
 * second, Egenskaper, holds the selected entry's fields, or the page's own when none is selected. The canvas is the page
 * as its reader will meet it, drawn with the reader's components from `draftPreview`, every entry a selectable card.
 * The entry selected is in the address (`block`), so a reload and the offers' page come back to it.
 *
 * Everything is the entrance's one draft, held in its one saving (`entrance-save.ts`) and saved as its workspace saves
 * it (`useHeldEditing`, the product owner, 2026-12-04: "Ja, samma läge"): an entry added, moved or removed, and a field
 * as it is written, is held and drawn at once, and nothing is sent until "Spara ändringar" in the head, which sends the
 * whole draft once. The held draft goes with the editor to the entrance's workspace and back, so a page made there is
 * written here before anything is saved. "Osparade ändringar" stands beside the entrance's state while something is
 * held, with "Ångra ändringar", which asks first. What the browser can see the server would refuse is said at its
 * field, with the focus there; the server's refusal under the head; nothing written is taken back. A conflict stops the
 * page as on the entrance's other pages and keeps what was written until the entrance is read in again. Publishing is
 * the entrance's, on its workspace.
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
  // A new address saved for the page is the editor's address too, in place of the old: once it is saved, so an
  // address being written is never the editor's address on the way.
  const savedSlug = page && view ? pageByKey(view.draft, page.key)?.slug : undefined;
  useEffect(() => {
    if (savedSlug && savedSlug !== pageSlug)
      navigate(pageEditorHref(slug, savedSlug, { block: params.get(BLOCK_PARAM) }), { replace: true });
  }, [savedSlug]);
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
  /** The entrance's draft as the editor has it: what is held, else what is saved. */
  doc: EntranceDocument;
  /** The page as the editor has it. */
  page: EntrancePage;
}) {
  const [params, setParams] = useSearchParams();
  const mobile = useMediaQuery(mobileQuery);
  const announce = useAnnounce();
  const after = useAfterDraw();
  const title = useRef<HTMLHeadingElement>(null);
  const groups = useQuery(adminQueries.groups);
  // What a card added from the offers is named by until it is saved and has its check.
  const offers = useQuery(adminQueries.entranceOffers(slug, view)).data?.offers;
  const positions = useMemo(() => positionsOf(groups.data?.groups), [groups.data]);
  const positionNames = useMemo(() => Object.fromEntries(positions.map(p => [p.code, p.label])), [positions]);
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
  const entries = page.blocks;
  const total = entries.length;
  const selectedIndex = entries.findIndex(e => e.id === selectedParam);
  const selected = selectedIndex >= 0 ? entries[selectedIndex]! : null;
  const newId = useMemo(() => idMaker(page, browserBytes), [page]);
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

  // --- The held draft ------------------------------------------------------------------------------------------------

  /** A change held and drawn at once, or refused where it is made while a conflict stops the page. */
  const edit = (change: (document: EntranceDocument) => EntranceDocument): boolean => {
    if (draft.hold(change)) return true;
    announce(STOPPED, 'assertive');
    return false;
  };
  const pagePrefix = `page:${page.key}:`;
  /** What the draft held cannot be saved with at one of this page's own fields, or one of an entry's. */
  const problemOf = (prefix: string): FieldProblem | undefined => {
    const found = Object.entries(draft.problems).find(([id]) => id.startsWith(prefix));
    return found ? { field: found[0].slice(prefix.length), message: found[1] } : undefined;
  };
  const entryProblemOf = (id: string) => problemOf(entryProblemPrefix(page.key, id));
  // The entry (or the page's own fields) whose problem takes the focus once its fields are drawn: the first field the
  // problem marks, or the head of the fields for a problem of a group of rows.
  const [focusProblemOf, setFocusProblemOf] = useState<string | null>(null);
  useEffect(() => {
    if (!focusProblemOf || focusProblemOf !== (selected?.id ?? PAGE)) return;
    setFocusProblemOf(null);
    after(() => {
      const head = document.getElementById(PROPERTIES_HEAD);
      const fields = head?.closest('[role="tabpanel"]');
      (fields?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? head)?.focus();
    });
  });
  /** Where a problem of this page stands: its entry selected (or none, for the page's own), Egenskaper open. */
  const goToProblem = (at: ProblemAt) => {
    if (at.kind !== 'entry' && at.kind !== 'page') return;
    const id = at.kind === 'entry' ? at.id : null;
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
    if (mobile) setFolded(true);
    setFocusProblemOf(id ?? PAGE);
  };
  // The draft held, saved, let go and left with: one implementation with the entrance's workspace. A problem of the
  // entrance's own or another page's is shown where that is drawn.
  const editing = useHeldEditing({
    slug,
    draft,
    title,
    handles: at => onAPage(at) && (at.kind === 'page' ? at.key : at.page) === page.key,
    goTo: goToProblem,
  });

  const add = (kind: AddableKind) => {
    const full = addEntryProblem(page);
    if (full) return announce(full, 'assertive');
    const entry = newEntry(kind, newId);
    const at = selected ? selectedIndex + 1 : total;
    if (!edit(d => addEntry(d, page.key, entry, selected?.id))) return;
    announce(`Nytt på sidan: ${KIND_NAME[entry.kind]}, plats ${at + 1} av ${total + 1}.`);
    select(entry.id, 'add');
  };
  const move = (entry: EntrancePageEntry, by: -1 | 1, from: 'list' | 'properties') => {
    const index = entries.findIndex(e => e.id === entry.id);
    const to = index + by;
    if (to < 0 || to >= total) return;
    // Said as it is made, or why it is not: a move refused where it is made is never silent.
    if (!edit(d => moveEntry(d, page.key, entry.id, to))) return;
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
    if (!edit(d => removeEntry(d, page.key, id))) return;
    draft.clearProblems(entryProblemPrefix(page.key, id));
    if (selected?.id === id) select(null, 'canvas');
    announce(`Borttaget ur sidan: ${words}.`);
    // The focus goes to the entry after, where the removal was made: its row, or its block on the canvas. On a phone
    // the canvas lies under the dialog, so the focus stays in it.
    after(() => {
      if (from === 'list') focusRow(next ? next.id : PAGE);
      else if (mobile) document.getElementById(PROPERTIES_HEAD)?.focus();
      else if (next) focusEditorBlock(blockElementId(next.id));
      else document.getElementById(ADD_LIST)?.querySelector<HTMLElement>('button')?.focus();
    });
  };

  // Egenskaper: the selected entry's fields and the page's own write the held draft as they are written, as the
  // workspace's fields do; a field written in again lets go of the problem it had.
  const writeEntry = (id: string, next: EntrancePageEntry) => {
    if (edit(d => changeEntry(d, page.key, id, next))) draft.clearProblems(entryProblemPrefix(page.key, id));
  };
  const pageCopy: PageCopy = { title: page.title, line: page.line ?? '', slug: page.slug };
  const writePage = (next: PageCopy) => {
    if (edit(d => changePage(d, page.key, next))) draft.clearProblems(pagePrefix);
  };
  const context: FieldsContext = { slug, document: doc, page, checks: view.items, positions, offers };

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

  const problemAbove = (problem: FieldProblem | undefined) =>
    problem && !problem.field ? (
      <Text as="p" color="accent">
        {problem.message}
      </Text>
    ) : null;
  const propertiesTab = selected ? (
    <VStack gap={4}>
      <FieldsHead id={PROPERTIES_HEAD} kind={KIND_NAME[selected.kind]} place={`${selectedIndex + 1} av ${total}`} />
      {problemAbove(entryProblemOf(selected.id))}
      <EntryFields
        key={selected.id}
        entry={selected}
        problem={entryProblemOf(selected.id)}
        stopped={stopped}
        edit={next => writeEntry(selected.id, next)}
        set={(next, _field, focus) => {
          writeEntry(selected.id, next);
          if (focus) after(() => document.getElementById(focus)?.focus());
        }}
        id={newId}
        context={context}
      />
      <Divider />
      <HStack gap={2} vAlign="center" wrap="wrap">
        {moveButtons(selected, selectedIndex, 'properties')}
      </HStack>
    </VStack>
  ) : (
    <VStack gap={4}>
      <FieldsHead id={PROPERTIES_HEAD} kind="Sidan" place="" />
      <PageFields
        copy={pageCopy}
        entrance={slug}
        published={view.published}
        problem={problemOf(pagePrefix)}
        stopped={stopped}
        edit={writePage}
      />
      <Text type="supporting" color="secondary">
        Välj ett block på sidan, eller i fliken Block, för att ändra det.
      </Text>
    </VStack>
  );
  const tabs = (
    <EditorTabs label="Redigera sidan" tab={tab} onTabChange={setTab} blocks={blocksTab} properties={propertiesTab} />
  );

  const shown = draftPreview(doc, page, { entrance: slug, checks: view.items, positions: positionNames, offers });
  const marksOf = (id: string, marks: string[]): ReactNode => {
    const problem = entryProblemOf(id);
    return marks.length || problem ? (
      <VStack gap={1}>
        {problem && (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Badge variant="error" label="Inte sparat" />
            <Text type="supporting">{problem.message}</Text>
          </HStack>
        )}
        {marks.map(word => (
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
  const previewed = draftPreview(doc, page, {
    entrance: slug,
    checks: view.items,
    positions: positionNames,
    offers,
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
      title={page.title.trim() || pageByKey(view.draft, page.key)?.title || 'Sida'}
      titleRef={title}
      thing={{
        back: { label: doc.name.trim() || view.draft.name, href: entranceHref(slug) },
        status: (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Badge variant={state.tone} label={state.label} />
            {editing.status}
          </HStack>
        ),
        meta: `Sida i ingången ${doc.name}. ${
          view.publishedAt
            ? `Senast publicerad ${date.format(new Date(view.publishedAt))}.`
            : 'Ingången är inte publicerad ännu.'
        }`,
        // At the end of the title's line, as board 2 draws an editor's head; under it on a phone.
        actionsOnLine: true,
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
            {editing.actions}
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
                // The whole page scrolls under the shell's header, the panel with it (product owner, 2026-12-04): a
                // scroll inside the card left too little room.
                pinned: false,
              }
      }
    >
      {editing.trouble}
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
      {editing.dialogs}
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
