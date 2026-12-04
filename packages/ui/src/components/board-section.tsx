import { useId, type ReactNode } from 'react';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { FIGURES_STACK_QUERY, sectionMeasure } from './measures';

/**
 * A board of sections of cards on the ground (D165; canvas boards 10, 11 and 18, an audience entrance), with the
 * measures those boards draw, so no page sets them itself (`docs/reference/layout-measures.md`): the sections one under
 * the other 32 px apart (`BoardSections`); a section's heading at level 2 with its line 2 px under it and what it holds
 * 12 px under that (`BoardSection`), a named region, with what is done to the section at the end of the heading's line
 * where there is something (`end`: an entrance's workspace's tools for a section, D169); and its cards in columns of
 * at least 340 px, 12 px apart, one column where the window has less (`CardGrid`). What a section holds stands in one
 * grid in its order (`SectionGrid`), figures and cards alike, each in one cell of its column's width and the cells of a
 * row one height (a card fills its cell): the figures' columns where the section holds a figure, else the card grid's
 * (`sectionMeasure`). The reader's page, the entrance's workspace and Start's "Mina verktyg" draw a section's things
 * with it, so the workspace's canvas is the reader's page.
 */
export function BoardSections({ children }: { children: ReactNode }) {
  return <VStack gap={8}>{children}</VStack>;
}

export function BoardSection({
  heading,
  headingId,
  line,
  end,
  head: written,
  isBusy = false,
  children,
}: {
  heading: string;
  /** The heading's id, where a page sends the focus to the section (a removal next to it); the heading then takes it. */
  headingId?: string | undefined;
  /** Under the heading, in the softer ink. */
  line?: string | undefined;
  /** At the end of the heading's line, level with its foot, and under it where the line has no room. */
  end?: ReactNode;
  /**
   * What is drawn in place of the heading and its line: the fields an editor writes them in (`InlineText`, an entrance's
   * workspace). The heading stays in the page's outline, and names the region, visually hidden.
   */
  head?: ReactNode;
  /** Something in the section is still being read (its figures): said to a screen reader as the region's state. */
  isBusy?: boolean;
  children?: ReactNode;
}) {
  const own = useId();
  const id = headingId ?? own;
  const head = written ? (
    <VStack gap={0.5}>
      <VisuallyHidden>
        <Heading id={id} level={2}>
          {heading}
        </Heading>
      </VisuallyHidden>
      {written}
    </VStack>
  ) : (
    <VStack gap={0.5}>
      <Heading id={id} level={2} {...(headingId ? { tabIndex: -1 } : {})}>
        {heading}
      </Heading>
      {line && (
        <Text type="supporting" color="secondary">
          {line}
        </Text>
      )}
    </VStack>
  );
  return (
    <VStack as="section" gap={3} aria-labelledby={id} aria-busy={isBusy || undefined}>
      {end ? (
        <HStack gap={3} vAlign="end" justify="between" wrap="wrap">
          {/* Fields written in take the line's width up to what stands at its end, so a long heading is never cut. */}
          {written ? <StackItem size="fill">{head}</StackItem> : head}
          {end}
        </HStack>
      ) : (
        head
      )}
      {children}
    </VStack>
  );
}

export function CardGrid({ children }: { children: ReactNode }) {
  return <SectionGrid hasFigures={false}>{children}</SectionGrid>;
}

/** A section's things in one grid: see `BoardSections`. */
export function SectionGrid({ hasFigures, children }: { hasFigures: boolean; children: ReactNode }) {
  const { columns, gap } = sectionMeasure(hasFigures, useMediaQuery(FIGURES_STACK_QUERY));
  return (
    <Grid columns={columns} gap={gap}>
      {children}
    </Grid>
  );
}
