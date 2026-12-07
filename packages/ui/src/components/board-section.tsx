import { useId, type ReactNode } from 'react';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';

/**
 * A board of sections of cards on the ground (D165; canvas boards 10, 11 and 18, an audience entrance), with the
 * measures those boards draw, so no page sets them itself (`docs/reference/layout-measures.md`): the sections one under
 * the other 32 px apart (`BoardSections`); a section's heading at level 2 with its line 2 px under it and what it holds
 * 12 px under that (`BoardSection`), a named region; and its cards in columns of at least 340 px, 12 px apart, one
 * column where the window has less (`CardGrid`). A row of key figures in a section is `FigureRow`.
 */
export function BoardSections({ children }: { children: ReactNode }) {
  return <VStack gap={8}>{children}</VStack>;
}

export function BoardSection({
  heading,
  line,
  isBusy = false,
  children,
}: {
  heading: string;
  /** Under the heading, in the softer ink. */
  line?: string | undefined;
  /** Something in the section is still being read (its figures): said to a screen reader as the region's state. */
  isBusy?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <VStack as="section" gap={3} aria-labelledby={id} aria-busy={isBusy || undefined}>
      <VStack gap={0.5}>
        <Heading id={id} level={2}>
          {heading}
        </Heading>
        {line && (
          <Text type="supporting" color="secondary">
            {line}
          </Text>
        )}
      </VStack>
      {children}
    </VStack>
  );
}

export function CardGrid({ children }: { children: ReactNode }) {
  return (
    <Grid columns={{ minWidth: 340 }} gap={3}>
      {children}
    </Grid>
  );
}
