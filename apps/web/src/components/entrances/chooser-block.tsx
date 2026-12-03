import { useId, useState } from 'react';
import { Card, RadioList, RadioListItem, Tab, TabList, Text, VStack } from '@clew/ui';
import type { BlockOf } from '../../entrance-page';
import { PageMarkdown } from './page-markdown';

type Option = BlockOf<'chooser'>['options'][number];

/** What holds for the chosen situation: its heading where it has one, and its text. */
function Holds({ option, level }: { option: Option; level: 2 | 3 }) {
  return (
    <VStack gap={2}>
      {option.title && <Text weight="bold">{option.title}</Text>}
      <PageMarkdown level={level}>{option.text}</PageMarkdown>
    </VStack>
  );
}

/**
 * A chooser (D165 item 3; board 12's "Hur stort är evenemanget?"): the reader picks the situation they are in and reads
 * what holds for it. As a list (the default) it is Astryx's radio list with nothing chosen at first and, once one is,
 * what holds for it under the list in a muted card, as the board draws it. As tabs, Astryx's tab strip in the tabs
 * pattern with the first situation chosen, and what holds for the chosen one as the panel under it. A choice changes
 * only this block; nothing of it is kept.
 */
export function ChooserBlock({ block, level }: { block: BlockOf<'chooser'>; level: 2 | 3 }) {
  const ids = useId();
  const tabs = block.as === 'tabs';
  const [chosen, setChosen] = useState(tabs ? (block.options[0]?.id ?? '') : '');
  const option = block.options.find(o => o.id === chosen);
  if (tabs) {
    const panel = `${ids}-panel`;
    return (
      <VStack gap={3}>
        <Text weight="bold" id={`${ids}-question`}>
          {block.question}
        </Text>
        <TabList value={chosen} onChange={setChosen} role="tablist" aria-labelledby={`${ids}-question`} hasDivider>
          {block.options.map(o => (
            <Tab key={o.id} value={o.id} label={o.label} panelId={panel} />
          ))}
        </TabList>
        <VStack id={panel} role="tabpanel" aria-label={option?.label ?? block.question} tabIndex={0}>
          {option && <Holds option={option} level={level} />}
        </VStack>
      </VStack>
    );
  }
  return (
    <VStack gap={3}>
      <RadioList label={block.question} value={chosen} onChange={setChosen}>
        {block.options.map(o => (
          <RadioListItem key={o.id} value={o.id} label={o.label} />
        ))}
      </RadioList>
      {option && (
        <Card variant="muted" padding={4}>
          <Holds option={option} level={level} />
        </Card>
      )}
    </VStack>
  );
}
