import { useState } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { SessionUser } from '@clew/contracts';
import type { EntrancePageReading } from '@clew/contracts/entrances';
import { Button, EmptyState, Heading, HStack, Text, VStack, useMediaQuery } from '@clew/ui';
import { ApiError } from '../api';
import { areasQuery, entrancePageQuery, entrancesQuery, standaloneActionsQuery } from '../queries';
import { errorMessage } from '../query-policy';
import { usePageTitle } from '../page-title';
import { mobileQuery } from '../media';
import { guidanceWayBack } from '../entrance-address';
import { pageMenu } from '../entrance-page';
import { personPageFrom } from '../person-address';
import { useShownForTheWayBack } from '../way-back';
import { useStandaloneAction } from '../standalone-actions';
import { Shell, shortQuery } from '../components/shell/shell';
import { useNav } from '../components/shell/nav';
import { PageFrame } from '../components/shell/page-frame';
import { ContentSkeleton } from '../components/shell/loading';
import { pageSubject, withPageThing } from '../components/conversation/page-conversation';
import { PageEntries } from '../components/entrances/page-entries';
import { PageMenuButton, PageMenuPanel } from '../components/entrances/page-menu';
import { ReaderRow } from '../components/entrances/reader-row';

/** The page's heading when it cannot be read, in the browser's tab too. */
const FAILED_TITLE = 'Sidan kunde inte läsas';
const MISSING_TITLE = 'Sidan finns inte';

/**
 * A guidance page as its reader meets it (D165 items 3, 8 and 9; canvas boards 12, 12b and 29): a page of its own under
 * its entrance, `/entrances/<entrance>/<page>`. The way back names the entrance, at the view the page was opened from
 * (`from`), or the entrance's other page it was opened from; the title and its line; the door "Fråga om sidan" about the
 * page, as on every page with a subject; the page's own menu of its parts, Astryx's `Outline` in a panel before the column that marks the part in
 * view (board 12b), and on a phone a button under the title that opens the list (board 29); then the page's parts and
 * blocks (`PageEntries`), and under them when the page last changed, "Dela" and "Skriv ut" (`ReaderRow`). The page is a
 * read and scrolls as one under the shell's header (D130 item 8 as amended 2026-11-21), its title and its menu with it:
 * no header is pinned to leave a small window for the text. It is the one page for reading (D167 item 8): it stands on
 * the cards' colour with no card around its text, in the reading column (`PageFrame`'s `surface`).
 *
 * The page draws once, when its one read is in, and stays put (the product owner, 2026-12-02): a later answer (a change
 * notice, the read again) is used when the page is next opened. A checklist's tick, a chooser's choice and a question's
 * answer change only their own block. A page the reader may not read, one not published and an address nobody made are
 * the same page, "Sidan finns inte", as the entrance's own: it never tells that a page or an entrance exists.
 */
export function EntrancePagePage({ user, admin = false }: { user: SessionUser; admin?: boolean }) {
  const { slug = '', page = '' } = useParams<{ slug: string; page: string }>();
  // Another page of the entrance is a page drawn anew, with what it holds read for it.
  return <GuidancePage key={`${slug}/${page}`} user={user} admin={admin} slug={slug} page={page} />;
}

function GuidancePage({ user, admin, slug, page }: { user: SessionUser; admin: boolean; slug: string; page: string }) {
  const short = useMediaQuery(shortQuery);
  // A guidance page belongs to its entrance (D165 item 8), which the page says to the shell as the entrance's own page does.
  const nav = useNav({
    current: { surface: 'verktyg', view: null, entrance: slug },
    admin,
    manager: user.role === 'manager',
  });
  const readQ = useQuery(entrancePageQuery(slug, page));
  // The first answer is the page's until it is opened again: nothing is put in or taken away under the reader.
  const [held, setHeld] = useState<EntrancePageReading | undefined>(undefined);
  if (!held && readQ.data) setHeld(readQ.data);
  const missing = !held && readQ.isError && readQ.error instanceof ApiError && readQ.error.status === 404;
  const failed = !held && !missing && readQ.isError;
  usePageTitle(held ? held.title : missing ? MISSING_TITLE : failed ? FAILED_TITLE : null);
  return (
    <Shell user={user} nav={nav} height={short ? 'auto' : 'fill'}>
      {held ? (
        <Guidance reading={held} />
      ) : (
        // Until the page is read, and when it is missing, it has no subject yet and no button.
        <PageFrame ask={{ subject: null }}>
          {missing ? (
            <EmptyState
              headingLevel={1}
              title={MISSING_TITLE}
              description="Det finns ingen sådan sida som du kan läsa, eller så har du inte längre tillgång till den."
              actions={<Button label="Till startsidan" href="/" />}
            />
          ) : failed ? (
            <VStack gap={3}>
              {/* The page keeps its one level-1 heading when it cannot be read: what is missing, the alert why. */}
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
            <ContentSkeleton name="Vägledning" />
          )}
        </PageFrame>
      )}
    </Shell>
  );
}

/** The page once its one read is in: the frame with its way back, title and menu, and the page's entries. */
function Guidance({ reading }: { reading: EntrancePageReading }) {
  const mobile = useMediaQuery(mobileQuery);
  const { pathname, search } = useLocation();
  const [params] = useSearchParams();
  const address = pathname + search;
  // The way back from this page to where it was opened, with the focus on the card that opened it (D116).
  useShownForTheWayBack(address);
  const back = guidanceWayBack(params.get('from'), reading);
  const catalogue = useQuery(areasQuery).data;
  // The reader's entrances by name, for the search (`usePlaces`); and, where a card leads to an action, the actions the
  // reader may start, so a card's press opens its dialog at once.
  useQuery(entrancesQuery);
  const placesActions = reading.blocks.some(
    b => b.kind === 'cards' && b.cards.some(c => 'item' in c && c.item.kind === 'action'),
  );
  useQuery({ ...standaloneActionsQuery, enabled: placesActions });
  const actions = useStandaloneAction();
  // What the assistant's pane beside the page is about (D141): this page, by its title. It stands open as itself (D136
  // item 1), and the server tells the assistant its title and its entrance's name; its text is not given to the
  // assistant (D165, "Not established").
  const subject = withPageThing(
    pageSubject({
      key: `entrance-page:${reading.entrance.slug}/${reading.slug}`,
      title: reading.title,
      reads: [],
      views: catalogue?.views,
    }),
  );
  const parted = pageMenu(reading.blocks).length > 0;
  return (
    <>
      <PageFrame
        ask={{ subject }}
        back={back}
        title={reading.title}
        meta={reading.line}
        label="Vägledning"
        // A read scrolls as one page under the shell's header, its title and its menu with it (D130 item 8 as amended
        // 2026-11-21): the column keeps the window's height.
        read
        surface="reading"
        below={mobile && parted ? <PageMenuButton entries={reading.blocks} /> : undefined}
        start={mobile || !parted ? undefined : <PageMenuPanel entries={reading.blocks} />}
      >
        <PageEntries
          entries={reading.blocks}
          from={address}
          ticks={{ entrance: reading.entrance.slug, page: reading.key }}
          onAction={actions.start}
          actionReading={actions.reading}
          actionRefusals={actions.refusals}
          personHref={id => personPageFrom(pathname, search, id)}
        />
        <ReaderRow href={new URL(address, window.location.origin).href} publishedAt={reading.publishedAt} />
      </PageFrame>
      {actions.dialog}
    </>
  );
}
