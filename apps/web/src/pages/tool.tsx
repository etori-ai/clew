import { useEffect } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { SessionUser, ViewRef } from '@clew/contracts';
import { viewFilters, type PanelViewSpec } from '@clew/contracts';
import {
  Button,
  Card,
  EmptyState,
  Heading,
  HStack,
  LIST_INSET,
  Skeleton,
  StatusNotice,
  Text,
  VStack,
  useMediaQuery,
} from '@clew/ui';
import { areasQuery, entityDetailQuery, entrancePageQuery, entrancesQuery, recordActionsQuery } from '../queries';
import { entranceOf, entranceOrigin, entrancePageOf, guidanceOrigin } from '../entrance-address';
import { mobileQuery } from '../media';
import { EntityActions } from '../components/people/entity-sections';
import { errorMessage, refused } from '../query-policy';
import { usePageTitle } from '../page-title';
import { insideClew, originOf, toolOf } from '../person-address';
import { offersView, opensAsPage, viewOpenHref } from '../view-address';
import { calendarEntryHref } from '../panel-address';
import { useShownForTheWayBack } from '../way-back';
import { Shell, shortQuery } from '../components/shell/shell';
import { placeOfRead, useNav, type NavCurrent } from '../components/shell/nav';
import { Controls, DeclaredView, SourceChip, hasFacts, hasLongText, viewCount } from '../components/views/view';
import { PanelBody, answersWithRowsOf } from '../components/views/panel';
import { useView, useViewInput, viewSubject } from '../components/views/view-read';
import { PageFrame } from '../components/shell/page-frame';
import { pageSubject, recordSubject } from '../components/conversation/page-conversation';
import { ContentArrival, ContentSkeleton } from '../components/shell/loading';

/**
 * The table needs 970 px beside the rail, so a 1280 px laptop gets it, with a scrollbar too; a narrower window draws the
 * same rows as a list. The view moves the line by the assistant's pane while it stands beside the page (D141 rule 11).
 */
const tableQuery = '(min-width: 1280px)';
/** The kinds of read that are one thing (D126 rule 1): drawn as a thing's page, not as a register. */
const ONE_THING: ReadonlySet<PanelViewSpec['kind']> = new Set(['record', 'detail', 'document', 'text']);
/**
 * A record whose read has more than its facts, or a record or a detail with free text (`long-text`, a case's
 * description): the column holds the read and the end panel the facts.
 */
const hasBody = (spec: PanelViewSpec) =>
  hasLongText(spec) ||
  (spec.kind === 'record' && !!(spec.document || spec.items || spec.metrics || spec.series || spec.activity));
/** The heading the page sends the focus to when the person arrives from a link on another page. */
const TITLE_ID = 'vy-rubrik';
/** The page's heading when it fails before it is named: the areas that name it could not be read. */
const FAILED_TITLE = 'Sidan kunde inte läsas';
/** The one person a view's input names by `person`, or null. */
function personOf(inputJson: string | null): string | null {
  try {
    const person = (JSON.parse(inputJson ?? 'null') as { person?: unknown } | null)?.person;
    return typeof person === 'string' && person ? person : null;
  } catch {
    return null;
  }
}
/** What a list or a table holds, as a heading's first word: "Kompetenser". */
function nounOf(spec: { kind: string; noun?: { other: string } } | undefined): string | undefined {
  const other = spec?.noun?.other;
  return other ? other.charAt(0).toLocaleUpperCase('sv') + other.slice(1) : undefined;
}

/**
 * A record's actions at the end of its title's line (D137 items 2 and 3): those the server lists for the reader about
 * this record, by the page's read and input, drawn as a person's page draws a person's (`EntityActions`: one menu,
 * "Åtgärder"), each opening the action's own dialog. None listed, a read with no actions, or a record the reader may not act on draws nothing; nor does the page
 * while the list is on its way, so a record without actions never shows a placeholder for them.
 */
function RecordActions({ read, input, name }: { read: string; input: Record<string, unknown>; name: string }) {
  const mobile = useMediaQuery(mobileQuery);
  const listed = useQuery(recordActionsQuery(read, input));
  const actions = listed.data?.actions ?? [];
  if (!actions.length) return null;
  return <EntityActions subject={{ kind: 'record', read, input, name }} actions={actions} mobile={mobile} />;
}

/**
 * Where the rail stands on a view's page that is neither a tool of its own nor a read of a connector with a place in
 * the rail (`placeOfRead`): on the place the view was opened from, as a work item's page does (`item.tsx`); with no
 * such place, on nothing.
 */
function placeOf(from: string | null): NavCurrent {
  const tool = toolOf(from);
  if (from?.startsWith('/staff')) return { surface: 'staff' };
  if (from?.startsWith('/calendar')) return { surface: 'calendar' };
  if (from?.startsWith('/competence')) return { surface: 'competence' };
  if (tool) return { surface: 'verktyg', view: tool };
  // An audience entrance is a row under Verktyg, as a tool is (D178 item 8), and so is one of its guidance pages.
  const entrance = entranceOf(from) ?? entrancePageOf(from)?.entrance;
  if (entrance) return { surface: 'verktyg', view: null, entrance };
  if (from?.startsWith('/todo') || from?.startsWith('/items/')) return { surface: 'todo' };
  if (from === '/' || from?.startsWith('/?')) return { surface: 'start' };
  const conversation = from ? /^\/conversations\/([^/?]+)/.exec(from)?.[1] : undefined;
  if (conversation) return { surface: 'start', conversationId: decodeURIComponent(conversation) };
  return { surface: 'verktyg', view: null };
}

/**
 * A view as a page (D42, D116, D126), at `/tools/:capability`, inside the one shell, as Kalender is. Every read the
 * person may open has this page, whether or not an administrator placed it in the rail (D40). The address says what is
 * shown: `input` what the read is asked, `title` the name it was opened under, `from` the page it was opened from, whose
 * name is the way back at the top of the page (a person's page names its way back the same way) and where the rail
 * stands when the view is no tool of its own. A read the person may not open, and one that does not exist, both say
 * "Verktyget finns inte" and nothing else, and are not asked for.
 * A list or a table is a register (D126 rule 8), drawn as Samtal is: the title with the system's badge beside it, the
 * count under it and the view's search field and choice at the end of its line, on the ground; then the rows in their
 * card. The page scrolls as one. The corner's "Fråga AI" opens the assistant's pane beside the list (D141). The name in
 * a row is the link to the row's own read, its page (rule 4); a row never opens a panel.
 * One thing (a record, a contact card, a text, a document) is a thing's page (rule 1, the `work-item-detail`
 * template): the way back and the title (D136: the assistant's pane, opened by the corner's "Fråga AI", is about this
 * record, `recordSubject`), the actions about the record at the end of the title's line (D137, `RecordActions`), the
 * read in the column (a record's free text first, D164) and the facts in the end panel, above the read
 * where the window is narrow and while the pane stands beside the page. The view is drawn by the one renderer (D38).
 */
export function ToolPage({ user, admin = false }: { user: SessionUser; admin?: boolean }) {
  // 1.4.10: with 480 px or less in height nothing is pinned beside the page.
  const short = useMediaQuery(shortQuery);
  const { capability = '' } = useParams<{ capability: string }>();
  const [search] = useSearchParams();
  const location = useLocation();
  const address = location.pathname + location.search;
  useShownForTheWayBack(address);
  const areasQ = useQuery(areasQuery);
  const menu = areasQ.data?.menu;
  const views = areasQ.data?.views;
  // A tool is a row the person has in the menu; any other read they may open is a view with this page too (D116). One
  // that is neither is not theirs, or does not exist, and the two are the same page.
  const entry = menu?.find(e => e.capability === capability) ?? null;
  const known = views?.find(v => v.capability === capability) ?? null;
  const unlisted = areasQ.data !== undefined && !entry && !offersView(views, capability);
  // What the view is read with: the address's input, and what is typed into its search field, which no address holds.
  const viewInput = useViewInput(capability);
  const inputJson = viewInput.inputJson;
  const named = entry?.label ?? search.get('title') ?? known?.title ?? '';
  // Read only once the person's reads are known, so a read that is not theirs is never asked for.
  const main = useView(areasQ.data !== undefined && !unlisted ? capability : null, inputJson, {
    title: named,
    address,
  });
  // A view of one person's (its input names `person`) opened without a name of its own is named for them from the
  // directory, as their page names them (D121, the review of 2026-11-13): a person's name never rides in the address.
  // The directory is asked by Clew's key, the person's id (D122): the address's `of` where the opener knew it, else the
  // input's own key, which is the id of a person without a user name. Until both have answered the heading waits; a
  // person the directory does not answer for keeps the read's own name. A read that fails is still named for the person
  // once the directory has answered, by the read's own name, so the tab and the heading say whose view could not be read.
  const whose = !entry && search.get('title') === null ? (search.get('of') ?? personOf(inputJson)) : null;
  const person = useQuery({ ...entityDetailQuery('person', whose ?? ''), enabled: whose !== null });
  const noun = main.shown?.capability === capability ? nounOf(main.shown.spec) : undefined;
  const title =
    whose === null
      ? named
      : person.data && noun
        ? `${noun} för ${person.data.entity.name}`
        : person.data && main.failed && named
          ? `${named} för ${person.data.entity.name}`
          : person.isError || (person.data && main.shown)
            ? named
            : '';
  const missing = unlisted || (!!main.failed && refused(main.failed));
  const ready = areasQ.data !== undefined && !missing;
  const from = insideClew(search.get('from'));
  // An audience entrance is named by its name (D178): read only when the page was opened from one.
  const entrances = useQuery({ ...entrancesQuery, enabled: !!entranceOf(from) }).data;
  // A guidance page is named by its title, from its own read (the reader has just read it, so it is at hand).
  const guided = entrancePageOf(from);
  const guidance = useQuery({
    ...entrancePageQuery(guided?.entrance ?? '', guided?.page ?? ''),
    enabled: !!guided,
  }).data;
  const back = from
    ? (originOf(from, menu) ??
      entranceOrigin(from, entrances) ??
      guidanceOrigin(from, guidance) ?? {
        // A read's page that is no tool in the menu is named by the read's own title; nothing Clew can name, "Tillbaka".
        label: views?.find(v => v.capability === toolOf(from))?.title ?? 'Tillbaka',
        href: from,
      })
    : null;
  // A tool in the rail marks its row; a read of a connector with a place of its own in the rail (Kompetens, Kalender)
  // marks that place wherever it was opened from; any other view the place it was opened from.
  const nav = useNav({
    current: entry ? { surface: 'verktyg', view: capability } : (placeOfRead(capability) ?? placeOf(from)),
    admin,
    manager: user.role === 'manager',
  });
  const tool = main.shown?.capability === capability ? main.shown : null;
  // What the view is asked about with: its read's chip; a list goes as its chip alone, one thing stands beside the
  // conversation.
  const read =
    ready && title
      ? viewSubject(
          { capability, title, input: main.shown?.input ?? {} },
          opensAsPage(views, capability) || answersWithRowsOf(tool?.spec, tool?.output),
        )
      : null;
  // Arrived from a link on another page, the person starts at the heading (2.4.3): the page they left took the focus
  // with it. From the rail, or with the focus somewhere already, it stays where it is.
  useEffect(() => {
    if (!tool || !from) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && active.isConnected) return;
    document.getElementById(TITLE_ID)?.focus();
  }, [!!tool, capability]);
  const failed =
    areasQ.isError && areasQ.data === undefined
      ? {
          message: errorMessage(areasQ.error, 'Sidan kunde inte läsas.'),
          retry: () => {
            void areasQ.refetch();
          },
        }
      : main.failed && !missing
        ? { message: errorMessage(main.failed, 'Kunde inte hämta.'), retry: main.retry }
        : null;
  // A page whose read failed before it could be named keeps a level-1 heading, and the browser's tab says the same.
  const heading = missing ? 'Verktyget finns inte' : title || (failed ? FAILED_TITLE : null);
  usePageTitle(heading, heading ?? false);
  /** Where a row's own read leads (D116, D126): its own page, with this one as the way back. */
  const hrefFor = (v: ViewRef) => viewOpenHref(views, location.pathname, location.search, v);
  // The status vocabulary's notice (D126 item 13): the read failed, and its one move, "Försök igen", stands in it,
  // never behind an "Expandera" (errands.spec, requests.spec).
  const banner = failed && (
    <StatusNotice kind="failed" title={failed.message} action={{ label: 'Försök igen', clickAction: failed.retry }} />
  );
  // One thing (D126 rule 1): the thing's page, as a work item's is drawn.
  const thing = tool?.spec && ONE_THING.has(tool.spec.kind) ? tool : null;
  if (thing?.spec && !missing) {
    const spec = thing.spec;
    const split = hasBody(spec);
    // A record's name is its own title (the supplier, the person); the read it was opened under says what it is.
    const own =
      (spec.kind === 'record' || spec.kind === 'detail') && thing.output && typeof thing.output === 'object'
        ? (thing.output as Record<string, unknown>)[spec.title]
        : undefined;
    const name = typeof own === 'string' && own.trim() ? own : title;
    // What the assistant beside the record is about (D136 items 1 and 6): this record, its read and its input, one
    // conversation per record; the read's chip where the assistant may make it, and the line where it may not. It stands
    // beside the conversation the pane opens as (`?open=`).
    const subject =
      read &&
      recordSubject({
        capability,
        input: thing.input,
        name,
        title,
        source: thing.source ?? spec.source,
        views,
        search: read.search,
      });
    // A record's key figures stand under the title across the page, where four fit on one line (D130 item 9).
    const figures = split && spec.kind === 'record' && !!spec.metrics && !main.isLoading && !!thing.output;
    // A record's own choices (D156, D166): which of the reader's units it is about, and what else it can be narrowed
    // to. Only choices, never a text box.
    const choice =
      spec.kind === 'record' && viewFilters(spec.input).length ? { filters: viewFilters(spec.input) } : undefined;
    const part = (which: 'facts' | 'body' | 'figures') => (
      <DeclaredView
        view={spec}
        output={thing.output}
        input={thing.input}
        isLoading={main.isLoading}
        headingLevel={2}
        tableQuery={tableQuery}
        hrefFor={hrefFor}
        part={which}
        figuresApart={figures}
      />
    );
    // A record with more than its facts reads in the column with the facts beside it (above it where the window is
    // narrow); anything else is its read alone.
    const column = split
      ? part('body')
      : spec.kind === 'record' || spec.kind === 'detail'
        ? part('facts')
        : part('body');
    return (
      // Keyed by the read, so one read's page giving way to another's (a row's contact card, Back to the rows) is a new
      // page that finds the link it was left by on the way back (`useFocusOnTheWayBack`, 2.4.3).
      <Shell key={capability} user={user} nav={nav} height={short ? 'auto' : 'fill'}>
        <PageFrame
          ask={{ subject }}
          back={back}
          trail={
            <Text type="supporting" color="secondary">
              {[spec.source, name !== title ? title : ''].filter(Boolean).join('\u00a0· ')}
            </Text>
          }
          title={name}
          titleId={TITLE_ID}
          // The actions about this record the reader may take (D137 item 2); the assistant is asked from the corner
          // (D138 item 1), never from here.
          actions={<RecordActions read={capability} input={thing.input} name={name} />}
          below={
            banner || figures || choice ? (
              <VStack gap={4}>
                {banner}
                {/* A record's choice (D156) stands under its title, over the key figures it changes. It rewrites the
                    address in place, as a register's does, so one step back leaves the page. */}
                {choice && (
                  <Controls
                    controls={choice}
                    input={thing.input}
                    output={thing.output}
                    onInput={next => viewInput.onInput(next, spec)}
                    isLoading={main.isLoading}
                  />
                )}
                {figures && part('figures')}
              </VStack>
            ) : undefined
          }
          label={title || 'Vyn'}
          scrollTabStop
          // A record with a body scrolls as one page with or without facts: the choice on the page must not change
          // what scrolls.
          read={split}
          // No panel for a record whose answer has no fact: it would say only that there is nothing to show.
          facts={
            split &&
            (main.isLoading || ((spec.kind === 'record' || spec.kind === 'detail') && hasFacts(spec, thing.output))) ? (
              <VStack gap={4}>
                <Heading level={3} accessibilityLevel={2}>
                  Uppgifter
                </Heading>
                {part('facts')}
              </VStack>
            ) : undefined
          }
        >
          <ContentArrival>{column}</ContentArrival>
        </PageFrame>
      </Shell>
    );
  }
  // A register (D126 rule 8), drawn as Samtal and Personal are: the way back, the title with the system's badge beside
  // it, the count under it and the view's controls at the end of its line stand on the ground, and the rows in their
  // card under them (`cards`), so the page scrolls as one under the shell's header (D130 item 8). Its list is what the
  // assistant beside it is about (D141 rule 4), opened by the corner's "Fråga AI".
  const spec = tool?.spec;
  const controls = spec && (spec.kind === 'table' || spec.kind === 'list') ? spec.input : undefined;
  return (
    <Shell key={capability} user={user} nav={nav} height={short ? 'auto' : 'fill'}>
      <PageFrame
        cards
        back={missing ? null : back}
        title={missing ? undefined : heading || undefined}
        titleId={TITLE_ID}
        status={!missing && spec ? <SourceChip view={spec} /> : undefined}
        meta={!missing && spec && tool ? (viewCount(spec, tool.output) ?? undefined) : undefined}
        actions={
          !missing && spec && tool && controls ? (
            <Controls
              controls={controls}
              input={tool.input}
              output={tool.output}
              onInput={next => viewInput.onInput(next, spec)}
              isLoading={main.isLoading}
            />
          ) : undefined
        }
        below={banner || undefined}
        ask={{
          // The list's own read: a chip when the assistant may make it for the person, and otherwise the pane says under
          // its heading that it cannot read what the system shows here (D141 rule 4, `ViewEntry.assistant`).
          subject:
            read &&
            pageSubject({
              key: read.key,
              title,
              reads: [{ capability, label: title, source: tool?.source ?? tool?.spec?.source }],
              views,
            }),
        }}
        label={title || 'Vyn'}
      >
        <VStack gap={4}>
          {missing ? (
            <EmptyState
              headingLevel={1}
              title="Verktyget finns inte"
              description="Det är inte påslaget för dig, eller så har adressen ändrats."
              actions={
                back ? <Button label={back.label} href={back.href} /> : <Button label="Till startsidan" href="/" />
              }
            />
          ) : (
            <>
              {/* Before the page is named its heading's line waits in the same place, 32 px. */}
              {!heading && <Skeleton height={32} width={200} />}
              {tool ? (
                <ContentArrival>
                  {tool.spec ? (
                    <DeclaredView
                      view={tool.spec}
                      output={tool.output}
                      input={tool.input}
                      isLoading={main.isLoading}
                      headingLevel={2}
                      tableQuery={tableQuery}
                      framed
                      /* A choice rewrites the address in place, so one step back leaves the page; typed words stay off it (`useViewInput`). The view says a new count once the read has answered. */
                      onInput={next => viewInput.onInput(next, tool.spec)}
                      hrefFor={hrefFor}
                    />
                  ) : (
                    /* A read that declares no view (D38) is drawn as the panel draws one, in the card a register's rows
                       stand in: its hits, its rows or its facts. A calendar read's entries lead to their own place in
                       Kalender (D126 rule 1, WA-M2). */
                    // 12 px inside the card, as a list's rows have (`LIST_INSET`): a day's entries keep their
                    // width at 320 px.
                    <Card padding={LIST_INSET}>
                      <PanelBody
                        output={tool.output}
                        source={tool.source}
                        input={tool.input}
                        hrefFor={hrefFor}
                        dayHeadingLevel={2}
                        {...(placeOfRead(capability)?.surface === 'calendar' ? { entryHref: calendarEntryHref } : {})}
                      />
                    </Card>
                  )}
                </ContentArrival>
              ) : (
                // While the view of one person waits for their name, the page is named by the read's own name.
                !failed && <ContentSkeleton heading={false} name={title ? undefined : named || 'Vy'} />
              )}
            </>
          )}
        </VStack>
      </PageFrame>
    </Shell>
  );
}
