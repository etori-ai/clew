import { describe, expect, test } from 'bun:test';
import type { ViewEntry } from '@clew/contracts';
import type { EntranceReadAssistant, EntranceReading, EntranceReadView } from '@clew/contracts/entrances';
import {
  entranceHref,
  entranceOf,
  entranceOrigin,
  entrancePageId,
  entrancePages,
  figureOpensHref,
  figureState,
  kindLine,
  linkHost,
  runsOf,
  sectionsOf,
  shownView,
  withFrom,
} from '../src/entrance-address';

const view = (key: string, sections: EntranceReadView['sections'] = []): EntranceReadView => ({
  key,
  name: key,
  sections,
});
const reading: Pick<EntranceReading, 'views' | 'opensFirst'> = {
  views: [view('alla'), view('chef'), view('ny')],
  opensFirst: 'chef',
};
const assistant = (key: string, section: string, order: number, at = 'chef'): EntranceReadAssistant => ({
  kind: 'assistant',
  key,
  view: at,
  section,
  order,
  id: `eneo:${key}`,
  name: key,
  connector: 'eneo',
  source: 'Eneo',
});

describe('an entrance has an address, with the view shown in it (D165 item 8, D43)', () => {
  test('the page at a view, and without one at the view that opens first', () => {
    expect(entranceHref('chef')).toBe('/entrances/chef');
    expect(entranceHref('chef', 'ny-som-chef')).toBe('/entrances/chef?view=ny-som-chef');
    expect(entranceHref('chef', null)).toBe('/entrances/chef');
  });

  test('the entrance an address is the page of, and none for any other page', () => {
    expect(entranceOf('/entrances/chef')).toBe('chef');
    expect(entranceOf('/entrances/chef?view=ny')).toBe('chef');
    expect(entranceOf('/entrances/chef/')).toBe('chef');
    expect(entranceOf('/entrances')).toBeNull();
    expect(entranceOf('/entrances/chef/more')).toBeNull();
    expect(entranceOf('/tools/hr.absence')).toBeNull();
    expect(entranceOf(null)).toBeNull();
  });

  test('the view shown: the address’s when the entrance has it, else the one that opens first, else the first', () => {
    expect(shownView(reading, 'ny').key).toBe('ny');
    expect(shownView(reading, null).key).toBe('chef');
    // A view the address names that is gone opens the entrance as it would without it.
    expect(shownView(reading, 'borttagen').key).toBe('chef');
    expect(shownView({ ...reading, opensFirst: 'okand' }, null).key).toBe('alla');
  });
});

describe('the entrances under Verktyg in the header (D165 item 8 as amended 2026-12-02)', () => {
  test('each the person may read is a page of the header by its name, kept under Verktyg, in the listing’s order', () => {
    expect(
      entrancePages([
        { slug: 'chef', name: 'Chef', line: 'Läget på din enhet.' },
        { slug: 'kommunikation', name: 'Kommunikation' },
      ]),
    ).toEqual([
      { id: 'entrance:chef', label: 'Chef', href: '/entrances/chef', more: true },
      { id: 'entrance:kommunikation', label: 'Kommunikation', href: '/entrances/kommunikation', more: true },
    ]);
    expect(entrancePageId('chef')).toBe('entrance:chef');
  });

  test('a person with no entrance has none', () => {
    expect(entrancePages([])).toEqual([]);
  });
});

describe('what a card opens has the entrance at the same view as its way back (D116)', () => {
  test('a path of its own, with its query kept and the entrance as `from`', () => {
    expect(withFrom('/tools/phonebook.directory', '/entrances/chef?view=ny')).toBe(
      '/tools/phonebook.directory?from=%2Fentrances%2Fchef%3Fview%3Dny',
    );
    expect(withFrom('/staff?show=hr.absence#top', '/entrances/chef')).toBe(
      '/staff?show=hr.absence&from=%2Fentrances%2Fchef#top',
    );
  });

  test('a view’s own page is called what the card called it; a page of Clew’s own and a name already given are kept', () => {
    expect(withFrom('/tools/phonebook.directory', '/entrances/chef', 'Telefonbok')).toBe(
      '/tools/phonebook.directory?title=Telefonbok&from=%2Fentrances%2Fchef',
    );
    expect(withFrom('/tools/x?title=Eget', '/entrances/chef', 'Kortets')).toBe(
      '/tools/x?title=Eget&from=%2Fentrances%2Fchef',
    );
    expect(withFrom('/competence/matrix?only=attention', '/entrances/chef', 'Krav')).toBe(
      '/competence/matrix?only=attention&from=%2Fentrances%2Fchef',
    );
  });

  test('a way back never holds another, and a path outside Clew is not followed', () => {
    expect(withFrom('/tools/x', '/entrances/chef?view=ny&from=%2Fstaff')).toBe(
      '/tools/x?from=%2Fentrances%2Fchef%3Fview%3Dny',
    );
    expect(withFrom('https://example.org/x', '/entrances/chef')).toBeNull();
    expect(withFrom('//example.org/x', '/entrances/chef')).toBeNull();
  });

  test('the way back is named by the entrance’s name, from the reader’s listing; nothing for another page', () => {
    const listing = { entrances: [{ slug: 'chef', name: 'Chef' }] };
    expect(entranceOrigin('/entrances/chef?view=ny', listing)).toEqual({
      label: 'Chef',
      href: '/entrances/chef?view=ny',
    });
    expect(entranceOrigin('/entrances/okand', listing)).toBeNull();
    expect(entranceOrigin('/entrances/chef', undefined)).toBeNull();
    expect(entranceOrigin('/staff', listing)).toBeNull();
    expect(entranceOrigin(null, listing)).toBeNull();
  });
});

describe('a view’s sections as the page draws them (the system design, section 6)', () => {
  const sections: EntranceReadView['sections'] = [
    {
      key: 'verktyg',
      heading: 'Verktyg',
      line: 'Det du gör som chef.',
      items: [
        {
          kind: 'view',
          key: 'telefonbok',
          order: 0,
          capability: 'phonebook.directory',
          name: 'Telefonbok',
          connector: 'phonebook',
          source: 'Telefonboken',
          path: '/tools/phonebook.directory',
        },
        {
          kind: 'link',
          key: 'intranat',
          order: 3,
          address: 'https://intranat.example.se/chef',
          name: 'Chefshandboken',
        },
      ],
    },
    // A section that holds only an assistant is in the answer with nothing else in it.
    { key: 'fraga', heading: 'Fråga', items: [] },
    {
      key: 'laget',
      heading: 'Din enhet',
      items: [
        {
          kind: 'figure',
          key: 'sjuk',
          order: 0,
          connector: 'qlik',
          area: 'sick',
          name: 'Sjukfrånvaro',
          source: 'Beslutsstöd',
        },
      ],
    },
  ];
  const chef = view('chef', sections);

  test('before the assistants answer: the items in order, and no section with nothing to draw', () => {
    expect(sectionsOf(chef, undefined).map(s => [s.key, s.items.map(i => i.key)])).toEqual([
      ['verktyg', ['telefonbok', 'intranat']],
      ['laget', ['sjuk']],
    ]);
  });

  test('an assistant is put in at its order in its section, and a section of its own appears with it', () => {
    const shown = sectionsOf(chef, [
      assistant('hr', 'verktyg', 1),
      assistant('guide', 'fraga', 0),
      // Another view's and an unknown section's assistants are not this view's.
      assistant('annan', 'verktyg', 2, 'ny'),
      assistant('vilse', 'okand', 0),
    ]);
    expect(shown.map(s => [s.key, s.items.map(i => i.key)])).toEqual([
      ['verktyg', ['telefonbok', 'hr', 'intranat']],
      ['fraga', ['guide']],
      ['laget', ['sjuk']],
    ]);
    expect(shown[0]!.line).toBe('Det du gör som chef.');
    expect('line' in shown[1]!).toBe(false);
  });

  test('an item found to resolve to nothing is left out, and its section with it when nothing else is left', () => {
    expect(sectionsOf(chef, undefined, i => i.kind === 'figure').map(s => s.key)).toEqual(['verktyg']);
  });

  test('figures next to each other are one row; the other items are cards between them', () => {
    const fig = (key: string, order: number) => ({ ...sections[2]!.items[0]!, key, order });
    const card = (key: string, order: number) => ({ ...sections[0]!.items[0]!, key, order });
    const runs = runsOf([fig('a', 0), fig('b', 1), card('c', 2), card('d', 3), fig('e', 4)]);
    expect(runs.map(r => [r.figures, r.items.map(i => i.key)])).toEqual([
      [true, ['a', 'b']],
      [false, ['c', 'd']],
      [true, ['e']],
    ]);
    expect(runsOf([])).toEqual([]);
  });
});

describe('what a card says it leads to (boards 10 and 18)', () => {
  test('a view and an action are tools of their system, an assistant an assistant of it, a link its site', () => {
    expect(
      kindLine({
        kind: 'view',
        key: 'v',
        order: 0,
        capability: 'hr.absence',
        name: 'Frånvaro',
        connector: 'hr',
        source: 'Personalsystemet',
        path: '/tools/hr.absence',
      }),
    ).toBe('Verktyg · Personalsystemet');
    expect(
      kindLine({
        kind: 'action',
        key: 'a',
        order: 0,
        capability: 'servicedesk.order',
        name: 'Beställ',
        connector: 'servicedesk',
        source: 'IT-tjänster',
      }),
    ).toBe('Verktyg · IT-tjänster');
    expect(kindLine(assistant('hr', 'x', 0))).toBe('Assistent · Eneo');
    expect(
      kindLine({ kind: 'link', key: 'l', order: 0, address: 'https://www.kompetens.example.se/chef', name: 'Ny' }),
    ).toBe('Länk · kompetens.example.se');
  });

  test('the host of a link, and none for an address that cannot be read', () => {
    expect(linkHost('https://www.example.se/a?b=c')).toBe('example.se');
    expect(linkHost('http://intranat.local:8080/x')).toBe('intranat.local');
    expect(linkHost('inte en adress')).toBeNull();
  });
});

describe('a placed figure’s tile: read after the first answer, one at a time', () => {
  const figure = { label: 'Sjukfrånvaro', tone: 'warn' as const, value: '6,2 %' };

  test('loading, shown, silent and gone', () => {
    expect(figureState(undefined, null)).toEqual({ kind: 'loading' });
    expect(figureState({ figure }, null)).toEqual({ kind: 'shown', figure });
    expect(figureState({ figure: null }, null)).toEqual({ kind: 'gone' });
    expect(figureState({ figure: { label: 'Sjukfrånvaro', tone: 'none', unavailable: true } }, null)).toEqual({
      kind: 'silent',
    });
    expect(
      figureState(
        { figure: { label: 'X', tone: 'none', unavailable: true, observedAt: '2026-12-02T09:00:00.000Z' } },
        null,
      ),
    ).toEqual({ kind: 'silent', observedAt: '2026-12-02T09:00:00.000Z' });
  });

  test('a read that failed is the system not answering; one no longer on the entrance is not drawn', () => {
    expect(figureState(undefined, 'failed')).toEqual({ kind: 'silent' });
    // A failure after an earlier answer says so: the old value is not shown as if it were current.
    expect(figureState({ figure }, 'failed')).toEqual({ kind: 'silent' });
    expect(figureState(undefined, 'missing')).toEqual({ kind: 'gone' });
  });

  test('a tile leads to the view its figure opens, with the entrance as the way back, once the reads are known', () => {
    const views: ViewEntry[] = [
      { capability: 'qlik.sick', title: 'Sjukfrånvaro per enhet', kind: 'table' },
      { capability: 'competence.attention', title: 'Krav', kind: 'table', page: '/competence/matrix?only=attention' },
    ];
    const opens = (capability: string) => ({ opens: { capability, title: 'Sjukfrånvaro per enhet' } });
    expect(figureOpensHref(opens('qlik.sick'), { views }, '/entrances/chef?view=ny')).toBe(
      '/tools/qlik.sick?title=Sjukfr%C3%A5nvaro+per+enhet&from=%2Fentrances%2Fchef%3Fview%3Dny',
    );
    expect(figureOpensHref(opens('competence.attention'), { views }, '/entrances/chef')).toBe(
      '/competence/matrix?only=attention',
    );
    expect(figureOpensHref(opens('hr.hidden'), { views }, '/entrances/chef')).toBeNull();
    expect(figureOpensHref({}, { views }, '/entrances/chef')).toBeNull();
    expect(figureOpensHref(opens('qlik.sick'), undefined, '/entrances/chef')).toBeNull();
  });
});
