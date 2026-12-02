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

/** One person of an employment's reporting line as the page draws them. */
export interface ChainRow {
  person: LinePerson;
  /** Under the name: the person's title, its first letter a capital. Absent when they have none. */
  line?: string;
  /** The reader's own row, said after the name ("du"). */
  you: boolean;
  /**
   * This row reports to the row after it, so an arrow points down from it: the last row of a step that has a step
   * after it. Two people of one step stand under each other with none between them.
   */
  joins: boolean;
}
/** Whom an employment reports to as the page draws it: the manager it names, and everyone above them. */
export interface EmploymentChain {
  /** The first step: the person the employment names as manager. */
  managers: ChainRow[];
  /** The steps above the manager, nearest first, as one run of rows: the fold under the manager holds them. */
  higher: ChainRow[];
}
/**
 * An employment's reporting line as the page draws it (D155): the manager it names, who stands under the employment,
 * and the people above that manager nearest first, so that the rows read as the words do (reports to, who reports
 * to). A step with several people (a manager with two employments under two managers) is that many rows, in the
 * line's own order. Null for an employment that reports to nobody.
 */
export function employmentChain(above: Employment['above'], readerId: string): EmploymentChain | null {
  const [first, ...rest] = above ?? [];
  if (!first) return null;
  const row = (person: LinePerson, joins: boolean): ChainRow => {
    const title = person.title && person.title.charAt(0).toLocaleUpperCase('sv-SE') + person.title.slice(1);
    return { person, ...(title ? { line: title } : {}), you: person.key === readerId, joins };
  };
  return {
    managers: first.map(person => row(person, false)),
    higher: rest.flatMap((step, at) =>
      step.map((person, i) => row(person, at < rest.length - 1 && i === step.length - 1)),
    ),
  };
}
/** "Ledet uppåt · 1 chef", "Ledet uppåt · 4 chefer": the name of the fold that holds the people above a manager. */
export const higherText = (count: number) => `Ledet uppåt · ${count} ${count === 1 ? 'chef' : 'chefer'}`;
const and = new Intl.ListFormat('sv', { type: 'conjunction' });
/**
 * Why a person reports to nobody, as Administration › Organisation says it of them (D147): no employment names a
 * manager, the one named is deactivated, or the two name each other. Null for someone who reports to somebody, whose
 * employments then say to whom.
 */
export function gapText(line: ReportingLine): string | null {
  if (!line.gap) return null;
  if (line.gap === 'inactive') return 'Chefen är avstängd.';
  if (line.gap === 'round' && line.circle?.length)
    return `Rapporterar i cirkel med ${and.format(line.circle.map(person => person.name))}.`;
  return 'Ingen chef angiven.';
}
/** "16 personer rapporterar till Lisa Frisk.", "1 person rapporterar till dig."; null when nobody does. */
export const reportsText = (reports: number, name: string, own: boolean): string | null =>
  reports > 0 ? `${reports} ${reports === 1 ? 'person' : 'personer'} rapporterar till ${own ? 'dig' : name}.` : null;
