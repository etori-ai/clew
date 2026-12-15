import { describe, expect, test } from 'bun:test';
import type { EntryRecord, YearPlanStore } from '../apps/server/src/modules/yearplan/model';

/**
 * The year plan's store contract (D25, D168): one suite, two adapters. `tests/unit/year-plan-store.test.ts` runs it
 * against the memory adapter, `tests/db/postgres-year-plan-store.test.ts` against Postgres.
 */
export interface YearPlanStoreHarness {
  store: YearPlanStore;
  /** Two organisations of this run's own, so the Postgres harness finds and removes what it wrote. */
  organisations: [string, string];
  /** The audit rows this run's transactions wrote about a subject, oldest first. */
  audit(subject: string): Promise<Array<{ actor: string; action: string; details: Record<string, unknown> }>>;
}
const T1 = '2026-12-01T08:00:00.000Z';
const T2 = '2026-12-02T08:00:00.000Z';
const entry = (organisationId: string, id: string, overrides: Partial<EntryRecord> = {}): EntryRecord => ({
  id,
  organisationId,
  revision: 1,
  title: 'Löneöversyn',
  text: 'Sätt nya löner för dina medarbetare.',
  link: { label: 'Öppna löneöversynen', href: 'https://lon.example.org/oversyn' },
  time: { kind: 'yearly', month: 2, day: 1, days: 28 },
  showDaysBefore: 14,
  unitId: null,
  focus: false,
  createdAt: T1,
  updatedAt: T1,
  ...overrides,
});

export function yearPlanStoreContract(name: string, make: () => Promise<YearPlanStoreHarness>) {
  describe(`${name} year plan store`, () => {
    test('an organisation nobody has written for has no entries', async () => {
      const { store, organisations } = await make();
      expect(await store.entries(organisations[0])).toEqual([]);
      expect(await store.transaction(tx => tx.entries(organisations[0]))).toEqual([]);
    });

    test('an entry is read back as written, every kind of time, with and without text, link, unit and focus', async () => {
      const { store, organisations } = await make();
      const [org] = organisations;
      const written = [
        entry(org, `${org}-a`),
        entry(org, `${org}-b`, { text: null, link: null, time: { kind: 'date', on: '2027-03-15' }, showDaysBefore: 0 }),
        entry(org, `${org}-c`, {
          time: { kind: 'period', from: '2026-12-15', to: '2027-01-15' },
          unitId: 'unit-omsorg',
          focus: true,
        }),
        entry(org, `${org}-d`, {
          time: { kind: 'monthly', day: 31, days: 3 },
          link: { label: 'Sidan', href: '/talks' },
        }),
        entry(org, `${org}-e`, { time: { kind: 'quarterly', day: 1, days: 14 }, title: 'Uppföljning Å ä ö' }),
      ];
      await store.transaction(async tx => {
        for (const e of written) await tx.insert(e);
      });
      expect(await store.entries(org)).toEqual(written);
      expect(await store.transaction(tx => tx.entry(org, `${org}-c`))).toEqual(written[2]);
    });

    test('entries are listed by when they were written and then by id, and only their own organisation reads them', async () => {
      const { store, organisations } = await make();
      const [org, other] = organisations;
      await store.transaction(async tx => {
        await tx.insert(entry(org, `${org}-2`, { createdAt: T2, updatedAt: T2 }));
        await tx.insert(entry(org, `${org}-z`));
        await tx.insert(entry(org, `${org}-b`));
        await tx.insert(entry(other, `${other}-1`));
      });
      expect((await store.entries(org)).map(e => e.id)).toEqual([`${org}-b`, `${org}-z`, `${org}-2`]);
      expect((await store.entries(other)).map(e => e.id)).toEqual([`${other}-1`]);
      // Another organisation's entry is unknown by id, and neither changed nor removed through it.
      await store.transaction(async tx => {
        expect(await tx.entry(other, `${org}-b`)).toBeUndefined();
        await tx.update(entry(other, `${org}-b`, { title: 'Annan', revision: 2 }));
        await tx.remove(other, `${org}-z`);
      });
      expect((await store.entries(org)).map(e => [e.id, e.title, e.revision])).toEqual([
        [`${org}-b`, 'Löneöversyn', 1],
        [`${org}-z`, 'Löneöversyn', 1],
        [`${org}-2`, 'Löneöversyn', 1],
      ]);
    });

    test('an update replaces what the entry says and keeps when it was written; a removal takes it away', async () => {
      const { store, organisations } = await make();
      const [org] = organisations;
      await store.transaction(tx => tx.insert(entry(org, `${org}-a`)));
      const next = entry(org, `${org}-a`, {
        revision: 2,
        title: 'Lönesamtal',
        text: null,
        link: null,
        time: { kind: 'period', from: '2027-03-01', to: '2027-03-31' },
        showDaysBefore: 30,
        unitId: 'unit-skola',
        updatedAt: T2,
      });
      await store.transaction(tx => tx.update({ ...next, createdAt: T2 }));
      expect(await store.entries(org)).toEqual([next]);
      await store.transaction(tx => tx.remove(org, `${org}-a`));
      expect(await store.entries(org)).toEqual([]);
    });

    test('a transaction that throws leaves neither the entry nor its audit row', async () => {
      const { store, organisations, audit } = await make();
      const [org] = organisations;
      const subject = `yearplan:entry:${org}-a`;
      await expect(
        store.transaction(async tx => {
          await tx.lock(org);
          await tx.insert(entry(org, `${org}-a`));
          await tx.audit({
            actor: 'person:mikael',
            action: 'yearplan.entry.created',
            subject,
            details: { revision: 1 },
          });
          throw new Error('no');
        }),
      ).rejects.toThrow('no');
      expect(await store.entries(org)).toEqual([]);
      expect(await audit(subject)).toEqual([]);
      await store.transaction(async tx => {
        await tx.lock(org);
        await tx.insert(entry(org, `${org}-a`));
        await tx.audit({ actor: 'person:mikael', action: 'yearplan.entry.created', subject, details: { revision: 1 } });
      });
      expect(await audit(subject)).toEqual([
        { actor: 'person:mikael', action: 'yearplan.entry.created', details: { revision: 1 } },
      ]);
    });

    test('two transactions that take the lock run one after the other', async () => {
      const { store, organisations } = await make();
      const [org] = organisations;
      const add = (id: string) =>
        store.transaction(async tx => {
          await tx.lock(org);
          const count = (await tx.entries(org)).length;
          await new Promise(resolve => setTimeout(resolve, 20));
          await tx.insert(entry(org, id, { revision: count + 1 }));
        });
      await Promise.all([add(`${org}-a`), add(`${org}-b`)]);
      expect((await store.entries(org)).map(e => e.revision).sort()).toEqual([1, 2]);
    });
  });
}
