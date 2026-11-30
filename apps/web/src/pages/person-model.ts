import type { LinePerson, PersonProfile, ReportingLine } from '@clew/contracts';

/**
 * A person's profile as the page writes it (D114), as pure functions: no React, no request. The page draws; this file
 * decides the words.
 */

type Employment = PersonProfile['employments'][number];

const percent = new Intl.NumberFormat('sv-SE', { style: 'unit', unit: 'percent', maximumFractionDigits: 2 });
/**
 * An employment's percentage of full time, as the house writes a number: at most two decimals, so a fraction a
 * provisioner multiplied by 100 reads as meant ("57 %", never "56,99999999999999 %").
 */
export const employmentPercent = (value: number) => percent.format(value);

/** What an employment is called in its list: its title, else its unit, else, for a unit since removed, the word alone. */
export const employmentLabel = (employment: Employment) => employment.title ?? employment.unitLabel ?? 'Anställning';

/**
 * The titles of a person's employments as one line under their name (D124 item 6): each title once, in the order the
 * directory sent them ("Lärare, Förstelärare"). Null when no employment has a title; the page then falls back on the
 * directory's own title for the person.
 */
export const employmentTitles = (employments: readonly Employment[]): string | null => {
  const titles = [...new Set(employments.map(employment => employment.title).filter((t): t is string => !!t))];
  return titles.length ? titles.join(', ') : null;
};

/** One row of the reporting chain a person's page draws: a person above them, or the person themself, last. */
export interface ChainRow {
  person: LinePerson;
  /** Under the name: the person's title, and that they are the nearest manager. Absent when there is neither. */
  line?: string;
  /** The reader's own row, said after the name ("du"). Never the page's own person, who is the last row. */
  you: boolean;
  /** The person the page is about: the row the chain ends in. */
  current: boolean;
  /**
   * The row below reports to this one, so an arrow is drawn from it up to this row: the last row of its step. Two
   * people of one step stand under each other with none between them, and nothing reports to the last row.
   */
  joins: boolean;
}
/**
 * The reporting chain as the page draws it (D155): from the top of the organisation down to the person, who is the
 * last row. The line gives the steps nearest first, so they are turned; a step with several people (two employments
 * under two managers, D147 item 8) is that many rows, in the line's own order. The people the person reports to
 * themself are marked as the nearest manager, since a list read row by row has no line between two rows to show it.
 * No rows when the person reports to nobody: the page then says why (`gapText`).
 */
export function chainRows(line: ReportingLine, subject: LinePerson, readerId: string): ChainRow[] {
  if (!line.above.length) return [];
  const said = (title: string | undefined, nearest: boolean) => {
    const parts = [title, nearest ? 'närmaste chef' : undefined].filter((part): part is string => !!part),
      text = parts.join(' · ');
    return text ? text.charAt(0).toLocaleUpperCase('sv-SE') + text.slice(1) : undefined;
  };
  const row = (person: LinePerson, nearest: boolean, current: boolean, joins: boolean): ChainRow => {
    const under = said(person.title, nearest);
    return { person, ...(under ? { line: under } : {}), you: !current && person.key === readerId, current, joins };
  };
  return [
    ...[...line.above]
      .reverse()
      .flatMap((step, at, steps) =>
        step.map((person, i) => row(person, at === steps.length - 1, false, i === step.length - 1)),
      ),
    row(subject, false, true, false),
  ];
}
const and = new Intl.ListFormat('sv', { type: 'conjunction' });
/**
 * Why a person reports to nobody, as Administration › Organisation says it of them (D147): no employment names a
 * manager, the one named is deactivated, or the two name each other. Null for someone who reports to somebody.
 */
export function gapText(line: ReportingLine): string | null {
  if (line.above.length) return null;
  if (line.gap === 'inactive') return 'Chefen är avstängd.';
  if (line.gap === 'round' && line.circle?.length)
    return `Rapporterar i cirkel med ${and.format(line.circle.map(person => person.name))}.`;
  return 'Ingen chef angiven.';
}
/** "16 personer rapporterar till Lisa Frisk.", "1 person rapporterar till dig."; null when nobody does. */
export const reportsText = (reports: number, name: string, own: boolean): string | null =>
  reports > 0 ? `${reports} ${reports === 1 ? 'person' : 'personer'} rapporterar till ${own ? 'dig' : name}.` : null;
