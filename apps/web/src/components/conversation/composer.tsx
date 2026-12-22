import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ClewObject, OpenThing } from '@clew/contracts';
import {
  AreaGlyph,
  Button,
  ChatComposer,
  ChatComposerDrawer,
  ChatComposerInput,
  ChatDictationButton,
  ChatSendButton,
  DropdownMenu,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  HStack,
  Text,
  Token,
  TypeaheadItem,
  VisuallyHidden,
  useChatDictation,
  useEntryAnimation,
  useToast,
  type ChatComposerTrigger,
  type SearchableItem,
} from '@clew/ui';
import { api } from '../../api';
import { assistantQuery, materialOfferQuery } from '../../queries';
import { keys } from '../../query-keys';
import { errorMessage } from '../../query-policy';
import { tokenValue, useClaimBox, useConversation, type AskFrom, type ChipRef } from './conversation-context';
import { useObjectMark } from '../../marks';
import { MaterialHandIn, MaterialSection, drawerLabel, materialCount, materialShown } from './material';

/**
 * The model choice (D24), in the composer's footer slot that Astryx keeps for a model selector: the person's models
 * with what each is good for. It is there only where there is more than one to choose from (review 2026-12-18): with one
 * the active choice stands and nothing is offered, and each answer still names the model that wrote it. Choosing saves their own preference on the server, which resolves the model on every question; the toast
 * says which one the next question uses.
 */
function ModelMenu({ isDisabled }: { isDisabled: boolean }) {
  const status = useQuery(assistantQuery).data;
  const client = useQueryClient();
  const toast = useToast();
  const choose = useMutation({
    mutationFn: (modelId: string) => api.chooseModel(modelId),
    onSuccess: next => {
      client.setQueryData(keys.assistant, next);
      toast({
        body: `Nästa fråga besvaras av ${next.current?.title ?? 'den inbyggda routern'}.`,
        uniqueID: 'model-choice',
      });
    },
    onError: e =>
      toast({ body: errorMessage(e, 'Modellen kunde inte väljas.'), isAutoHide: false, uniqueID: 'model-choice' }),
  });
  if (!status?.current || status.choices.length < 2) return null;
  const current = status.current;
  return (
    <DropdownMenu
      button={{
        label: `Modell: ${current.title}`,
        children: current.title,
        variant: 'ghost',
        size: 'sm',
        isDisabled: isDisabled || choose.isPending,
      }}
      menuWidth={280}
    >
      <DropdownMenuRadioGroup
        label="Modell"
        value={current.id}
        onChange={id => {
          if (id !== current.id) choose.mutate(id);
        }}
      >
        {status.choices.map(c => (
          <DropdownMenuRadioItem
            key={c.id}
            value={c.id}
            label={c.isDefault ? `${c.title} (standard)` : c.title}
            description={c.description || undefined}
          />
        ))}
      </DropdownMenuRadioGroup>
    </DropdownMenu>
  );
}

/**
 * What goes into the box enters, it does not pop (D92). Pressing "Lägg till i samtalet" changes four things in one frame,
 * a card's button far from the box among them, so the drawer slides open, the chip scales in and the verbs fade in, each
 * on Astryx's own entry motion: its tokens, nothing when the element was on the page from the first paint, and still
 * under reduced motion. Nothing waits for it; the field has the focus from the same click.
 */
function Drawer(props: ComponentProps<typeof ChatComposerDrawer>) {
  const entry = useEntryAnimation('slideDown');
  return <ChatComposerDrawer {...props} xstyle={entry ?? undefined} />;
}
function Chip(props: ComponentProps<typeof Token>) {
  const entry = useEntryAnimation('scaleIn');
  return <Token {...props} xstyle={entry ?? undefined} />;
}
function Verb(props: ComponentProps<typeof Button>) {
  const entry = useEntryAnimation('fadeIn');
  return <Button {...props} xstyle={entry ?? undefined} />;
}
/** A screen reader hears what the eye sees enter: the chip's name, once, when it is added. Removing is the chip's own button. */
function useAddedAnnouncement(chips: { ref: string; label: string }[]) {
  const seen = useRef<Set<string> | null>(null);
  const [announced, setAnnounced] = useState('');
  useEffect(() => {
    const refs = new Set(chips.map(c => c.ref));
    const before = seen.current;
    seen.current = refs;
    if (!before) return;
    const added = chips.filter(c => !before.has(c.ref));
    if (added.length > 0) setAnnounced(`${added[added.length - 1]!.label} är med i samtalet`);
  }, [chips]);
  return announced;
}

/** Microphone inside the composer; the browser's speech recognition writes into the same input. */
function Dictation({ onResult }: { onResult: (text: string) => void }) {
  const dictation = useChatDictation({ lang: 'sv-SE', onResult });
  return <ChatDictationButton dictation={dictation} />;
}
/**
 * Where the box sits (D126 item 4: the assistant has two homes): `landing` is the box on Ny fråga, under the greeting,
 * which starts a conversation; `conversation` is the box docked under a conversation's transcript, which continues it.
 * Hem has one line that starts a conversation with its question (`HemQuestion`). `pane` is the box beside a page (D141
 * rules 3 and 10): the plain one, with no `@`, drawer, model, dictation or verbs, which belong to the conversation's
 * page; flat and at Astryx's own density (the product owner, 2026-11-18: the compact one put its text too close to its
 * border). It is not a conversation's own box, so "Lägg till i samtalet" is not offered for it.
 */
export type ComposerPlace = 'landing' | 'conversation' | 'pane';
/**
 * The box (D31, D34; boards NyFraga and Samtal): Astryx's ChatComposer, in the page flow on Ny fråga and docked by
 * ChatLayout in a conversation. It only ever goes to Clew: another system's assistant is talked to in the panel beside a
 * conversation, which has a box of its own. The chips the person pointed at sit in the composer's drawer as removable tokens;
 * `@` in the field inserts a token for anything in scope. With one chip and nothing typed the footer offers the verbs
 * about it. The row keeps focus throughout; sending never moves it. `about` is what the conversation's page is about by
 * its address, the thing beside the transcript: it goes with every question and is drawn beside, not in the drawer.
 */
export function Composer({
  place,
  about,
  thing,
  placeholder: aboutPlaceholder,
  name,
  stoppable = true,
}: {
  place: ComposerPlace;
  about?: ChipRef[] | undefined;
  /** The person, the unit or the record beside the transcript, which goes with every question as what stands open (D136). */
  thing?: OpenThing | undefined;
  /** What the empty box says in a conversation about someone ("Fråga om Johan"); else whom it writes to. */
  placeholder?: string | undefined;
  /** The box's name beside a page, where it is not what the empty box says (the frame's pane, `paneBoxName`). */
  name?: string | undefined;
  /**
   * A turn asked here can be stopped (D36): while one runs the send button is Stoppa and the field stays open. The box
   * of another system's assistant's panel (D128) cannot call a question back once it has left Clew: it rests until the
   * answer is in, with no Stoppa.
   */
  stoppable?: boolean | undefined;
}) {
  const talk = useConversation();
  // While a conversation's own box is on the page, "Lägg till i samtalet" is offered: no other page has a box.
  useClaimBox(place === 'conversation');
  // A token and an `@` row carry the glyph of the system the ref belongs to (D71, artboard 8): the glyph beside the word, no hue.
  const markOf = useObjectMark();
  const glyph = (ref: string, threadId?: string) => {
    const icon = markOf(ref, threadId)?.icon;
    return icon ? <AreaGlyph icon={icon} /> : undefined;
  };
  // Ny fråga's box hands the conversation nothing to ask about, only the way back: Esc returns to where the person was.
  // A conversation's own box has nothing to hand over.
  const from: AskFrom | undefined = place === 'landing' ? { chips: [], search: '' } : undefined;
  // What `@` treats as the context: what is in the drawer and the field, and in a conversation every card and row it
  // has touched (the chips of its turns, a draft's card, a proposal's card).
  const context = useRef<string[]>([]);
  context.current = [
    ...new Set([
      ...talk.chipped,
      ...(place === 'conversation'
        ? (talk.conversation?.messages ?? []).flatMap(m => [
            ...(m.meta?.chips ?? []).map(c => c.ref),
            ...(m.meta?.draft ? ['thread:' + m.meta.draft.threadId] : []),
          ])
        : []),
      ...(place === 'conversation' && talk.latest?.forslag ? ['thread:' + talk.latest.forslag.threadId] : []),
    ]),
  ].slice(0, 40);
  // `@` in the row: with nothing typed, only the context; typing searches everything in scope with the context first.
  const trigger = useMemo<ChatComposerTrigger>(() => {
    const toItems = (objects: ClewObject[]): SearchableItem<ClewObject>[] =>
      objects.map(o => ({ id: o.ref, label: o.label, auxiliaryData: o }));
    return {
      character: '@',
      hasMultiWordQuery: true,
      menuLabel: 'Objekt',
      loadingText: 'Söker …',
      emptySearchText: 'Inget här matchar. Skriv för att söka bland alla ärenden, rader och system.',
      searchSource: {
        search: async q => toItems((await api.objects(q, context.current)).objects),
        bootstrap: async () => toItems((await api.objects('', context.current)).objects),
        cancel: () => undefined,
      },
      renderItem: item => {
        const o = (item as SearchableItem<ClewObject>).auxiliaryData;
        return <TypeaheadItem item={item} icon={o ? glyph(o.ref, o.threadId) : undefined} description={o?.detail} />;
      },
      onSelect: item => {
        const o = (item as SearchableItem<ClewObject>).auxiliaryData!;
        talk.rememberObject(o);
        return { value: tokenValue(o.ref), label: o.label, variant: 'neutral' };
      },
    };
  }, [talk.rememberObject, markOf]);
  // Whom the box writes to, as the boards say it; Ny fråga's says what the box is for; beside a page, what it asks about.
  const placeholder =
    place === 'conversation'
      ? (aboutPlaceholder ?? 'Skriv till assistenten')
      : place === 'pane'
        ? (aboutPlaceholder ?? 'Fråga assistenten')
        : 'Skriv din fråga';
  const pane = place === 'pane';
  const plain = talk.value.replace(/@\[[^\]]+\]/g, '').trim();
  const announced = useAddedAnnouncement(talk.chips);
  // While an answer is on its way the send button is Stoppa and the field stays open, so the person can write the next
  // question meanwhile (D36); Enter waits until the answer is written (the input empties itself on a submit, so it is
  // held back through the input's own key seam). Acting on a card's verbs still rests the whole box. While the panel's
  // question starts the conversation (WD-L5) the box waits the same way, its send button resting, and its warning says
  // why; what is typed stays.
  // Working material (D176 item 5) is handed in on Ny fråga and in a conversation's own box; Hem's line and the box
  // beside a page take no files. Without an offer nothing about files is drawn. A file on its way holds the question
  // the same way, so it goes with the file.
  const takesFiles = place === 'landing' || place === 'conversation';
  useQuery({ ...materialOfferQuery, enabled: takesFiles });
  const material = talk.material;
  const files = takesFiles && !!material.offer;
  // Files handed in for a question not sent belong to this box: leaving it lets them go (they expire at the workbench),
  // so no other box's question takes them along. A question already sent keeps its own.
  const dropMaterial = material.drop;
  useEffect(() => (takesFiles ? dropMaterial : undefined), [takesFiles, dropMaterial]);
  const sending = files && !!material.sending;
  const filesShown = files && materialShown(material);
  // The drawer opens and closes at the person's press, and opens when they hand in a file. With working material in it,
  // it also folds to its one line when the question is sent, and is drawn folded in a conversation that already has
  // material (product owner, 2026-12-13: open, it took the room the answer needs); with chips alone nothing but the
  // person moves it. What was last set is kept with the conversation it was set in, so another one starts from its own.
  const conversationId = talk.conversation?.id ?? null;
  const [drawer, setDrawer] = useState<{ of: string | null; collapsed: boolean } | null>(null);
  const collapsed =
    drawer && drawer.of === conversationId
      ? drawer.collapsed
      : filesShown && place === 'conversation' && !!conversationId;
  const setCollapsed = (to: boolean) => setDrawer({ of: conversationId, collapsed: to });
  const chipCount = pane ? 0 : talk.chips.length;
  const count = chipCount + (files ? materialCount(material) : 0);
  const handIn = async (dropped: File[]) => {
    for (const file of dropped) if (!(await material.handIn(file))) return;
    setCollapsed(false);
  };
  const holds = !!talk.pending || !!talk.waiting || sending;
  const waits = !!talk.waiting && !talk.pending;
  return (
    <ChatComposer
      value={talk.value}
      onChange={talk.setValue}
      onSubmit={text => {
        if (filesShown) setCollapsed(true);
        void talk.submit(text, from, about, thing);
      }}
      isDisabled={talk.busy && (!stoppable || !talk.pending)}
      /* While a turn runs the send button is Stop (D126 item 5); a suggestion waiting for the person's answer is no turn to stop. */
      isStopShown={stoppable && !!talk.pending && !talk.pending.offer}
      onStop={talk.stop}
      {...(pane ? { elevation: 'none' as const } : { density: 'compact' as const })}
      placeholder={placeholder}
      drawer={
        chipCount > 0 || filesShown ? (
          <Drawer
            label={drawerLabel(chipCount, filesShown, count)}
            {...(count > 0
              ? {
                  count,
                  isCollapsed: collapsed,
                  onCollapsedChange: setCollapsed,
                  // The folded line says the name the button has (`drawerLabel`).
                  collapsedSummary: <Text>{drawerLabel(chipCount, filesShown, count)}</Text>,
                }
              : {})}
          >
            {talk.chips.map(c => (
              <Chip
                key={c.ref}
                label={c.label}
                icon={glyph(c.ref)}
                onRemove={() => talk.removeChip(c.ref)}
                data-chip-remove=""
              />
            ))}
            {filesShown && <MaterialSection material={material} />}
          </Drawer>
        ) : undefined
      }
      {...(files
        ? {
            headerActions: (
              <MaterialHandIn material={material} turnRuns={!!talk.pending} onAdded={() => setCollapsed(false)} />
            ),
          }
        : {})}
      input={
        <ChatComposerInput
          handleRef={talk.input}
          // Beside a page the box is named by what it asks about: as its empty field says it, or by the name given.
          label={place === 'conversation' ? 'Svara i samtalet' : pane ? (name ?? placeholder) : 'Vad vill du göra'}
          maxRows={place === 'landing' ? 4 : 3}
          hasHistory={false}
          {...(pane ? {} : { triggers: [trigger] })}
          placeholder={placeholder}
          onKeyDown={e => {
            if (holds && e.key === 'Enter' && !e.shiftKey) e.preventDefault();
          }}
          // A file dropped or pasted into the box is handed in as one chosen with "Lägg till fil" (D176 item 5).
          {...(files && !talk.pending && !material.uploadBlocked ? { onFiles: (f: File[]) => void handIn(f) } : {})}
        />
      }
      footerActions={
        pane ? undefined : (
          <HStack gap={1} wrap="wrap">
            {/* The verbs about a card the person added with "Lägg till i samtalet", the one chip with nothing typed. */}
            {talk.chips.length === 1 && !plain && talk.verbs.length > 0 && (
              <HStack gap={1} wrap="wrap" role="group" aria-label="Om ärendet">
                {talk.verbs.map(v => (
                  <Verb
                    key={v.id}
                    size="sm"
                    variant="ghost"
                    label={v.label}
                    isDisabled={talk.busy}
                    onClick={() => talk.ask(v.label, from, about, thing)}
                  />
                ))}
              </HStack>
            )}
            <ModelMenu isDisabled={talk.busy} />
            <VisuallyHidden role="status">{announced}</VisuallyHidden>
          </HStack>
        )
      }
      sendActions={pane ? undefined : <Dictation onResult={text => talk.setValue((talk.value + ' ' + text).trim())} />}
      {...(waits || sending ? { sendButton: <ChatSendButton isDisabled /> } : {})}
      {...(talk.error
        ? { status: { type: 'error' as const, message: talk.error } }
        : waits
          ? { status: { type: 'warning' as const, message: talk.waiting! } }
          : {})}
    />
  );
}
