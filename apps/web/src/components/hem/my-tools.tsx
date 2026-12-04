import { Fragment, useContext, useEffect, useRef } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import type { EntranceReadAssistant, FavouriteCard } from '@clew/contracts/entrances';
import {
  Button,
  CardGrid,
  SectionGrid,
  FigureTileSkeleton,
  Heading,
  HStack,
  Link,
  Text,
  VisuallyHidden,
  VStack,
  useAnnounce,
} from '@clew/ui';
import { ApiError } from '../../api';
import {
  areasQuery,
  entranceFigureQuery,
  favouriteSourcesQuery,
  favouritesQuery,
  standaloneActionsQuery,
} from '../../queries';
import { figureOpensHref, figureState, holdsFigures, type FigureState } from '../../entrance-address';
import { ASSISTANT_PARAM } from '../../conversation-about';
import { useStandaloneAction } from '../../standalone-actions';
import { UNSTARRED, startEntries, starKey, useStars } from '../../favourites';
import { SiteName } from '../shell/shell';
import { TOOLS_HREF } from '../shell/nav';
import { FigureCard, ItemCard, type CardStar } from '../entrances/item-card';
import { useAskAbout } from '../conversation/thing-panel';

/** Start's address, the way back from whatever a card here opens (D116). */
const HEM = '/';
/** The heading's id: where the focus goes when the last card leaves with its star. */
const HEADING_ID = 'my-tools';
/** How many cards' shape the section keeps while the stars are read. */
const SHAPES = 4;
/** What the section says with nothing starred (board 12): where a star is set, and that the thing then stands here. */
export const NOTHING_STARRED = 'Stjärnmärk ett verktyg i en ingång, så står det här.';
const NOT_READ = 'Mina verktyg kunde inte läsas. Försök igen.';
/** Said once for the section while the starred assistants and tools are asked of their sources. */
export const READING_TOOLS = 'Hämtar dina verktyg från deras system …';
/** Said once when they could not be: the cards drawn stay. */
export const SOURCES_NOT_READ = 'Några av dina verktyg kunde inte läsas. Försök igen.';

const keyOf = (card: Pick<FavouriteCard, 'entrance' | 'ref'>) => `${card.entrance}:${card.ref}`;
/**
 * The cards' names, each told apart from another of the same name by the entrance it is from (the review of
 * 2026-12-04: one thing starred in two entrances stands twice): "Telefonbok (Chef)". Null for a name that is alone.
 */
export function qualifiers(cards: readonly Pick<FavouriteCard, 'name' | 'entranceName'>[]): (string | null)[] {
  const count = new Map<string, number>();
  for (const card of cards) count.set(card.name, (count.get(card.name) ?? 0) + 1);
  return cards.map(card => ((count.get(card.name) ?? 0) > 1 ? card.entranceName : null));
}
/** Whether a figure's read failed: no longer on the entrance (404), or anything else, which its tile says. */
const failureOf = (q: { isError: boolean; error: unknown }): 'missing' | 'failed' | null =>
  !q.isError ? null : q.error instanceof ApiError && q.error.status === 404 ? 'missing' : 'failed';

/**
 * Where the focus goes once a card has left with its star (the review of 2026-12-04): the star of the card that took its
 * place, else of the card before it, and the heading, as a part of the page takes it (`go-to-part.ts`), when none is
 * left.
 */
function focusAfterRemoval(at: number) {
  const heading = document.getElementById(HEADING_ID);
  const stars = [...(heading?.closest('section')?.querySelectorAll<HTMLElement>('button[aria-pressed]') ?? [])];
  const next = stars[at] ?? stars[at - 1];
  if (next) return next.focus();
  if (!heading) return;
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
  heading.focus();
}

/**
 * "Mina verktyg" on Start (the canvas's Favoriter, boards 11 and 12): first in Start's column, the things the person has
 * starred in the entrances, in the order starred, each drawn with the card its entrance draws it with and its star
 * pressed; a figure reads its value through its entrance as the entrance's page does, one request each. Every card leads
 * where it leads on the entrance, with Start as the way back. "Alla verktyg" at the end of the heading's line leads where
 * the menu's does. Nothing starred is the one line of board 12.
 *
 * Drawn once, and it does not move (the server's split of 2026-12-04, so Start never waits on a slow source): the first
 * answer (`GET /api/favourites`) draws every card, and a starred assistant or tool its server keeps no answer for as the
 * tiles' loading shape in its place, the section said once to be reading tools. Only then are the sources asked
 * (`GET /api/favourites/sources`); each loading tile becomes its card, and one that did not come back leaves its place,
 * the one move there is. If that read fails, the loading tiles go and the section says once that some tools could not
 * be read, with "Försök igen"; the cards drawn stay. While the first answer is read the section keeps the tiles' loading
 * shape; a first read that fails says so here, with "Försök igen", and nothing else on Start is touched.
 *
 * A star pressed here takes the card away at once; the focus goes to the next card's star (the one before when it was
 * the last, the heading when none is left) and then it is said, so the words are not cut off by the move; a refusal puts
 * the card back where it stood and says why in it. One thing starred in two entrances stands twice, each named with the
 * entrance it is from ("Telefonbok (Chef)"), its star too. A starred figure with nothing to show is drawn with its star.
 */
export function MyTools() {
  const favourites = useQuery(favouritesQuery);
  const items = favourites.data?.items ?? null;
  const waits = !!items?.some(item => 'pending' in item);
  const sources = useQuery({ ...favouriteSourcesQuery, enabled: waits });
  const sourcesState = !waits
    ? null
    : sources.data
      ? { cards: sources.data.items }
      : sources.isError
        ? ('failed' as const)
        : ('reading' as const);
  const entries = items ? startEntries(items, sourcesState) : null;
  const cards = (entries ?? []).flatMap(entry => ('card' in entry ? [entry.card] : []));
  const stars = useStars();
  const announce = useAnnounce();
  // A card that left with its star: where it stood among the cards, until the list without it is drawn.
  const leaving = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => {
    const left = leaving.current;
    if (!left || items?.some(item => keyOf(item) === left.key)) return;
    leaving.current = null;
    focusAfterRemoval(left.at);
    announce(UNSTARRED);
  }, [items]);
  const actions = useStandaloneAction();
  const askAbout = useAskAbout();
  const catalogue = useQuery(areasQuery).data;
  // A starred action opens its dialog at once: the actions the reader may start are read where one is starred.
  useQuery({ ...standaloneActionsQuery, enabled: cards.some(i => i.kind === 'action') });
  const figures = cards.filter(i => i.kind === 'figure');
  const figureReads = useQueries({ queries: figures.map(f => entranceFigureQuery(f.entrance, f.key)) });
  const states = new Map<string, FigureState>(
    figures.map((f, i) => {
      const q = figureReads[i]!;
      return [keyOf(f), figureState(q.data, failureOf(q))];
    }),
  );
  const site = { origin: window.location.origin, site: useContext(SiteName) };
  const starOf = (card: FavouriteCard): CardStar => ({
    starred: true,
    onChange: on => {
      if (on) return;
      // The card goes with its star; once the list without it is drawn the focus moves and the change is said.
      leaving.current = {
        key: keyOf(card),
        at: Math.max(
          0,
          cards.findIndex(c => keyOf(c) === keyOf(card)),
        ),
      };
      void stars.set({ entrance: card.entrance, ref: card.ref }, false, { quiet: true });
    },
    refusal: stars.refusals[starKey(card.entrance, card.ref)],
  });
  // Another system's assistant (D128): a new conversation with it beside the transcript, closing back to Start.
  const ask = (assistant: EntranceReadAssistant) =>
    askAbout({
      key: `assistant:${assistant.id}`,
      label: assistant.name,
      chips: [],
      search: `?${ASSISTANT_PARAM}=${encodeURIComponent(assistant.id)}`,
    });
  const failed = favourites.isError && !favourites.data;
  const pending = !items && !failed;
  const reading = sourcesState === 'reading';
  const named = new Map(qualifiers(cards).map((qualifier, i) => [keyOf(cards[i]!), qualifier]));
  const card = (item: FavouriteCard) => {
    const qualifier = named.get(keyOf(item)) ?? null;
    return item.kind === 'figure' ? (
      <FigureCard
        item={item}
        qualifier={qualifier ?? undefined}
        state={states.get(keyOf(item)) ?? { kind: 'loading' }}
        href={(() => {
          const state = states.get(keyOf(item));
          return state?.kind === 'shown' ? figureOpensHref(state.figure, catalogue, HEM) : null;
        })()}
        star={starOf(item)}
        loading
      />
    ) : (
      <ItemCard
        item={qualifier ? { ...item, name: `${item.name} (${qualifier})` } : item}
        from={HEM}
        site={site}
        onAction={actions.start}
        reading={item.kind === 'action' && actions.reading === item.capability}
        refusal={item.kind === 'action' ? actions.refusals[item.capability] : undefined}
        onAssistant={ask}
        star={starOf(item)}
      />
    );
  };
  return (
    <VStack gap={3} as="section" aria-labelledby={HEADING_ID} aria-busy={pending || reading || undefined}>
      <HStack justify="between" vAlign="center" gap={2} wrap="wrap">
        <Heading id={HEADING_ID} level={2}>
          Mina verktyg
        </Heading>
        <Link href={TOOLS_HREF}>Alla verktyg</Link>
      </HStack>
      {/* Said once for the section while the sources are asked; the tiles themselves say nothing. */}
      <VisuallyHidden role="status">{reading ? READING_TOOLS : ''}</VisuallyHidden>
      {failed ? (
        <VStack gap={2}>
          {/* The section says what happened and what to do, and the button does it; the rest of Start is untouched. */}
          <Text as="p" role="alert" color="accent">
            {NOT_READ}
          </Text>
          <HStack>
            <Button
              size="sm"
              variant="secondary"
              label="Försök igen"
              isLoading={favourites.isFetching}
              onClick={() => void favourites.refetch()}
            />
          </HStack>
        </VStack>
      ) : pending ? (
        <CardGrid>
          {Array.from({ length: SHAPES }, (_, i) => (
            <FigureTileSkeleton key={i} index={i} />
          ))}
        </CardGrid>
      ) : entries!.length === 0 ? (
        sourcesState === 'failed' ? null : (
          <Text as="p" color="secondary">
            {NOTHING_STARRED}
          </Text>
        )
      ) : (
        // A starred figure and a starred tool stand in one grid, as an entrance's section draws them.
        <SectionGrid hasFigures={holdsFigures(cards)}>
          {entries!.map((entry, i) =>
            'card' in entry ? (
              <Fragment key={keyOf(entry.card)}>{card(entry.card)}</Fragment>
            ) : (
              <FigureTileSkeleton key={keyOf(entry.loading)} index={i} />
            ),
          )}
        </SectionGrid>
      )}
      {sourcesState === 'failed' && (
        <VStack gap={2}>
          <Text as="p" role="alert" color="accent">
            {SOURCES_NOT_READ}
          </Text>
          <HStack>
            <Button
              size="sm"
              variant="secondary"
              label="Försök igen"
              isLoading={sources.isFetching}
              onClick={() => void sources.refetch()}
            />
          </HStack>
        </VStack>
      )}
      {actions.dialog}
    </VStack>
  );
}
