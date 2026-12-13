import { describe, expect, test } from 'bun:test';
import type { ViewEntry } from '@clew/contracts';
import { CARD_GAP, FIGURES_IN_A_ROW, sectionMeasure } from '@clew/ui';
import type {
  EntranceReadAssistant,
  EntranceReading,
  EntranceReadTool,
  EntranceReadView,
} from '@clew/contracts/entrances';
import {
  entranceHref,
  entranceOf,
  entranceToolPath,
  entranceWorkspaceHref,
  favouriteOf,
  isStarred,
  overviewOrder,
  drawnSections,
  entranceOrigin,
  keptFigureStates,
  entrancePageId,
  entrancePages,
  figureOpensHref,
  figureState,
  kindLine,
  linkHost,
  holdsFigures,
  runsOf,
  sectionsOf,
  shownView,
  viewParamFor,
  viewsFitQuery,
  withFrom,
  withViewParam,
  type FigureState,
} from '../src/entrance-address';
import { NOT_STARTABLE, standaloneOf } from '../src/standalone-actions';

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
  ref: `assistant:eneo:${key}`,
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

  test('"Redigera" leads whoever keeps it to the workspace where it is edited (board 1)', () => {
    expect(entranceWorkspaceHref('chef')).toBe('/admin/entrances/chef');
    expect(entranceWorkspaceHref('vård och omsorg')).toBe('/admin/entrances/v%C3%A5rd%20och%20omsorg');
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

describe('the address says the view that is shown (D43)', () => {
  test('a view that is gone is replaced by the one shown, and dropped when that is the one that opens first', () => {
    // Gone, and the first view shown in its place, the one that opens first: no `view`.
    expect(viewParamFor(reading, 'borttagen', 'chef')).toBeNull();
    // Gone, and the entrance's first view shown since the one that opens first is gone too: named.
    expect(viewParamFor({ opensFirst: 'okand' }, 'borttagen', 'alla')).toBe('alla');
    // Already right: nothing to change, a link that names the view that opens first included.
    expect(viewParamFor(reading, 'ny', 'ny')).toBeUndefined();
    expect(viewParamFor(reading, null, 'chef')).toBeUndefined();
    expect(viewParamFor(reading, 'chef', 'chef')).toBeUndefined();
  });

  test('the view is set or dropped, and the rest of the address (the assistant’s pane) kept', () => {
    expect(withViewParam('?view=borttagen&ask=1', null)).toBe('?ask=1');
    expect(withViewParam('?ask=1', 'ny')).toBe('?ask=1&view=ny');
    expect(withViewParam('', null)).toBe('');
  });
});

describe('"Visa som" is drawn as segments only while every view’s name fits whole (1.4.10)', () => {
  const width = (query: string) => Number(/\(min-width: (\d+)px\)/.exec(query)?.[1]);
  test('two short names fit a 320 px phone; three of a dozen letters do not fit a 390 px one', () => {
    expect(width(viewsFitQuery(['Chef', 'Ny som chef'], true))).toBeLessThanOrEqual(320);
    expect(width(viewsFitQuery(['Medarbetare', 'Kommunikatör', 'Chef'], true))).toBeGreaterThan(390);
  });

  test('six realistic names fit a 1440 px window beside "Fråga AI", and not a 960 px one', () => {
    const six = ['Chef', 'Ny som chef', 'Rektor', 'Förskolechef', 'Enhetschef i äldreomsorgen', 'Avdelningschef'];
    expect(width(viewsFitQuery(six, false))).toBeLessThanOrEqual(1440);
    expect(width(viewsFitQuery(six, false))).toBeGreaterThan(960);
    expect(width(viewsFitQuery(['Medarbetare', 'Kommunikatör'], false))).toBeLessThanOrEqual(768);
  });

  test('a longer name needs more room', () => {
    expect(width(viewsFitQuery(['A', 'Bb'], true))).toBeLessThan(width(viewsFitQuery(['A', 'Bbbbbbbbbbbb'], true)));
  });
});

describe('an action that stands by itself is started from the list the reader may start now', () => {
  const action = {
    capability: 'incidents.reportNearMiss',
    connector: 'incidents',
    source: 'Avvikelsesystemet',
    title: 'Rapportera tillbud',
    description: 'Förbereder en anmälan.',
    kind: 'propose' as const,
    path: { asks: [], effect: false, description: 'Förbereder en anmälan.' },
  };
  test('one in the list starts; one switched off since the page was drawn says it can no longer be started', () => {
    expect(standaloneOf([action], 'incidents.reportNearMiss')).toEqual({ action });
    expect(standaloneOf([action], 'servicedesk.newcomer')).toEqual({ refusal: NOT_STARTABLE });
    expect(standaloneOf([], 'incidents.reportNearMiss')).toEqual({ refusal: NOT_STARTABLE });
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
          ref: 'view:phonebook.directory',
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
          ref: 'link:https://intranat.example.se/chef',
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
          ref: 'figure:qlik/sick',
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

  test('a tool the reader may run is put in at its order as an assistant is, and its card leads to its page', () => {
    const tool: EntranceReadTool = {
      kind: 'tool',
      key: 'utskick',
      ref: 'tool:eneo:mailing',
      view: 'chef',
      section: 'verktyg',
      order: 2,
      id: 'eneo:mailing',
      connector: 'eneo',
      tool: 'mailing',
      name: 'Informationsutskick',
      model: false,
      kept: false,
      source: 'Eneo',
    };
    const shown = sectionsOf(chef, [assistant('hr', 'verktyg', 1), tool]);
    expect(shown[0]!.items.map(i => i.key)).toEqual(['telefonbok', 'hr', 'utskick', 'intranat']);
    expect(kindLine(tool)).toBe('Verktyg\u00a0· Eneo');
    expect(entranceToolPath(tool)).toBe('/tools/eneo/mailing');
    expect(withFrom(entranceToolPath(tool), '/entrances/chef?view=chef')).toBe(
      '/tools/eneo/mailing?from=%2Fentrances%2Fchef%3Fview%3Dchef',
    );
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

  test("a section with a figure stands in the figures' columns, its cards cells among them; one without, in the card grid", () => {
    const fig = { ...sections[2]!.items[0]!, key: 'a', order: 0 };
    const card = { ...sections[0]!.items[0]!, key: 'b', order: 1 };
    expect(holdsFigures([card, fig])).toBe(true);
    expect(holdsFigures([card])).toBe(false);
    expect(holdsFigures([])).toBe(false);
    // The figures' measure: four across where they fit, one on a phone; the cards': at least 340 px.
    expect(sectionMeasure(true, false)).toEqual({ columns: { minWidth: 140, max: FIGURES_IN_A_ROW }, gap: CARD_GAP });
    expect(sectionMeasure(true, true)).toEqual({ columns: 1, gap: CARD_GAP });
    expect(sectionMeasure(false, false)).toEqual({ columns: { minWidth: 340 }, gap: 3 });
    expect(sectionMeasure(false, true)).toEqual({ columns: { minWidth: 340 }, gap: 3 });
  });
});

describe('what a card says it leads to (boards 10 and 18)', () => {
  test('a view, an action and a tool each say their own word and their system, an assistant its system, a link its site', () => {
    expect(
      kindLine({
        kind: 'view',
        key: 'v',
        ref: 'view:hr.absence',
        order: 0,
        capability: 'hr.absence',
        name: 'Frånvaro',
        connector: 'hr',
        source: 'Personalsystemet',
        path: '/tools/hr.absence',
      }),
    ).toBe('Vy · Personalsystemet');
    expect(
      kindLine({
        kind: 'action',
        key: 'a',
        ref: 'action:servicedesk.order',
        order: 0,
        capability: 'servicedesk.order',
        name: 'Beställ',
        connector: 'servicedesk',
        source: 'IT-tjänster',
      }),
    ).toBe('Åtgärd · IT-tjänster');
    expect(kindLine(assistant('hr', 'x', 0))).toBe('Assistent · Eneo');
    expect(
      kindLine({
        kind: 'link',
        key: 'l',
        ref: 'link:https://www.kompetens.example.se/chef',
        order: 0,
        address: 'https://www.kompetens.example.se/chef',
        name: 'Ny',
      }),
    ).toBe('Länk · kompetens.example.se');
  });

  test('a link on the address Clew is served at says the site’s name, not the host every page has', () => {
    const here = { origin: 'http://localhost:3020', site: 'Startsidan' };
    const link = (address: string) => ({
      kind: 'link' as const,
      key: 'l',
      ref: `link:${address}`,
      order: 0,
      address,
      name: 'Ny',
    });
    expect(kindLine(link('http://localhost:3020/intranat/anstallning'), here)).toBe('Länk\u00a0· Startsidan');
    expect(kindLine(link('http://localhost:3020/intranat/anstallning'), { ...here, site: '' })).toBe('Länk');
    expect(kindLine(link('https://kompetens.example.se/ny'), here)).toBe('Länk\u00a0· kompetens.example.se');
    // Another port on the same host is another site.
    expect(kindLine(link('http://localhost:8080/x'), here)).toBe('Länk\u00a0· localhost');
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

describe('the page draws once and stays put (the product owner, 2026-12-02)', () => {
  const fig = (key: string, order: number) => ({
    kind: 'figure' as const,
    key,
    ref: `figure:qlik/${key}`,
    order,
    connector: 'qlik',
    area: key,
    name: key,
    source: 'Beslutsstödet',
  });
  const card = (key: string, order: number) => ({
    kind: 'link' as const,
    key,
    ref: `link:https://example.se/${key}`,
    order,
    address: `https://example.se/${key}`,
    name: key,
  });
  const shown = { kind: 'shown' as const, figure: { label: 'Sjukfrånvaro', tone: 'warn' as const, value: '6 %' } };
  const silent = { kind: 'silent' as const };
  const gone = { kind: 'gone' as const };
  const loading = { kind: 'loading' as const };
  const view = (items: EntranceReadView['sections'][number]['items']): EntranceReadView => ({
    key: 'chef',
    name: 'Chef',
    sections: [
      { key: 'laget', heading: 'Din enhet', items },
      { key: 'mer', heading: 'Mer', items: [card('x', 0)] },
    ],
  });

  test('a figure keeps its first answer’s place: a new value updates it, an answer of nothing never takes it away', () => {
    let kept = keptFigureStates(
      new Map(),
      new Map<string, FigureState>([
        ['a', loading],
        ['b', shown],
        ['c', gone],
      ]),
    );
    expect([...kept.keys()]).toEqual(['b', 'c']);
    kept = keptFigureStates(
      kept,
      new Map<string, FigureState>([
        ['a', silent],
        ['b', gone],
        ['c', shown],
      ]),
    );
    // `a` has answered now; `b` answered a value and keeps it; `c` answered nothing first and stays out.
    expect(kept.get('a')).toEqual(silent);
    expect(kept.get('b')).toEqual(shown);
    expect(kept.get('c')).toEqual(gone);
    kept = keptFigureStates(
      kept,
      new Map<string, FigureState>([
        ['b', silent],
        ['a', loading],
      ]),
    );
    expect(kept.get('b')).toEqual(silent);
    expect(kept.get('a')).toEqual(silent);
  });

  test('a row of figures waits until every figure in it has answered, and leaves none out until then', () => {
    const items = [fig('a', 0), fig('b', 1), card('k', 2), fig('c', 3)];
    const half = drawnSections(
      view(items),
      [],
      new Map<string, FigureState>([
        ['a', shown],
        ['c', gone],
      ]),
    );
    expect([...half.waiting].sort()).toEqual(['a', 'b']);
    // `c` is a row of its own that has answered nothing: left out; `a` and `b` wait together.
    expect(half.sections[0]!.items.map(i => i.key)).toEqual(['a', 'b', 'k']);
    const all = drawnSections(
      view(items),
      [],
      new Map<string, FigureState>([
        ['a', shown],
        ['b', gone],
        ['c', gone],
      ]),
    );
    expect([...all.waiting]).toEqual([]);
    expect(all.sections[0]!.items.map(i => i.key)).toEqual(['a', 'k']);
  });

  test('a section whose figures all answer nothing is not drawn; one still waiting is', () => {
    const items = [fig('a', 0), fig('b', 1)];
    expect(
      drawnSections(view(items), [], new Map<string, FigureState>([['a', gone]])).sections.map(s => s.key),
    ).toEqual(['laget', 'mer']);
    expect(
      drawnSections(
        view(items),
        [],
        new Map<string, FigureState>([
          ['a', gone],
          ['b', gone],
        ]),
      ).sections.map(s => s.key),
    ).toEqual(['mer']);
  });
});

describe('a star on a card (board 10)', () => {
  const hr = assistant('hr', 'verktyg', 1);
  test('a card is starred when the read names its reference, whatever else it names', () => {
    expect(isStarred({ starred: ['view:x', hr.ref] }, hr)).toBe(true);
    expect(isStarred({ starred: ['view:x'] }, hr)).toBe(false);
    expect(isStarred({ starred: [] }, hr)).toBe(false);
  });
  test('starred, a card is the one Start draws: the entrance’s own card and the entrance it was starred in', () => {
    expect(favouriteOf(hr, { slug: 'chef', name: 'Chef' })).toEqual({
      ...hr,
      entrance: 'chef',
      entranceName: 'Chef',
      position: 0,
    });
  });
});

describe('a starred figure is drawn whatever it answers, so its star stays in reach (the review of 2026-12-04)', () => {
  const fig = (key: string, order: number) => ({
    kind: 'figure' as const,
    key,
    ref: `figure:qlik/${key}`,
    order,
    connector: 'qlik',
    area: key,
    name: key,
    source: 'Beslutsstödet',
  });
  const view: EntranceReadView = {
    key: 'chef',
    name: 'Chef',
    sections: [{ key: 'laget', heading: 'Din enhet', items: [fig('a', 0), fig('b', 1)] }],
  };
  const gone = new Map<string, FigureState>([
    ['a', { kind: 'gone' }],
    ['b', { kind: 'gone' }],
  ]);
  test('a figure that answered nothing is left out, unless it is kept for its star, and its section with it', () => {
    expect(drawnSections(view, [], gone).sections).toEqual([]);
    const kept = drawnSections(view, [], gone, item => item.ref === 'figure:qlik/b');
    expect(kept.sections.map(s => s.items.map(i => i.key))).toEqual([['b']]);
  });
});

describe('Ingångar: every published entrance, for everyone (the product owner, 2026-12-05)', () => {
  test('those the person may open first, then those they may not, each group in the order the server gave', () => {
    const rows = [
      { name: 'A', access: 'none' as const },
      { name: 'B', access: 'reads' as const, slug: 'b' },
      { name: 'C', access: 'none' as const },
      { name: 'D', access: 'keeps' as const, slug: 'd' },
    ];
    expect(overviewOrder(rows).map(r => r.name)).toEqual(['B', 'D', 'A', 'C']);
    expect(overviewOrder([])).toEqual([]);
  });
});
