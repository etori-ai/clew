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

/**
 * A person's initials as an avatar writes them, for the mark of the page's own person at the end of a reporting line:
 * the first letter or digit of the first word and of the last, as capitals ("Saga Edberg" is "SE", "Alice" is "A").
 */
export const initialsOf = (name: string): string => {
  const letters = name
    .split(/\s+/)
    .map(word => /[\p{L}\p{N}]/u.exec(word)?.[0])
    .filter((letter): letter is string => !!letter);
  const picked = letters.length > 1 ? [letters[0]!, letters[letters.length - 1]!] : letters;
  return picked.join('').toLocaleUpperCase('sv-SE');
};

/** One person of an employment's reporting line as the page draws them. */
export interface ChainRow {
  person: LinePerson;
  /** Under the name: the person's title, its first letter a capital. Absent when they have none. */
  line?: string;
  /** The reader's own row, said after the name ("du"). */
  you: boolean;
  /**
   * The row after this one reports to it, so the line under its avatar runs down to that row: the last row of a
   * step. Two people of one step stand under each other with no line between them.
   */
  joins: boolean;
}
/** Whom an employment reports to as the page draws it: everyone above the manager it names, and that manager. */
export interface EmploymentChain {
  /** The steps above the manager, the highest first, as one run of rows: the fold over the manager holds them. */
  higher: ChainRow[];
  /** The last step: the person the employment names as manager. The person of the page stands under them. */
  managers: ChainRow[];
}
/**
 * An employment's reporting line as the page draws it (D155): from the top of the organisation down to the manager the
 * employment names, so that the rows stand as an organisation is drawn, whoever is reported to above whoever reports.
 * A step with several people (a manager with two employments under two managers) is that many rows, in the line's own
 * order. Null for an employment that reports to nobody.
 */
export function employmentChain(above: Employment['above'], readerId: string): EmploymentChain | null {
  const [first, ...rest] = above ?? [];
  if (!first) return null;
  const step = (people: LinePerson[]): ChainRow[] =>
    people.map((person, i) => {
      const title = person.title && person.title.charAt(0).toLocaleUpperCase('sv-SE') + person.title.slice(1);
      return {
        person,
        ...(title ? { line: title } : {}),
        you: person.key === readerId,
        joins: i === people.length - 1,
      };
    });
  return { higher: [...rest].reverse().flatMap(step), managers: step(first) };
}
/**
 * The button over a manager that shows and hides the people above them, named for what a press does: "Visa 1 chef
 * ovanför", "Dölj 4 chefer ovanför".
 */
export const higherText = (count: number, open: boolean) =>
  `${open ? 'Dölj' : 'Visa'} ${count} ${count === 1 ? 'chef' : 'chefer'} ovanför`;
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
const count = new Intl.NumberFormat('sv-SE');
/**
 * How many report to a person, in two parts so that it is not missed under a long list of units: the number as the
 * house writes one, drawn large, and the rest of the sentence under it ("personer rapporterar till Lisa Frisk",
 * "person rapporterar till dig" on the reader's own page). Null when nobody does.
 */
export const reportsFigure = (reports: number, name: string, own: boolean): { value: string; line: string } | null =>
  reports > 0
    ? {
        value: count.format(reports),
        line: `${reports === 1 ? 'person' : 'personer'} rapporterar till ${own ? 'dig' : name}`,
      }
    : null;
/** "1 enhet", "9 enheter": how many units a person leads, at the end of Leder's heading. Undefined for none. */
export const leadsText = (units: number): string | undefined =>
  units > 0 ? `${count.format(units)} ${units === 1 ? 'enhet' : 'enheter'}` : undefined;
