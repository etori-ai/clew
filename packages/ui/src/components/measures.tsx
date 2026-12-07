import type { ReactNode } from 'react';
import { Grid, type GridColumns } from '@astryxdesign/core/Grid';
import { useMediaQuery } from '@astryxdesign/core/hooks';

/**
 * The measures pages share (D130, `docs/reference/layout-measures.md`), read in the running startsidan prototype. A
 * page takes them from here and from the layout components (`PageFrame`, `BoardCard`, `KeyFigure`, `StatusRow`) and sets
 * no gap, inset or size of its own, so the next page gets the same rhythm without being told.
 */

/** Between a page's sections: a register's key figures and its card. An Astryx spacing step, 24 px. */
export const SECTION_GAP = 6;
/** Between cards that stand together: a board's blocks and its columns, and key figures in their row. 20 px. */
export const CARD_GAP = 5 as const;
/**
 * A card's content from the card's sides, its foot and, where the card has no heading, its top: 24 px, as `BoardCard`
 * insets what stands under its heading. A register's table stands inside it, never flush to the card's edge.
 */
export const CARD_INSET = 6;
/**
 * The column a guidance page's entries stand in, in pixels: 860 at most (canvas board 12), so a line of text stays
 * readable beside the page's menu. The reader's page draws its entries at it, and the page's editor draws each block at
 * it on its canvas, so a block is written at the width it is read at.
 */
export const READING_COLUMN = 860;
/**
 * A list's rows from the card's edges: 12 px, as `BoardCard` insets a `list`. A row insets its own words, so they
 * still stand on the line a heading would.
 */
export const LIST_INSET = 3;
/** How many key figures stand in a row at most, as the reference's row holds four. */
export const FIGURES_IN_A_ROW = 4;

/** Below this a key figure has a row to itself: two side by side leave each a 154 px card on a 375 px phone. */
export const FIGURES_STACK_QUERY = '(max-width: 479px)';
/** The narrowest a key figure's column is, where four do not fit. */
const FIGURE_MIN_WIDTH = 140;
/** The narrowest a card's column is in a board's grid (`CardGrid`). */
export const CARD_MIN_WIDTH = 340;

/**
 * The grid the things of a section stand in (`SectionGrid`), figures and cards alike in one grid in their order: where
 * the section holds a key figure, the figures' columns (four across where they fit, `CARD_GAP` apart, one on a phone),
 * so a card stands as one cell among the figures; else the card grid's (at least 340 px, 12 px apart).
 */
export function sectionMeasure(
  hasFigures: boolean,
  stacked: boolean,
): { columns: GridColumns; gap: 3 | typeof CARD_GAP } {
  if (!hasFigures) return { columns: { minWidth: CARD_MIN_WIDTH }, gap: 3 };
  return { columns: stacked ? 1 : { minWidth: FIGURE_MIN_WIDTH, max: FIGURES_IN_A_ROW }, gap: CARD_GAP };
}

/**
 * Key figures in their row: four to a row where they fit, two on a narrow window, and one under the other on a phone,
 * `CARD_GAP` between them. Two to a row on a phone, as the reference has them, broke a value like "−2,1 mnkr" over
 * two lines, a word in the middle, and clipped a label behind a scrollbar of the card's own (1.4.10, review
 * 2026-11-23); a figure is read at a glance only when its value stands on one line.
 */
export function FigureRow({ children }: { children: ReactNode }) {
  const { columns, gap } = sectionMeasure(true, useMediaQuery(FIGURES_STACK_QUERY));
  return (
    <Grid columns={columns} gap={gap}>
      {children}
    </Grid>
  );
}

/**
 * What a register's table is given (Astryx `Table`): the roomy rows the reference's register has, 65 px with a person's
 * initials in them, and the row's hover.
 */
export const registerTable = { density: 'spacious', hasHover: true } as const;
