import { useState } from 'react';
import { Button, CheckboxList, CheckboxListItem, HStack, Text, VStack, useAnnounce } from '@clew/ui';
import { browserStorage, readTicks, ticksAfter, ticksKey, writeTicks, type BlockOf } from '../../entrance-page';

/**
 * A checklist in groups (D165 items 3 and 9; board 12's "Före evenemanget" and "Efter evenemanget"): how many are ticked
 * of all, with "Nollställ" beside it, then a list of checkboxes per group under the group's title. The ticks stay in the
 * reader's browser (`ticksKey`, by the entrance, the page and the item's id) and come back on a reload; nothing of them
 * reaches Clew. Where the browser keeps nothing (a private window, blocked site data) they last while the page is open,
 * and without `keep` (the page's editor) they are never kept. A tick changes only its own box and the count.
 */
export function ChecklistBlock({
  block,
  keep,
}: {
  block: BlockOf<'checklist'>;
  keep: { entrance: string; page: string } | null;
}) {
  const announce = useAnnounce();
  const key = keep ? ticksKey(keep.entrance, keep.page) : null;
  const items = block.groups.flatMap(g => g.items.map(i => i.id));
  const [ticks, setTicks] = useState(
    () => new Set(key ? readTicks(browserStorage(), key).filter(id => items.includes(id)) : []),
  );
  const save = (next: Set<string>) => {
    setTicks(next);
    if (!key) return;
    // The page's other checklists keep their ticks under the same entry.
    const storage = browserStorage();
    writeTicks(storage, key, ticksAfter(readTicks(storage, key), items, next));
  };
  const ticked = items.filter(id => ticks.has(id)).length;
  return (
    <VStack gap={3}>
      <HStack gap={3} vAlign="center" wrap="wrap">
        <Text type="supporting" color="secondary">
          {`${ticked} av ${items.length} avbockade`}
        </Text>
        <Button
          size="sm"
          variant="ghost"
          label="Nollställ"
          onClick={() => {
            save(new Set());
            announce('Checklistan är nollställd.');
          }}
        />
      </HStack>
      {block.groups.map(group => {
        const own = group.items.map(i => i.id);
        return (
          <CheckboxList
            key={group.id}
            label={group.title}
            value={own.filter(id => ticks.has(id))}
            onChange={values => save(new Set([...[...ticks].filter(id => !own.includes(id)), ...values]))}
            hasDividers
          >
            {group.items.map(item => (
              // The label and the line under it as nodes, which wrap: a string is cut to one line (1.4.10).
              <CheckboxListItem
                key={item.id}
                value={item.id}
                align="first-line"
                label={<Text>{item.label}</Text>}
                {...(item.description
                  ? {
                      description: (
                        <Text type="supporting" color="secondary">
                          {item.description}
                        </Text>
                      ),
                    }
                  : {})}
              />
            ))}
          </CheckboxList>
        );
      })}
    </VStack>
  );
}
