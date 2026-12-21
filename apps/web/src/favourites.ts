import { useCallback, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { EntranceReading, FavouriteCard, FavouritePending, FavouritesAnswer } from '@clew/contracts/entrances';
import { useAnnounce } from '@clew/ui';
import { api, ApiError } from './api';
import { keys } from './query-keys';
import { errorMessage } from './query-policy';

/**
 * A person's stars ("Mina verktyg", the canvas's Favoriter): a thing of an entrance starred on its card, and the starred
 * things on Start. A star is drawn before the server answers (D33, D64: the reader's read says `starred`, Start's read
 * lists the cards), said at once, and put back where it was, with why said in its card, when the server refuses it.
 */
export const STARRED = 'Tillagd i Mina verktyg';
export const UNSTARRED = 'Borttagen från Mina verktyg';
/** Said in the card when the thing can no longer be starred: it is not placed in the entrance any more, or not the person's. */
export const NOT_STARRABLE = 'Det här finns inte längre i ingången.';
const FAILED = 'Stjärnan kunde inte sparas. Försök igen.';

/** One of Start's starred things as its read lists it: a card, or one whose source is still being asked. */
export type FavouriteItem = FavouritesAnswer['items'][number];

/** The stars of one entrance with one of them set or taken away, in the order starred: a new star is the last. */
export function withStar(starred: readonly string[], ref: string, on: boolean): string[] {
  const without = starred.filter(r => r !== ref);
  return on ? [...without, ref] : without;
}
/** Where a star is said: one thing in one entrance. */
export const starKey = (entrance: string, ref: string) => `${entrance}\n${ref}`;
/** The starred cards with one taken away, and where it stood, so a refusal puts it back in its place. */
export function withoutFavourite(
  items: readonly FavouriteItem[],
  entrance: string,
  ref: string,
): { items: FavouriteItem[]; removed: { card: FavouriteItem; at: number } | null } {
  const at = items.findIndex(i => i.entrance === entrance && i.ref === ref);
  if (at < 0) return { items: [...items], removed: null };
  return { items: [...items.slice(0, at), ...items.slice(at + 1)], removed: { card: items[at]!, at } };
}
/** The starred cards with one put (back) at a place, never twice. A card put last takes the next place in the order. */
export function withFavourite(
  items: readonly FavouriteItem[],
  card: FavouriteItem,
  at = items.length,
): FavouriteItem[] {
  if (items.some(i => i.entrance === card.entrance && i.ref === card.ref)) return [...items];
  const place = Math.max(0, Math.min(at, items.length));
  const placed = place === items.length ? { ...card, position: Math.max(-1, ...items.map(i => i.position)) + 1 } : card;
  return [...items.slice(0, place), placed, ...items.slice(place)];
}
/** What Start draws for one starred thing: its card, or the tiles' loading shape while its source is asked. */
export type StartEntry = { card: FavouriteCard } | { loading: FavouritePending };
/**
 * Start's starred things in the order starred (the split of 2026-12-04): every card of the first answer, and each one it
 * left pending as a loading tile while its source is asked (`reading`), the card the sources' answer gives it once it
 * has answered (`{ cards }`), matched by its entrance and reference, or nothing when that answer has none for it or the
 * read failed. `null`: the first answer left nothing pending.
 */
export function startEntries(
  items: readonly FavouriteItem[],
  sources: { cards: readonly FavouriteCard[] } | 'reading' | 'failed' | null,
): StartEntry[] {
  return items.flatMap((item): StartEntry[] => {
    if (!('pending' in item)) return [{ card: item }];
    if (sources === 'reading') return [{ loading: item }];
    if (sources === null || sources === 'failed') return [];
    const found = sources.cards.find(c => c.entrance === item.entrance && c.ref === item.ref);
    return found ? [{ card: found }] : [];
  });
}
/** One of Start's entries by its entrance and reference: what a visit keeps it by. */
export const entryKey = (entry: StartEntry) => {
  const thing = 'card' in entry ? entry.card : entry.loading;
  return starKey(thing.entrance, thing.ref);
};
/**
 * What Start has drawn during one visit, in the order first drawn (the product owner, 2026-12-05: a card whose star is
 * taken away "får stå kvar tills man lämnar"). Kept by the page for as long as it is open, never in the query cache, so
 * a star taken away here can be put back until the person leaves. The next visit starts afresh.
 */
export interface StartVisit {
  order: readonly string[];
  drawn: ReadonlyMap<string, StartEntry>;
}
export const NO_VISIT: StartVisit = { order: [], drawn: new Map() };
/**
 * The visit with what the stars read now: a thing seen for the first time is drawn last; a card keeps its place, with
 * what the newest read says of it. A missing card stays only if the person took its star away here. Otherwise a
 * missing card, like a loading tile the sources did not answer for, leaves its place (D170).
 */
export function visitWith(
  visit: StartVisit,
  entries: readonly StartEntry[],
  unstarred?: ReadonlySet<string>,
): StartVisit {
  const live = new Map(entries.map(entry => [entryKey(entry), entry]));
  const drawn = new Map(visit.drawn);
  const order: string[] = [];
  for (const key of visit.order) {
    const was = drawn.get(key)!;
    const now = live.get(key);
    if (now && ('card' in now || 'loading' in was)) drawn.set(key, now);
    if (!now && ('loading' in was || !unstarred?.has(key))) {
      drawn.delete(key);
      continue;
    }
    order.push(key);
  }
  for (const [key, entry] of live)
    if (!drawn.has(key)) {
      drawn.set(key, entry);
      order.push(key);
    }
  return { order, drawn };
}
/** Why a star could not be changed, in words for the card: the thing gone is no "Okänd adress". */
export function starRefusal(error: unknown): string {
  if (error instanceof ApiError && error.status === 404) return NOT_STARRABLE;
  return errorMessage(error, FAILED);
}

/** What one star's request came to: the server's stars in that entrance after it, or its refusal. */
export type StarSent =
  { ok: true; on: boolean; starred: string[]; settled: boolean } | { ok: false; on: boolean; error: unknown };
/**
 * One request per star at a time (the review of 2026-12-04): a press while the star's request is on its way is not sent
 * beside it, where the two could be applied in the other order, but remembered, and once the request has answered the
 * latest state wanted is sent, unless it is what the server now has. `send` asks the server; `sent` is told each
 * request's outcome, `settled` when nothing more is wanted for the star. A refusal ends the star's run: what it was
 * pressed to after the refused request is not sent. Resolves once the star's run has ended.
 */
export function starSender(
  send: (key: string, on: boolean) => Promise<string[]>,
  sent: (key: string, outcome: StarSent) => void,
) {
  const runs = new Map<string, { wanted: boolean; done: Promise<void> }>();
  return {
    want(key: string, on: boolean): Promise<void> {
      const running = runs.get(key);
      if (running) {
        running.wanted = on;
        return running.done;
      }
      const run = { wanted: on, done: Promise.resolve() };
      runs.set(key, run);
      run.done = (async () => {
        let held: boolean | null = null;
        try {
          while (held !== run.wanted) {
            const now: boolean = run.wanted;
            try {
              const starred = await send(key, now);
              held = now;
              sent(key, { ok: true, on: now, starred, settled: run.wanted === now });
            } catch (error) {
              sent(key, { ok: false, on: now, error });
              return;
            }
          }
        } finally {
          runs.delete(key);
        }
      })();
      return run.done;
    },
    /** The state wanted for each star whose run is on: what a read of the server's stars is drawn under. */
    wanted(): ReadonlyMap<string, boolean> {
      return new Map([...runs].map(([key, run]) => [key, run.wanted]));
    },
  };
}

/** One thing to star: the entrance it is in, its reference there, and the card Start draws it with. */
export interface StarTarget {
  entrance: string;
  ref: string;
  /** Start's card for the thing, put among Start's stars at once when it is starred elsewhere. */
  card?: FavouriteCard | undefined;
}
/** Every change of a star, so the last one to answer reads Start's stars once (`isMutating`). */
const STAR = ['entrances', 'star'] as const;

/**
 * Sets one star and says it (`PUT /api/favourites`). The entrance's read and Start's list show the change at once; a
 * change on its way is never drawn over by a read that answers meanwhile, since each change cancels the reads of the
 * caches it draws in. One request per star at a time (`starSender`): the answer's stars in that entrance are written into
 * the entrance's read once nothing more is wanted for the star, with every other star still on its way kept as wanted.
 * A refusal takes back this star alone, never another changed meanwhile, and its reason is said where the card is
 * (`refusals`, by `starKey`) until the star is pressed again. Once the last change has answered, Start's list is read
 * again. Never rejects.
 */
export function useStars(): {
  set: (target: StarTarget, on: boolean) => Promise<void>;
  refusals: Readonly<Record<string, string>>;
  unstarred: ReadonlySet<string>;
} {
  const client = useQueryClient();
  const announce = useAnnounce();
  const [refusals, setRefusals] = useState<Readonly<Record<string, string>>>({});
  // Only cards unstarred on this visit to Start can outlive their absence from the server's list.
  const unstarred = useRef(new Set<string>());
  // A mutation, so the change stream's notice for the write waits for its answer (`changeNotices`), as for every write.
  const { mutateAsync } = useMutation<string[], unknown, { entrance: string; ref: string; on: boolean }>({
    mutationKey: STAR,
    mutationFn: async ({ entrance, ref, on }) => (await api.favourites.star({ entrance, ref, starred: on })).starred,
  });
  const refuse = useCallback((key: string, message: string | null) => {
    setRefusals(({ [key]: _was, ...rest }) => (message ? { ...rest, [key]: message } : rest));
  }, []);
  // What each star's key names, and where Start's card stood when it was taken away, for a refusal to put it back.
  const targets = useRef(
    new Map<string, { entrance: string; ref: string; removed: { card: FavouriteItem; at: number } | null }>(),
  );
  const sender = useRef<ReturnType<typeof starSender> | null>(null);
  if (!sender.current)
    sender.current = starSender(
      (key, on) => {
        const { entrance, ref } = targets.current.get(key)!;
        return mutateAsync({ entrance, ref, on });
      },
      (key, outcome) => {
        const target = targets.current.get(key)!;
        const reading = keys.entrances.one(target.entrance);
        if (outcome.ok) {
          if (!outcome.settled) return;
          if (outcome.on) unstarred.current.delete(key);
          // The server's stars in the entrance, with every other star still on its way drawn as it is wanted.
          let starred = outcome.starred;
          for (const [other, wanted] of sender.current!.wanted()) {
            const at = targets.current.get(other);
            if (other !== key && at?.entrance === target.entrance) starred = withStar(starred, at.ref, wanted);
          }
          client.setQueryData<EntranceReading>(reading, r => r && { ...r, starred });
          return;
        }
        // This star alone is put back as the server still has it: a change of another star meanwhile stays.
        if (!outcome.on || (outcome.error instanceof ApiError && outcome.error.status === 404))
          unstarred.current.delete(key);
        client.setQueryData<EntranceReading>(
          reading,
          r => r && { ...r, starred: withStar(r.starred, target.ref, !outcome.on) },
        );
        const back = target.removed;
        client.setQueryData<FavouritesAnswer>(keys.entrances.favourites, list => {
          if (!list) return list;
          if (outcome.on) return { ...list, items: withoutFavourite(list.items, target.entrance, target.ref).items };
          return back ? { ...list, items: withFavourite(list.items, back.card, back.at) } : list;
        });
        refuse(key, starRefusal(outcome.error));
      },
    );
  const set = useCallback(
    async ({ entrance, ref, card }: StarTarget, on: boolean): Promise<void> => {
      const key = starKey(entrance, ref);
      const reading = keys.entrances.one(entrance);
      const favourites = keys.entrances.favourites;
      refuse(key, null);
      await Promise.all([
        client.cancelQueries({ queryKey: reading, exact: true }),
        client.cancelQueries({ queryKey: favourites, exact: true }),
      ]);
      client.setQueryData<EntranceReading>(reading, r => r && { ...r, starred: withStar(r.starred, ref, on) });
      let removed: { card: FavouriteItem; at: number } | null = null;
      if (card && !on) unstarred.current.add(key);
      client.setQueryData<FavouritesAnswer>(favourites, list => {
        if (!list) return list;
        if (on) return card ? { ...list, items: withFavourite(list.items, card) } : list;
        const next = withoutFavourite(list.items, entrance, ref);
        removed = next.removed;
        return { ...list, items: next.items };
      });
      const known = targets.current.get(key);
      targets.current.set(key, { entrance, ref, removed: removed ?? known?.removed ?? null });
      announce(on ? STARRED : UNSTARRED);
      await sender.current!.want(key, on);
      // The last change to answer reads Start's stars again, once.
      if (client.isMutating({ mutationKey: STAR }) === 0)
        void client.invalidateQueries({ queryKey: favourites, exact: true });
    },
    [client, announce, refuse],
  );
  return { set, refusals, unstarred: unstarred.current };
}
