import { describe, expect, test } from 'bun:test';
import type { ToolEndedEntry, ToolSentEntry, ToolStore } from '../apps/server/src/modules/tools/ports';

/**
 * The tools store contract (D25, D166): one suite, two adapters. `tests/unit/tool-store.test.ts` runs it against the
 * memory adapter, `tests/db/postgres-tool-store.test.ts` against Postgres. A start's two audit rows: `tool.sent` once per
 * person, tool and operation id, and `tool.ended` once per way that start ended, however many repeats of the press are
 * written at once; each row as it was given and nothing else.
 */
export interface ToolStoreHarness {
  store: ToolStore;
  /** A subject of this run's own, `tool:<connector>:<ref>`, so the Postgres harness finds and removes its rows. */
  subject: string;
  /** The audit rows written under `subject`, oldest first. */
  rows(): Promise<Array<{ actor: string; action: string; subject: string; details: Record<string, unknown> }>>;
}
const OPERATION = '6a0f1c2e-3b4d-4e5f-8a9b-0c1d2e3f4a5b';
const OTHER = '7b1e2d3f-4c5a-4b6d-9e8f-1a2b3c4d5e6f';

export function toolStoreContract(name: string, make: () => Promise<ToolStoreHarness>) {
  const sent = (subject: string, actor = 'person:hillevi', operation = OPERATION): ToolSentEntry => ({
    actor,
    action: 'tool.sent',
    subject,
    details: { connector: 'brev', tool: 'letter', version: '2', operation },
  });
  const ended = (
    subject: string,
    how: Partial<ToolEndedEntry['details']> = {},
    actor = 'person:hillevi',
  ): ToolEndedEntry => ({
    actor,
    action: 'tool.ended',
    subject,
    details: {
      connector: 'brev',
      tool: 'letter',
      version: '2',
      operation: OPERATION,
      outcome: 'done',
      run: 'r-1',
      ms: 12,
      ...how,
    },
  });
  describe(`${name} tools store`, () => {
    test('a start is written as sent once per person, tool and operation id; a repeat writes nothing', async () => {
      const { store, subject, rows } = await make();
      expect(await store.sent(sent(subject))).toBe(true);
      expect(await store.sent(sent(subject))).toBe(false);
      expect(await rows()).toEqual([sent(subject)]);
      // Another person's press with the same id, and another press of the same person, are starts of their own.
      expect(await store.sent(sent(subject, 'person:hassan'))).toBe(true);
      expect(await store.sent(sent(subject, 'person:hillevi', OTHER))).toBe(true);
      expect((await rows()).map(r => [r.actor, r.details.operation])).toEqual([
        ['person:hillevi', OPERATION],
        ['person:hassan', OPERATION],
        ['person:hillevi', OTHER],
      ]);
    });

    test('repeats of one press written at once write one sent row', async () => {
      const { store, subject, rows } = await make();
      const written = await Promise.all(Array.from({ length: 8 }, () => store.sent(sent(subject))));
      expect(written.filter(Boolean)).toHaveLength(1);
      expect(await rows()).toEqual([sent(subject)]);
    });

    test('an ending is written once per way the start ended, the run and the code included, and kept as given', async () => {
      const { store, subject, rows } = await make();
      expect(await store.ended(ended(subject))).toBe(true);
      expect(await store.ended(ended(subject, { ms: 99 }))).toBe(false);
      // Another ending of the same press is a fact of its own: a refusal, a run with no run named, another code.
      expect(await store.ended(ended(subject, { outcome: 'unavailable', code: 'unavailable', run: undefined }))).toBe(
        true,
      );
      expect(await store.ended(ended(subject, { outcome: 'unavailable', code: 'unknown', run: undefined }))).toBe(true);
      expect(
        await store.ended(ended(subject, { outcome: 'refused', code: 'invalid', fields: 2, run: undefined })),
      ).toBe(true);
      const { run: _run, ...noRun } = ended(subject, { outcome: 'unavailable', code: 'unavailable' }).details;
      expect(await rows()).toEqual([
        ended(subject),
        { ...ended(subject), details: noRun },
        { ...ended(subject), details: { ...noRun, code: 'unknown' } },
        {
          ...ended(subject),
          details: (({ run: _r, ...rest }) => rest)(
            ended(subject, { outcome: 'refused', code: 'invalid', fields: 2 }).details,
          ),
        },
      ]);
    });

    test('repeats of one ending written at once write it once; another person is apart', async () => {
      const { store, subject, rows } = await make();
      const written = await Promise.all(Array.from({ length: 8 }, () => store.ended(ended(subject))));
      expect(written.filter(Boolean)).toHaveLength(1);
      expect(await store.ended(ended(subject, {}, 'person:hassan'))).toBe(true);
      expect((await rows()).map(r => r.actor)).toEqual(['person:hillevi', 'person:hassan']);
    });
  });
}
