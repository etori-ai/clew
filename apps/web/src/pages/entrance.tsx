import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQueries, useQuery } from '@tanstack/react-query';
import { stockholmClock, type SessionUser } from '@clew/contracts';
import type { EntranceReadAssistant, EntranceReading, EntranceReadView } from '@clew/contracts/entrances';
import {
  BoardSection,
  BoardSections,
  Button,
  CardGrid,
  EmptyState,
  FigureRow,
  FigureTile,
  FigureTileSkeleton,
  Heading,
  HStack,
  KeyFigure,
  SegmentedControl,
  SegmentedControlItem,
  Selector,
  Text,
  TONE_WORDS,
  VStack,
  useAnnounce,
  useMediaQuery,
  type FigureTileItem,
} from '@clew/ui';
import { ApiError } from '../api';
import {
  areasQuery,
  entranceAssistantsQuery,
  entranceFigureQuery,
  entranceQuery,
  entrancesQuery,
  entranceToolsQuery,
  standaloneActionsQuery,
} from '../queries';
import { errorMessage } from '../query-policy';
import { usePageTitle } from '../page-title';
import { mobileQuery } from '../media';
import { DOT } from '../dot';
import {
  ENTRANCE_VIEW_PARAM,
  chosenViewParam,
  entranceHref,
  figureOpensHref,
  drawnSections,
  figureState,
  keptFigureStates,
  namedView,
  runsOf,
  shownView,
  viewsFitQuery,
  withViewParam,
  type EntranceArrived,
  type EntranceCard,
  type EntranceSectionShown,
  type FigureState,
} from '../entrance-address';
import { ASSISTANT_PARAM } from '../conversation-about';
import { useStandaloneAction } from '../standalone-actions';
import { Shell, shortQuery } from '../components/shell/shell';
import { useNav } from '../components/shell/nav';
import { PageFrame } from '../components/shell/page-frame';
import { useColumnQuery } from '../components/shell/page-frame-context';
import { AsyncContent, ContentSkeleton } from '../components/shell/loading';
import { ItemCard } from '../components/entrances/item-card';
import { pageSubject, withPageThing } from '../components/conversation/page-conversation';
import { useAskAbout } from '../components/conversation/thing-panel';
import { useViewAs } from '../view-as';

/** The page's heading when the entrance cannot be read, in the browser's tab too. */
const FAILED_TITLE = 'Ingången kunde inte läsas';
const MISSING_TITLE = 'Ingången finns inte';
type Catalogue = Parameters<typeof figureOpensHref>[1];
const NO_ARRIVED: readonly EntranceArrived[] = [];

/**
 * An audience entrance as its reader meets it (D165 items 2, 5 and 8; canvas boards 10, 11 and 13, and 18 and 19 for
 * the managers' entrance): a page per profession at `/entrances/<slug>`, a board as Start is, its cards standing on the
 * ground under the title. The entrance's name is the page's one level-1 heading with its line under it, and where the
 * reader has more than one view, "Vy" at the end of the title's line (under the title on a phone) lets them look at
 * any of them (D167 item 6, the product owner 2026-12-04). Until they choose, the page shows the view that opens first:
 * the one the server says opens first for the reader (by the views' audiences), or for a reader with several
 * assignments the one that opens first for the assignment chosen under "Visa som" in the person menu, which the page
 * follows at once when that choice changes. A view chosen under "Vy" is in the address (`view`) and wins over "Visa
 * som", so a reload and the way back show it again; one the reader does not have is dropped from the address in place.
 * Under the title the view's sections, each a heading with its line, and its items in order: a key figure as a tile in
 * a row of figures, and every other item as a card, the one service card (D167 item 7), that is one target named by its
 * name (`ItemCard`). A view opens on its own page with the entrance, at the view the address names, as the way back
 * (D116, D126 rule 1); a link leaves for its site in a new tab, as every link out does (D111 rule 8);
 * another system's assistant opens a new conversation with that assistant beside it (D128), with this page as where it
 * closes to; a tool of a connected system opens on its own page with the entrance as the way back (D166); an action
 * that stands by itself opens the action dialog (`useStandaloneAction`), whose last button makes the work item and opens
 * it on its page.
 *
 * The page draws once and stays put (the product owner, 2026-12-02). The title, its line and "Vy" stand from the
 * server's first answer; the sections are drawn when the entrance's assistants and tools have answered too (or their
 * reads failed or ended), all at once with every assistant's and tool's card in its place, and until then their place is the app's loading shape,
 * said once. A row of figures is drawn once, when every figure in it has answered (a system that does not answer within
 * the bound is one that "Svarar inte"), with those that have something to show; until then it keeps Hem's loading row.
 * After that nothing is put in or taken away under the reader: a later answer is applied when the page is next drawn
 * (another view, by a choice under "Vy" or "Visa som", or the page opened again); a figure's value updates in place. The one movement left is a row whose
 * figures all answer nothing: it is not drawn, nor a section left with nothing. An item that resolves to nothing for the
 * reader is not drawn (D165 item 2).
 *
 * An entrance the reader may not read, one not published and an address nobody made are the same page, "Ingången finns
 * inte", as a work item or a tool the reader may not see is (D23): it never tells that an entrance exists. The door "Fråga om
 * sidan" at the end of the title's line opens the assistant's pane about the entrance (D141), as on every page, and every question
 * asked there goes with the entrance and the view shown as what stands open (D136 item 1), which the server reads for
 * the reader to tell the assistant what is on the page.
 */
export function EntrancePage({ user, admin = false }: { user: SessionUser; admin?: boolean }) {
  const short = useMediaQuery(shortQuery);
  const { slug = '' } = useParams<{ slug: string }>();
  // The entrance is a place of its own (D165 item 8): its page says so to the shell, and opens with its trail from Start.
  const nav = useNav({
    current: { surface: 'verktyg', view: null, entrance: slug },
    admin,
    manager: user.role === 'manager',
  });
  const readQ = useQuery(entranceQuery(slug));
  const missing = readQ.isError && readQ.error instanceof ApiError && readQ.error.status === 404;
  const reading = missing ? undefined : readQ.data;
  const failed = !missing && readQ.isError && !reading;
  // An entrance names the tab once its sections are drawn (`Entrance`): that is when the page is ready, and said.
  usePageTitle(reading ? null : missing ? MISSING_TITLE : failed ? FAILED_TITLE : null);
  return (
    <Shell user={user} nav={nav} height={short ? 'auto' : 'fill'}>
      {reading ? (
        <Entrance key={reading.slug} reading={reading} user={user} />
      ) : (
        // Until the entrance is read, and when it is missing, the page has no subject yet and no button.
        <PageFrame ask={{ subject: null }}>
          {missing ? (
            <EmptyState
              headingLevel={1}
              title={MISSING_TITLE}
              description="Det finns ingen sådan ingång som du kan läsa, eller så har du inte längre tillgång till den."
              actions={<Button label="Till startsidan" href="/" />}
            />
          ) : failed ? (
            <VStack gap={3}>
              {/* The page keeps its one level-1 heading when the entrance cannot be read: what is missing, the alert why. */}
              <Heading level={1}>{FAILED_TITLE}</Heading>
              <Text as="p" role="alert">
                {errorMessage(readQ.error, 'Tjänsten kunde inte nås. Försök igen.')}
              </Text>
              <HStack>
                <Button
                  size="sm"
                  variant="secondary"
                  label="Försök igen"
                  isLoading={readQ.isFetching}
                  onClick={() => void readQ.refetch()}
                />
              </HStack>
            </VStack>
          ) : (
            <ContentSkeleton name="Ingång" />
          )}
        </PageFrame>
      )}
    </Shell>
  );
}

/** Whether a figure's read failed: no longer on the entrance (404), or anything else, which its tile says. */
const failureOf = (q: { isError: boolean; error: unknown }): 'missing' | 'failed' | null =>
  !q.isError ? null : q.error instanceof ApiError && q.error.status === 404 ? 'missing' : 'failed';

/** The entrance once its first answer is here: the title with "Vy", and the sections of the view shown. */
function Entrance({ reading, user }: { reading: EntranceReading; user: SessionUser }) {
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const announce = useAnnounce();
  // The view shown (D167 item 6, the product owner 2026-12-04): the one the address names when the reader has it, which
  // wins over "Visa som"; else what opens first for the reader, as the assignment chosen under "Visa som" in the person
  // menu for a reader with several, which draws the other view here at once.
  const as = useViewAs(user).value;
  const param = search.get(ENTRANCE_VIEW_PARAM);
  const named = namedView(reading, param);
  const view = shownView(reading, as, named);
  // A view the address names that the reader does not have (gone since the link was made) is dropped in place (D43):
  // the address never keeps a view as if it were open.
  const stale = param !== null && named === null;
  useEffect(() => {
    if (stale) navigate({ search: withViewParam(search, null) }, { replace: true });
  }, [stale]);
  // The way back from whatever a card opens: this entrance at the address it has, the view named in it, or none while
  // the view shown is the one that opens first, so it is the same view on the way back.
  const here = entranceHref(reading.slug, named);
  const catalogue = useQuery(areasQuery).data;
  // The reader's entrances by name, read now, so the page a card opens names its way back at once; and, where the
  // entrance places an action, the actions the reader may start, so a card's press opens its dialog at once.
  useQuery(entrancesQuery);
  const placesActions = reading.views.some(v => v.sections.some(s => s.items.some(i => i.kind === 'action')));
  useQuery({ ...standaloneActionsQuery, enabled: placesActions });
  // Read after the first answer: the assistants and the tools (D166 item 2), and each of the view's figures on its own.
  const assistantsQ = useQuery(entranceAssistantsQuery(reading.slug));
  const toolsQ = useQuery(entranceToolsQuery(reading.slug));
  // The page draws once and stays put (the product owner, 2026-12-02). Its sections are drawn when the assistants and
  // the tools have answered, or their reads have failed or ended, since the first answer cannot say whether the entrance
  // places one: no card or section is put in after. What was drawn is kept (`drawn`), the view's sections with the
  // assistants and the tools as they were, and taken again only when the page is next drawn: another view (a choice
  // under "Vy" or "Visa som"), or the page opened again. A later answer (the server's kept answer running out, a change notice) changes nothing under the
  // reader until then.
  const arrivedIn = (assistantsQ.isSuccess || assistantsQ.isError) && (toolsQ.isSuccess || toolsQ.isError);
  const [drawn, setDrawn] = useState<{ view: EntranceReadView; arrived: readonly EntranceArrived[] } | null>(null);
  if (arrivedIn && drawn?.view.key !== view.key)
    setDrawn({
      view,
      arrived: [...(assistantsQ.data?.assistants ?? NO_ARRIVED), ...(toolsQ.data?.tools ?? NO_ARRIVED)],
    });
  const ready = !!drawn && drawn.view.key === view.key;
  const figureItems = view.sections.flatMap(s => s.items.filter(i => i.kind === 'figure'));
  const figureReads = useQueries({ queries: figureItems.map(f => entranceFigureQuery(reading.slug, f.key)) });
  const live = new Map<string, FigureState>(
    figureItems.map((f, i) => {
      const q = figureReads[i]!;
      return [f.key, figureState(q.data, failureOf(q))];
    }),
  );
  // The figures as the page keeps them for the view drawn: a row is drawn once all of its figures have answered, and
  // then neither loses a tile nor gains one (`keptFigureStates`).
  const kept = useRef<{ view: string; states: Map<string, FigureState> }>({ view: view.key, states: new Map() });
  if (kept.current.view !== view.key) kept.current = { view: view.key, states: new Map() };
  kept.current.states = keptFigureStates(kept.current.states, live);
  const states = kept.current.states;
  const { sections, waiting } = ready
    ? drawnSections(drawn.view, drawn.arrived, states)
    : { sections: [], waiting: new Set<string>() };
  // The tab is named, and the page said ready, once the sections are drawn: one announcement, not one per tile.
  usePageTitle(ready ? reading.name : null);
  const actions = useStandaloneAction();
  const askAbout = useAskAbout();
  // Another system's assistant (D128): a new conversation with it beside the transcript, closing back to this page.
  const ask = (assistant: EntranceReadAssistant) =>
    askAbout({
      key: `assistant:${assistant.id}`,
      label: assistant.name,
      chips: [],
      search: `?${ASSISTANT_PARAM}=${encodeURIComponent(assistant.id)}`,
    });
  // What the assistant's pane beside the page is about (D141): this entrance, by its name, one conversation whichever
  // view is shown. The entrance stands open with the view shown (D136 item 1), so the server tells the assistant what
  // the view holds for the reader, read for them; nothing the page shows is sent.
  const subject = withPageThing(
    pageSubject({
      key: `entrance:${reading.slug}`,
      title: reading.name,
      reads: [],
      views: catalogue?.views,
    }),
    view.key,
  );
  // A choice under "Vy" replaces the view in the address, so one step back leaves the entrance (D43); the view that opens
  // first needs none, and with none "Visa som" decides again. The sections under the control change, which is said once,
  // when the chosen view is drawn: a selector's list has closed by then, and words said while it stood open over the
  // page were not heard. A change by "Visa som" is said by its own radio.
  const chosen = useRef<string | null>(null);
  const choose = (key: string | null) => {
    const next = reading.views.find(v => v.key === key);
    if (!next || next.key === view.key) return;
    chosen.current = next.key;
    navigate({ search: withViewParam(search, chosenViewParam(reading, as, next.key)) }, { replace: true });
  };
  useEffect(() => {
    if (chosen.current !== view.key) return;
    chosen.current = null;
    announce(`Visar vyn ${view.name}.`);
  }, [view.key]);
  // A reader with one view has nothing to choose.
  const views =
    reading.views.length < 2 ? undefined : <Views views={reading.views} value={view.key} onChange={choose} />;
  return (
    <>
      <PageFrame ask={{ subject }} cards title={reading.name} meta={reading.line} actions={views} label={reading.name}>
        {/* While the assistants and the tools are asked the sections' place is the app's loading shape, said once
            (`ContentSkeleton`). */}
        <AsyncContent
          pending={!ready}
          fallback={<ContentSkeleton label="Hämtar ingångens innehåll …" rows={3} heading={false} />}
        >
          <BoardSections>
            {sections.map(section => (
              <Section
                key={section.key}
                section={section}
                states={states}
                waiting={waiting}
                from={here}
                catalogue={catalogue}
                card={item => (
                  <ItemCard
                    item={item}
                    from={here}
                    onAction={actions.start}
                    reading={item.kind === 'action' && actions.reading === item.capability}
                    refusal={item.kind === 'action' ? actions.refusals[item.capability] : undefined}
                    onAssistant={ask}
                  />
                )}
              />
            ))}
          </BoardSections>
        </AsyncContent>
      </PageFrame>
      {actions.dialog}
    </>
  );
}

/** The name of the entrance's choice of its views: never "Visa som", which is the person menu's choice of assignments. */
const VIEWS_LABEL = 'Vy';

/**
 * "Vy" (boards 10, 11 and 13; D167 item 6, the product owner 2026-12-04): the entrance's choice of its views, by their
 * names, at the end of the title's line and under the title on a phone. Segments while every name fits whole there (on a
 * phone sharing the column's width), else a selector of the same name, so no view's name is ever cut (1.4.10). Drawn
 * inside the frame, so the width it asks about is the column's, less the assistant's pane where it stands beside the
 * page (`useColumnQuery`).
 */
function Views({
  views,
  value,
  onChange,
}: {
  views: readonly EntranceReadView[];
  value: string;
  onChange: (key: string | null) => void;
}) {
  const mobile = useMediaQuery(mobileQuery);
  const names = views.map(v => v.name);
  const fitsWide = useColumnQuery(viewsFitQuery(names, false));
  const fitsPhone = useColumnQuery(viewsFitQuery(names, true));
  return (mobile ? fitsPhone : fitsWide) ? (
    <SegmentedControl
      label={VIEWS_LABEL}
      value={value}
      onChange={onChange}
      {...(mobile ? { layout: 'fill' as const } : {})}
    >
      {views.map(v => (
        <SegmentedControlItem key={v.key} value={v.key} label={v.name} />
      ))}
    </SegmentedControl>
  ) : (
    <Selector
      label={VIEWS_LABEL}
      variant="secondary"
      options={views.map(v => ({ value: v.key, label: v.name }))}
      value={value}
      onChange={onChange}
    />
  );
}

/**
 * One section of a view (the canvas's `Section`): its heading at level 2 with the editor's line under it, then its items
 * in order, the figures that stand together as one row of tiles and every other item as a card in a grid.
 */
function Section({
  section,
  states,
  waiting,
  from,
  catalogue,
  card,
}: {
  section: EntranceSectionShown;
  states: ReadonlyMap<string, FigureState>;
  /** The figures whose row is still being read: the row keeps Hem's loading shape until every one has answered. */
  waiting: ReadonlySet<string>;
  from: string;
  catalogue: Catalogue;
  card: (item: EntranceCard) => ReactNode;
}) {
  const loading = section.items.some(i => waiting.has(i.key));
  return (
    <BoardSection heading={section.heading} line={section.line} isBusy={loading}>
      {runsOf(section.items).map(run =>
        run.figures ? (
          <FigureRow key={run.items[0]!.key}>
            {run.items.some(i => waiting.has(i.key))
              ? // The row's shape while its figures are read, as Hem's row keeps it (`Lage`), drawn once when all have answered.
                run.items.map((item, i) => <FigureTileSkeleton key={item.key} index={i} />)
              : run.items.map(item =>
                  item.kind === 'figure' ? (
                    <Figure
                      key={item.key}
                      item={item}
                      state={states.get(item.key)!}
                      href={hrefOf(states.get(item.key), catalogue, from)}
                    />
                  ) : null,
                )}
          </FigureRow>
        ) : (
          <CardGrid key={run.items[0]!.key}>
            {run.items.map(item => (
              <Fragment key={item.key}>{card(item)}</Fragment>
            ))}
          </CardGrid>
        ),
      )}
    </BoardSection>
  );
}

const hrefOf = (state: FigureState | undefined, catalogue: Catalogue, from: string) =>
  state?.kind === 'shown' ? figureOpensHref(state.figure, catalogue, from) : null;

/**
 * A placed figure as a tile (D54; board 18): while its value is read, the shape Hem's tiles keep; a value as Hem draws
 * it, the shared key figure with its status in words and the system it is from, the whole tile the way to the view it
 * counts where the reader may open it; a figure without a value as its sentence; and a system that did not answer as
 * the warning tile, "Svarar inte". Not drawn when the system answered none.
 */
function Figure({
  item,
  state,
  href,
}: {
  item: Extract<EntranceCard, { kind: 'figure' }>;
  state: FigureState;
  href: string | null;
}) {
  const mark = { title: item.name, ordinal: null, source: item.source };
  switch (state.kind) {
    case 'loading':
    case 'gone':
      return null;
    case 'silent': {
      const tile: FigureTileItem = {
        kind: 'silent',
        mark,
        tone: null,
        alert: false,
        label: `${item.source} svarar inte.`,
        comparison: state.observedAt
          ? `Senast läst ${stockholmClock(state.observedAt)}`
          : 'Värdet kan inte visas just nu.',
        name: `${item.name}: ${item.source} svarar inte`,
      };
      return <FigureTile tile={tile} />;
    }
    case 'shown': {
      const { figure } = state;
      const tone = figure.tone === 'none' ? null : TONE_WORDS[figure.tone];
      if (!figure.value)
        return (
          <FigureTile
            tile={{
              kind: 'sentence',
              mark,
              tone,
              alert: false,
              label: figure.label,
              name: `${item.name}: ${figure.label}`,
            }}
          />
        );
      return (
        <KeyFigure
          label={figure.label}
          value={figure.value}
          tone={tone?.variant}
          line={[tone?.word, figure.comparison].filter(Boolean).join(DOT)}
          foot={href ? item.source : `${item.source}${DOT}Ingen tillgänglig detaljvy`}
          href={href}
          name={[`${figure.label} ${figure.value}`.trim(), tone?.word, !href && 'Ingen tillgänglig detaljvy']
            .filter(Boolean)
            .join(', ')}
        />
      );
    }
  }
}
