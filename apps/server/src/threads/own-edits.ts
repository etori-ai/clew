import type { AssistantOwn } from '@clew/contracts';
import { InputError } from '../context';
import type { OwnCounts, ThreadStore, ThreadTx } from './model';

type Collection = 'reminders' | 'tasks' | 'notes';
type Item<K extends Collection> = AssistantOwn[K][number];
type PreviewItems = { [K in Collection]: Map<string, Item<K>> };
type Apply<T> = (tx: ThreadTx) => Promise<T>;

/** One turn's working copy. A second tool can remove what the first added, or use a place it freed. */
export function ownPreview(kept: AssistantOwn): { items: PreviewItems; memory: boolean } {
  const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map(row => [row.id, row]));
  return {
    items: { reminders: byId(kept.reminders), tasks: byId(kept.tasks), notes: byId(kept.notes) },
    memory: kept.memory.on,
  };
}

/** The assistant and the conversation it is writing in. A direct, already stored write needs no preview. */
export interface OwnBy {
  conversation: string;
  model?: string;
}
export type OwnTurnWriter = OwnBy & { edit: OwnEdit };

/** One tool call. Only a call that also returned a receipt will take its edit into the answer's transaction. */
export interface OwnEdit {
  preview: ReturnType<typeof ownPreview>;
  apply?: Apply<void>;
}

/**
 * The same write for a direct request and for the assistant. Direct requests commit here. The assistant checks
 * against its preview first and repeats the check under the owner's lock when the turn is saved. A stale removal
 * must roll back the answer too, since its receipt would otherwise confirm a change this turn did not make.
 */
export function ownEdits(store: ThreadStore, owner: string, edit?: OwnEdit) {
  async function insert<K extends Collection>(
    kind: K,
    value: Item<K>,
    check: (held: OwnCounts) => void,
    persist: Apply<void>,
  ): Promise<Item<K>> {
    const apply = async (tx: ThreadTx) => {
      check(await tx.lockOwn(owner));
      await persist(tx);
    };
    if (edit) {
      const { items, memory } = edit.preview;
      check({ reminders: items.reminders.size, tasks: items.tasks.size, notes: items.notes.size, memory });
      items[kind].set(value.id, value);
      edit.apply = apply;
    } else await store.transaction(apply);
    return value;
  }

  async function remove<K extends Collection>(
    kind: K,
    id: string,
    persist: Apply<Item<K> | undefined>,
  ): Promise<Item<K> | undefined> {
    const apply = async (tx: ThreadTx) => {
      await tx.lockOwn(owner);
      return persist(tx);
    };
    if (!edit) return store.transaction(apply);
    const { items } = edit.preview;
    const value = items[kind].get(id);
    if (!value) return undefined;
    items[kind].delete(id);
    edit.apply = async tx => {
      if (!(await apply(tx))) throw new InputError('Det du ville ta bort har ändrats. Fråga igen.');
    };
    return value;
  }
  return { insert, remove };
}
