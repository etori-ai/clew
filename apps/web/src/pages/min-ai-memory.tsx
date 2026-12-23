import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AssistantNote, AssistantOwn, SessionUser } from '@clew/contracts';
import { BoardCard, EmptyState, List, SECTION_GAP, Switch, VStack, useToast } from '@clew/ui';
import { api } from '../api';
import { assistantOwnQuery } from '../queries';
import { keys } from '../query-keys';
import { errorMessage } from '../query-policy';
import { usePageTitle } from '../page-title';
import { AsyncContent, ContentSkeleton } from '../components/shell/loading';
import { MinAiFrame, MinAiLine, OwnRow, ReadFailed, useRemoveOwn } from './min-ai-parts';

const NOTES_HEADING = 'min-ai-anteckningar';
const NO_NOTES: AssistantNote[] = [];

/**
 * "Kom ihåg nya saker" (D176 item 9): whether the assistant may keep new notes about the person, saved at once
 * (`PUT /api/assistant/memory`). Switched off, nothing new is kept and what is listed stays until the person removes it;
 * the line under the switch says so. The switch shows the saved value: while the save is on its way it shows the
 * press, and a save that fails leaves it as it was saved, and a toast says why, as the administration's switches do.
 */
function MemorySwitch({ on }: { on: boolean }) {
  const client = useQueryClient();
  const toast = useToast();
  const save = async (next: boolean) => {
    try {
      const saved = await api.assistantOwn.memory({ on: next });
      client.setQueryData<AssistantOwn>(keys.assistantOwn, own => (own ? { ...own, memory: { on: saved.on } } : own));
      toast({
        body: saved.on ? 'Fråga AI kommer ihåg nya saker.' : 'Fråga AI sparar inget nytt.',
        uniqueID: 'own:memory',
      });
    } catch (e) {
      toast({
        type: 'error',
        body: errorMessage(e, 'Inställningen kunde inte sparas. Försök igen.'),
        isAutoHide: false,
        uniqueID: 'own:memory',
      });
    }
    await client.invalidateQueries({ queryKey: keys.assistantOwn });
  };
  return (
    <Switch
      label="Kom ihåg nya saker"
      description="Av betyder att inget nytt sparas. Det som står här finns kvar tills du tar bort det."
      value={on}
      changeAction={save}
    />
  );
}

/**
 * Minne (D176 items 9 and 10), a page of Min AI: what the assistant remembers about the person, from their own data
 * (`GET /api/assistant/own`): the notes, the newest first, each with "Ta bort" (`useRemoveOwn`), and the switch that
 * stops new ones. An empty list says how a note comes to be and that everything remembered is listed here.
 */
export function MinAiMemoryPage({ user, admin }: { user: SessionUser; admin: boolean }) {
  usePageTitle('Minne · Min AI');
  const own = useQuery(assistantOwnQuery);
  const notes = own.data?.notes ?? NO_NOTES;
  const removal = useRemoveOwn(
    notes.map(n => n.id),
    NOTES_HEADING,
  );
  return (
    <MinAiFrame user={user} admin={admin} page="memory" ask={{ none: 'assistant' }} label="Minne">
      <AsyncContent
        pending={own.isPending}
        fallback={<ContentSkeleton label="Hämtar det Fråga AI kommer ihåg …" rows={3} heading={false} />}
      >
        {own.isError && !own.data ? (
          <ReadFailed
            error={own.error}
            fallback="Det Fråga AI kommer ihåg kunde inte hämtas just nu."
            retry={() => void own.refetch()}
          />
        ) : (
          <VStack gap={SECTION_GAP}>
            <MinAiLine>Det här kommer Fråga AI ihåg om dig och tar med när du frågar något.</MinAiLine>
            <BoardCard
              id={NOTES_HEADING}
              title="Anteckningar"
              count={notes.length}
              countLabel="anteckningar"
              list
              tools={own.data ? <MemorySwitch on={own.data.memory.on} /> : undefined}
            >
              {notes.length === 0 ? (
                <EmptyState
                  isCompact
                  headingLevel={3}
                  title="Inget sparat"
                  description="Be Fråga AI komma ihåg något, så sparas det som en anteckning. Allt som Fråga AI kommer ihåg står här."
                />
              ) : (
                <List hasDividers aria-label="Anteckningar">
                  {notes.map(n => (
                    <OwnRow key={n.id} own={{ kind: 'note', id: n.id }} text={n.text} lines={[]} removal={removal} />
                  ))}
                </List>
              )}
            </BoardCard>
          </VStack>
        )}
      </AsyncContent>
    </MinAiFrame>
  );
}
