import { describe, expect, test } from 'bun:test';
import type { EntranceDocument } from '@clew/contracts/entrances';
import { FAVOURITES_MAX } from '@clew/contracts/entrances';
import type { EntranceRecord, EntranceStar, EntranceStore } from '../apps/server/src/modules/entrances/ports';
import { everyBlockPage } from './entrance-page-fixture';

/**
 * The entrance store contract (D25, D165): one suite, two adapters. `tests/unit/entrance-store.test.ts` runs it against
 * the memory adapter, `tests/db/postgres-entrance-store.test.ts` against Postgres.
 */
export interface EntranceStoreHarness {
  store: EntranceStore;
  /** A name of this run's own for an id or an address name, so the Postgres harness finds and removes its rows. */
  own(name: string): string;
  /** A person of the installation, made for this run and active, whose id a star may name. */
  person(name: string): Promise<string>;
  /** The person deactivated, as the directory's push does. */
  deactivate(person: string): Promise<void>;
  /** The audit rows this store's transactions wrote about the subject, oldest first. */
  audit(subject: string): Promise<Array<{ actor: string; action: string; subject: string; details: unknown }>>;
}
const T = '2026-12-02T08:00:00.000Z';
const T2 = '2026-12-02T09:30:00.000Z';
/** A document with every kind of item, audiences of every shape and texts that need escaping. */
const full: EntranceDocument = {
  name: 'Kommunikation',
  line: 'Verktyg, vägledning och svar på dina frågor – "när du ska kommunicera".',
  audience: { mode: 'selected', units: ['unit-kommunikation'], groups: ['ad:kommunikatorer'], roles: ['manager'] },
  views: [
    {
      key: 'medarbetare',
      name: 'Medarbetare',
      opensFirstFor: { mode: 'all' },
      sections: [
        {
          key: 'planera',
          heading: 'Planera',
          line: 'Förstå behovet och lägg upp arbetet.',
          items: [
            { kind: 'view', key: 'telefonbok', capability: 'phonebook.search', line: 'Hitta en kollega.' },
            { kind: 'figure', key: 'sjuk', connector: 'qlik', area: 'sickleave' },
            { kind: 'assistant', key: 'klarsprak', id: 'eneo:plain-language', line: 'Skriver om text.' },
            { kind: 'action', key: 'tillbud', capability: 'incidents.report' },
            {
              kind: 'link',
              key: 'media',
              address: 'https://kompetens.example.se/kurs?id=7&lang=sv',
              name: 'När media hör av sig',
              line: 'En kort utbildning.',
            },
          ],
        },
      ],
    },
    {
      key: 'kommunikator',
      name: 'Kommunikatör',
      opensFirstFor: { mode: 'selected', groups: ['ad:kommunikatorer'] },
      sections: [],
    },
  ],
};
/** A star as the store keeps it. */
const star = (person: string, entrance: string, ref: string, starredAt = T): EntranceStar => ({
  person,
  entrance,
  ref,
  starredAt,
});
const record = (id: string, slug: string, overrides: Partial<EntranceRecord> = {}): EntranceRecord => ({
  id,
  slug,
  draft: full,
  draftRevision: 1,
  published: null,
  publishedRevision: null,
  editors: { mode: 'selected', units: ['unit-kommunikation'] },
  publishKept: false,
  createdAt: T,
  updatedAt: T,
  publishedAt: null,
  ...overrides,
});

export function entranceStoreContract(name: string, make: () => Promise<EntranceStoreHarness>) {
  describe(`${name} entrance store`, () => {
    test('an entrance nobody made reads as nothing, inside a transaction and out', async () => {
      const { store, own } = await make();
      expect(await store.read(own('ingen'))).toBeUndefined();
      expect(await store.transaction(tx => tx.read(own('ingen')))).toBeUndefined();
    });

    test('an entrance is read back as written, every kind of item and audience included, with its audit row', async () => {
      const { store, own, audit } = await make();
      const made = record(own('a'), own('kommunikation'));
      expect(
        await store.transaction(async tx => {
          const inserted = await tx.insert(made);
          await tx.audit({
            actor: 'person:mikael',
            action: 'entrance.create',
            subject: 'entrance:' + made.id,
            details: { slug: made.slug, revision: 1 },
          });
          return inserted;
        }),
      ).toBe(true);
      expect(await store.read(made.slug)).toEqual(made);
      expect(await store.transaction(tx => tx.read(made.slug))).toEqual(made);
      expect((await store.list()).filter(r => r.id === made.id)).toEqual([made]);
      expect((await audit('entrance:' + made.id)).map(a => [a.actor, a.action, a.details])).toEqual([
        ['person:mikael', 'entrance.create', { slug: made.slug, revision: 1 }],
      ]);
    });

    test('a published document, its revision and its time are kept beside the draft, and a write replaces the row', async () => {
      const { store, own } = await make();
      const made = record(own('b'), own('chef'));
      await store.transaction(tx => tx.insert(made));
      const { line: _line, ...unlined } = full;
      const draft: EntranceDocument = { ...unlined, name: 'Chef', views: [] };
      const published = {
        ...made,
        draft,
        draftRevision: 3,
        published: full,
        publishedRevision: 2,
        publishedAt: T2,
        updatedAt: T2,
        editors: { mode: 'all' as const },
        publishKept: true,
      };
      await store.transaction(tx => tx.write(published));
      expect(await store.read(made.slug)).toEqual(published);
    });

    test('an address name is taken once: a second insert of it writes nothing and says so', async () => {
      const { store, own } = await make();
      const slug = own('utveckling');
      expect(await store.transaction(tx => tx.insert(record(own('c1'), slug)))).toBe(true);
      expect(
        await store.transaction(tx => tx.insert(record(own('c2'), slug, { draft: { ...full, name: 'Annan' } }))),
      ).toBe(false);
      expect((await store.read(slug))?.id).toBe(own('c1'));
      expect((await store.list()).filter(r => r.slug === slug)).toHaveLength(1);
    });

    test('a removed entrance is gone, and its address name may be taken again', async () => {
      const { store, own } = await make();
      const slug = own('borta');
      await store.transaction(tx => tx.insert(record(own('d1'), slug)));
      await store.transaction(tx => tx.remove(own('d1')));
      expect(await store.read(slug)).toBeUndefined();
      expect(await store.transaction(tx => tx.insert(record(own('d2'), slug)))).toBe(true);
      expect((await store.read(slug))?.id).toBe(own('d2'));
    });

    test('a transaction that throws leaves neither the change nor its audit row', async () => {
      const { store, own, audit } = await make();
      const made = record(own('e'), own('kvar'));
      await store.transaction(tx => tx.insert(made));
      await expect(
        store.transaction(async tx => {
          await tx.write({ ...made, draftRevision: 2, draft: { ...full, name: 'Ändrad' } });
          await tx.insert(record(own('e2'), own('ny')));
          await tx.audit({
            actor: 'person:mikael',
            action: 'entrance.change',
            subject: 'entrance:' + made.id,
            details: {},
          });
          throw new Error('refused');
        }),
      ).rejects.toThrow('refused');
      expect(await store.read(made.slug)).toEqual(made);
      expect(await store.read(own('ny'))).toBeUndefined();
      expect(await audit('entrance:' + made.id)).toEqual([]);
    });

    test('two changes of one entrance at once run one after the other, so a revision is never reused', async () => {
      const { store, own } = await make();
      const made = record(own('f'), own('samtidigt'));
      await store.transaction(tx => tx.insert(made));
      const change = () =>
        store.transaction(async tx => {
          const current = (await tx.read(made.slug))!;
          await new Promise(resolve => setTimeout(resolve, 5));
          await tx.write({ ...current, draftRevision: current.draftRevision + 1 });
          return current.draftRevision + 1;
        });
      expect((await Promise.all([change(), change(), change()])).sort()).toEqual([2, 3, 4]);
      expect((await store.read(made.slug))?.draftRevision).toBe(4);
    });

    test('who keeps each entrance is read without its documents, by address name, and follows a write', async () => {
      const { store, own } = await make();
      const kept = record(own('h1'), own('beta'), {
        editors: { mode: 'selected', groups: ['ad:hr'], roles: ['manager'] },
      });
      await store.transaction(tx => tx.insert(record(own('h2'), own('alfa'))));
      await store.transaction(tx => tx.insert(kept));
      const mine = async () => (await store.editors()).filter(r => [own('h1'), own('h2')].includes(r.id));
      expect(await mine()).toEqual([
        { id: own('h2'), slug: own('alfa'), editors: { mode: 'selected', units: ['unit-kommunikation'] } },
        { id: own('h1'), slug: own('beta'), editors: { mode: 'selected', groups: ['ad:hr'], roles: ['manager'] } },
      ]);
      for (const row of await mine()) expect(Object.keys(row).sort()).toEqual(['editors', 'id', 'slug']);
      await store.transaction(tx => tx.write({ ...kept, editors: { mode: 'selected', units: ['unit-hr'] } }));
      expect((await mine()).find(r => r.id === own('h1'))?.editors).toEqual({ mode: 'selected', units: ['unit-hr'] });
    });

    test('a document with guidance pages, every kind of block and a page item included, is read back as written', async () => {
      const { store, own } = await make();
      const page = everyBlockPage();
      const withPages: EntranceDocument = {
        ...full,
        views: [
          ...full.views,
          {
            key: 'sidor',
            name: 'Sidor',
            opensFirstFor: { mode: 'all' },
            sections: [
              {
                key: 'vagledning',
                heading: 'Vägledning',
                items: [{ kind: 'page', key: 'till-sidan', page: page.key }],
              },
            ],
          },
        ],
        pages: [page],
      };
      const made = record(own('p'), own('sidor'), {
        draft: withPages,
        published: withPages,
        publishedRevision: 1,
        publishedAt: T,
      });
      await store.transaction(tx => tx.insert(made));
      expect(await store.read(made.slug)).toEqual(made);
      expect((await store.list()).find(r => r.id === made.id)).toEqual(made);
    });

    test("a reader's listing reads the published name, line and audience alone, and null for one not published", async () => {
      const { store, own } = await make();
      const { line: _line, ...unlined } = full;
      await store.transaction(async tx => {
        await tx.insert(record(own('l1'), own('l-utkast')));
        await tx.insert(
          record(own('l2'), own('l-publicerad'), {
            published: { ...full, pages: [everyBlockPage()] },
            draftRevision: 3,
            publishedRevision: 3,
            publishedAt: T,
          }),
        );
        await tx.insert(
          record(own('l3'), own('l-utan-rad'), {
            published: { ...unlined, name: 'Chef' },
            publishedRevision: 1,
            publishedAt: T,
          }),
        );
      });
      const mine = (await store.listing()).filter(r => [own('l1'), own('l2'), own('l3')].includes(r.id));
      // Who keeps each comes with it, for what the overview says the person has of it.
      const editors = { mode: 'selected' as const, units: ['unit-kommunikation'] };
      expect(mine).toEqual([
        {
          id: own('l2'),
          slug: own('l-publicerad'),
          editors,
          published: { name: full.name, line: full.line, audience: full.audience, revision: 3 },
        },
        {
          id: own('l3'),
          slug: own('l-utan-rad'),
          editors,
          published: { name: 'Chef', audience: full.audience, revision: 1 },
        },
        { id: own('l1'), slug: own('l-utkast'), editors, published: null },
      ]);
    });

    test("a reader's read is of the published document and its revision alone, never the draft", async () => {
      const { store, own } = await make();
      const draft: EntranceDocument = { ...full, name: 'Utkastet', pages: [everyBlockPage()] };
      await store.transaction(async tx => {
        await tx.insert(record(own('r1'), own('r-utkast'), { draft }));
        await tx.insert(
          record(own('r2'), own('r-publicerad'), {
            draft,
            draftRevision: 4,
            published: full,
            publishedRevision: 2,
            publishedAt: T,
          }),
        );
      });
      expect(await store.published(own('r-utkast'))).toBeUndefined();
      expect(await store.published(own('ingen'))).toBeUndefined();
      const read = await store.published(own('r-publicerad'));
      // Who keeps it comes with it, for whether the reader may change it.
      expect(read).toEqual({
        id: own('r2'),
        slug: own('r-publicerad'),
        revision: 2,
        document: full,
        editors: { mode: 'selected', units: ['unit-kommunikation'] },
      });
      expect(Object.keys(read!).sort()).toEqual(['document', 'editors', 'id', 'revision', 'slug']);
    });

    test('the summaries hold what the list draws of each draft, by address name, and not the documents', async () => {
      const { store, own } = await make();
      const { line: _line, ...unlined } = full;
      await store.transaction(async tx => {
        await tx.insert(
          record(own('s2'), own('s-beta'), {
            draft: { ...full, pages: [everyBlockPage()] },
            draftRevision: 5,
            published: full,
            publishedRevision: 4,
            publishedAt: T2,
            updatedAt: T2,
            publishKept: true,
          }),
        );
        await tx.insert(record(own('s1'), own('s-alfa'), { draft: { ...unlined, name: 'Tom', views: [] } }));
      });
      const mine = (await store.summaries()).filter(r => [own('s1'), own('s2')].includes(r.id));
      expect(mine.map(r => ({ ...r, kinds: [...r.kinds].sort() }))).toEqual([
        {
          id: own('s1'),
          slug: own('s-alfa'),
          editors: { mode: 'selected', units: ['unit-kommunikation'] },
          publishKept: false,
          draftRevision: 1,
          publishedRevision: null,
          updatedAt: T,
          publishedAt: null,
          name: 'Tom',
          audience: full.audience,
          views: [],
          kinds: [],
        },
        {
          id: own('s2'),
          slug: own('s-beta'),
          editors: { mode: 'selected', units: ['unit-kommunikation'] },
          publishKept: true,
          draftRevision: 5,
          publishedRevision: 4,
          updatedAt: T2,
          publishedAt: T2,
          name: full.name,
          line: full.line,
          audience: full.audience,
          views: full.views.map(v => ({ name: v.name, opensFirstFor: v.opensFirstFor })),
          kinds: ['action', 'assistant', 'figure', 'link', 'view'],
        },
      ]);
    });

    test('the list holds every entrance, by address name', async () => {
      const { store, own } = await make();
      for (const [id, slug] of [
        ['g2', 'zeta'],
        ['g1', 'alfa'],
        ['g3', 'mitt'],
      ])
        await store.transaction(tx => tx.insert(record(own(id!), own(slug!))));
      const mine = (await store.list()).filter(r => [own('g1'), own('g2'), own('g3')].includes(r.id));
      expect(mine.map(r => r.slug)).toEqual([own('alfa'), own('mitt'), own('zeta')]);
    });

    test("a star is kept by person, entrance and reference, read back in the order starred with its entrance's address name, once", async () => {
      const { store, own, person, audit } = await make();
      const [hillevi, otto] = [await person('hillevi'), await person('otto')];
      await store.transaction(async tx => {
        await tx.insert(record(own('st1'), own('st-alfa')));
        await tx.insert(record(own('st2'), own('st-beta')));
      });
      expect(await store.stars(hillevi, FAVOURITES_MAX)).toEqual([]);
      const added = await store.transaction(async tx => {
        expect(await tx.stars(hillevi)).toEqual([]);
        const first = await tx.star(star(hillevi, own('st2'), 'view:phonebook.search'));
        const second = await tx.star(star(hillevi, own('st1'), 'tool:eneo:mailing', T2));
        const again = await tx.star(star(hillevi, own('st2'), 'view:phonebook.search', T2));
        const others = await tx.star(star(otto, own('st1'), 'view:phonebook.search'));
        await tx.audit({
          actor: 'person:' + hillevi,
          action: 'favourite.add',
          subject: 'entrance:' + own('st2'),
          details: { kind: 'view' },
        });
        return [first, second, again, others, await tx.stars(hillevi)];
      });
      const hillevis = [
        { ...star(hillevi, own('st2'), 'view:phonebook.search'), slug: own('st-beta') },
        { ...star(hillevi, own('st1'), 'tool:eneo:mailing', T2), slug: own('st-alfa') },
      ];
      expect(added).toEqual([true, true, false, true, hillevis]);
      expect(await store.stars(hillevi, FAVOURITES_MAX)).toEqual(hillevis);
      // At most as many as asked for, the first starred.
      expect(await store.stars(hillevi, 1)).toEqual([hillevis[0]!]);
      expect(await store.stars(otto, FAVOURITES_MAX)).toEqual([
        { ...star(otto, own('st1'), 'view:phonebook.search'), slug: own('st-alfa') },
      ]);
      expect((await audit('entrance:' + own('st2'))).map(a => [a.action, a.details])).toEqual([
        ['favourite.add', { kind: 'view' }],
      ]);
    });

    test('a star taken away is gone and says so; one that is not there says it was not', async () => {
      const { store, own, person } = await make();
      const hillevi = await person('hillevi');
      await store.transaction(async tx => {
        await tx.insert(record(own('su1'), own('su-alfa')));
        await tx.star(star(hillevi, own('su1'), 'view:phonebook.search'));
        await tx.star(star(hillevi, own('su1'), 'action:incidents.report'));
      });
      expect(
        await store.transaction(async tx => [
          await tx.unstar(hillevi, own('su1'), 'view:phonebook.search'),
          await tx.unstar(hillevi, own('su1'), 'view:phonebook.search'),
          await tx.unstar(hillevi, own('su1'), 'figure:qlik/sickleave'),
        ]),
      ).toEqual([true, false, false]);
      expect((await store.stars(hillevi, FAVOURITES_MAX)).map(s => s.ref)).toEqual(['action:incidents.report']);
    });

    test("a link's reference of two thousand characters, not all of them ASCII, is kept and starred once", async () => {
      const { store, own, person } = await make();
      const hillevi = await person('hillevi');
      const ref = 'link:https://kompetens.example.se/' + 'å'.repeat(1960) + '?vem=alla';
      await store.transaction(tx => tx.insert(record(own('sl1'), own('sl-alfa'))));
      expect(
        await store.transaction(async tx => [
          await tx.star(star(hillevi, own('sl1'), ref)),
          await tx.star(star(hillevi, own('sl1'), ref)),
        ]),
      ).toEqual([true, false]);
      expect((await store.stars(hillevi, FAVOURITES_MAX)).map(s => s.ref)).toEqual([ref]);
    });

    test('an entrance removed takes its stars with it, and a transaction that throws leaves no star', async () => {
      const { store, own, person } = await make();
      const hillevi = await person('hillevi');
      await store.transaction(async tx => {
        await tx.insert(record(own('sr1'), own('sr-alfa')));
        await tx.insert(record(own('sr2'), own('sr-beta')));
        await tx.star(star(hillevi, own('sr1'), 'view:phonebook.search'));
        await tx.star(star(hillevi, own('sr2'), 'view:phonebook.search'));
      });
      await expect(
        store.transaction(async tx => {
          await tx.star(star(hillevi, own('sr2'), 'action:incidents.report'));
          await tx.unstar(hillevi, own('sr1'), 'view:phonebook.search');
          throw new Error('refused');
        }),
      ).rejects.toThrow('refused');
      expect((await store.stars(hillevi, FAVOURITES_MAX)).map(s => [s.slug, s.ref])).toEqual([
        [own('sr-alfa'), 'view:phonebook.search'],
        [own('sr-beta'), 'view:phonebook.search'],
      ]);
      await store.transaction(tx => tx.remove(own('sr1')));
      expect((await store.stars(hillevi, FAVOURITES_MAX)).map(s => s.slug)).toEqual([own('sr-beta')]);
    });

    test("a published entrance's outline is read by id and by address name, and nothing of its draft or its pages' blocks", async () => {
      const { store, own } = await make();
      const page = everyBlockPage();
      const withPages: EntranceDocument = { ...full, pages: [page] };
      await store.transaction(async tx => {
        await tx.insert(
          record(own('sp1'), own('sp-publicerad'), {
            draft: { ...full, name: 'Utkastet', views: [] },
            draftRevision: 2,
            published: withPages,
            publishedRevision: 2,
            publishedAt: T,
          }),
        );
        await tx.insert(record(own('sp2'), own('sp-utkast')));
      });
      const outline = {
        id: own('sp1'),
        slug: own('sp-publicerad'),
        revision: 2,
        name: full.name,
        audience: full.audience,
        editors: { mode: 'selected' as const, units: ['unit-kommunikation'] },
        views: full.views,
        pages: [{ key: page.key, slug: page.slug, title: page.title }],
      };
      expect(await store.outlines([own('sp1'), own('sp2'), own('ingen'), own('sp1')])).toEqual([outline]);
      expect(await store.transaction(tx => tx.outlines([own('sp2'), own('sp1')]))).toEqual([outline]);
      expect(await store.outline(own('sp-publicerad'))).toEqual(outline);
      expect(await store.outline(own('sp-utkast'))).toBeUndefined();
      expect(await store.outline(own('ingen'))).toBeUndefined();
      expect(await store.outlines([])).toEqual([]);
      // A document without pages has an outline without pages.
      const { pages: _pages, ...unpaged } = withPages;
      await store.transaction(async tx => tx.write({ ...(await tx.read(own('sp-publicerad')))!, published: unpaged }));
      expect((await store.outline(own('sp-publicerad')))?.pages).toEqual([]);
    });

    test('an entrance is held by id while a star is added to it, and one that is gone is not', async () => {
      const { store, own } = await make();
      await store.transaction(tx => tx.insert(record(own('sh1'), own('sh-alfa'))));
      expect(await store.transaction(tx => tx.hold(own('sh1')))).toBe(true);
      await store.transaction(tx => tx.remove(own('sh1')));
      expect(await store.transaction(tx => tx.hold(own('sh1')))).toBe(false);
      expect(await store.transaction(tx => tx.hold(own('ingen')))).toBe(false);
    });

    test("a person's erasure finds them active, deactivated or unknown, and takes away every star they hold", async () => {
      const { store, own, person, deactivate } = await make();
      const [hillevi, otto] = [await person('hillevi'), await person('otto')];
      await store.transaction(async tx => {
        await tx.insert(record(own('se1'), own('se-alfa')));
        await tx.insert(record(own('se2'), own('se-beta')));
        await tx.star(star(hillevi, own('se1'), 'view:phonebook.search'));
        await tx.star(star(hillevi, own('se2'), 'action:incidents.report'));
        await tx.star(star(otto, own('se1'), 'view:phonebook.search'));
      });
      expect(await store.transaction(tx => tx.lockPersonForErasure(hillevi))).toBe(true);
      expect(await store.transaction(tx => tx.lockPersonForErasure(own('ingen')))).toBeUndefined();
      await deactivate(hillevi);
      expect(await store.transaction(tx => tx.lockPersonForErasure(hillevi))).toBe(false);
      expect(await store.transaction(tx => tx.eraseStars(hillevi))).toBe(2);
      expect(await store.transaction(tx => tx.eraseStars(hillevi))).toBe(0);
      expect(await store.stars(hillevi, FAVOURITES_MAX)).toEqual([]);
      expect((await store.stars(otto, FAVOURITES_MAX)).map(s => s.ref)).toEqual(['view:phonebook.search']);
    });

    test("two changes of one person's stars at once run one after the other, so what one counted still holds", async () => {
      const { store, own, person } = await make();
      const hillevi = await person('hillevi');
      await store.transaction(tx => tx.insert(record(own('sc1'), own('sc-alfa'))));
      // Each adds its star only while the person has none: one after the other, only the first does.
      const add = (ref: string) =>
        store.transaction(async tx => {
          const had = await tx.stars(hillevi);
          await new Promise(resolve => setTimeout(resolve, 5));
          return had.length ? false : tx.star(star(hillevi, own('sc1'), ref));
        });
      const added = await Promise.all([add('view:a.b'), add('view:c.d'), add('view:e.f')]);
      expect(added.filter(Boolean)).toHaveLength(1);
      expect(await store.stars(hillevi, FAVOURITES_MAX)).toHaveLength(1);
    });
  });
}
