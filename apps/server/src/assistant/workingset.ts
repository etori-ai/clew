import { CapabilityError } from '@clew/connectors';
import type {
  AuthenticatedContext,
  ConversationMaterial,
  MaterialItem,
  MaterialOffer,
  MaterialRef,
  Thread,
  ThreadMessage,
} from '@clew/contracts';
import {
  WORKBENCH_BYTES_MAX,
  WORKBENCH_FILE_ENDINGS,
  WORKBENCH_ITEMS_MAX,
  WorkbenchSpaceSchema,
  type WorkbenchItem,
  type WorkbenchMaterial,
} from '@clew/contracts/workbench';
import { Value } from 'typebox/value';
import { threadAccess } from '../threads/access';
import type { AssistantDeps, WorkbenchPort } from './ports';

/**
 * A conversation's working material (D176 item 5), as the person reaches it outside a turn: what they may hand the
 * assistant, a file handed in before the question that brings it is sent, what a space holds, what a conversation's
 * material holds now and what of it is gone, and an item removed. Everything through the person's workbench
 * (`WorkbenchPort`), as the person; a file's bytes are held for the call and kept nowhere in Clew. The audit row of a
 * file handed in names its size and checksum, never its name, its space or a value of it.
 */

/** How long a read of what a space holds may take, here and at a turn's start: the material must not hold a turn. */
export const MATERIAL_READ_MS = 5_000;
/** Said when the person has no workbench: no file can be handed to the assistant. */
export const NO_WORKBENCH = 'Det går inte att lämna filer till assistenten.';
/** Said when the workbench did not answer, or answered out of its shape. */
export const MATERIAL_UNREACHABLE = 'Arbetsmaterialet går inte att nå just nu.';
/** Said for a conversation that is not the person's to read, as every read of one says it. */
export const CONVERSATION_NOT_FOUND = 'Samtalet finns inte.';

/** Whether a workbench call failed because the workbench is not there now, rather than refusing what was asked. */
export const unreachable = (error: unknown) =>
  !(error instanceof CapabilityError) ||
  error.code === undefined ||
  error.code === 'unavailable' ||
  error.code === 'unknown';
/** What the browser is given of an item: everything the workbench answers but its checksum, which is the audit row's. */
export const materialItem = (item: WorkbenchItem): MaterialItem => ({
  ref: item.ref,
  kind: item.kind,
  name: item.name,
  size: item.size,
  rows: item.rows,
  columns: item.columns,
  ...(item.sheets ? { sheets: item.sheets } : {}),
  expires: item.expires,
});
/** An item as a message names it: by its ref, its kind, its name and how many rows it has. */
export const materialRef = (item: Pick<WorkbenchItem, 'ref' | 'kind' | 'name' | 'rows'>): MaterialRef => ({
  ref: item.ref,
  kind: item.kind,
  name: item.name,
  rows: item.rows,
});
/** Whether a value is a space as Clew makes them (a lowercase UUID). */
export const isSpace = (value: unknown): value is string => Value.Check(WorkbenchSpaceSchema, value);
/**
 * The space of a conversation's working material (D176 item 5): the first its messages name, and for a conversation
 * that names none yet the one the question brings (`ConversationInput.material`), when it is one.
 */
export function spaceOf(messages: readonly ThreadMessage[], asked?: string): string | undefined {
  for (const message of messages) if (message.meta?.material?.space) return message.meta.material.space;
  return isSpace(asked) ? asked : undefined;
}
/** Every item the conversation's messages name in its space, once each, in the order they were named. */
export function materialNamed(messages: readonly ThreadMessage[], space: string): MaterialRef[] {
  const named = new Map<string, MaterialRef>();
  for (const message of messages) {
    const material = message.meta?.material;
    if (material?.space !== space) continue;
    for (const item of material.items) if (!named.has(item.ref)) named.set(item.ref, item);
  }
  return [...named.values()];
}
/** A call that ends when `ms` has passed, with what it was asked to do aborted then. */
export async function bounded<T>(ms: number, call: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      call(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new CapabilityError(MATERIAL_UNREACHABLE, 'unavailable'));
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** What a file handed in is: its name as the browser gave it, its media type and its bytes. */
export interface HandedFile {
  space?: string;
  name: string;
  mediaType: string;
  bytes: Uint8Array;
}

export function workingSet(
  deps: Pick<AssistantDeps, 'store' | 'registry' | 'workbench' | 'clock' | 'ids' | 'materialReadMs'>,
) {
  const { store, registry, clock, ids } = deps;
  const access = threadAccess(store, registry);
  const readMs = deps.materialReadMs ?? MATERIAL_READ_MS;
  /** The person's workbench now, or the refusal that they have none. */
  const holderOf = (persona: AuthenticatedContext): { port: WorkbenchPort; connector: string } => {
    const holder = deps.workbench?.holder(persona);
    if (!deps.workbench || !holder) throw new CapabilityError(NO_WORKBENCH, 'not-found');
    return { port: deps.workbench, connector: holder.connector };
  };
  /** What a space holds, bounded; a workbench that does not answer is said so, a refusal handed on as it is. */
  const held = async (persona: AuthenticatedContext, port: WorkbenchPort, connector: string, space: string) => {
    try {
      return await bounded<WorkbenchMaterial>(readMs, signal => port.material(persona, connector, space, signal));
    } catch (error) {
      if (unreachable(error)) throw new CapabilityError(MATERIAL_UNREACHABLE, 'unavailable');
      throw error;
    }
  };
  return {
    /** Whether, and what, the person may hand the assistant: absent when they have no workbench now. */
    offer(persona: AuthenticatedContext): MaterialOffer | undefined {
      return deps.workbench?.holder(persona)
        ? { endings: [...WORKBENCH_FILE_ENDINGS], maxBytes: WORKBENCH_BYTES_MAX }
        : undefined;
    },
    /**
     * A file handed in (D176 item 5): put in the space the browser names, or a new one made here for the conversation
     * the question will start, and answered with the space and the item without its checksum. The audit row names the
     * workbench, the size, the checksum and the table's shape, never the name, the space or a value.
     */
    async handIn(persona: AuthenticatedContext, file: HandedFile): Promise<{ space: string; item: MaterialItem }> {
      const { port, connector } = holderOf(persona);
      if (file.space !== undefined && !isSpace(file.space))
        throw new CapabilityError('Arbetsmaterialet finns inte.', 'invalid');
      const space = file.space ?? ids();
      let item: WorkbenchItem;
      try {
        item = await port.put(persona, connector, {
          space,
          kind: 'file',
          name: file.name,
          mediaType: file.mediaType,
          bytes: file.bytes,
        });
      } catch (error) {
        if (error instanceof CapabilityError && error.code === 'not-found' && error.message === 'Okänd förmåga.')
          throw new CapabilityError(NO_WORKBENCH, 'not-found');
        if (unreachable(error)) throw new CapabilityError(MATERIAL_UNREACHABLE, 'unavailable');
        throw error;
      }
      await store.transaction(tx =>
        tx.writeAudit({
          actor: persona.principal.id,
          action: 'conversation.material.added',
          subject: 'person:' + persona.id,
          at: clock().toISOString(),
          details: {
            connector,
            kind: 'file',
            size: item.size,
            sha256: item.sha256,
            rows: item.rows,
            columns: item.columns,
          },
        }),
      );
      return { space, item: materialItem(item) };
    },
    /** What a space holds now, for the files the person is about to send; a space that is not theirs holds nothing. */
    async held(persona: AuthenticatedContext, space: string): Promise<ConversationMaterial> {
      const { port, connector } = holderOf(persona);
      if (!isSpace(space)) throw new CapabilityError('Arbetsmaterialet finns inte.', 'invalid');
      const material = await held(persona, port, connector, space);
      return { space, items: material.items.slice(0, WORKBENCH_ITEMS_MAX).map(materialItem) };
    },
    /**
     * A conversation's working material (D176 item 5): its space, what the space holds now, and what its messages
     * named that is no longer there (`gone`). Nothing for a conversation without material; a conversation that is not
     * the person's to read is not found, as every read of one.
     */
    async ofConversation(persona: AuthenticatedContext, id: string): Promise<ConversationMaterial | undefined> {
      const thread: Thread | undefined = await access.read(persona, id);
      if (!thread || thread.kind !== 'question') throw new CapabilityError(CONVERSATION_NOT_FOUND, 'not-found');
      const space = spaceOf(thread.messages);
      if (!space) return undefined;
      const holder = deps.workbench?.holder(persona);
      if (!deps.workbench || !holder) throw new CapabilityError(MATERIAL_UNREACHABLE, 'unavailable');
      const material = await held(persona, deps.workbench, holder.connector, space);
      const there = new Set(material.items.map(i => i.ref));
      const gone = materialNamed(thread.messages, space)
        .filter(item => !there.has(item.ref))
        .slice(0, WORKBENCH_ITEMS_MAX);
      return {
        space,
        items: material.items.slice(0, WORKBENCH_ITEMS_MAX).map(materialItem),
        ...(gone.length ? { gone } : {}),
      };
    },
    /**
     * One item removed now, whether a file the person handed in or a table a turn kept. Removing is never closed to the
     * person while the workbench is there for them; an item that is gone already is removed. The audit row names the
     * workbench and the item's kind when it could be read, never its name.
     */
    async remove(persona: AuthenticatedContext, release: { space: string; item: string }): Promise<void> {
      const port = deps.workbench;
      const holder = port?.holder(persona)?.connector;
      const connector = holder ?? port?.releasable(persona);
      if (!port || !connector) throw new CapabilityError(NO_WORKBENCH, 'not-found');
      if (!isSpace(release.space)) throw new CapabilityError('Arbetsmaterialet finns inte.', 'invalid');
      // What kind of item it was, for the audit row, while the workbench is the person's to read: never required.
      let kind: WorkbenchItem['kind'] | undefined;
      if (holder)
        try {
          kind = (await held(persona, port, connector, release.space)).items.find(i => i.ref === release.item)?.kind;
        } catch {
          kind = undefined;
        }
      try {
        await port.release(persona, connector, release);
      } catch (error) {
        if (unreachable(error)) throw new CapabilityError(MATERIAL_UNREACHABLE, 'unavailable');
        throw error;
      }
      await store.transaction(tx =>
        tx.writeAudit({
          actor: persona.principal.id,
          action: 'conversation.material.removed',
          subject: 'person:' + persona.id,
          at: clock().toISOString(),
          details: { connector, ...(kind ? { kind } : {}) },
        }),
      );
    },
  };
}
export type WorkingSet = ReturnType<typeof workingSet>;
