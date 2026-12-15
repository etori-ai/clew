import type { YearPlanEntryInput } from '@clew/contracts';

/**
 * The year plan of the development organisation (D168): what recurs over a municipality's year as its managers meet
 * it, written as an administrator would write it on Administration › Årshjul. Synthetic: no real organisation's dates.
 * Three entries are on in December, one for every manager and one each for the managers of two administrations. The
 * school persona's asks its managers to do something and has a link to a page of Clew's, so Hem in the development
 * stack lifts it and lists the entry for everyone beside the board.
 */
export const DEVELOPMENT_ORGANISATION = 'poc';
export const DEVELOPMENT_YEAR_PLAN: YearPlanEntryInput[] = [
  {
    title: 'Löneöversyn',
    text: 'Gå igenom lönerna för dina medarbetare och lämna förslag på nya löner.',
    time: { kind: 'yearly', month: 2, day: 1, days: 28 },
    showDaysBefore: 14,
    audience: { unitId: null },
  },
  {
    title: 'Lönesamtal',
    text: 'Håll lönesamtal med varje medarbetare och meddela den nya lönen.',
    time: { kind: 'yearly', month: 3, day: 1, days: 31 },
    showDaysBefore: 14,
    audience: { unitId: null },
  },
  {
    title: 'Utvecklingssamtal',
    text: 'Boka och håll årets utvecklingssamtal med dina medarbetare.',
    time: { kind: 'yearly', month: 9, day: 15, days: 61 },
    showDaysBefore: 21,
    audience: { unitId: null },
  },
  {
    title: 'Kvartalsuppföljning',
    text: 'Följ upp ekonomi, sjukfrånvaro och bemanning för det gångna kvartalet.',
    time: { kind: 'quarterly', day: 1, days: 14 },
    showDaysBefore: 7,
    audience: { unitId: null },
  },
  {
    title: 'Årsbokslut och inventering',
    text: 'Attestera årets sista fakturor och inventera enhetens utrustning före årsskiftet.',
    time: { kind: 'yearly', month: 12, day: 1, days: 31 },
    showDaysBefore: 14,
    audience: { unitId: null },
  },
  {
    title: 'Verksamhetsplan för nästa år',
    text: 'Lämna enhetens verksamhetsplan till förvaltningens ledningsgrupp.',
    time: { kind: 'yearly', month: 11, day: 20, days: 35 },
    showDaysBefore: 14,
    audience: { unitId: 'unit-forvaltning-omsorg' },
  },
  {
    title: 'Betyg och omdömen inför terminsslut',
    text: 'Se till att höstterminens betyg och omdömen är satta och signerade före terminens sista dag.',
    link: { label: 'Öppna kalendern', href: '/calendar' },
    time: { kind: 'yearly', month: 12, day: 7, days: 14 },
    showDaysBefore: 14,
    audience: { unitId: 'unit-forvaltning-utbildning' },
    focus: true,
  },
];
