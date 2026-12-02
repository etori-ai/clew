import { useState } from 'react';
import { Button, Card, HStack, Icon, Text, TextArea, VStack, useClipboard } from '@clew/ui';
import { copyRows, type BlockOf } from '../../entrance-page';

/**
 * A text to copy (D165 item 3): Astryx's copy pattern (its `useClipboard` example), the text in a read-only field named
 * by the block's title and "Kopiera" beside it, which reads "Kopierad" for a moment once it has copied and says so to a
 * screen reader. Where the browser refuses the clipboard, it says that the text can be marked and copied by hand, and
 * the field holds it to mark.
 */
export function CopyBlock({ block }: { block: BlockOf<'copy'> }) {
  const { copy, isCopied } = useClipboard({ announce: 'Texten är kopierad.' });
  const [refused, setRefused] = useState(false);
  return (
    <Card padding={4}>
      <VStack gap={3}>
        <TextArea label={block.title ?? 'Text att kopiera'} value={block.text} isReadOnly rows={copyRows(block.text)} />
        <HStack gap={3} vAlign="center" wrap="wrap">
          <Button
            variant="secondary"
            label={isCopied ? 'Kopierad' : 'Kopiera'}
            icon={<Icon icon={isCopied ? 'check' : 'copy'} />}
            onClick={() => void copy(block.text).then(ok => setRefused(!ok))}
          />
          {refused && (
            <Text type="supporting" role="alert">
              Texten kunde inte kopieras. Markera den i fältet och kopiera den själv.
            </Text>
          )}
        </HStack>
      </VStack>
    </Card>
  );
}
