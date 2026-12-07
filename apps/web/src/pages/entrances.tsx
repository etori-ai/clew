import { useQuery } from '@tanstack/react-query';
import type { SessionUser } from '@clew/contracts';
import type { EntranceOverviewRow } from '@clew/contracts/entrances';
import {
  Button,
  Card,
  CardGrid,
  ClickableCard,
  HStack,
  Icon,
  Link,
  PlusIcon,
  Text,
  VStack,
  useMediaQuery,
} from '@clew/ui';
import { areasQuery, entrancesOverviewQuery } from '../queries';
import { errorMessage } from '../query-policy';
import { usePageTitle } from '../page-title';
import { useKeepsEntrance } from '../capabilities';
import { entranceHref, overviewOrder } from '../entrance-address';
import { NEW_ENTRANCE_PATH } from './admin/entrance-making';
import { ENTRANCES_PATH } from './admin/entrance-address';
import { Shell, shortQuery } from '../components/shell/shell';
import { useNav } from '../components/shell/nav';
import { PageFrame } from '../components/shell/page-frame';
import { AsyncContent, ContentSkeleton } from '../components/shell/loading';
import { pageSubject } from '../components/conversation/page-conversation';

/** Said in a card the person may not open: why, in the card itself, and in the card's name. */
export const NO_ACCESS = 'Du har inte tillgång till den här ingången.';
/** Said in a card of an entrance the person keeps but does not read: why it is theirs to open. */
export const KEPT = 'Du håller den här ingången.';
/** "1 ingång", "3 ingångar". */
const counted = (n: number) => (n === 1 ? '1 ingång' : `${n} ingångar`);

/**
 * One entrance as a card of the overview: its name and its line. One the person reads or keeps is a link to its page,
 * the whole card; one they keep without reading it says so, quietly. One they may not open is drawn all the same (the
 * product owner, 2026-12-05: "jag tror att man ska se alla"), as a quiet card that is no target, named as a group, with
 * the reason in it in words. Not Astryx's clickable card disabled: it is drawn at half opacity, which leaves the reason
 * unreadable to someone who sees poorly.
 */
function EntranceCard({ row }: { row: EntranceOverviewRow }) {
  const open = row.access !== 'none' && !!row.slug;
  const content = (
    <VStack gap={1}>
      <Text weight="bold">{row.name}</Text>
      {row.line && (
        <Text type="supporting" color="secondary">
          {row.line}
        </Text>
      )}
      {row.access === 'keeps' && (
        <Text type="supporting" color="secondary">
          {KEPT}
        </Text>
      )}
      {!open && <Text type="supporting">{NO_ACCESS}</Text>}
    </VStack>
  );
  return open ? (
    <ClickableCard label={row.name} href={entranceHref(row.slug!)} padding={4} height="100%">
      {content}
    </ClickableCard>
  ) : (
    // Not a target: a card named as a group, as a key figure that leads nowhere is, in full contrast so its reason can be
    // read (a disabled clickable card is drawn at half opacity).
    <Card variant="muted" padding={4} height="100%">
      <VStack role="group" aria-label={row.name}>
        {content}
      </VStack>
    </Card>
  );
}

/**
 * Ingångar (the product owner, 2026-12-05: "Bygg det direkt"), at `/entrances`: every published entrance, for everyone
 * signed in, as a register of cards as Alla verktyg is. The title, how many there are, and one card per entrance with its
 * name and its line: those the person may open first, each leading to its page, then those they may not, named with
 * why. For whoever may make an entrance, "Ny ingång" on the title's line; for whoever keeps one, "Hantera ingångar",
 * Administration › Ingångar. With nothing published, one line, and for whoever makes, the way to make one. Reached from
 * "Alla ingångar" under Verktyg, from an entrance's trail and from Start's empty "Mina verktyg". "Fråga AI" asks about
 * the page as on every page.
 */
export function EntrancesPage({ user, admin = false }: { user: SessionUser; admin?: boolean }) {
  const short = useMediaQuery(shortQuery);
  const nav = useNav({ current: { surface: 'entrances' }, admin, manager: user.role === 'manager' });
  usePageTitle('Ingångar');
  const read = useQuery(entrancesOverviewQuery);
  const views = useQuery(areasQuery).data?.views;
  const keeps = useKeepsEntrance();
  const rows = read.data ? overviewOrder(read.data.entrances) : null;
  const makes = !!read.data?.makes;
  const failed = read.isError && !read.data;
  const subject = pageSubject({ key: 'entrances', title: 'Ingångar', reads: [], views });
  const actions =
    makes || keeps ? (
      <HStack gap={2} wrap="wrap">
        {keeps && <Button variant="secondary" label="Hantera ingångar" href={ENTRANCES_PATH} />}
        {makes && (
          <Button
            variant="primary"
            label="Ny ingång"
            icon={<Icon icon={PlusIcon} color="inherit" />}
            href={NEW_ENTRANCE_PATH}
          />
        )}
      </HStack>
    ) : undefined;
  const body = failed ? (
    <VStack gap={2}>
      <Text as="p" role="alert">
        {errorMessage(read.error, 'Ingångarna kunde inte hämtas just nu.')}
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
  ) : rows && rows.length === 0 ? (
    <Text as="p" color="secondary">
      Ingen ingång är publicerad ännu.
      {makes && (
        <>
          {' '}
          <Link href={NEW_ENTRANCE_PATH}>Skapa en ingång</Link>.
        </>
      )}
    </Text>
  ) : (
    <CardGrid>
      {(rows ?? []).map((row, i) => (
        <EntranceCard key={row.slug ?? `none-${i}`} row={row} />
      ))}
    </CardGrid>
  );
  return (
    <Shell user={user} nav={nav} height={short ? 'auto' : 'fill'}>
      <PageFrame
        ask={{ subject }}
        cards
        title="Ingångar"
        meta={rows && rows.length > 0 ? counted(rows.length) : undefined}
        actions={actions}
        label="Ingångar"
      >
        <AsyncContent
          pending={read.isPending}
          fallback={<ContentSkeleton label="Hämtar ingångarna …" rows={3} heading={false} />}
        >
          {body}
        </AsyncContent>
      </PageFrame>
    </Shell>
  );
}
