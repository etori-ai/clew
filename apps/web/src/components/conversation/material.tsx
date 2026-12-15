import type { MaterialItem } from '@clew/contracts';
import { WORKBENCH_ITEMS_MAX } from '@clew/contracts/workbench';
import { FileInput, IconButton, List, ListItem, Text, VStack, XMarkIcon, useToast } from '@clew/ui';
import { FULL, UNREACHABLE, expiryWords, goneWords, itemWords, offerWords } from '../../working-material';
import type { MaterialState } from './material-state';

/** The file field's name, which also names the button a screen reader reaches it by. */
export const HAND_IN = 'Lägg till fil';
/** Gives the focus to the file field, whose trigger is named by its label (Astryx's `FileInput` takes no ref). */
function focusHandIn() {
  document.querySelector<HTMLElement>(`button[aria-label^="${HAND_IN}"]`)?.focus();
}

/**
 * Handing the assistant a file (D176 item 5): Astryx's `FileInput`, compact, at the head of the box where Astryx keeps
 * the composer's attach action. Its chooser offers the endings the workbench takes; a file is checked here before it
 * leaves, what is wrong said at the field and announced, and sent at once, one at a time: while it goes the field shows
 * it with Astryx's own busy state and the question waits. A file dropped or pasted into the box comes the same way
 * (`ChatComposerInput.onFiles`), so the chooser is always there besides. Nothing is drawn without an offer.
 */
export function MaterialHandIn({
  material,
  turnRuns,
  onAdded,
}: {
  material: MaterialState;
  /** A turn runs: the files of the next question are handed in once it is answered. */
  turnRuns: boolean;
  onAdded(): void;
}) {
  const { offer } = material;
  if (!offer) return null;
  const full = (material.listed?.items.length ?? 0) >= WORKBENCH_ITEMS_MAX;
  const why = material.unreachable
    ? UNREACHABLE
    : full
      ? FULL
      : turnRuns && !material.sending
        ? 'Vänta tills svaret är klart, så kan du lägga till en fil.'
        : null;
  return (
    <FileInput
      label={HAND_IN}
      isLabelHidden
      description={offerWords(offer)}
      placeholder={HAND_IN}
      mode="input"
      accept={offer.endings.join(',')}
      value={material.sending}
      onChange={file => {
        // Astryx says itself why a file of another kind was not taken; then the field's own message is the one shown.
        if (!(file instanceof File)) return material.clearProblem();
        void material.handIn(file).then(taken => taken && onAdded());
      }}
      isLoading={!!material.sending}
      isDisabled={why !== null}
      {...(why ? { disabledMessage: why } : {})}
      {...(material.problem ? { status: { type: 'error' as const, message: material.problem } } : {})}
      statusVariant="detached"
    />
  );
}

/**
 * The working material in the box's drawer (D176 item 5): one row for each item, its name, its rows and, for a table
 * the assistant kept, that it did, with a button that takes it away at once; one line under them says when it goes by
 * itself, and what the conversation's messages refer to that is gone is said once, in plain words. Taking one away
 * says so and leaves the focus on the next row's button, else the one before, else the file field. A failed read is
 * one line, and the conversation goes on.
 */
export function MaterialSection({ material }: { material: MaterialState }) {
  const toast = useToast();
  const { listed } = material;
  const items = listed?.items ?? [];
  const gone = listed?.gone ?? [];
  const expiry = expiryWords(items.map(i => i.expires));
  if (!material.offer || (!items.length && !gone.length && !material.unreachable)) return null;
  const take = async (item: MaterialItem, at: number) => {
    const next = items[at + 1] ?? items[at - 1];
    const refused = await material.remove(item);
    if (refused) {
      toast({ body: refused, isAutoHide: false, uniqueID: 'material-remove' });
      return;
    }
    requestAnimationFrame(() => {
      const button = next && document.querySelector<HTMLElement>(`[data-material-remove="${CSS.escape(next.ref)}"]`);
      if (button) button.focus();
      else focusHandIn();
    });
  };
  return (
    <VStack gap={1} width="100%">
      {items.length > 0 && (
        <List aria-label="Arbetsmaterial" density="compact">
          {items.map((item, at) => (
            <ListItem
              key={item.ref}
              itemKey={item.ref}
              // A file's name is often one long word: it may break anywhere, so the drawer never grows past the box
              // (Astryx's drawer sizes its content by its widest word); a title breaks between words.
              label={
                <Text maxLines={2} wordBreak={/\S{24,}/.test(item.name) ? 'break-all' : 'break-word'}>
                  {item.name}
                </Text>
              }
              description={itemWords(item)}
              endContent={
                <IconButton
                  label={`Ta bort ${item.name}`}
                  icon={<XMarkIcon />}
                  variant="ghost"
                  size="sm"
                  tooltip="Ta bort"
                  clickAction={() => take(item, at)}
                  data-material-remove={item.ref}
                />
              }
            />
          ))}
        </List>
      )}
      {expiry && (
        <Text type="supporting" as="p">
          {expiry}
        </Text>
      )}
      {gone.map(g => (
        <Text key={g.ref} type="supporting" as="p">
          {goneWords(g)}
        </Text>
      ))}
      {material.unreachable && (
        <Text type="supporting" as="p">
          {UNREACHABLE}
        </Text>
      )}
    </VStack>
  );
}

/** How many rows the drawer holds of the working material, for its count; the lines under them are not counted. */
export const materialCount = (material: MaterialState) => (material.offer ? (material.listed?.items.length ?? 0) : 0);
/** Whether the drawer has anything of the working material to say. */
export const materialShown = (material: MaterialState) =>
  !!material.offer &&
  ((material.listed?.items.length ?? 0) > 0 || (material.listed?.gone?.length ?? 0) > 0 || material.unreachable);
/**
 * The drawer's name: what it holds and, when it can be folded, how many (`count`), as one text. Folded, the drawer shows
 * these words and its button is named by them ("Expandera Arbetsmaterial (2)"), so what is seen is in the name a screen
 * reader and a voice command go by (WCAG 2.5.3): Astryx's own folded line is a count beside the label, which its name
 * leaves out.
 */
export const drawerLabel = (chips: number, material: boolean, count = 0) => {
  const holds = chips && material ? 'Objekt och arbetsmaterial' : material ? 'Arbetsmaterial' : 'Objekt i samtalet';
  return count > 0 ? `${holds} (${count})` : holds;
};
