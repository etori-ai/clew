import { Fragment, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQueries, useQuery } from '@tanstack/react-query';
import { stockholmClock, type SessionUser } from '@clew/contracts';
import type { EntranceReadAssistant, EntranceReading, EntranceReadView } from '@clew/contracts/entrances';
import {
  BoardSection,
  BoardSections,
  Button,
  CardGrid,
  ClickableCard,
  EmptyState,
  FigureRow,
  FigureTile,
  FigureTileSkeleton,
  Heading,
  HStack,
  Icon,
  KeyFigure,
  SegmentedControl,
  SegmentedControlItem,
  Selector,
  Spinner,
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
  standaloneActionsQuery,
} from '../queries';
import { errorMessage } from '../query-policy';
import { usePageTitle } from '../page-title';
import { mobileQuery } from '../media';
import { DOT } from '../dot';
import {
  ENTRANCE_VIEW_PARAM,
  entranceHref,
  figureOpensHref,
  drawnSections,
  figureState,
  keptFigureStates,
  kindLine,
  runsOf,
  shownView,
  viewParamFor,
  viewsFitQuery,
  withFrom,
  withViewParam,
  type EntranceCard,
  type EntranceSectionShown,
  type FigureState,
} from '../entrance-address';
import { ASSISTANT_PARAM } from '../conversation-about';
import { useStandaloneAction } from '../standalone-actions';
import { Shell, SiteName, shortQuery } from '../components/shell/shell';
import { useColumnQuery } from '../components/shell/page-frame-context';
import { useNav } from '../components/shell/nav';
import { PageFrame } from '../components/shell/page-frame';
import { AsyncContent, ContentSkeleton } from '../components/shell/loading';
import { pageSubject } from '../components/conversation/page-conversation';
import { useAskAbout } from '../components/conversation/thing-panel';

/** The page's heading when the entrance cannot be read, in the browser's tab too. */
const FAILED_TITLE = 'Ingången kunde inte läsas';
const MISSING_TITLE = 'Ingången finns inte';
/** What a link out says after its name, as Astryx's own new-tab words say it in Swedish (D111 rule 8). */
const NEW_TAB = '(öppnas i ny flik)';
type Catalogue = Parameters<typeof figureOpensHref>[1];
const NO_ASSISTANTS: readonly EntranceReadAssistant[] = [];

/**
 * An audience entrance as its reader meets it (D165 items 2, 5 and 8; canvas boards 10, 11 and 13, and 18 and 19 for
 * the managers' entrance): a page per profession at `/entrances/<slug>`, a board as Start is, its cards standing on the
 * ground under the title. The entrance's name is the page's one level-1 heading with its line under it, and "Visa som"
 * at the end of the title's line (under the title on a phone) lets the reader look at another of its views; the view
 * the server says opens first for the reader (by the views' audiences) is shown until they choose, and the chosen one is
 * in the address (`view`), so a reload and the way back show it again. Under the title the view's sections, each a
 * heading with its line, and its items in order: a key figure as a tile in a row of figures, and every other item as a
 * card that is one target named by its name (the canvas's `ItemCard`). A view opens on its own page with the entrance at this view as
 * the way back (D116, D126 rule 1); a link leaves for its site in a new tab, as every link out does (D111 rule 8);
 * another system's assistant opens a new conversation with that assistant beside it (D128), with this page as where it
 * closes to; an action that stands by itself opens the action dialog (`useStandaloneAction`), whose last button makes
 * the work item and opens it on its page.
 *
 * The page draws once and stays put (the product owner, 2026-12-02). The title, its line and "Visa som" stand from the
 * server's first answer; the sections are drawn when the entrance's assistants have answered too (or their read failed
 * or ended), all at once with every assistant card in its place, and until then their place is the app's loading shape,
 * said once. A row of figures is drawn once, when every figure in it has answered (a system that does not answer within
 * the bound is one that "Svarar inte"), with those that have something to show; until then it keeps Hem's loading row.
 * After that nothing is put in or taken away under the reader: a later answer is applied when the page is next drawn
 * (another view, or the page opened again); a figure's value updates in place. The one movement left is a row whose
 * figures all answer nothing: it is not drawn, nor a section left with nothing. An item that resolves to nothing for the
 * reader is not drawn (D165 item 2).
 *
 * An entrance the reader may not read, one not published and an address nobody made are the same page, "Ingången finns
 * inte", as a work item or a tool the reader may not see is (D23): it never tells that an entrance exists. "Fråga AI" at
 * the end of the title's line opens the assistant's pane about the entrance (D141), as on every page.
 */
export function EntrancePage({ user, admin = false }: { user: SessionUser; admin?: boolean }) {
  const short = useMediaQuery(shortQuery);
  const { slug = '' } = useParams<{ slug: string }>();
  // The entrance is a row under Verktyg (D165 item 8 as amended 2026-12-02), marked while its page is open.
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
        <Entrance key={reading.slug} reading={reading} />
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

/** The entrance once its first answer is here: the title with its views, and the view's sections. */
function Entrance({ reading }: { reading: EntranceReading }) {
  const mobile = useMediaQuery(mobileQuery);
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const announce = useAnnounce();
  const named = search.get(ENTRANCE_VIEW_PARAM);
  const view = shownView(reading, named);
  // The address says the view that is shown: a view it names that is gone is replaced by it, in place (D43).
  const param = viewParamFor(reading, named, view.key);
  useEffect(() => {
    if (param !== undefined) navigate({ search: withViewParam(search, param) }, { replace: true });
  }, [param]);
  // The way back from whatever a card opens: this entrance at the view shown, so it is the same view on the way back.
  const here = entranceHref(reading.slug, view.key);
  const catalogue = useQuery(areasQuery).data;
  // The reader's entrances by name, read now, so the page a card opens names its way back at once; and, where the
  // entrance places an action, the actions the reader may start, so a card's press opens its dialog at once.
  useQuery(entrancesQuery);
  const placesActions = reading.views.some(v => v.sections.some(s => s.items.some(i => i.kind === 'action')));
  useQuery({ ...standaloneActionsQuery, enabled: placesActions });
  // Read after the first answer: the assistants, and each of the view's figures on its own.
  const assistantsQ = useQuery(entranceAssistantsQuery(reading.slug));
  // The page draws once and stays put (the product owner, 2026-12-02). Its sections are drawn when the assistants have
  // answered, or their read has failed or ended, since the first answer cannot say whether the entrance places one: no
  // card or section is put in after. What was drawn is kept (`drawn`), the view's sections with the assistants as they
  // were, and taken again only when the page is next drawn: another view, or the page opened again. A later answer (the
  // server's kept answer running out, a change notice) changes nothing under the reader until then.
  const assistantsIn = assistantsQ.isSuccess || assistantsQ.isError;
  const [drawn, setDrawn] = useState<{ view: EntranceReadView; assistants: readonly EntranceReadAssistant[] } | null>(
    null,
  );
  if (assistantsIn && drawn?.view.key !== view.key)
    setDrawn({ view, assistants: assistantsQ.data?.assistants ?? NO_ASSISTANTS });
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
    ? drawnSections(drawn.view, drawn.assistants, states)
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
  // What the assistant's pane beside the page is about (D141): this entrance, by its name.
  const subject = pageSubject({
    key: `entrance:${reading.slug}`,
    title: reading.name,
    reads: [],
    views: catalogue?.views,
  });
  // Another view replaces this one in the address, as a choice does: one step back leaves the entrance (D43). The
  // sections under the control change, which is said once.
  // Said once the chosen view is drawn: a selector's list has closed by then, and words said while it stood open over the
  // page were not heard.
  const chosen = useRef<string | null>(null);
  const choose = (key: string | null) => {
    const next = reading.views.find(v => v.key === key);
    if (!next || next.key === view.key) return;
    chosen.current = next.key;
    navigate({ search: withViewParam(search, next.key) }, { replace: true });
  };
  useEffect(() => {
    if (chosen.current !== view.key) return;
    chosen.current = null;
    announce(`Visar vyn ${view.name}.`);
  }, [view.key]);
  // "Visa som" (boards 10, 11 and 13): the segments while every label fits whole beside the title (on a phone under
  // it, sharing the column), else a selector named the same, so no view's name is ever cut (1.4.10).
  const names = reading.views.map(v => v.name);
  const segmentsFitWide = useColumnQuery(viewsFitQuery(names, false));
  const segmentsFitPhone = useColumnQuery(viewsFitQuery(names, true));
  const segments = mobile ? segmentsFitPhone : segmentsFitWide;
  const views =
    reading.views.length < 2 ? null : segments ? (
      <SegmentedControl
        label="Visa som"
        value={view.key}
        onChange={choose}
        {...(mobile ? { layout: 'fill' as const } : {})}
      >
        {reading.views.map(v => (
          <SegmentedControlItem key={v.key} value={v.key} label={v.name} />
        ))}
      </SegmentedControl>
    ) : (
      <Selector
        label="Visa som"
        variant="secondary"
        options={reading.views.map(v => ({ value: v.key, label: v.name }))}
        value={view.key}
        onChange={choose}
      />
    );
  // A link on the address Clew is served at says the site's name rather than the host every page has.
  const site = { origin: window.location.origin, site: useContext(SiteName) };
  return (
    <>
      <PageFrame
        ask={{ subject }}
        cards
        title={reading.name}
        meta={reading.line}
        actions={mobile ? undefined : views}
        below={mobile ? views : undefined}
        label={reading.name}
      >
        {/* While the assistants are asked the sections' place is the app's loading shape, said once (`ContentSkeleton`). */}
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
                    site={site}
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

/**
 * One item as a card (the canvas's `ItemCard`): what it leads to and where it is from in small capitals, its name, and
 * the editor's line under it; the whole card is its one target, named by the name. A view is a link to its page with
 * this entrance as the way back; a link leaves in a new tab and says so, in its name and with the mark of a link out; an
 * action and another system's assistant are buttons, which open the action dialog and a conversation with the assistant.
 */
function ItemCard({
  item,
  from,
  site,
  onAction,
  reading,
  refusal,
  onAssistant,
}: {
  item: EntranceCard;
  from: string;
  /** Where the page is served and the site's name, for a link on Clew's own address (`kindLine`). */
  site: { origin: string; site: string };
  onAction: (capability: string) => void;
  /** An action's card while the actions the reader may start are read before its dialog opens. */
  reading?: boolean;
  /** Why an action's card could not open its dialog, said in the card until it is pressed again. */
  refusal?: string | undefined;
  onAssistant: (assistant: EntranceReadAssistant) => void;
}) {
  const kind = <Text type="eyebrow">{kindLine(item, site)}</Text>;
  // At the end of the kind's line: the mark of a link out, or an action's busy state while its list is read.
  const mark =
    item.kind === 'link' ? (
      <Icon icon="externalLink" size="sm" color="secondary" />
    ) : reading ? (
      <Spinner size="sm" aria-label="Öppnar åtgärden" />
    ) : null;
  const content = (
    <VStack gap={1}>
      {mark ? (
        <HStack justify="between" vAlign="start" gap={2}>
          {kind}
          {mark}
        </HStack>
      ) : (
        kind
      )}
      <Text weight="bold">{item.name}</Text>
      {item.line && (
        <Text type="supporting" color="secondary">
          {item.line}
        </Text>
      )}
      {/* An action that cannot be started now says why where its card is, as a row says a refusal (need-row.tsx). */}
      {refusal && (
        <Text as="p" role="alert" color="accent">
          {refusal}
        </Text>
      )}
    </VStack>
  );
  switch (item.kind) {
    case 'view': {
      const href = withFrom(item.path, from, item.name);
      return href ? (
        <ClickableCard label={item.name} href={href} padding={4} height="100%">
          {content}
        </ClickableCard>
      ) : null;
    }
    case 'link':
      return (
        <ClickableCard label={`${item.name} ${NEW_TAB}`} href={item.address} target="_blank" padding={4} height="100%">
          {content}
        </ClickableCard>
      );
    case 'action':
      return (
        <ClickableCard
          label={item.name}
          onClick={() => onAction(item.capability)}
          padding={4}
          height="100%"
          aria-busy={reading || undefined}
        >
          {content}
        </ClickableCard>
      );
    case 'assistant':
      return (
        <ClickableCard label={item.name} onClick={() => onAssistant(item)} padding={4} height="100%">
          {content}
        </ClickableCard>
      );
    case 'figure':
      return null;
  }
}
