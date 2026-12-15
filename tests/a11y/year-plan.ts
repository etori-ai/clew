import type { YearPlanEntryInput, YearPlanUnit } from '@clew/contracts';

/** An entry as the mock keeps it: what the administrator wrote, with its id and revision. */
export interface YearPlanStored extends YearPlanEntryInput {
  id: string;
  revision: number;
}

/** The units an entry may be for, as the form's choice lists them. */
export const yearPlanUnits = (): YearPlanUnit[] => [
  { id: 'unit-bou', label: 'Barn och utbildning', path: ['Kommunen'] },
  { id: 'unit-skola', label: 'Bergsäkers skola', path: ['Kommunen', 'Barn och utbildning'] },
  { id: 'unit-omsorg', label: 'Vård och omsorg', path: ['Kommunen'] },
];
/** The unit the mock's manager belongs to: entries for it, and for every manager, reach them. */
export const YEAR_PLAN_READER_UNIT = 'unit-skola';

/**
 * A year plan as an administrator keeps it, read on the suite's day (4 November 2026): one entry that is on, with a
 * text and a link to a page of Clew's; one a week off, with a link out of Clew; one further off than Hem shows; one
 * every quarter; one for another department's managers; and one for a unit the directory no longer holds.
 */
export const yearPlanEntries = (): YearPlanStored[] => [
  {
    id: 'yp-plan',
    revision: 1,
    title: 'Verksamhetsplan för nästa år',
    text: 'Lämna enhetens mål och aktiviteter för nästa år.',
    link: { label: 'Öppna Att göra', href: '/todo' },
    time: { kind: 'yearly', month: 11, day: 1, days: 30 },
    showDaysBefore: 14,
    audience: { unitId: null },
  },
  {
    id: 'yp-enkat',
    revision: 1,
    title: 'Medarbetarenkät',
    text: 'Påminn dina medarbetare om att svara på enkäten.',
    link: { label: 'Öppna enkäten', href: 'https://enkat.example.org/2026' },
    time: { kind: 'period', from: '2026-11-10', to: '2026-11-24' },
    showDaysBefore: 14,
    audience: { unitId: null },
  },
  {
    id: 'yp-bokslut',
    revision: 2,
    title: 'Årsbokslut och inventering',
    time: { kind: 'yearly', month: 12, day: 1, days: 31 },
    showDaysBefore: 14,
    audience: { unitId: null },
  },
  {
    id: 'yp-kvartal',
    revision: 1,
    title: 'Kvartalsuppföljning',
    time: { kind: 'quarterly', day: 1, days: 14 },
    showDaysBefore: 7,
    audience: { unitId: 'unit-skola' },
  },
  {
    id: 'yp-lon',
    revision: 1,
    title: 'Löneöversyn',
    time: { kind: 'yearly', month: 2, day: 1, days: 28 },
    showDaysBefore: 0,
    audience: { unitId: 'unit-omsorg' },
  },
  {
    id: 'yp-rond',
    revision: 1,
    title: 'Arbetsmiljörond',
    time: { kind: 'date', on: '2026-10-01' },
    showDaysBefore: 1,
    audience: { unitId: 'unit-nedlagd' },
  },
];
