import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { yearPlanDaysText, yearPlanSpanText, type SessionUser, type YearPlanItem } from '@clew/contracts';
import {
  Badge,
  Button,
  CARD_GAP,
  CARD_INSET,
  Card,
  Collapsible,
  CollapsibleGroup,
  EmptyState,
  Grid,
  GridSpan,
  HStack,
  Heading,
  LIST_INSET,
  SECTION_GAP,
  StackItem,
  Text,
  VStack,
  VisuallyHidden,
  useMediaQuery,
} from '@clew/ui';
import { useHeldCapabilities } from '../capabilities';
import { mobileQuery } from '../media';
import { areasQuery, yearPlanYearQuery } from '../queries';
import { errorMessage } from '../query-policy';
import { usePageTitle } from '../page-title';
import { Shell, shortQuery } from '../components/shell/shell';
import { useNav } from '../components/shell/nav';
import { ContentSkeleton } from '../components/shell/loading';
import { PageFrame } from '../components/shell/page-frame';
import { pageSubject } from '../components/conversation/page-conversation';
import { YearPlanLink, yearPlanItemLine } from '../components/hem/year-plan';
import { YEAR_PLAN_ADMIN_PATH } from './admin/year-plan';
import { yearPlanKey, yearPlanMonths, yearPlanTimeline, type YearPlanMonth } from './year-plan-model';

const TITLE = 'Årshjulet';
const NOW_ID = 'arshjul-pagar';
const AHEAD_ID = 'arshjul-framat';
const MONTHS_ID = 'arshjul-manader';
/** The month's name beside its list: the reference's 140 px column. */
const MONTH_COLUMN = 140;
/** A row's dates before its title: the reference's 170 px column. */
const DATE_COLUMN = 170;
/** Below this the timeline is not drawn: a year in less width says nothing the list under it does not. */
const timelineQuery = '(min-width: 900px)';
/** A timeline bar by what its occurrence is: the theme's two bar looks. */
const BAR = { ongoing: 'bar-ongoing', upcoming: 'bar-upcoming' } as const;
/** A bar's height: one supporting line with a little air. */
const BAR_HEIGHT = 24;

/** A section's heading on the ground, with how many it holds after it, as a board card counts. */
function SectionHeading({ id, title, count }: { id: string; title: string; count?: number }) {
  return (
    <HStack gap={2} vAlign="center">
      <Heading id={id} level={2}>
        {title}
      </Heading>
      {count !== undefined && (
        <Text type="supporting" weight="bold" color="secondary">
          {`· ${count}`}
          <VisuallyHidden>{count === 1 ? ' post' : ' poster'}</VisuallyHidden>
        </Text>
      )}
    </HStack>
  );
}

/**
 * "Pågår nu": what is on today, set apart on the page's one tinted surface, each with when it ends, how long is left
 * and its link. With nothing on it says so, and that the next one is first in the list.
 */
function NowPanel({ items }: { items: YearPlanItem[] }) {
  return (
    <Card variant="blue" padding={CARD_INSET}>
      <VStack as="section" aria-labelledby={NOW_ID} gap={3}>
        <SectionHeading id={NOW_ID} title="Pågår nu" count={items.length} />
        {items.length ? (
          // A list, so a screen reader says how many there are and where one ends: each has a line and a link of its own.
          <Grid columns={{ minWidth: 260, max: 3 }} gap={CARD_GAP} role="list" aria-labelledby={NOW_ID}>
            {items.map(item => (
              <VStack key={yearPlanKey(item)} gap={1} hAlign="start" role="listitem">
                <Text weight="bold" maxLines={3}>
                  {item.title}
                </Text>
                <Text type="supporting">{yearPlanItemLine(item)}</Text>
                <YearPlanLink item={item} />
              </VStack>
            ))}
          </Grid>
        ) : (
          <Text as="p">Inget pågår just nu. Nästa står överst i listan.</Text>
        )}
      </VStack>
    </Card>
  );
}

/**
 * "Året framåt": the year as a timeline, a column a day from today to the last day (Astryx `Grid` with `GridSpan`, so
 * nothing is placed by hand). The months stand over it, and each occurrence is a bar as long as it lasts, in as few
 * rows as hold them. A picture of the list under it and nothing more: it is hidden from a screen reader, which is told
 * so, and no bar is a link.
 */
function Timeline({ items, today, until }: { items: readonly YearPlanItem[]; today: string; until: string }) {
  const line = useMemo(() => yearPlanTimeline(items, today, until), [items, today, until]);
  return (
    <VStack as="section" aria-labelledby={AHEAD_ID} gap={3}>
      <SectionHeading id={AHEAD_ID} title="Året framåt" />
      <VisuallyHidden>Tidslinjen visar samma poster som listan månad för månad.</VisuallyHidden>
      <Card padding={CARD_INSET}>
        <VStack gap={3} aria-hidden>
          <Grid columns={line.days} gap={0}>
            {line.ticks.map(tick => (
              <GridSpan key={tick.id} columns={tick.days}>
                <Text type="eyebrow" color="secondary" maxLines={1} hasTruncateTooltip={false}>
                  {[tick.label, tick.year].filter(Boolean).join(' ')}
                </Text>
              </GridSpan>
            ))}
          </Grid>
          <VStack gap={1}>
            {line.rows.map((row, index) => (
              <Grid key={index} columns={line.days} gap={0}>
                {row.map((cell, at) => (
                  <GridSpan key={at} columns={cell.days}>
                    {cell.item && (
                      <Card variant={BAR[cell.item.state]} padding={0}>
                        <HStack paddingInline={1.5} vAlign="center" minHeight={BAR_HEIGHT}>
                          {cell.named && (
                            <Text
                              type="supporting"
                              weight="semibold"
                              color="inherit"
                              maxLines={1}
                              hasTruncateTooltip={false}
                            >
                              {cell.item.title}
                            </Text>
                          )}
                        </HStack>
                      </Card>
                    )}
                  </GridSpan>
                ))}
              </Grid>
            ))}
          </VStack>
          <HStack gap={4} wrap="wrap" vAlign="center">
            <HStack gap={1.5} vAlign="center">
              <Card variant={BAR.ongoing} padding={0} width={20} minHeight={12} />
              <Text type="supporting" color="secondary">
                Pågår nu
              </Text>
            </HStack>
            <HStack gap={1.5} vAlign="center">
              <Card variant={BAR.upcoming} padding={0} width={20} minHeight={12} />
              <Text type="supporting" color="secondary">
                Kommande
              </Text>
            </HStack>
            <Text type="supporting" color="secondary">
              Tidslinjen börjar i dag.
            </Text>
          </HStack>
        </VStack>
      </Card>
    </VStack>
  );
}

/** Why the reader has an occurrence: who its entry is for. */
const whyOf = (item: YearPlanItem) =>
  item.unitLabel ? `Posten gäller chefer i ${item.unitLabel} och enheterna under.` : 'Posten gäller alla chefer.';

/**
 * A month of the list: its name beside its occurrences, each a row that opens. Closed, a row says when and what, and
 * that it is on; open, what it asks, how far off it is, why the reader has it and its link.
 */
function Month({ month, stacked }: { month: YearPlanMonth; stacked: boolean }) {
  const id = `arshjul-${month.id}`;
  const heading = (
    <VStack gap={0.5} hAlign="start" {...(stacked ? {} : { width: MONTH_COLUMN, paddingBlockStart: 3 })}>
      <Heading id={id} level={3}>
        {`${month.name} ${month.year}`}
      </Heading>
      <Text type="supporting" color="secondary">
        {month.items.length === 1 ? '1 post' : `${month.items.length} poster`}
      </Text>
    </VStack>
  );
  const rows = (
    <Card padding={0}>
      <VStack paddingInline={LIST_INSET}>
        <CollapsibleGroup type="multiple" hasDividers>
          {month.items.map(item => (
            <Collapsible
              key={yearPlanKey(item)}
              value={yearPlanKey(item)}
              trigger={
                stacked ? (
                  <VStack gap={0.5} hAlign="start">
                    <Text type="supporting" color="secondary">
                      {yearPlanSpanText(item)}
                    </Text>
                    <Text weight="bold">{item.title}</Text>
                    {item.state === 'ongoing' && <Badge variant="blue" label="Pågår nu" />}
                  </VStack>
                ) : (
                  <HStack gap={4} vAlign="center">
                    <VStack width={DATE_COLUMN} hAlign="start">
                      <Text type="supporting" color="secondary">
                        {yearPlanSpanText(item)}
                      </Text>
                    </VStack>
                    <StackItem size="fill">
                      <Text weight="bold">{item.title}</Text>
                    </StackItem>
                    {item.state === 'ongoing' && <Badge variant="blue" label="Pågår nu" />}
                  </HStack>
                )
              }
            >
              <VStack gap={1.5} hAlign="start" paddingBlockEnd={3}>
                {item.text && <Text as="p">{item.text}</Text>}
                <Text as="p" type="supporting" color="secondary">
                  {yearPlanDaysText(item)}
                </Text>
                <Text as="p" type="supporting" color="secondary">
                  <Text type="supporting" weight="bold" display="inline">
                    Varför du får det:
                  </Text>{' '}
                  {whyOf(item)}
                </Text>
                <YearPlanLink item={item} />
              </VStack>
            </Collapsible>
          ))}
        </CollapsibleGroup>
      </VStack>
    </Card>
  );
  return stacked ? (
    <VStack as="section" aria-labelledby={id} gap={2}>
      {heading}
      {rows}
    </VStack>
  ) : (
    <HStack as="section" aria-labelledby={id} gap={6} vAlign="start">
      {heading}
      <StackItem size="fill">{rows}</StackItem>
    </HStack>
  );
}

/**
 * The year's page (D168), laid out as the startsidan prototype's "Året för dig" is (D130): what is on now set apart
 * first, then the year ahead as a timeline, then the same occurrences month by month, each a row that opens to what it
 * asks and why the reader has it. The list carries everything: the timeline is a picture of it, not drawn on a narrow
 * window and hidden from a screen reader. Someone the year plan is not for is told so. Reached from Hem's "Årshjul";
 * the one who may administer the year plan has the way there.
 */
export function YearPlanPage({ user, admin = false }: { user: SessionUser; admin?: boolean }) {
  // 1.4.10: with 480 px or less in height nothing is pinned; the whole page scrolls.
  const short = useMediaQuery(shortQuery);
  const nav = useNav({ current: { surface: 'verktyg', view: null }, admin, manager: user.role === 'manager' });
  usePageTitle(TITLE);
  const read = useQuery(yearPlanYearQuery);
  const views = useQuery(areasQuery).data?.views;
  const stacked = useMediaQuery(mobileQuery);
  const wide = useMediaQuery(timelineQuery);
  const mayAdminister = useHeldCapabilities().includes('admin.yearplan');
  const year = read.data;
  const months = useMemo(() => (year ? yearPlanMonths(year.items, year.today) : []), [year]);
  const now = useMemo(() => (year ? year.items.filter(item => item.state === 'ongoing') : []), [year]);
  const count = year?.items.length ?? 0;
  // What the pane beside the page is about (D141 rule 4): the year plan, which the assistant reads as `clew.yearplan`
  // (D168 item 15) for a manager; for anyone else the read is out of scope and the pane says it cannot read it.
  const subject = pageSubject({
    key: 'year-plan',
    title: TITLE,
    reads: [{ capability: 'clew.yearplan', own: true, label: TITLE }],
    views,
  });
  const failed = read.isError && !read.data;
  return (
    <Shell user={user} nav={nav} height={short ? 'auto' : 'fill'}>
      <PageFrame
        ask={{ subject }}
        cards
        back={{ label: 'Hem', href: '/' }}
        title={TITLE}
        meta={
          year?.applies
            ? `Det som återkommer under året och gäller dig, tolv månader framåt. I dag är det ${yearPlanSpanText({ from: year.today, to: year.today })}.`
            : undefined
        }
        actions={
          mayAdminister ? (
            <Button size="sm" variant="secondary" label="Förvalta årshjulet" href={YEAR_PLAN_ADMIN_PATH} />
          ) : undefined
        }
        label={TITLE}
      >
        {failed ? (
          <VStack gap={2}>
            <Text as="p" role="alert">
              {errorMessage(read.error, 'Årshjulet kunde inte hämtas just nu.')}
            </Text>
            <HStack>
              <Button
                size="sm"
                variant="secondary"
                label="Försök igen"
                isLoading={read.isFetching}
                onClick={() => void read.refetch()}
              />
            </HStack>
          </VStack>
        ) : !read.data ? (
          <ContentSkeleton heading={false} />
        ) : !read.data.applies ? (
          <EmptyState
            headingLevel={2}
            title="Årshjulet gäller chefer"
            description="Här visas det som återkommer under året för den som är chef. Du har inga poster i årshjulet."
            actions={<Button label="Till startsidan" href="/" />}
          />
        ) : count === 0 ? (
          <EmptyState
            headingLevel={2}
            title="Inget i årshjulet de närmaste tolv månaderna"
            description="När en administratör lägger till något som gäller dig visas det här och, när det närmar sig, på Hem."
          />
        ) : (
          <VStack gap={SECTION_GAP}>
            <NowPanel items={now} />
            {wide && <Timeline items={read.data.items} today={read.data.today} until={read.data.until} />}
            <VStack as="section" aria-labelledby={MONTHS_ID} gap={3}>
              <SectionHeading id={MONTHS_ID} title="Månad för månad" />
              <VStack gap={CARD_GAP}>
                {months.map(month => (
                  <Month key={month.id} month={month} stacked={stacked} />
                ))}
              </VStack>
            </VStack>
          </VStack>
        )}
      </PageFrame>
    </Shell>
  );
}
