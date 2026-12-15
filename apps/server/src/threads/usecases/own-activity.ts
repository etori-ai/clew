import {
  ASSISTANT_ACTIVITY_PAGE,
  type AssistantActivity,
  type AssistantActivityPage,
  type AuthenticatedContext,
} from '@clew/contracts';
import { InputError } from '../../context';
import { activityCursorOf, activityItem, activityRefs, cursorText } from '../domain';
import type { OwnDeps } from './own-shared';

const unique = (values: ReadonlyArray<string | undefined>) => [
  ...new Set(values.filter((v): v is string => typeof v === 'string')),
];

/**
 * What the assistant did for the person (D176 items 8 and 9), a part of `ownUsecases`: one page of its activity, the
 * newest first, read from the audit rows whose actor is the assistant's and whose `owner` is the person, never anyone
 * else's. An audit row holds no text, so a row's text is the task's or the note's it is about while the person still
 * has it; a work item is named only while the person may read it now; a conversation only while it is still theirs;
 * and the rule an action was carried out under by the system's and the action's names as they stand.
 */
export function activityUsecase(deps: OwnDeps) {
  const { store } = deps;
  /** A join that fails names nothing: the row is still listed, without it. */
  const quietly = async <T>(read: () => Promise<T> | T | undefined): Promise<T | undefined> => {
    try {
      return await read();
    } catch {
      return undefined;
    }
  };
  return async function activity(persona: AuthenticatedContext, after?: string): Promise<AssistantActivityPage> {
    await persona.authorize();
    const cursor = after === undefined ? undefined : activityCursorOf(after);
    if (after !== undefined && !cursor) throw new InputError('Ogiltig förfrågan.');
    const { rows, next } = await store.assistantActivity(persona.id, {
      ...(cursor ? { after: cursor } : {}),
      limit: ASSISTANT_ACTIVITY_PAGE,
    });
    const refs = rows.map(activityRefs);
    const executions = unique(refs.map(r => r.execution));
    const [own, conversations, decided] = await Promise.all([
      store.ownRows(persona.id, { tasks: unique(refs.map(r => r.task)), notes: unique(refs.map(r => r.note)) }),
      store.conversationsHeld(persona.id, unique(refs.map(r => r.conversation))),
      Promise.all(executions.map(async e => [e, await quietly(() => deps.actionItem?.(persona.id, e))] as const)),
    ]);
    const items = new Map(decided.filter((d): d is readonly [string, string] => typeof d[1] === 'string'));
    const threadIds = unique([...refs.map(r => r.thread), ...items.values()]);
    const threads = new Map(
      (await Promise.all(threadIds.map(async id => [id, await quietly(() => deps.item?.(persona, id))] as const)))
        .filter((t): t is readonly [string, { id: string; title: string }] => !!t[1] && t[1].id === t[0])
        .map(([id, t]) => [id, { id: t.id, title: t.title }] as const),
    );
    const rules = new Map<string, { system: string; action: string }>();
    for (const r of refs)
      if (r.rule) {
        const key = `${r.rule.connector}/${r.rule.capability}`;
        const named = rules.has(key) ? undefined : deps.rule?.(r.rule.connector, r.rule.capability);
        if (named) rules.set(key, named);
      }
    const texts = new Map([
      ...own.tasks.map(t => ['task:' + t.id, t.text] as const),
      ...own.notes.map(n => ['note:' + n.id, n.text] as const),
    ]);
    const joined = { texts, threads, conversations: new Set(conversations), items, rules };
    return {
      items: rows.map(row => activityItem(row, joined)).filter((a): a is AssistantActivity => !!a),
      ...(next ? { next: cursorText(next) } : {}),
    };
  };
}
