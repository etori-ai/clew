import { useCallback, useRef, type ReactNode, type Ref } from 'react';
import type { SessionUser } from '@clew/contracts';
import { Button, CompletionFeedback, HStack, ListItem, Text, VStack, useMediaQuery, useToast } from '@clew/ui';
import { MIN_AI_PAGES, type MinAiPage } from '../min-ai-address';
import { errorMessage } from '../query-policy';
import { Shell, shortQuery } from '../components/shell/shell';
import { useNav } from '../components/shell/nav';
import { PageFrame, type PageAsk } from '../components/shell/page-frame';
import { ThingTabs } from '../components/people/entity-page';
import { removeName, removedWords, useOwnRemove, type OwnRef } from '../components/conversation/acts-state';

/**
 * The tab pressed on the page before: each of Min AI's pages is a route of its own, which draws a new page and would
 * leave the focus nowhere, so the page it leads to gives the pressed tab the focus once drawn, as Personal's tabs do.
 */
let pressedTab: MinAiPage | null = null;

const TABS: ReadonlyArray<{ value: MinAiPage; label: string }> = [
  { value: 'conversations', label: 'Samtal' },
  { value: 'tasks', label: 'Uppdrag' },
  { value: 'activity', label: 'Aktivitet' },
  { value: 'memory', label: 'Minne' },
];

/**
 * Min AI (D176 item 10), the place that was Samtal, in the page frame until the window of its own that D176 draws is
 * built: the title "Min AI" and the frame's tab row with its four pages, each a link with its own address so Back and a
 * reload land on it (`min-ai-address.ts`): Samtal, the register of the person's conversations, Uppdrag, Aktivitet and
 * Minne. The row of pages marks Min AI on every one. Each page says what the assistant's pane beside it is about
 * (`ask`): the register its list, the other three none, since they are the assistant's own (on them "Fråga AI" starts
 * a new question). The page scrolls as one and its tab row sticks, as every page's does (`PageFrame`).
 */
export function MinAiFrame({
  user,
  admin,
  page,
  ask,
  meta,
  actions,
  titleRef,
  label,
  children,
}: {
  user: SessionUser;
  admin: boolean;
  page: MinAiPage;
  ask: PageAsk;
  meta?: ReactNode;
  actions?: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  /** What the content is named while it scrolls. */
  label: string;
  children: ReactNode;
}) {
  const short = useMediaQuery(shortQuery);
  const nav = useNav({ current: { surface: 'conversations' }, admin, manager: user.role === 'manager' });
  const current = useCallback(
    (el: HTMLElement | null) => {
      if (!el || pressedTab !== page) return;
      pressedTab = null;
      requestAnimationFrame(() => el.focus());
    },
    [page],
  );
  return (
    <Shell user={user} nav={nav} height={short ? 'auto' : 'fill'}>
      <PageFrame
        ask={ask}
        cards
        title="Min AI"
        meta={meta}
        actions={actions}
        titleRef={titleRef}
        label={label}
        tabs={
          <ThingTabs
            label="Min AI"
            value={page}
            onPress={value => {
              if (value !== page) pressedTab = value as MinAiPage;
            }}
            tabRef={current}
            tabs={TABS.map(t => ({ ...t, href: MIN_AI_PAGES[t.value] }))}
          />
        }
      >
        {children}
      </PageFrame>
    </Shell>
  );
}

/** What a page of Min AI is for, said once under its tabs for a reader who has not used an assistant before. */
export function MinAiLine({ children }: { children: string }) {
  return (
    <Text as="p" color="secondary">
      {children}
    </Text>
  );
}

/** The person's own data could not be read: why, and the way to read it again. */
export function ReadFailed({ error, fallback, retry }: { error: unknown; fallback: string; retry: () => void }) {
  return (
    <VStack gap={2}>
      <Text as="p" role="alert">
        {errorMessage(error, fallback)}
      </Text>
      <HStack>
        <Button size="sm" variant="secondary" label="Försök igen" onClick={retry} />
      </HStack>
    </VStack>
  );
}

/**
 * "Ta bort" on a list of the person's own (Uppdrag, Påminnelser, Minne): the press takes the reminder, task or note
 * away at once (`useOwnRemove`, as the receipt under an answer does) and a toast says so, or why not. A row that goes
 * gives the focus to the next row's button, else the one before's, else the list's heading (2.4.3); a row that stays
 * (a refusal) keeps it on its button. `ids` is the list's rows in their order; `heading` its heading's id.
 */
export function useRemoveOwn(ids: readonly string[], heading: string) {
  const remove = useOwnRemove();
  const toast = useToast();
  const buttons = useRef(new Map<string, HTMLElement>());
  const button = (id: string) => (el: HTMLElement | null) => {
    if (el) buttons.current.set(id, el);
    else buttons.current.delete(id);
  };
  const press = async (ref: OwnRef) => {
    const at = ids.indexOf(ref.id);
    const after = ids[at + 1] ?? ids[at - 1] ?? null;
    const refused = await remove(ref);
    toast(
      refused
        ? { type: 'error', body: refused, uniqueID: `own:${ref.id}` }
        : { body: <CompletionFeedback>{removedWords(ref.kind)}</CompletionFeedback>, uniqueID: `own:${ref.id}` },
    );
    requestAnimationFrame(() => {
      if (buttons.current.get(ref.id)?.isConnected) return;
      const next = after ? buttons.current.get(after) : undefined;
      if (next?.isConnected) next.focus();
      else document.getElementById(heading)?.focus();
    });
  };
  return { button, press };
}

/**
 * One row of the person's own: its text, then what is said about it a line each (when it comes, that it waits, when it
 * last ran), and "Ta bort" at its end, named with the text (2.5.3).
 */
export function OwnRow({
  own,
  text,
  lines,
  removal,
}: {
  own: OwnRef;
  text: string;
  lines: ReactNode[];
  removal: ReturnType<typeof useRemoveOwn>;
}) {
  const said = lines.filter(Boolean);
  return (
    <ListItem
      itemKey={own.id}
      align="start"
      label={<Text>{text}</Text>}
      description={
        said.length > 0 ? (
          <VStack gap={0.5}>
            {said.map((line, i) => (
              <Text key={i} type="supporting">
                {line}
              </Text>
            ))}
          </VStack>
        ) : undefined
      }
      endContent={
        <Button
          ref={removal.button(own.id)}
          size="sm"
          variant="secondary"
          label="Ta bort"
          aria-label={removeName(own.kind, text)}
          clickAction={() => removal.press(own)}
        />
      }
    />
  );
}
