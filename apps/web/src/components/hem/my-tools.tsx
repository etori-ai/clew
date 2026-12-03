import { CARD_GAP, Grid, Heading, HStack, Link, ServiceCard, VStack } from '@clew/ui';
import { viewPageHref } from '../../view-address';
import { PLACE_ICONS, usePlaces, type Place } from '../shell/places';

/** Start's address: the way back from a tool opened here (D116). */
const START = '/';
/** Alla verktyg (D126 rule 7): every tool the person may open, with its search. */
const ALL_TOOLS = '/tools';
/** A card's narrowest: two side by side need 500 px, so a phone and 400 % zoom have one column (1.4.10). */
const CARD_MIN = 240;
const CARDS_IN_A_ROW = 4;

/**
 * "Mina verktyg" on Start (D167 item 4, amending rule 8 of D126): Clew's places the person has, then their tools (the
 * views an administrator placed in the menu, D40, those moved to the row first, D152), then the audience entrances they
 * may read (D165 item 8, which the row's "Verktyg" listed until D167 item 3 took it away), each the one service card
 * (D167 item 7, `ServiceCard`), one link with its name as a heading under "Mina verktyg"; an entrance's card has its own
 * line. A list of links named by the heading for a screen reader; the cards reflow to one column on a phone. A
 * tool opens on its own page with Start as the way back; "Alla verktyg" leads to every tool and its search.
 */
export function MyTools({ manager }: { manager: boolean }) {
  const { places, views, entrances } = usePlaces({ manager });
  const href = (p: Place) => (p.capability ? viewPageHref({ capability: p.capability }, START) : p.href);
  return (
    <VStack gap={3} as="section" aria-labelledby="mina-verktyg">
      <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
        <Heading id="mina-verktyg" level={2}>
          Mina verktyg
        </Heading>
        {views.length > 0 && <Link href={ALL_TOOLS}>Alla verktyg</Link>}
      </HStack>
      <Grid
        role="list"
        aria-labelledby="mina-verktyg"
        columns={{ minWidth: CARD_MIN, max: CARDS_IN_A_ROW }}
        gap={CARD_GAP}
      >
        {[...places, ...views, ...entrances].map(p => (
          <VStack key={p.id} role="listitem">
            <ServiceCard
              name={p.label}
              line={p.line}
              icon={PLACE_ICONS[p.icon]}
              href={href(p)}
              count={p.count}
              countLabel={p.countLabel}
            />
          </VStack>
        ))}
      </Grid>
    </VStack>
  );
}
