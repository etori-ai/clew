import { Fragment, useId, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useQueries, useQuery } from '@tanstack/react-query';
import { stockholmClock, type SessionUser } from '@clew/contracts';
import type { EntranceReadAssistant, EntranceReading } from '@clew/contracts/entrances';
import {
  Button,
  ClickableCard,
  EmptyState,
  FigureRow,
  FigureTile,
  FigureTileSkeleton,
  Grid,
  Heading,
  HStack,
  Icon,
  KeyFigure,
  SegmentedControl,
  SegmentedControlItem,
  Text,
  TONE_WORDS,
  VStack,
  useAnnounce,
  useMediaQuery,
  type FigureTileItem,
} from '@clew/ui';
import { ApiError } from '../api';
import { areasQuery, entranceAssistantsQuery, entranceFigureQuery, entranceQuery, entrancesQuery } from '../queries';
import { errorMessage } from '../query-policy';
import { usePageTitle } from '../page-title';
import { mobileQuery } from '../media';
import { DOT } from '../dot';
import {
  ENTRANCE_VIEW_PARAM,
  entranceHref,
  figureOpensHref,
  figureState,
  kindLine,
  runsOf,
  sectionsOf,
  shownView,
  withFrom,
  type EntranceCard,
  type EntranceSectionShown,
  type FigureState,
} from '../entrance-address';
import { ASSISTANT_PARAM } from '../conversation-about';
import { useStandaloneAction } from '../standalone-actions';
import { Shell, shortQuery } from '../components/shell/shell';
import { useNav } from '../components/shell/nav';
import { PageFrame } from '../components/shell/page-frame';
import { ContentSkeleton } from '../components/shell/loading';
import { pageSubject } from '../components/conversation/page-conversation';
import { useAskAbout } from '../components/conversation/thing-panel';

/** The page's heading when the entrance cannot be read, in the browser's tab too. */
const FAILED_TITLE = 'Ingången kunde inte läsas';
const MISSING_TITLE = 'Ingången finns inte';
/** What a link out says after its name, as Astryx's own new-tab words say it in Swedish (D111 rule 8). */
const NEW_TAB = '(öppnas i ny flik)';
type Catalogue = Parameters<typeof figureOpensHref>[1];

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
 * What the server answers first is the whole page; what it reads of other systems comes after, so a system that is
 * slow or does not answer costs its own tile and never the page (the system design, section 6). A figure's tile keeps
 * Hem's shape while its value is read, says when its system does not answer, and is not drawn when its system answers
 * none. An assistant's card is not promised: nothing stands in its place while the assistants are asked, and the card
 * is put in at its place in its section when the answer says the reader may ask it, without moving the focus. An item
 * that resolves to nothing for the reader is not drawn (D165 item 2), and a section with nothing to draw is not either.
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
  usePageTitle(reading ? reading.name : missing ? MISSING_TITLE : failed ? FAILED_TITLE : null);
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
              description="Det finns ingen ingång med den adressen som du kan läsa, eller så har adressen ändrats."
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
  const view = shownView(reading, search.get(ENTRANCE_VIEW_PARAM));
  // The way back from whatever a card opens: this entrance at the view shown, so it is the same view on the way back.
  const here = entranceHref(reading.slug, view.key);
  const catalogue = useQuery(areasQuery).data;
  // The reader's entrances by name, read now, so the page a card opens names its way back at once.
  useQuery(entrancesQuery);
  // Read after the first answer, as the cards are on the page: the assistants, and each of the view's figures on its own.
  const assistants = useQuery(entranceAssistantsQuery(reading.slug)).data?.assistants;
  const figureItems = view.sections.flatMap(s => s.items.filter(i => i.kind === 'figure'));
  const figureReads = useQueries({ queries: figureItems.map(f => entranceFigureQuery(reading.slug, f.key)) });
  const states = new Map<string, FigureState>(
    figureItems.map((f, i) => {
      const q = figureReads[i]!;
      return [f.key, figureState(q.data, failureOf(q))];
    }),
  );
  const sections = sectionsOf(
    view,
    assistants,
    item => item.kind === 'figure' && states.get(item.key)?.kind === 'gone',
  );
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
  const choose = (key: string) => {
    const next = reading.views.find(v => v.key === key);
    if (!next || next.key === view.key) return;
    navigate(entranceHref(reading.slug, next.key), { replace: true });
    announce(`Visar vyn ${next.name}.`);
  };
  const views =
    reading.views.length > 1 ? (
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
    ) : null;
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
        <VStack gap={8}>
          {sections.map(section => (
            <Section
              key={section.key}
              section={section}
              states={states}
              from={here}
              catalogue={catalogue}
              card={item => <ItemCard item={item} from={here} onAction={actions.start} onAssistant={ask} />}
            />
          ))}
        </VStack>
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
  from,
  catalogue,
  card,
}: {
  section: EntranceSectionShown;
  states: ReadonlyMap<string, FigureState>;
  from: string;
  catalogue: Catalogue;
  card: (item: EntranceCard) => ReactNode;
}) {
  const id = useId();
  const loading = section.items.some(i => i.kind === 'figure' && states.get(i.key)?.kind === 'loading');
  return (
    <VStack as="section" gap={3} aria-labelledby={id} aria-busy={loading || undefined}>
      <VStack gap={0.5}>
        <Heading id={id} level={2}>
          {section.heading}
        </Heading>
        {section.line && (
          <Text type="supporting" color="secondary">
            {section.line}
          </Text>
        )}
      </VStack>
      {runsOf(section.items).map(run =>
        run.figures ? (
          <FigureRow key={run.items[0]!.key}>
            {run.items.map((item, i) =>
              item.kind === 'figure' ? (
                <Figure
                  key={item.key}
                  index={i}
                  item={item}
                  state={states.get(item.key) ?? { kind: 'loading' }}
                  href={hrefOf(states.get(item.key), catalogue, from)}
                />
              ) : null,
            )}
          </FigureRow>
        ) : (
          <Grid key={run.items[0]!.key} columns={{ minWidth: 340 }} gap={3}>
            {run.items.map(item => (
              <Fragment key={item.key}>{card(item)}</Fragment>
            ))}
          </Grid>
        ),
      )}
    </VStack>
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
  index,
}: {
  item: Extract<EntranceCard, { kind: 'figure' }>;
  state: FigureState;
  href: string | null;
  index: number;
}) {
  const mark = { title: item.name, ordinal: null, source: item.source };
  switch (state.kind) {
    case 'loading':
      return <FigureTileSkeleton index={index} />;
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
  onAction,
  onAssistant,
}: {
  item: EntranceCard;
  from: string;
  onAction: (capability: string) => void;
  onAssistant: (assistant: EntranceReadAssistant) => void;
}) {
  const content = (out: boolean) => (
    <VStack gap={1}>
      {out ? (
        <HStack justify="between" vAlign="start" gap={2}>
          <Text type="eyebrow">{kindLine(item)}</Text>
          <Icon icon="externalLink" size="sm" color="secondary" />
        </HStack>
      ) : (
        <Text type="eyebrow">{kindLine(item)}</Text>
      )}
      <Text weight="bold">{item.name}</Text>
      {item.line && (
        <Text type="supporting" color="secondary">
          {item.line}
        </Text>
      )}
    </VStack>
  );
  switch (item.kind) {
    case 'view': {
      const href = withFrom(item.path, from, item.name);
      return href ? (
        <ClickableCard label={item.name} href={href} padding={4} height="100%">
          {content(false)}
        </ClickableCard>
      ) : null;
    }
    case 'link':
      return (
        <ClickableCard label={`${item.name} ${NEW_TAB}`} href={item.address} target="_blank" padding={4} height="100%">
          {content(true)}
        </ClickableCard>
      );
    case 'action':
      return (
        <ClickableCard label={item.name} onClick={() => onAction(item.capability)} padding={4} height="100%">
          {content(false)}
        </ClickableCard>
      );
    case 'assistant':
      return (
        <ClickableCard label={item.name} onClick={() => onAssistant(item)} padding={4} height="100%">
          {content(false)}
        </ClickableCard>
      );
    case 'figure':
      return null;
  }
}
