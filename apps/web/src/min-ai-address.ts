/**
 * Min AI (D176 item 10): the place that was "Samtal", still at `/conversations`, with four pages reached by its tab row,
 * each at an address of its own: Samtal, the register of conversations (`/conversations`), Uppdrag, what the assistant
 * does later for the person (`/conversations/tasks`), Aktivitet, what it did for them without their press
 * (`/conversations/activity`), and Minne, what it remembers about them (`/conversations/memory`). A conversation keeps
 * its own address under the same path (`/conversations/<id>`, `/conversations/new`): the three words of the pages are
 * never read as a conversation's id. The window of its own that D176 draws for Min AI is not built; its pages stand in
 * the page frame meanwhile. This file imports nothing, so every address module may use it.
 */
export const MIN_AI_PAGES = {
  conversations: '/conversations',
  tasks: '/conversations/tasks',
  activity: '/conversations/activity',
  memory: '/conversations/memory',
} as const;
export type MinAiPage = keyof typeof MIN_AI_PAGES;

const OWN_PAGES: ReadonlySet<string> = new Set([MIN_AI_PAGES.tasks, MIN_AI_PAGES.activity, MIN_AI_PAGES.memory]);
const path = (address: string) => address.split(/[?#]/)[0]!.replace(/(.)\/$/, '$1');

/** Whether an address is one of Min AI's pages beside its register (Uppdrag, Aktivitet, Minne). */
export const isMinAiOwnPage = (address: string): boolean => OWN_PAGES.has(path(address));

/**
 * The conversation an address names (`/conversations/<id>`, `new` included), or null: for every other address, and
 * for Min AI's own pages, whose words are not ids.
 */
export function conversationRouteId(address: string): string | null {
  const pathname = path(address);
  if (OWN_PAGES.has(pathname)) return null;
  const id = /^\/conversations\/([^/]+)$/.exec(pathname)?.[1];
  return id ?? null;
}
