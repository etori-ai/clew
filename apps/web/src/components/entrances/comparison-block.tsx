import { Card, Grid, HStack, Icon, Text, VStack } from '@clew/ui';
import type { BlockOf } from '../../entrance-page';
import { PageMarkdown } from './page-markdown';

type Mark = NonNullable<BlockOf<'comparison'>['columns'][number]['mark']>;
/**
 * A column's mark beside its title, in its status colour with a mark of its own and named in words (1.4.1: never colour
 * alone), since an editor may title the columns "Före" and "Efter" and let the mark say which is the good one.
 */
const MARKS: Record<Mark, { icon: 'success' | 'error'; word: string }> = {
  good: { icon: 'success', word: 'Bra' },
  bad: { icon: 'error', word: 'Inte bra' },
};
/** The two columns side by side while each has 300 px (board 12), one under the other on a narrower column. */
const COLUMN_MIN = 300;

/**
 * A comparison (D165 item 3; board 12's "Gör så här" and "Undvik"): two titled columns side by side as cards, each with
 * its text, and the mark of a good or a bad one where it has one.
 */
export function ComparisonBlock({ block, level }: { block: BlockOf<'comparison'>; level: 2 | 3 }) {
  return (
    <Grid columns={{ minWidth: COLUMN_MIN }} gap={3}>
      {block.columns.map((column, i) => {
        const mark = column.mark ? MARKS[column.mark] : null;
        return (
          <Card key={i} padding={4} height="100%">
            <VStack gap={2}>
              <HStack gap={2} vAlign="center">
                {mark && <Icon icon={mark.icon} color={mark.icon} size="sm" label={mark.word} />}
                <Text weight="bold">{column.title}</Text>
              </HStack>
              <PageMarkdown level={level}>{column.text}</PageMarkdown>
            </VStack>
          </Card>
        );
      })}
    </Grid>
  );
}
