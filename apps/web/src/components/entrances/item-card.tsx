import type { ReactNode } from 'react';
import { stockholmClock } from '@clew/contracts';
import type { EntranceReadAssistant } from '@clew/contracts/entrances';
import {
  Badge,
  ClickableCard,
  FigureTile,
  FigureTileSkeleton,
  HStack,
  Icon,
  KeyFigure,
  Spinner,
  StarIcon,
  StarSolidIcon,
  Text,
  TONE_WORDS,
  ToggleButton,
  VStack,
  type FigureTileItem,
} from '@clew/ui';
import { DOT } from '../../dot';
import { entranceToolPath, kindLine, withFrom, type EntranceCard, type FigureState } from '../../entrance-address';

/** What a link out says after its name, as Astryx's own new-tab words say it in Swedish (D111 rule 8). */
export const NEW_TAB = '(öppnas i ny flik)';

/**
 * One item as a card (the canvas's `ItemCard`, boards 10, 12 and 18): what it leads to and where it is from in small
 * capitals, its name, and the editor's line under it; the whole card is its one target, named by the name. A view is a
 * link to its page with `from` as the way back, and so are a guidance page of the entrance ("Vägledning") and a tool of
 * a connected system (D166, its own page); a link leaves in a new tab and says so, in its name and with the mark of a link out; an action and another
 * system's assistant are buttons, which open the action dialog and a conversation with the assistant. The entrance's
 * page, Start's "Mina verktyg" and a guidance page's cards that lead somewhere draw it alike. With `star` the card
 * carries the person's star at the end of the kind's line, after a link's mark (board 10); a guidance page's cards and
 * the workspace pass none.
 */
export function ItemCard({
  item,
  from,
  site,
  onAction,
  reading,
  refusal,
  onAssistant,
  star,
  mark,
  blocked,
  onBlocked,
}: {
  item: EntranceCard;
  /** The page the card is on, with what it shows (the entrance's view): the way back from what the card opens. */
  from: string;
  /** Where the page is served and the site's name, for a link on Clew's own address (`kindLine`). */
  site?: { origin: string; site: string } | undefined;
  onAction?: ((capability: string) => void) | undefined;
  /** An action's card while the actions the reader may start are read before its dialog opens. */
  reading?: boolean | undefined;
  /** Why an action's card could not open its dialog, said in the card until it is pressed again. */
  refusal?: string | undefined;
  onAssistant?: ((assistant: EntranceReadAssistant) => void) | undefined;
  /** The person's star on the thing; none where a card carries no star. */
  star?: CardStar | undefined;
  /** What an editor is told of the thing in an entrance's preview ("Visas inte för dig"), a quiet badge under it. */
  mark?: string | null | undefined;
  /**
   * Why the card leads nowhere here: in an entrance's preview, a thing the editor may not use themselves. The card is
   * then a button named with it, which says it in the card when pressed (`onBlocked`, then `refusal`).
   */
  blocked?: string | undefined;
  onBlocked?: (() => void) | undefined;
}) {
  // Why the last press of the card or of its star was refused, each said until it is pressed again.
  const refused = [refusal, star?.refusal].filter(Boolean).join(' ') || undefined;
  const content = (
    <ItemCardWords
      item={item}
      site={site}
      reading={reading}
      refusal={refused}
      end={star ? <StarToggle name={item.name} star={star} /> : undefined}
      marks={mark ? <Badge variant="warning" label={mark} /> : undefined}
    />
  );
  // Astryx's clickable card takes no description of its target, so the reason is said with its name when it is
  // focused, and shown in the card when it is pressed.
  if (blocked !== undefined && item.kind !== 'figure')
    return (
      <ClickableCard label={`${item.name}. ${blocked}`} onClick={() => onBlocked?.()} padding={4} height="100%">
        {content}
      </ClickableCard>
    );
  switch (item.kind) {
    case 'view':
    case 'page': {
      const href = withFrom(item.path, from, item.kind === 'view' ? item.name : undefined);
      return href ? (
        <ClickableCard label={item.name} href={href} padding={4} height="100%">
          {content}
        </ClickableCard>
      ) : null;
    }
    case 'tool': {
      const href = withFrom(entranceToolPath(item), from);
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
          onClick={() => onAction?.(item.capability)}
          padding={4}
          height="100%"
          aria-busy={reading || undefined}
        >
          {content}
        </ClickableCard>
      );
    case 'assistant':
      return (
        <ClickableCard label={item.name} onClick={() => onAssistant?.(item)} padding={4} height="100%">
          {content}
        </ClickableCard>
      );
    case 'figure':
      return null;
  }
}

/**
 * What a card says, without what makes it a target: what it leads to and where it is from in small capitals, its name,
 * the editor's line under it, and an action's refusal. `ItemCard` draws it inside its target; the entrance's workspace
 * draws it inside a card that is selected rather than followed, so the card there is the reader's and never a copy.
 * `end` stands last on the kind's line, after the mark of a link out.
 */
export function ItemCardWords({
  item,
  site,
  reading,
  refusal,
  end,
  marks,
}: {
  item: EntranceCard;
  site?: { origin: string; site: string } | undefined;
  reading?: boolean | undefined;
  refusal?: string | undefined;
  end?: ReactNode;
  /** Under the words: what an editor is told of the thing in an entrance's preview. */
  marks?: ReactNode;
}) {
  const kind = <Text type="eyebrow">{kindLine(item, site)}</Text>;
  // At the end of the kind's line: the mark of a link out, or an action's busy state while its list is read.
  const mark =
    item.kind === 'link' ? (
      <Icon icon="externalLink" size="sm" color="secondary" />
    ) : reading ? (
      <Spinner size="sm" aria-label="Öppnar åtgärden" />
    ) : null;
  return (
    <VStack gap={1}>
      {mark || end ? (
        <HStack justify="between" vAlign="start" gap={2}>
          {kind}
          {mark && end ? (
            <HStack gap={1} vAlign="center">
              {mark}
              {end}
            </HStack>
          ) : (
            (mark ?? end)
          )}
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
      {marks && (
        <VStack gap={1} hAlign="start">
          {marks}
        </VStack>
      )}
      {/* An action that cannot be started now says why where its card is, as a row says a refusal (need-row.tsx). */}
      {refusal && (
        <Text as="p" role="alert" color="accent">
          {refusal}
        </Text>
      )}
    </VStack>
  );
}

/**
 * A card's star (the canvas's Favoriter, board 10): whether the person has starred the thing, what pressing it does,
 * and why the last press was refused, said in the card until it is pressed again.
 */
export interface CardStar {
  starred: boolean;
  onChange: (starred: boolean) => void;
  refusal?: string | undefined;
}

/**
 * The star at the end of a card's kind's line: Astryx's `ToggleButton`, its mark alone (the outline star, solid when
 * pressed), named for what a press does ("Lägg till … i Mina verktyg", "Ta bort … från Mina verktyg"). A button of its
 * own inside the card: the card's target comes first for the keyboard, then the star, and pressing the star never
 * follows the card (Astryx's clickable card lets a nested control act on its own).
 */
export function StarToggle({ name, star }: { name: string; star: CardStar }) {
  return (
    <ToggleButton
      size="sm"
      isIconOnly
      label={star.starred ? `Ta bort ${name} från Mina verktyg` : `Lägg till ${name} i Mina verktyg`}
      isPressed={star.starred}
      onPressedChange={next => star.onChange(next)}
      icon={<Icon icon={StarIcon} size="sm" />}
      pressedIcon={<Icon icon={StarSolidIcon} size="sm" />}
    />
  );
}

/**
 * A placed figure as a tile (D54; board 18), on its entrance and among Start's stars: a value as Hem draws it, the
 * shared key figure with its status in words and the system it is from, the whole tile the way to the view it counts
 * where the reader may open it; a figure without a value as its sentence; and a system that did not answer as the
 * warning tile, "Svarar inte". Not drawn when the system answered none, nor while its value is read unless `loading`
 * asks for the tiles' loading shape in its place; but a figure the person has starred is always drawn, so its star can
 * be taken away: with no value to show it is the warning tile. With `star`, the person's star at the end of the label's
 * line, in the arrow's place (board 10), named by what the tile is named once its value is read, and why a press was
 * refused under the tile. `qualifier` tells the figure apart from another of the same name (the entrance it is from).
 */
export function FigureCard({
  item,
  state,
  href,
  star,
  loading = false,
  qualifier,
}: {
  item: { name: string; source: string };
  state: FigureState;
  href: string | null;
  star?: CardStar | undefined;
  /** Draw the tiles' loading shape while the value is read, where nothing else holds the figure's place. */
  loading?: boolean;
  /** Said after the figure's name, in its label, its tile's name and its star's: "Sjukfrånvaro (Chef)". */
  qualifier?: string | undefined;
}) {
  const named = (words: string) => (qualifier ? `${words} (${qualifier})` : words);
  // A starred figure with nothing to show is drawn as one whose system did not answer, so its star stays in reach.
  const shown: FigureState = star?.starred && state.kind === 'gone' ? { kind: 'silent' } : state;
  const starName = named(shown.kind === 'shown' && shown.figure.value ? shown.figure.label : item.name);
  const end = star ? <StarToggle name={starName} star={star} /> : undefined;
  const tile = figureTile({ name: named(item.name), source: item.source }, shown, href, end, loading, named);
  if (!tile) return null;
  return star?.refusal ? (
    <VStack gap={2}>
      {tile}
      <Text as="p" role="alert" color="accent">
        {star.refusal}
      </Text>
    </VStack>
  ) : (
    tile
  );
}

function figureTile(
  item: { name: string; source: string },
  state: FigureState,
  href: string | null,
  end: ReactNode,
  loading: boolean,
  named: (words: string) => string,
): ReactNode {
  const mark = { title: item.name, ordinal: null, source: item.source };
  switch (state.kind) {
    case 'loading':
      return loading ? <FigureTileSkeleton /> : null;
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
      return <FigureTile tile={tile} end={end} />;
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
            end={end}
          />
        );
      const label = named(figure.label);
      return (
        <KeyFigure
          label={label}
          value={figure.value}
          tone={tone?.variant}
          line={[tone?.word, figure.comparison].filter(Boolean).join(DOT)}
          foot={href ? item.source : `${item.source}${DOT}Ingen tillgänglig detaljvy`}
          href={href}
          name={[`${label} ${figure.value}`.trim(), tone?.word, !href && 'Ingen tillgänglig detaljvy']
            .filter(Boolean)
            .join(', ')}
          end={end}
        />
      );
    }
  }
}
