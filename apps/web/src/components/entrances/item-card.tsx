import type { EntranceReadAssistant } from '@clew/contracts/entrances';
import { ClickableCard, HStack, Icon, Spinner, Text, VStack } from '@clew/ui';
import { entranceToolPath, kindLine, withFrom, type EntranceCard } from '../../entrance-address';

/** What a link out says after its name, as Astryx's own new-tab words say it in Swedish (D111 rule 8). */
export const NEW_TAB = '(öppnas i ny flik)';

/**
 * One item as a card (the canvas's `ItemCard`, boards 10, 12 and 18): what it leads to and where it is from in small
 * capitals, its name, and the editor's line under it; the whole card is its one target, named by the name. A view is a
 * link to its page with `from` as the way back, and so are a guidance page of the entrance ("Vägledning") and a tool of
 * a connected system (D166, its own page); a link leaves in a new tab and says so, in its name and with the mark of a link out; an action and another
 * system's assistant are buttons, which open the action dialog and a conversation with the assistant. The entrance's
 * page and a guidance page's cards that lead somewhere draw it alike.
 */
export function ItemCard({
  item,
  from,
  site,
  onAction,
  reading,
  refusal,
  onAssistant,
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
