import { Type } from 'typebox';
import {
  CapabilityError,
  SEARCH_CONNECTOR,
  type Actor,
  type Capability,
  type Connector,
  type ThreadDraft,
} from '@clew/connectors';
import {
  SourceLinkSchema,
  yearPlanByText,
  yearPlanDaysText,
  yearPlanLinkOf,
  yearPlanSpanText,
  type AuthenticatedContext,
  type YearPlanItem,
} from '@clew/contracts';
import { systemContext } from '../../system-context';
import { taskCard } from './domain';
import type { YearPlanUsecases } from './usecases';

/**
 * The year plan as part of Clew's core connector (D168 items 14 and 15), joined in the registry under the core
 * connector's id as the news and the errand lists are, so the module stays without a switch of its own (item 9):
 *
 * - `clew.yearplan`, the manager's next twelve months as a read: what the assistant reads beside the year's page and
 *   answers "vad händer i årshjulet?" from. Every row is template text an administrator wrote and names nobody, so
 *   the model reads the rows. Its rows are read on the year's page, the page it declares.
 * - a scan that makes a work item of each entry that asks the manager to do something (`focus`) while it is on, with
 *   the occurrence's last day as its deadline. One occurrence is one item (`taskCard`): the next scan after its last
 *   day resolves it, and the next occurrence is a new one. Nothing is stored by this module about the person; the
 *   item is theirs in the stream, as every scanned item is.
 * - `clew.yearplanLink`, the address an entry's own link leads to when it leaves Clew: the item's first button, so
 *   the manager is one press from where the work is done. It is read when the button is pressed, from the entries
 *   that ask the reader for something that day, so a link changed or taken away since the scan is never followed.
 *
 * All are for managers, as the year plan is; anyone else is out of scope for the reads and scanned to nothing.
 */
export const YEAR_PLAN_READ = SEARCH_CONNECTOR + '.yearplan';
export const YEAR_PLAN_LINK_READ = SEARCH_CONNECTOR + '.yearplanLink';
export const YEAR_PLAN_AREA = 'yearplan';
/** The most occurrences one read answers: a year of every entry an organisation may have is far more than is read. */
const ROWS_MAX = 100;
const KIND = { task: 'Att göra', notice: 'Att känna till' } as const;
const EVERYONE = 'Alla chefer';
const object = <T extends Record<string, Type.TSchema>>(properties: T) =>
  Type.Object(properties, { additionalProperties: false });
const YearPlanReadSchema = object({
  today: Type.String(),
  rows: Type.Array(
    object({
      title: Type.String(),
      when: Type.String(),
      status: Type.String(),
      kind: Type.String(),
      audience: Type.String(),
      text: Type.Optional(Type.String()),
      link: Type.Optional(Type.String()),
    }),
  ),
  omitted: Type.Optional(Type.Integer({ minimum: 1 })),
});
/** The link out an entry carries, when it leaves Clew: a page of Clew's own is reached from the year's page. */
const linkOut = (item: YearPlanItem) => {
  const link = item.link ? yearPlanLinkOf(item.link.href) : null;
  return link?.kind === 'external' ? link.href : undefined;
};
const row = (item: YearPlanItem) => {
  const link = linkOut(item);
  return {
    title: item.title,
    when: yearPlanSpanText(item),
    status: item.state === 'ongoing' ? `Pågår, ${lower(yearPlanDaysText(item))}` : yearPlanDaysText(item),
    kind: item.focus ? KIND.task : KIND.notice,
    audience: item.unitLabel ? `Chefer i ${item.unitLabel}` : EVERYONE,
    ...(item.text ? { text: item.text } : {}),
    ...(link ? { link } : {}),
  };
};
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** The persona a use case takes, built from the person's current grant as the other core modules build theirs. */
async function systemPersona(actor: Actor): Promise<AuthenticatedContext> {
  const persona = await systemContext(actor.id, 'connector:' + SEARCH_CONNECTOR);
  if (!persona) throw new Error('Okänd person.');
  return persona;
}

/** `persona` turns the registry's actor into a use-case persona; the unit tests hand in their own. */
export function yearPlanCapabilities(
  yearPlan: Pick<YearPlanUsecases, 'year' | 'tasks'>,
  persona: (actor: Actor) => Promise<AuthenticatedContext> = systemPersona,
): Required<Pick<Connector, 'capabilities' | 'areas' | 'scan'>> {
  const year: Capability<Record<string, never>> = {
    name: YEAR_PLAN_READ,
    kind: 'read',
    title: 'Årshjul',
    model: true,
    description:
      'Årshjulet för den som är chef: det som återkommer under organisationens år och gäller personen, tolv månader framåt från i dag, det som pågår först. För varje händelse: rubrik, när den pågår, hur långt det är kvar eller tills den börjar, om den är något chefen ska göra eller något att känna till, vilka chefer den gäller och vad den ber om. Tar ingen indata. Använd det när personen frågar vad som händer under året, vad som är på gång i årshjulet eller när något återkommande infaller. Står omitted i svaret är så många senare händelser inte med: säg att hela året finns på sidan Årshjul.',
    input: object({}),
    output: YearPlanReadSchema,
    scope: { roles: ['manager'] },
    page: '/year-plan',
    view: {
      kind: 'list',
      title: 'title',
      noun: { one: 'händelse', other: 'händelser' },
      empty: 'Inget i årshjulet de närmaste tolv månaderna.',
      fields: [
        { key: 'title', label: 'Händelse' },
        { key: 'when', label: 'När' },
        { key: 'status', label: 'Läge' },
        { key: 'kind', label: 'Posten är', format: 'status', tones: { [KIND.task]: 'warn' } },
        { key: 'audience', label: 'Gäller' },
        { key: 'text', label: 'Vad den ber om' },
        { key: 'link', label: 'Länk', format: 'link' },
      ],
    },
    run: async actor => {
      const { today, items } = await yearPlan.year(await persona(actor));
      return {
        today,
        rows: items.slice(0, ROWS_MAX).map(row),
        ...(items.length > ROWS_MAX ? { omitted: items.length - ROWS_MAX } : {}),
      };
    },
  };
  const link: Capability<{ entry: string }> = {
    name: YEAR_PLAN_LINK_READ,
    kind: 'read',
    title: 'Öppna postens länk',
    model: false,
    description: 'Adressen som länken på en pågående uppgift i årshjulet leder till.',
    input: object({ entry: Type.String({ minLength: 1, maxLength: 80 }) }),
    output: object({ url: SourceLinkSchema }),
    scope: { roles: ['manager'] },
    run: async (actor, input) => {
      const { items } = await yearPlan.tasks(await persona(actor));
      const item = items.find(i => i.id === input.entry);
      const url = item && linkOut(item);
      if (!url) throw new CapabilityError('Länken finns inte längre i årshjulet.', 'not-found');
      return { url };
    },
  };
  return {
    areas: [
      { id: YEAR_PLAN_AREA, title: 'Årshjul', roles: ['manager'], standing: [], schedules: [], icon: 'calendar' },
    ],
    capabilities: [year as Capability, link as Capability],
    scan: async actor => {
      const { observedAt, items } = await yearPlan.tasks(await persona(actor));
      const drafts: ThreadDraft[] = items.map(item => {
        const card = taskCard(item);
        // Where the work is done comes first (as the startsidan prototype's row leads straight into its service): an
        // entry's link out of Clew is the item's button, and the year's page is then the item's other read. A link to
        // a page of Clew's own cannot be an item's button, so that entry is reached through the year's page as before.
        const out = item.link && linkOut(item) ? item.link.label : undefined;
        return {
          topic: card.topic,
          area: YEAR_PLAN_AREA,
          title: item.title,
          // What the entry asks, as the administrator wrote it; the last day is the item's deadline, said beside it.
          summary: item.text ?? `En uppgift i årshjulet. ${yearPlanByText(item)}.`,
          reason: 'Pågår i årshjulet',
          deadline: item.to,
          actions: [
            ...(out
              ? [
                  {
                    id: 'link',
                    label: out,
                    capability: YEAR_PLAN_LINK_READ,
                    kind: 'read' as const,
                    role: 'primary' as const,
                    target: 'link' as const,
                    input: { entry: item.id },
                  },
                ]
              : []),
            {
              id: 'year',
              label: 'Visa i årshjulet',
              capability: YEAR_PLAN_READ,
              kind: 'read' as const,
              role: out ? ('secondary' as const) : ('primary' as const),
              target: 'panel' as const,
            },
          ],
          occurrences: [{ key: card.key, revision: card.revision, period: card.period }],
        };
      });
      return {
        drafts,
        observation: {
          scope: actor.unitId + ':' + actor.role,
          observedAt,
          version: observedAt,
          completeness: 'complete' as const,
          exhausted: true,
        },
      };
    },
  };
}
