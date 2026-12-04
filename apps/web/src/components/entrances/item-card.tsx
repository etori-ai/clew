import type { EntranceReadAssistant } from '@clew/contracts/entrances';
import { ServiceCard } from '@clew/ui';
import { entranceToolPath, withFrom, type EntranceCard } from '../../entrance-address';

/**
 * One item of an entrance as the one service card (D167 item 7, `ServiceCard`), which draws it: its name, the editor's
 * line, and under the card's rule who owns the service and whether it is new or coming, as the editor set them. This
 * file only says where the card leads. A view is a link to its page with `from` as the way back, and so are a guidance
 * page of the entrance and a tool of a connected system (D166, its own page); a link leaves in a new tab and says so; an
 * action and another system's assistant are presses, which open the action dialog and a conversation with the
 * assistant. A card that is coming leads nowhere: the server still resolves it for the reader by the same audience rule,
 * and the card draws no target. The entrance's page and a guidance page's cards that lead somewhere draw it alike.
 */
export function ItemCard({
  item,
  from,
  headingLevel = 3,
  onAction,
  reading,
  refusal,
  onAssistant,
}: {
  item: EntranceCard;
  /** The page the card is on, with what it shows (the entrance's view): the way back from what the card opens. */
  from: string;
  /** The card's name's level: one under the heading of the section or the block it stands in. */
  headingLevel?: 2 | 3 | 4;
  onAction?: ((capability: string) => void) | undefined;
  /** An action's card while the actions the reader may start are read before its dialog opens. */
  reading?: boolean | undefined;
  /** Why an action's card could not open its dialog, said in the card until it is pressed again. */
  refusal?: string | undefined;
  onAssistant?: ((assistant: EntranceReadAssistant) => void) | undefined;
}) {
  if (item.kind === 'figure') return null;
  const card = {
    name: item.name,
    line: item.line,
    owner: item.owner,
    state: item.state,
    headingLevel,
  };
  // Coming: drawn with its name, its line and its owner, and no way to what it will lead to.
  if (item.state === 'coming') return <ServiceCard {...card} />;
  switch (item.kind) {
    case 'view':
    case 'page': {
      const href = withFrom(item.path, from, item.kind === 'view' ? item.name : undefined);
      return href ? <ServiceCard {...card} href={href} /> : null;
    }
    case 'tool': {
      const href = withFrom(entranceToolPath(item), from);
      return href ? <ServiceCard {...card} href={href} /> : null;
    }
    case 'link':
      return <ServiceCard {...card} href={item.address} isExternalLink />;
    case 'action':
      return (
        <ServiceCard
          {...card}
          onClick={() => onAction?.(item.capability)}
          isBusy={!!reading}
          busyLabel="Öppnar åtgärden"
          refusal={refusal}
        />
      );
    case 'assistant':
      return <ServiceCard {...card} onClick={() => onAssistant?.(item)} />;
  }
}
