import { describe, expect, test } from 'bun:test';
import { EVIDENCE_INPUT_MAX, EVIDENCE_MAX } from '../../packages/contracts/src/index';
import { evidenceOf, type EvidenceRequest } from '../../apps/server/src/assistant/evidence';

/**
 * What an answer rests on, read by read (`MessageMeta.evidence`; the product owner, 2026-12-21): the pure rule that
 * makes the entries of the reads a turn asked for. One entry a request, in the order first made; the same request once;
 * a failure never in place of an answer; an input only of a read that declares its view, as a plain record short enough
 * to keep. The turn's scenarios are in `conversation.test.ts`.
 */
const day = (input: unknown, outcome?: EvidenceRequest['outcome']): EvidenceRequest => ({
  capability: 'schema.day',
  input,
  declared: true,
  ...(outcome ? { outcome } : {}),
});
const answered = (rows?: number) => (rows === undefined ? {} : { rows });
const failed = { failed: true } as const;

describe('what an answer rests on (evidenceOf)', () => {
  test('one entry a request in the order made, with its count, and the input of a read that declares its view', () => {
    expect(
      evidenceOf([
        day({ day: '2027-03-15' }, answered(3)),
        { capability: 'schema.note', input: { day: '2027-03-15' }, declared: false, outcome: answered(2) },
        day({ day: '2027-03-16' }, answered(0)),
        { capability: 'schema.text', input: {}, declared: true, outcome: answered() },
      ]),
    ).toEqual([
      { capability: 'schema.day', input: { day: '2027-03-15' }, rows: 3 },
      // An undeclared read is not drawn again from its input: it keeps none.
      { capability: 'schema.note', rows: 2 },
      { capability: 'schema.day', input: { day: '2027-03-16' }, rows: 0 },
      // A read that answers no rows keeps no count.
      { capability: 'schema.text', input: {} },
    ]);
  });

  test('an empty input is kept as {}, and a read asked without one is asked with an empty one', () => {
    expect(evidenceOf([day({}, answered(1))])).toEqual([{ capability: 'schema.day', input: {}, rows: 1 }]);
    expect(evidenceOf([day(undefined, answered(1)), day({}, answered(2))])).toEqual([
      { capability: 'schema.day', input: {}, rows: 2 },
    ]);
  });

  test('the same request made again is one entry, in its first place, whatever the order of its keys; the later answer’s count stands', () => {
    expect(
      evidenceOf([
        day({ day: '2027-03-15', unit: { id: 'u1', kind: 'unit' } }, answered(3)),
        day({ day: '2027-03-16' }, answered(1)),
        day({ unit: { kind: 'unit', id: 'u1' }, day: '2027-03-15' }, answered(4)),
      ]),
    ).toEqual([
      { capability: 'schema.day', input: { unit: { kind: 'unit', id: 'u1' }, day: '2027-03-15' }, rows: 4 },
      { capability: 'schema.day', input: { day: '2027-03-16' }, rows: 1 },
    ]);
  });

  test('a request that failed and then answered is the answer, in the failed one’s place', () => {
    expect(
      evidenceOf([
        day({ day: '2027-03-15' }, failed),
        day({ day: '2027-03-16' }, answered(1)),
        day({ day: '2027-03-15' }, answered(2)),
      ]),
    ).toEqual([
      { capability: 'schema.day', input: { day: '2027-03-15' }, rows: 2 },
      { capability: 'schema.day', input: { day: '2027-03-16' }, rows: 1 },
    ]);
  });

  test('a request that answered and then failed stays the answer', () => {
    expect(evidenceOf([day({ day: '2027-03-15' }, answered(3)), day({ day: '2027-03-15' }, failed)])).toEqual([
      { capability: 'schema.day', input: { day: '2027-03-15' }, rows: 3 },
    ]);
  });

  test('a request that only failed says so and keeps no input; it does not hide another input of the same read that answered', () => {
    expect(
      evidenceOf([
        day({ day: '2027-03-15' }, answered(3)),
        day({ day: '2027-03-17' }, failed),
        day({ day: '2027-03-17' }, failed),
      ]),
    ).toEqual([
      { capability: 'schema.day', input: { day: '2027-03-15' }, rows: 3 },
      { capability: 'schema.day', failed: true },
    ]);
  });

  test('requests of an undeclared read are told apart by their inputs, which are compared and never kept', () => {
    const note = (input: unknown, rows: number): EvidenceRequest => ({
      capability: 'schema.note',
      input,
      declared: false,
      outcome: answered(rows),
    });
    expect(evidenceOf([note({ a: 1, b: 2 }, 1), note({ a: 2 }, 5), note({ b: 2, a: 1 }, 3)])).toEqual([
      { capability: 'schema.note', rows: 3 },
      { capability: 'schema.note', rows: 5 },
    ]);
  });

  test('an input is kept only as a plain record no longer than the limit as JSON, and as a copy', () => {
    const at = (length: number) => ({ q: 'x'.repeat(length - '{"q":""}'.length) });
    expect(JSON.stringify(at(EVIDENCE_INPUT_MAX)).length).toBe(EVIDENCE_INPUT_MAX);
    const kept = { day: '2027-03-15' };
    const [first, ...rest] = evidenceOf([
      day(kept, answered(1)),
      day(at(EVIDENCE_INPUT_MAX), answered(2)),
      day(at(EVIDENCE_INPUT_MAX + 1), answered(3)),
      day(['2027-03-15'], answered(4)),
      day('2027-03-15', answered(5)),
      day(new Map([['day', '2027-03-15']]), answered(6)),
    ]);
    kept.day = 'ändrad';
    expect([first, ...rest]).toEqual([
      { capability: 'schema.day', input: { day: '2027-03-15' }, rows: 1 },
      { capability: 'schema.day', input: at(EVIDENCE_INPUT_MAX), rows: 2 },
      { capability: 'schema.day', rows: 3 },
      { capability: 'schema.day', rows: 4 },
      { capability: 'schema.day', rows: 5 },
      { capability: 'schema.day', rows: 6 },
    ]);
  });

  test('an input that cannot be written as JSON is a request of its own and keeps nothing', () => {
    const looped: Record<string, unknown> = { day: '2027-03-15' };
    looped.self = looped;
    expect(evidenceOf([day(looped, answered(1)), day(looped, answered(2))])).toEqual([
      { capability: 'schema.day', rows: 1 },
      { capability: 'schema.day', rows: 2 },
    ]);
  });

  test('a request still running has no entry, and keeps its place for when it answers', () => {
    const running = day({ day: '2027-03-15' });
    const requests = [running, day({ day: '2027-03-16' }, answered(1))];
    expect(evidenceOf(requests)).toEqual([{ capability: 'schema.day', input: { day: '2027-03-16' }, rows: 1 }]);
    running.outcome = answered(2);
    expect(evidenceOf(requests)).toEqual([
      { capability: 'schema.day', input: { day: '2027-03-15' }, rows: 2 },
      { capability: 'schema.day', input: { day: '2027-03-16' }, rows: 1 },
    ]);
  });

  test('at most EVIDENCE_MAX entries, the first ones; the request the answer’s view was read with is kept among them', () => {
    const days = Array.from({ length: EVIDENCE_MAX + 5 }, (_, i) => day({ day: `2027-03-${10 + i}` }, answered(i)));
    const all = evidenceOf(days);
    expect(all).toHaveLength(EVIDENCE_MAX);
    expect(all.at(-1)).toEqual({
      capability: 'schema.day',
      input: { day: `2027-03-${10 + EVIDENCE_MAX - 1}` },
      rows: 19,
    });
    // The view's read is past the bound: it takes the last place, after the first ones in their order.
    const viewed = evidenceOf(days, { capability: 'schema.day', input: { day: '2027-03-33' } });
    expect(viewed).toHaveLength(EVIDENCE_MAX);
    expect(viewed.slice(0, -1)).toEqual(all.slice(0, -1));
    expect(viewed.at(-1)).toEqual({ capability: 'schema.day', input: { day: '2027-03-33' }, rows: 23 });
    // Within the bound, or not among them at all, nothing moves.
    expect(evidenceOf(days, { capability: 'schema.day', input: { day: '2027-03-12' } })).toEqual(all);
    expect(evidenceOf(days, { capability: 'schema.other', input: {} })).toEqual(all);
    // A view read with an input too long to keep is still found by it, compared as the request was.
    const long = { day: '2027-04-01', q: 'x'.repeat(EVIDENCE_INPUT_MAX) };
    expect(evidenceOf([...days, day(long, answered(7))], { capability: 'schema.day', input: long }).at(-1)).toEqual({
      capability: 'schema.day',
      rows: 7,
    });
  });
});
