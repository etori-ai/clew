import { describe, expect, test } from 'bun:test';
import type { FavouriteCard } from '@clew/contracts/entrances';
import { ApiError } from '../src/api-error';
import {
  NOT_STARRABLE,
  starKey,
  starRefusal,
  starSender,
  NO_VISIT,
  startEntries,
  visitWith,
  withFavourite,
  withoutFavourite,
  withStar,
  type StarSent,
} from '../src/favourites';
import { qualifiers } from '../src/components/hem/my-tools';

const card = (entrance: string, ref: string): FavouriteCard => ({
  kind: 'link',
  key: ref,
  ref,
  order: 0,
  address: `https://example.se/${ref}`,
  name: ref,
  entrance,
  entranceName: entrance,
  position: 0,
});

describe('a star is drawn before the server answers, and put back alone when it refuses', () => {
  test('a new star is the last in the order starred, and a star taken away goes, whatever else is starred', () => {
    expect(withStar(['a', 'b'], 'c', true)).toEqual(['a', 'b', 'c']);
    // Starred again, it moves to the end: the order is the order starred.
    expect(withStar(['a', 'b'], 'a', true)).toEqual(['b', 'a']);
    expect(withStar(['a', 'b'], 'a', false)).toEqual(['b']);
    // Taking away a star that is not there changes nothing, as the server answers it.
    expect(withStar(['a'], 'x', false)).toEqual(['a']);
  });

  test('Start’s card taken away remembers its place, and a refusal puts it back there, never twice', () => {
    const items = [card('chef', 'a'), card('chef', 'b'), card('hr', 'b')];
    const { items: left, removed } = withoutFavourite(items, 'chef', 'b');
    expect(left.map(i => `${i.entrance}/${i.ref}`)).toEqual(['chef/a', 'hr/b']);
    expect(removed?.at).toBe(1);
    expect(withFavourite(left, removed!.card, removed!.at).map(i => `${i.entrance}/${i.ref}`)).toEqual([
      'chef/a',
      'chef/b',
      'hr/b',
    ]);
    expect(withFavourite(items, card('chef', 'a'))).toHaveLength(3);
    expect(withFavourite(left, card('chef', 'c')).at(-1)?.ref).toBe('c');
    expect(withoutFavourite(items, 'chef', 'x').removed).toBeNull();
  });

  test('a star is said per thing in an entrance; a thing gone is said in words, never as an unknown address', () => {
    expect(starKey('chef', 'view:a')).not.toBe(starKey('hr', 'view:a'));
    expect(starRefusal(new ApiError(404, 'Okänd adress.'))).toBe(NOT_STARRABLE);
    expect(starRefusal(new ApiError(400, 'Du kan ha högst 24 i Mina verktyg.'))).toBe(
      'Du kan ha högst 24 i Mina verktyg.',
    );
  });
});

/** A request the test answers itself, in the order it chooses. */
function deferred() {
  let answer!: (starred: string[]) => void;
  let refuse!: (error: unknown) => void;
  const promise = new Promise<string[]>((resolve, reject) => {
    answer = resolve;
    refuse = reject;
  });
  return { promise, answer, refuse };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

describe('one request per star at a time (the review of 2026-12-04)', () => {
  test('a second press while the first is on its way is sent after it, with the latest state wanted', async () => {
    const asked: Array<{ key: string; on: boolean; request: ReturnType<typeof deferred> }> = [];
    const outcomes: StarSent[] = [];
    const sender = starSender(
      (key, on) => {
        const request = deferred();
        asked.push({ key, on, request });
        return request.promise;
      },
      (_key, outcome) => outcomes.push(outcome),
    );
    const done = sender.want('k', true);
    void sender.want('k', false);
    void sender.want('k', true);
    void sender.want('k', false);
    await tick();
    // One request on its way, never two at once.
    expect(asked.map(a => a.on)).toEqual([true]);
    expect(sender.wanted().get('k')).toBe(false);
    asked[0]!.request.answer(['k']);
    await tick();
    // The latest state wanted goes once the first has answered; the first's answer is not written over it.
    expect(asked.map(a => a.on)).toEqual([true, false]);
    expect(outcomes).toEqual([{ ok: true, on: true, starred: ['k'], settled: false }]);
    asked[1]!.request.answer([]);
    await done;
    expect(outcomes.at(-1)).toEqual({ ok: true, on: false, starred: [], settled: true });
    expect(sender.wanted().size).toBe(0);
  });

  test('pressed back to what the server has while it answers, nothing more is sent; a refusal ends the run', async () => {
    const asked: Array<{ on: boolean; request: ReturnType<typeof deferred> }> = [];
    const outcomes: StarSent[] = [];
    const sender = starSender(
      (_key, on) => {
        const request = deferred();
        asked.push({ on, request });
        return request.promise;
      },
      (_key, outcome) => outcomes.push(outcome),
    );
    const first = sender.want('k', true);
    void sender.want('k', false);
    void sender.want('k', true);
    asked[0]!.request.answer(['k']);
    await first;
    expect(asked).toHaveLength(1);
    expect(outcomes).toEqual([{ ok: true, on: true, starred: ['k'], settled: true }]);
    const second = sender.want('k', false);
    void sender.want('k', true);
    asked[1]!.request.refuse(new Error('nej'));
    await second;
    expect(asked).toHaveLength(2);
    expect(outcomes.at(-1)).toMatchObject({ ok: false, on: false });
  });
});

describe('one thing starred in two entrances (the review of 2026-12-04)', () => {
  test('each is told apart by the entrance it is from; a name that is alone is not', () => {
    expect(
      qualifiers([
        { name: 'Telefonbok', entranceName: 'Chef' },
        { name: 'Utskick', entranceName: 'Chef' },
        { name: 'Telefonbok', entranceName: 'Rektor' },
      ]),
    ).toEqual(['Chef', null, 'Rektor']);
  });
});

describe('Start drawn once from the first answer, its pending tools from the sources (the split of 2026-12-04)', () => {
  const pending = (entrance: string, ref: string, position: number) => ({
    pending: true as const,
    entrance,
    entranceName: entrance,
    position,
    ref,
    kind: 'assistant' as const,
  });
  const items = [card('chef', 'a'), pending('chef', 'hr', 1), card('chef', 'c'), pending('chef', 'guide', 3)];
  const shape = (entries: ReturnType<typeof startEntries>) =>
    entries.map(e => ('card' in e ? `card:${e.card.ref}` : `loading:${e.loading.ref}`));
  test('a pending one is a loading tile in its place while its source is asked', () => {
    expect(shape(startEntries(items, 'reading'))).toEqual(['card:a', 'loading:hr', 'card:c', 'loading:guide']);
  });
  test('then its card in the same place, and one the sources did not answer leaves its place', () => {
    expect(shape(startEntries(items, { cards: [card('chef', 'hr')] }))).toEqual(['card:a', 'card:hr', 'card:c']);
  });
  test('a read that failed takes the pending tiles away and keeps every card', () => {
    expect(shape(startEntries(items, 'failed'))).toEqual(['card:a', 'card:c']);
    expect(shape(startEntries([card('chef', 'a')], null))).toEqual(['card:a']);
  });
});

describe('a card whose star is taken away stays until the person leaves Start (the product owner, 2026-12-05)', () => {
  const tile = (ref: string) => ({
    loading: {
      pending: true as const,
      entrance: 'chef',
      entranceName: 'Chef',
      position: 9,
      ref,
      kind: 'assistant' as const,
    },
  });
  const drawn = (visit: ReturnType<typeof visitWith>) =>
    visit.order.map(key => {
      const entry = visit.drawn.get(key)!;
      return 'card' in entry ? `card:${entry.card.ref}` : `loading:${entry.loading.ref}`;
    });
  test('a card unstarred here keeps its place; a new one comes last; the next visit starts afresh', () => {
    let visit = visitWith(NO_VISIT, [
      { card: card('chef', 'a') },
      { card: card('chef', 'b') },
      { card: card('chef', 'c') },
    ]);
    // `b`'s star taken away: the read no longer lists it, and it stays where it was.
    visit = visitWith(
      visit,
      [{ card: card('chef', 'a') }, { card: card('chef', 'c') }],
      new Set([starKey('chef', 'b')]),
    );
    expect(drawn(visit)).toEqual(['card:a', 'card:b', 'card:c']);
    // Starred again, it is last in the read, and still in its place here; a thing starred elsewhere comes last.
    visit = visitWith(visit, [
      { card: card('chef', 'a') },
      { card: card('chef', 'c') },
      { card: card('chef', 'b') },
      { card: card('hr', 'd') },
    ]);
    expect(drawn(visit)).toEqual(['card:a', 'card:b', 'card:c', 'card:d']);
    expect(drawn(visitWith(NO_VISIT, [{ card: card('chef', 'a') }]))).toEqual(['card:a']);
  });
  test('a missing link disappears even if the same reference was unstarred here in another entrance', () => {
    const visit = visitWith(NO_VISIT, [{ card: card('chef', 'link') }, { card: card('hr', 'link') }]);
    const next = visitWith(visit, [], new Set([starKey('hr', 'link')]));
    expect(next.order).toEqual([starKey('hr', 'link')]);
    expect(next.drawn.has(starKey('chef', 'link'))).toBe(false);
  });
  test('a loading tile becomes its card in place, or leaves when the sources had none for it; a card never goes back to loading', () => {
    let visit = visitWith(NO_VISIT, [{ card: card('chef', 'a') }, tile('hr'), tile('guide')]);
    visit = visitWith(visit, [{ card: card('chef', 'a') }, { card: card('chef', 'hr') }]);
    expect(drawn(visit)).toEqual(['card:a', 'card:hr']);
    visit = visitWith(visit, [{ card: card('chef', 'a') }, tile('hr')]);
    expect(drawn(visit)).toEqual(['card:a', 'card:hr']);
  });
});
