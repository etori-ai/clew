import { useCallback, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConversationMaterial, MaterialItem, MaterialOffer, MaterialRef } from '@clew/contracts';
import { WORKBENCH_ITEMS_MAX, workbenchFileProblem } from '@clew/contracts/workbench';
import { useAnnounce } from '@clew/ui';
import { api } from '../../api';
import { keys } from '../../query-keys';
import { conversationMaterialQuery, materialOfferQuery, spaceMaterialQuery } from '../../queries';
import { errorMessage } from '../../query-policy';
import { FULL, UNREACHABLE, tooLargeWords } from '../../working-material';

/**
 * The files the person handed in for the question not sent yet (D176 item 5): the space the first upload answered and
 * what went into it, for the conversation they were handed in on (`at`, null before one exists). The space and refs
 * go with the question and the files stand over it in the transcript until it is answered.
 */
export interface HandedMaterial {
  at: string | null;
  space: string;
  items: MaterialRef[];
}
/** A conversation's working material as the box draws it and the question sends it (D176 item 5). */
export interface MaterialState {
  /** What the person may hand in; null when there is no workbench for them, and then nothing about files is drawn. */
  offer: MaterialOffer | null;
  /** What the conversation's working material holds now, or the space of the question not sent yet; null with none. */
  listed: ConversationMaterial | null;
  /** The working material could not be read now: said where it is listed, and nothing may be handed in meanwhile. */
  unreachable: boolean;
  /** Why the chooser, drop and paste cannot take a file right now. Text questions remain available. */
  uploadBlocked: string | null;
  handed: HandedMaterial | null;
  /** The file on its way to the workbench now. */
  sending: File | null;
  /** Why the last file was not taken, in Swedish: the browser's own check or the server's refusal. */
  problem: string | null;
  /** The field says Astryx's own reason for a file of another kind, so the last one of ours is let go of. */
  clearProblem(): void;
  /** Hands one file in. Resolves whether it was taken. */
  handIn(file: File): Promise<boolean>;
  /** Takes one item away now. Resolves null when it is gone, else the sentence that says why not. */
  remove(item: MaterialItem): Promise<string | null>;
  /**
   * A question of the conversation was answered: its read is asked again, since a turn may keep a table, and the space
   * the question went with (`sent`, null with none) is the conversation's now.
   */
  answered(conversationId: string, sent: string | null): void;
  /** Another conversation, or a new one: what was handed in for this one's next question is let go of. */
  drop(): void;
}
const never = async () => false;
export const INERT_MATERIAL: MaterialState = {
  offer: null,
  listed: null,
  unreachable: false,
  uploadBlocked: null,
  handed: null,
  sending: null,
  problem: null,
  clearProblem: () => undefined,
  handIn: never,
  remove: async () => null,
  answered: () => undefined,
  drop: () => undefined,
};
/** A cached list with one item more, or one less: what the page shows at once while the server is read again. */
const withItem = (m: ConversationMaterial | null | undefined, space: string, item: MaterialItem) =>
  m ? { ...m, items: [...m.items.filter(i => i.ref !== item.ref), item] } : { space, items: [item] };
const withoutItem = (m: ConversationMaterial | null | undefined, ref: string) =>
  m ? { ...m, items: m.items.filter(i => i.ref !== ref) } : m;

/**
 * The working material of the app's one conversation (`ConversationProvider`): the offer, which the box that takes
 * files reads (`materialOfferQuery`), the conversation's material while it has an id, or the space of the files handed
 * in before it knows one, and the person's two verbs, hand in and take away. A file goes one at a time and only between
 * turns; what it answers is drawn at once and read again. Every change is said to a screen reader as it happens.
 */
export function useMaterial(openId: string | null): MaterialState {
  const client = useQueryClient();
  const announce = useAnnounce();
  // Read by the box that takes files; here only what it read, so a page without such a box asks nothing.
  const offer = useQuery({ ...materialOfferQuery, enabled: false }).data ?? null;
  const [handed, setHanded] = useState<HandedMaterial | null>(null);
  const [sending, setSending] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const own = useQuery({ ...conversationMaterialQuery(openId ?? ''), enabled: !!offer && !!openId });
  const ownMaterial = own.data ?? null;
  // Handed in where the conversation has no material of its own yet: the space is read until a question takes it.
  const spaceKey = !ownMaterial && handed && handed.at === openId ? handed.space : null;
  const spaced = useQuery({ ...spaceMaterialQuery(spaceKey ?? ''), enabled: !!offer && !!spaceKey });
  const listed = ownMaterial ?? (spaceKey ? (spaced.data ?? null) : null);
  const unreachable =
    !!offer && ((!!openId && own.isError && !own.data) || (!!spaceKey && spaced.isError && !spaced.data));
  // An absent result while the conversation is loading does not mean it has no space. Wait for that decision
  // before the first upload. A known space remains bound while its list of items refreshes.
  const loading = !!offer && !!openId && !ownMaterial && (own.isPending || own.isFetching);
  const uploadBlocked = loading
    ? 'Vänta tills samtalets arbetsmaterial har hämtats.'
    : unreachable
      ? UNREACHABLE
      : (listed?.items.length ?? 0) >= WORKBENCH_ITEMS_MAX
        ? FULL
        : null;
  // The verbs read what is on the page as they run, not as they were made.
  const now = useRef({ openId, handed, ownMaterial, listed, uploadBlocked, offer, sending: false });
  now.current = { ...now.current, openId, handed, ownMaterial, listed, uploadBlocked, offer };

  const handIn = useCallback(
    async (file: File) => {
      const at = now.current;
      if (!at.offer || at.sending || at.uploadBlocked) return false;
      const said = workbenchFileProblem(file) ?? (file.size > at.offer.maxBytes ? tooLargeWords(at.offer) : null);
      if (said) {
        setProblem(said);
        return false;
      }
      setProblem(null);
      now.current.sending = true;
      setSending(file);
      announce(`Skickar ${file.name} …`);
      try {
        // Several files for one question share the space the first answered; a conversation with material uses its own.
        const space = at.ownMaterial?.space ?? (at.handed && at.handed.at === at.openId ? at.handed.space : undefined);
        const { space: kept, item } = await api.material.put(file, space);
        if (now.current.openId !== at.openId) return false;
        const ref: MaterialRef = { ref: item.ref, kind: item.kind, name: item.name, rows: item.rows };
        const previous = now.current.handed;
        const items = previous && previous.space === kept && previous.at === at.openId ? previous.items : [];
        // A multi-file drop can start the next upload before React renders the first response.
        const next = { at: at.openId, space: kept, items: [...items.filter(i => i.ref !== ref.ref), ref] };
        now.current.handed = next;
        setHanded(next);
        const key = at.ownMaterial && at.openId ? keys.material.conversation(at.openId) : keys.material.space(kept);
        client.setQueryData<ConversationMaterial | null>(key, m => withItem(m, kept, item));
        void client.invalidateQueries({ queryKey: key });
        announce(`${item.name} är tillagd i arbetsmaterialet.`);
        return true;
      } catch (e) {
        setProblem(errorMessage(e, 'Filen kunde inte läggas till. Försök igen.'));
        return false;
      } finally {
        now.current.sending = false;
        setSending(null);
      }
    },
    [announce, client],
  );

  const remove = useCallback(
    async (item: MaterialItem) => {
      const at = now.current;
      const space = at.listed?.space;
      if (!space) return null;
      try {
        await api.material.remove(space, item.ref);
      } catch (e) {
        return errorMessage(e, `${item.name} kunde inte tas bort. Försök igen.`);
      }
      setHanded(h => {
        if (!h || h.space !== space) return h;
        const items = h.items.filter(i => i.ref !== item.ref);
        return items.length ? { ...h, items } : null;
      });
      const shown = [...(at.openId ? [keys.material.conversation(at.openId)] : []), keys.material.space(space)];
      for (const key of shown) {
        client.setQueryData<ConversationMaterial | null>(key, m => withoutItem(m, item.ref));
        void client.invalidateQueries({ queryKey: key });
      }
      announce(`${item.name} är borttagen ur arbetsmaterialet.`);
      return null;
    },
    [announce, client],
  );

  const answered = useCallback(
    (conversationId: string, sent: string | null) => {
      if (sent) {
        setHanded(h => (h?.space === sent ? null : h));
        setProblem(null);
      }
      const key = keys.material.conversation(conversationId);
      // What the space held is the conversation's from now on: drawn at once, so the drawer does not blink, then read.
      if (sent && client.getQueryData(key) == null) {
        const held = client.getQueryData<ConversationMaterial>(keys.material.space(sent));
        if (held) client.setQueryData<ConversationMaterial | null>(key, held);
      }
      // The turn may have kept a table from a read too long for the model.
      void client.invalidateQueries({ queryKey: key });
    },
    [client],
  );
  const clearProblem = useCallback(() => setProblem(null), []);
  const drop = useCallback(() => {
    setHanded(null);
    setProblem(null);
  }, []);

  return useMemo(
    () => ({
      offer,
      listed,
      unreachable,
      uploadBlocked,
      handed,
      sending,
      problem,
      clearProblem,
      handIn,
      remove,
      answered,
      drop,
    }),
    [offer, listed, unreachable, uploadBlocked, handed, sending, problem, clearProblem, handIn, remove, answered, drop],
  );
}
