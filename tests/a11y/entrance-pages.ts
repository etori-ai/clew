import type { Route } from '@playwright/test';
import type { Thread } from '@clew/contracts';
import type { EntrancePageReading, EntranceReadItem } from '@clew/contracts/entrances';
import { EntranceMock, MANAGERS, NEW_MANAGER_VIEW, ORDER, UNKNOWN } from './entrances';

/**
 * A guidance page of an audience entrance (D165 items 3, 8 and 9; canvas boards 12, 12b and 29) as a reader's browser
 * sees it, answered as the server's reader route would (`GET /api/entrances/<name>/pages/<page>`): the managers'
 * entrance of `entrances.ts` with a page placed in its view "Ny som chef", and the page holding every kind of block a
 * reader can be given, each drawn once or more. Its content is the seeded page's ("Rehabilitering steg för steg",
 * `scripts/entrance-seed.ts`) with what a test needs added; invented, the shape is the contract's.
 */
export const PAGE_SLUG = 'rehabilitering';
export const PAGE_PATH = `/entrances/${MANAGERS}/${PAGE_SLUG}`;
export const PAGE_TITLE = 'Rehabilitering steg för steg';
export const OTHER_SLUG = 'introduktion';
export const OTHER_TITLE = 'Introduktion för nya chefer';
/** The contact person the directory gives the reader for the page's contact block (`data.ts` has her page). */
export const CONTACT = { id: 'anna', name: 'Anna Lindqvist' };

/**
 * The page's text block before its first part: a heading (of the second level there, under the page's title), and what
 * the Markdown rule keeps out: an image, a link that held only one, raw HTML, links not allowed, a link to a part the
 * page does not have, and a task list (refused by the server since, drawn as an ordinary list for a page saved before).
 * Addresses written bare and in angle brackets are links.
 */
export const LEAD_HEADING = 'Innan du börjar';
export const UNSAFE_TEXT = [
  `### ${LEAD_HEADING}`,
  'Läs [kommunens rutin](https://intranat.example.se/rehab) och skriv till [HR](mailto:hr@example.se). Se också [stödet längre ned](#stod) och [din personal](/staff).',
  'Skriv till <hr-stod@example.se> eller läs <https://intranat.example.se/franvaro>. Ett [stycke som inte finns](#finns-inte), [bilden](/api/people/anna/photo) och [![Bara en bild](https://bilder.example.se/knapp.png)](https://intranat.example.se/bild).',
  '- [ ] Läs rutinen\n- [x] Prata med HR',
  '![Diagram över sjukfrånvaron](https://bilder.example.se/diagram.png)',
  'Det här är <b>fetstil i HTML</b> och <script>window.harmed = true</script> som inte körs.',
  '<img src="https://bilder.example.se/spar.png" onerror="window.harmed = true">',
  'Länkar som inte är tillåtna: [en annan värd](//annan.example.se), [ett skript](javascript:window.harmed=true) och [en fil](ftp://filer.example.se/a).',
].join('\n\n');

const pageItem = (): Extract<EntranceReadItem, { kind: 'page' }> => ({
  kind: 'page',
  key: 'rehab-sidan',
  order: 2,
  page: 'rehab',
  slug: PAGE_SLUG,
  name: PAGE_TITLE,
  line: 'Från första sjukdagen till återgång i arbete.',
  path: PAGE_PATH,
});

/** Every kind of block a reader can be given, in the order the page draws them. */
/** When the entrance was published, which the page says under its text (D167 item 8), and the day it reads as. */
export const PUBLISHED_AT = '2026-11-28T23:30:00.000Z';
export const UPDATED = 'Senast uppdaterad 29 november 2026';
export const guidancePage = (): EntrancePageReading => ({
  entrance: { slug: MANAGERS, name: 'Chef', path: `/entrances/${MANAGERS}` },
  key: 'rehab',
  slug: PAGE_SLUG,
  title: PAGE_TITLE,
  line: 'Från första sjukdagen till återgång i arbete, med vad du ska göra när.',
  path: PAGE_PATH,
  publishedAt: PUBLISHED_AT,
  pages: [
    { key: 'rehab', slug: PAGE_SLUG, title: PAGE_TITLE, path: PAGE_PATH },
    { key: 'intro', slug: OTHER_SLUG, title: OTHER_TITLE, path: `/entrances/${MANAGERS}/${OTHER_SLUG}` },
  ],
  blocks: [
    { kind: 'text', id: 'inledning', text: UNSAFE_TEXT },
    { kind: 'part', id: 'sjukperioden', heading: 'Det här gäller under sjukperioden', short: 'Sjukperioden' },
    {
      kind: 'cards',
      id: 'steg',
      layout: 'steps',
      cards: [
        { id: 'dag-1', title: 'Dag 1: sjukanmälan', text: 'Registrera frånvaron samma dag.' },
        { id: 'dag-8', title: 'Dag 8: läkarintyg', text: 'Från den åttonde dagen behövs ett läkarintyg.' },
        { id: 'dag-30', title: 'Senast dag 30: plan för återgång', text: 'Gör planen tillsammans med HR.' },
      ],
    },
    {
      kind: 'notice',
      id: 'plan-dag-30',
      tone: 'warning',
      title: 'Planen för återgång i arbete har en tidsgräns',
      text: 'Bedömer du att frånvaron blir minst 60 dagar ska planen vara klar senast dag 30.',
    },
    {
      kind: 'notice',
      id: 'karens',
      tone: 'info',
      title: 'Karensavdraget görs av lönesystemet',
      text: 'Du behöver inte räkna ut det själv.',
    },
    { kind: 'notice', id: 'tips', tone: 'tip', title: 'Boka samtalen i kalendern direkt' },
    { kind: 'part', id: 'vad-du-gor', heading: 'Vad du gör beror på hur länge och hur ofta', short: 'Vad du gör' },
    {
      kind: 'chooser',
      id: 'hur-lange',
      question: 'Hur länge har medarbetaren varit sjuk?',
      options: [
        {
          id: 'kort',
          label: 'Kortare än en vecka',
          title: 'Håll kontakten',
          text: 'Hör av dig och fråga hur det går.',
        },
        {
          id: 'langre',
          label: 'Längre än två veckor',
          title: 'Anmäl och planera',
          text: '- Anmäl till Försäkringskassan\n- Kontakta HR',
        },
      ],
    },
    {
      kind: 'chooser',
      id: 'vem',
      question: 'Vem är du?',
      as: 'tabs',
      options: [
        { id: 'chef', label: 'Chef', text: 'Du ansvarar för rehabiliteringen.' },
        { id: 'hr', label: 'HR', text: 'Du stöttar chefen i varje steg.' },
      ],
    },
    {
      kind: 'checklist',
      id: 'att-gora',
      groups: [
        {
          id: 'forsta-veckan',
          title: 'Första veckan',
          items: [
            { id: 'registrera', label: 'Frånvaron är registrerad', description: 'Samma dag som sjukanmälan.' },
            { id: 'kontakt', label: 'Du har hört av dig och frågat hur det går' },
          ],
        },
        {
          id: 'efter-dag-14',
          title: 'Efter dag 14',
          items: [{ id: 'anmalan', label: 'Sjukfallet är anmält till Försäkringskassan' }],
        },
      ],
    },
    {
      kind: 'comparison',
      id: 'gor-undvik',
      columns: [
        { title: 'Gör så här', mark: 'good', text: '- Hör av dig tidigt\n- Skriv ner det ni kommer överens om' },
        { title: 'Undvik', mark: 'bad', text: '- Att fråga om diagnos\n- Att vänta på att medarbetaren hör av sig' },
      ],
    },
    {
      kind: 'questions',
      id: 'utredning',
      title: 'Behöver du starta en rehabiliteringsutredning?',
      scoring: 'points',
      questions: [
        {
          id: 'manga',
          text: 'Har medarbetaren varit sjuk sex gånger eller fler det senaste året?',
          answers: [
            { id: 'manga-ja', label: 'Ja', points: 2 },
            { id: 'manga-nej', label: 'Nej', points: 0 },
          ],
        },
        {
          id: 'arbetet',
          text: 'Har medarbetaren sagt att arbetet påverkar hälsan?',
          answers: [
            { id: 'arbetet-ja', label: 'Ja', points: 1 },
            { id: 'arbetet-nej', label: 'Nej', points: 0 },
            { id: 'arbetet-vet-inte', label: 'Vet inte', outcome: 'fraga-hr' },
          ],
        },
      ],
      outcomes: [
        { id: 'folj-upp', title: 'Fortsätt följa upp', text: 'Håll kontakten som vanligt.', min: 0, max: 0 },
        { id: 'rehabsamtal', title: 'Boka ett rehabiliteringssamtal', min: 1, max: 1 },
        { id: 'utred', title: 'Starta en rehabiliteringsutredning', text: 'Kontakta HR.', min: 2 },
        { id: 'fraga-hr', title: 'Fråga HR', text: 'Ta reda på mer tillsammans med HR.' },
      ],
    },
    {
      kind: 'questions',
      id: 'testa-dig',
      title: 'Testa dig själv',
      scoring: 'correct',
      questions: [
        {
          id: 'intyg',
          text: 'Från vilken dag behövs ett läkarintyg?',
          answers: [
            { id: 'intyg-1', label: 'Dag 1', explanation: 'Nej, den första veckan räcker en egen anmälan.' },
            { id: 'intyg-8', label: 'Dag 8', correct: true, explanation: 'Rätt: från och med den åttonde dagen.' },
          ],
        },
        {
          id: 'diagnos',
          text: 'Får du fråga om diagnosen?',
          answers: [
            { id: 'diagnos-ja', label: 'Ja' },
            { id: 'diagnos-nej', label: 'Nej', correct: true },
          ],
        },
      ],
      outcomes: [
        { id: 'las-igen', title: 'Läs sidan en gång till', min: 0, max: 1 },
        { id: 'klar', title: 'Du kan rutinen', min: 2 },
      ],
    },
    {
      kind: 'copy',
      id: 'meddelande',
      title: 'Ett meddelande till medarbetaren',
      text: 'Hej! Jag hoppas att du mår bättre. Hör av dig när du vet mer om när du kan komma tillbaka.',
    },
    { kind: 'part', id: 'verktyg', heading: 'Det du behöver i systemen', short: 'Verktyg' },
    {
      kind: 'cards',
      id: 'i-systemen',
      cards: [
        {
          id: 'telefonbok',
          item: {
            kind: 'view',
            key: 'sida-telefonbok',
            order: 0,
            capability: 'phonebook.directory',
            name: 'Telefonbok',
            connector: 'phonebook',
            source: 'Telefonboken',
            line: 'Kollegor, enheter och kontaktvägar.',
            path: '/tools/phonebook.directory',
          },
        },
        {
          id: 'bestall',
          item: {
            kind: 'action',
            key: 'sida-bestall',
            order: 0,
            capability: ORDER.capability,
            name: ORDER.title,
            connector: ORDER.connector,
            source: ORDER.source,
            line: 'Dator, telefon och behörigheter inför första dagen.',
          },
        },
        {
          id: 'intro',
          item: {
            kind: 'page',
            key: 'sida-intro',
            order: 0,
            page: 'intro',
            slug: OTHER_SLUG,
            name: OTHER_TITLE,
            path: `/entrances/${MANAGERS}/${OTHER_SLUG}`,
          },
        },
      ],
    },
    {
      kind: 'cards',
      id: 'grupper',
      cards: [
        { id: 'medarbetaren', title: 'Medarbetaren', text: '- Sjukanmäler sig\n- Lämnar läkarintyg', figure: '1' },
        { id: 'chefen', title: 'Chefen', text: '- Håller kontakten\n- Gör planen' },
        { id: 'hr-stod', title: 'HR', text: '- Stöttar chefen' },
      ],
    },
    {
      kind: 'cards',
      id: 'fragor',
      layout: 'folds',
      cards: [
        {
          id: 'semester',
          title: 'Får medarbetaren ta semester under sjukskrivningen?',
          text: 'Ja, om läkaren säger att det inte hindrar tillfrisknandet.',
        },
        { id: 'deltid', title: 'Kan medarbetaren arbeta deltid?', text: 'Ja, med en partiell sjukskrivning.' },
      ],
    },
    { kind: 'part', id: 'stod', heading: 'Behöver du stöd?', short: 'Stöd' },
    {
      kind: 'contact',
      id: 'din-chef',
      line: 'Din närmaste chef, om ett ärende blir svårt.',
      person: {
        id: CONTACT.id,
        name: CONTACT.name,
        title: 'Rektor',
        unit: 'Skönsmons skola',
        hasPhoto: true,
        email: 'anna.lindqvist@example.se',
        phones: [{ type: 'mobile', value: '070-123 45 67' }],
      },
    },
  ],
});

/** A short second page of the entrance, which a card of the first leads to. */
export const otherPage = (): EntrancePageReading => ({
  entrance: { slug: MANAGERS, name: 'Chef', path: `/entrances/${MANAGERS}` },
  key: 'intro',
  slug: OTHER_SLUG,
  title: OTHER_TITLE,
  path: `/entrances/${MANAGERS}/${OTHER_SLUG}`,
  pages: guidancePage().pages,
  blocks: [{ kind: 'text', id: 'om', text: 'Fem träffar under ditt första halvår.' }],
});

/**
 * The managers' entrance with its guidance pages: the page placed in "Ny som chef" as its third card, and the pages
 * answered by their address names. Any other page, and a page of an entrance the reader may not read, is the one 404.
 */
export class GuidanceMock extends EntranceMock {
  pages: Record<string, EntrancePageReading> = {
    [PAGE_SLUG]: guidancePage(),
    [OTHER_SLUG]: otherPage(),
  };

  constructor() {
    super();
    const view = this.readings[MANAGERS]!.views.find(v => v.key === NEW_MANAGER_VIEW)!;
    view.sections[0]!.items.push(pageItem());
  }

  override async handle(route: Route, path: string, threads: { threads: Thread[] }): Promise<void | null> {
    const match = /^\/entrances\/([^/]+)\/pages\/([^/]+)$/.exec(path);
    if (!match || route.request().method() !== 'GET') return super.handle(route, path, threads);
    this.reads.push(path);
    const page = decodeURIComponent(match[1]!) === MANAGERS ? this.pages[decodeURIComponent(match[2]!)] : undefined;
    return page ? route.fulfill({ json: page }) : route.fulfill({ status: 404, json: { error: UNKNOWN } });
  }
}
