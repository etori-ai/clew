import type { ComponentProps } from 'react';
import { ArrowRightIcon } from '@heroicons/react/24/outline';
import { Badge } from '@astryxdesign/core/Badge';
import { Card } from '@astryxdesign/core/Card';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';

/** Whether a service is new or coming (D167 item 7), as an entrance's editor sets it. */
export type ServiceState = 'new' | 'coming';
/** The word a state is said with, on its badge and in the card's name. */
export const SERVICE_STATE_WORDS: Readonly<Record<ServiceState, string>> = { new: 'Ny', coming: 'Kommer snart' };
/** What a link out says after its name, as Astryx's own new-tab words say it in Swedish (D111 rule 8). */
export const NEW_TAB = '(öppnas i ny flik)';

/**
 * The one service card (D167 item 7): what "Mina verktyg" on Start, Alla verktyg and an entrance's sections draw for a
 * place, a tool or an item. The whole card is one target, Astryx's `ClickableCard`: a link (`href`, or a link out with
 * `isExternalLink`, which opens in a new tab and says so) or a press (`onClick`, an action's dialog or another system's
 * assistant). It draws its icon where it has one, its name as the card's heading, one line that says what it is (at most three rows), and at
 * the end Astryx's arrow in a round quiet surface (the theme's `service-arrow`): a mark, not a button of its own. A count
 * of what waits there is a badge after the name, which `countLabel` says for a screen reader. Under a rule, when either
 * is set, who owns the service ("Ägs av …") and whether it is new or coming, a grey badge with its word: a state is
 * neither the assistant nor a status of work, so it has no colour (D167 item 2). The card's name for a screen reader is
 * its name, the count, the state and the owner, so a tab stop says all of them.
 *
 * A card whose state is `coming` leads nowhere yet: it is a plain `Card` with a dashed edge (the theme's `coming`), no
 * tab stop and no arrow, its name still a heading and "Kommer snart" its badge. So is a card given no target.
 *
 * `isBusy` stands a spinner named `busyLabel` where the arrow is while what the press opens is read; `refusal` says in
 * the card why the press could not open it, until it is pressed again.
 */
export function ServiceCard({
  name,
  line,
  icon,
  headingLevel = 3,
  href,
  isExternalLink = false,
  onClick,
  count,
  countLabel,
  owner,
  state,
  isBusy = false,
  busyLabel,
  refusal,
}: {
  name: string;
  /** What the service is, in one short line. */
  line?: string | undefined;
  icon?: ComponentProps<typeof Icon>['icon'] | undefined;
  /** The level of the card's name in the page's outline: one under the heading the cards stand under. */
  headingLevel?: 2 | 3 | 4 | 5 | 6;
  href?: string | undefined;
  /** `href` leaves Clew: it opens in a new tab, which the card's name says and the mark at its end shows. */
  isExternalLink?: boolean;
  onClick?: (() => void) | undefined;
  /** How much waits there for the person; nought or none draws no badge. */
  count?: number | undefined;
  /** What the count counts: "att agera på". */
  countLabel?: string | undefined;
  /** Who answers for the service: "HR-avdelningen". */
  owner?: string | undefined;
  state?: ServiceState | undefined;
  isBusy?: boolean;
  /** What the spinner of a busy card is called: "Öppnar åtgärden". */
  busyLabel?: string | undefined;
  /** Why the card's press could not open what it leads to, said in the card. */
  refusal?: string | undefined;
}) {
  const counted = !!count && count > 0;
  const coming = state === 'coming';
  const target = !coming && (!!href || !!onClick);
  const said = [
    name,
    counted ? [count, countLabel].filter(Boolean).join(' ') : null,
    state ? SERVICE_STATE_WORDS[state] : null,
    owner ? `Ägs av ${owner}` : null,
  ]
    .filter(Boolean)
    .join(', ');
  const outward = !!href && isExternalLink;
  const label = outward ? `${said} ${NEW_TAB}` : said;
  // At the end of the name's line: the arrow, the mark of a link out, or a spinner while the press is read. None on a
  // card that leads nowhere. A static stack item neither grows nor shrinks, so the round surface keeps its size however
  // many rows the name and the line take beside it.
  const end = !target ? null : (
    <StackItem size="static">
      {isBusy ? (
        <Spinner size="sm" aria-label={busyLabel} />
      ) : (
        <Card variant="service-arrow" padding={2}>
          <Icon icon={outward ? 'externalLink' : ArrowRightIcon} size="sm" color="accent" />
        </Card>
      )}
    </StackItem>
  );
  const content = (
    <VStack gap={3} height="100%">
      <StackItem size="fill">
        <HStack gap={3} vAlign="start">
          {icon && <Icon icon={icon} size="lg" color="secondary" />}
          <StackItem size="fill">
            <VStack gap={1}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Heading level={headingLevel}>{name}</Heading>
                {counted && (
                  <HStack as="span" gap={0} vAlign="center">
                    <Badge variant="error" label={String(count)} />
                    {countLabel ? <VisuallyHidden>{` ${countLabel}`}</VisuallyHidden> : null}
                  </HStack>
                )}
              </HStack>
              {/* At most three rows, so cards in a row stand close in height; the whole line stays in the page, read by a
                  screen reader and shown on hover where it is cut. */}
              {line && (
                <Text type="supporting" color="secondary" maxLines={3}>
                  {line}
                </Text>
              )}
              {refusal && (
                <Text as="p" role="alert" color="accent">
                  {refusal}
                </Text>
              )}
            </VStack>
          </StackItem>
          {end}
        </HStack>
      </StackItem>
      {(owner || state) && (
        <VStack gap={3}>
          <Divider />
          <HStack gap={2} vAlign="center" wrap="wrap">
            {state && <Badge variant="neutral" label={SERVICE_STATE_WORDS[state]} />}
            {owner && (
              <Text type="supporting" color="secondary">
                Ägs av {owner}
              </Text>
            )}
          </HStack>
        </VStack>
      )}
    </VStack>
  );
  if (!target)
    return (
      <Card variant={coming ? 'coming' : 'default'} padding={4} height="100%">
        {content}
      </Card>
    );
  return href ? (
    <ClickableCard
      label={label}
      href={href}
      {...(outward ? { target: '_blank' } : {})}
      padding={4}
      height="100%"
      aria-busy={isBusy || undefined}
    >
      {content}
    </ClickableCard>
  ) : (
    <ClickableCard label={label} onClick={() => onClick?.()} padding={4} height="100%" aria-busy={isBusy || undefined}>
      {content}
    </ClickableCard>
  );
}
