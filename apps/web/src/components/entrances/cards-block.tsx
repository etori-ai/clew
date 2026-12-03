import { useRef } from 'react';
import type { EntranceReadPageCard } from '@clew/contracts/entrances';
import {
  Card,
  CardGrid,
  Collapsible,
  CollapsibleGroup,
  Grid,
  List,
  ListItem,
  Text,
  VStack,
  useAnimatedLayout,
} from '@clew/ui';
import type { BlockOf } from '../../entrance-page';
import { PageMarkdown } from './page-markdown';
import { ItemCard } from './item-card';

type Written = Extract<EntranceReadPageCard, { title: string }>;
type Leading = Extract<EntranceReadPageCard, { item: unknown }>;
const written = (card: EntranceReadPageCard): card is Written => 'title' in card;

/** What a card that leads somewhere needs from the page: the way back, and the press of an action's card. */
export interface CardLeads {
  /** The page the cards are on: the way back from a view or a page a card opens. */
  from: string;
  onAction?: ((capability: string) => void) | undefined;
  /** The action whose list is being read before its dialog opens, by capability. */
  actionReading?: string | null | undefined;
  /** Why an action's card could not open its dialog, by capability. */
  actionRefusals?: Readonly<Record<string, string>> | undefined;
}

/**
 * Written cards side by side in columns of at least 240 px, 12 px apart (board 12's three groups), so three stand in a
 * row of the page's column and one under the other on a phone.
 */
const WRITTEN_MIN = 240;

/**
 * A group of cards (D165 item 3; board 12): written on the page (a title, the figure drawn large where it has one, and
 * its text) or leading somewhere, drawn as the entrance's own cards are (`ItemCard`, the one service card) and resolved for the reader by the
 * server. `grid` (the default) sets them side by side; `steps` numbers them as one ordered list, a step under the one
 * before; `folds` makes each written card's title the button that opens its text (Astryx's `Collapsible`, gliding open
 * as every fold-out in the app does). Cards that lead somewhere stand in the order written: one alone has the column's
 * width (board 12's "Informationsutskick"), several the entrance's grid.
 */
export function CardsBlock({ block, leads, level }: { block: BlockOf<'cards'>; leads: CardLeads; level: 2 | 3 }) {
  const layout = block.layout ?? 'grid';
  if (layout === 'steps')
    return (
      <List listStyle="decimal" density="spacious" hasDividers>
        {block.cards.map(card => (
          <ListItem
            key={card.id}
            label={written(card) ? <WrittenTitle card={card} /> : <Lead card={card} leads={leads} level={level} />}
            {...(written(card) && card.text
              ? { description: <PageMarkdown level={level}>{card.text}</PageMarkdown> }
              : {})}
          />
        ))}
      </List>
    );
  return (
    <VStack gap={3}>
      {runs(block.cards).map(run =>
        run.written ? (
          layout === 'folds' ? (
            <Folds key={run.cards[0]!.id} cards={run.cards} level={level} />
          ) : (
            <Grid key={run.cards[0]!.id} columns={{ minWidth: WRITTEN_MIN }} gap={3}>
              {run.cards.map(card => (
                <WrittenCard key={card.id} card={card} level={level} />
              ))}
            </Grid>
          )
        ) : run.cards.length === 1 ? (
          <Lead key={run.cards[0]!.id} card={run.cards[0]!} leads={leads} level={level} />
        ) : (
          <CardGrid key={run.cards[0]!.id}>
            {run.cards.map(card => (
              <Lead key={card.id} card={card} leads={leads} level={level} />
            ))}
          </CardGrid>
        ),
      )}
    </VStack>
  );
}

/** The cards in runs, in their order: written cards that stand together, and cards that lead somewhere. */
function runs(cards: readonly EntranceReadPageCard[]) {
  const out: Array<{ written: true; cards: Written[] } | { written: false; cards: Leading[] }> = [];
  for (const card of cards) {
    const last = out.at(-1);
    if (written(card)) {
      if (last?.written) last.cards.push(card);
      else out.push({ written: true, cards: [card] });
    } else if (last && !last.written) last.cards.push(card);
    else out.push({ written: false, cards: [card] });
  }
  return out;
}

/** A card's title, with its figure drawn large over it where it has one ("70 %"), the title being its sentence. */
function WrittenTitle({ card }: { card: Written }) {
  return (
    <VStack gap={0.5}>
      {card.figure && (
        <Text type="display-3" weight="bold">
          {card.figure}
        </Text>
      )}
      <Text weight="bold">{card.title}</Text>
    </VStack>
  );
}

/** A written card (board 12's "Besökarna"): its title, its figure where it has one, and its text. */
function WrittenCard({ card, level }: { card: Written; level: 2 | 3 }) {
  return (
    <Card padding={4} height="100%">
      <VStack gap={2}>
        <WrittenTitle card={card} />
        {card.text && <PageMarkdown level={level}>{card.text}</PageMarkdown>}
      </VStack>
    </Card>
  );
}

/**
 * Written cards as fold-outs: the title is the button that opens the text, closed at first, with Astryx's flat list of
 * fold-outs (its dividers) and the glide every fold-out in the app has. A card without text has nothing to open and
 * stands as its title.
 */
function Folds({ cards, level }: { cards: Written[]; level: 2 | 3 }) {
  const area = useRef<HTMLDivElement>(null);
  const animatedLayout = useAnimatedLayout({ containerRef: area });
  return (
    <VStack ref={area}>
      <CollapsibleGroup type="multiple" hasDividers>
        {cards.map(card =>
          card.text ? (
            <Collapsible
              key={card.id}
              value={card.id}
              animatedLayout={animatedLayout}
              trigger={<WrittenTitle card={card} />}
            >
              <VStack paddingBlockEnd={3}>
                <PageMarkdown level={level}>{card.text}</PageMarkdown>
              </VStack>
            </Collapsible>
          ) : (
            <VStack key={card.id} paddingBlock={3}>
              <WrittenTitle card={card} />
            </VStack>
          ),
        )}
      </CollapsibleGroup>
    </VStack>
  );
}

/**
 * A card that leads somewhere, as the entrance draws it (the one service card, D167 item 7). Its name is a heading at
 * the level the block's own headings start at, so it stands under the part it is in.
 */
function Lead({ card, leads, level }: { card: Leading; leads: CardLeads; level: 2 | 3 }) {
  const { item } = card;
  return (
    <ItemCard
      item={item}
      from={leads.from}
      headingLevel={level}
      onAction={leads.onAction}
      reading={item.kind === 'action' && leads.actionReading === item.capability}
      refusal={item.kind === 'action' ? leads.actionRefusals?.[item.capability] : undefined}
    />
  );
}
