import type { ComponentProps } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';

/**
 * A place or a tool as a card (D167 item 4, "Mina verktyg" on Start): the whole card one link to it, with its icon, its
 * name and one line that says what it is. A count of what waits there (Att göra's) is a badge after the name, and
 * `countLabel` says for a screen reader what the number counts; the link's name says both. Drawn until the one service
 * card of D167 item 7 takes its place.
 */
export function ToolCard({
  label,
  line,
  icon,
  href,
  count,
  countLabel,
}: {
  label: string;
  /** What the place or tool is, in one short line. */
  line?: string | undefined;
  icon: ComponentProps<typeof Icon>['icon'];
  href: string;
  /** How much waits there for the person; nought or none draws no badge. */
  count?: number | undefined;
  /** What the count counts: "att agera på". */
  countLabel?: string | undefined;
}) {
  const counted = !!count && count > 0;
  const name = counted ? [`${label},`, count, countLabel].filter(Boolean).join(' ') : label;
  return (
    <ClickableCard label={name} href={href} padding={4} height="100%">
      <HStack gap={3} vAlign="start">
        <Icon icon={icon} size="lg" color="secondary" />
        <StackItem size="fill">
          <VStack gap={1}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Text weight="bold">{label}</Text>
              {counted && (
                <HStack as="span" gap={0} vAlign="center">
                  <Badge variant="error" label={String(count)} />
                  {countLabel ? <VisuallyHidden>{` ${countLabel}`}</VisuallyHidden> : null}
                </HStack>
              )}
            </HStack>
            {line && (
              <Text type="supporting" color="secondary">
                {line}
              </Text>
            )}
          </VStack>
        </StackItem>
      </HStack>
    </ClickableCard>
  );
}
