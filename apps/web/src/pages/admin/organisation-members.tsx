import { Fragment, useId } from 'react';
import type {
  OrganisationDirectoryPerson,
  OrganisationDirectoryUnit,
  OrganisationPerson,
  OrganisationUnitPeople,
  StaffPerson,
} from '@clew/contracts';
import {
  Badge,
  Card,
  ClickableCard,
  EmptyState,
  Grid,
  Heading,
  HStack,
  Link,
  List,
  ListItem,
  PersonAvatar,
  StackItem,
  Text,
  VisuallyHidden,
  VStack,
} from '@clew/ui';
import { PersonNameLink, usePersonPageHref } from '../../components/people/person-name-link';
import { DOT } from '../../dot';
import { peopleCountLabel } from './labels';
import { leaderLevels, reportingGroups } from './reporting-groups';

const names = new Intl.ListFormat('sv', { type: 'conjunction' });

/**
 * D147. Whom a person reports to, from their employments (`managers`), or why to nobody. Said as "Rapporterar till …"
 * and never as "Chef: …", which on a card under "Chefer för …" read as what the person is. Somebody at the top of a
 * line has the badge that says so and no line. Why somebody reports to nobody is in the administrator's read alone
 * (`enabled`, `gap`): every other reader is told whom a person reports to, as on the person's own page (D155, D158).
 */
function organisationReportingLine(person: OrganisationCardPerson): { text: string; managers?: true } | null {
  if ('enabled' in person) {
    if (!person.enabled) return null;
    if (person.gap === 'none') return person.top ? null : { text: 'Ingen chef angiven' };
    if (person.gap === 'inactive') return { text: 'Chefen är avstängd' };
    if (person.gap === 'round')
      return { text: `Rapporterar i cirkel med ${names.format((person.circle ?? []).map(m => m.name))}` };
  }
  if (!person.managers.length) return null;
  return { text: `Rapporterar till ${names.format(person.managers.map(m => m.name))}`, managers: true };
}

export type OrganisationCardPerson = OrganisationPerson | OrganisationDirectoryPerson;

export function OrganisationPersonCard({
  person,
  highlighted,
  home,
  managersSaid,
}: {
  person: OrganisationCardPerson;
  highlighted?: boolean;
  /**
   * Whom the person reports to is already said, so the card does not repeat it: by the `heading` above the card, in
   * words that everybody has, or by the `chart`, whose lines only the eye has, so the words stay for a screen reader.
   * Why somebody reports to nobody is said on the card whichever.
   */
  managersSaid?: 'heading' | 'chart';
  /** For someone who leads the unit and is employed on another (`elsewhere`): that unit, when the overview says it. */
  home?: { unitLabel: string };
}) {
  const href = usePersonPageHref(person);
  const details = 'enabled' in person ? person : undefined;
  const line = organisationReportingLine(person);
  const variant = highlighted ? 'muted' : 'default';
  const content = (
    <HStack gap={3} vAlign="start">
      <PersonAvatar person={person} size="lg" />
      <StackItem size="fill">
        <VStack gap={1}>
          <Text weight="semibold" wordBreak="break-word">
            {person.name}
          </Text>
          {person.title && (
            <Text type="supporting" wordBreak="break-word">
              {person.title}
            </Text>
          )}
          {details && !details.enabled && <Badge variant="neutral" label="Avstängd" />}
          {/* Somebody others report to whose employments name no manager is at the top of a line: no warning. */}
          {person.top && <Badge variant="neutral" label="Överst i rapporteringen" />}
          {details?.enabled && details.gap && !details.top && <Badge variant="warning" label="Utan chef" />}
          {person.elsewhere && (
            <Text type="supporting" wordBreak="break-word">
              {home ? `Anställd på ${home.unitLabel}` : 'Anställd på en annan enhet'}
            </Text>
          )}
          {line &&
            (!line.managers || !managersSaid ? (
              <Text type="supporting" wordBreak="break-word">
                {line.text}
              </Text>
            ) : (
              managersSaid === 'chart' && <VisuallyHidden>{line.text}</VisuallyHidden>
            ))}
          {details?.email && (
            <Text type="supporting" wordBreak="break-word">
              {details.email}
            </Text>
          )}
        </VStack>
      </StackItem>
    </HStack>
  );
  return (
    <VStack role="listitem">
      {href ? (
        <ClickableCard
          label={person.title ? person.name + DOT + person.title : person.name}
          href={href}
          padding={3}
          variant={variant}
        >
          {content}
        </ClickableCard>
      ) : (
        <Card padding={3} variant={variant}>
          {content}
        </Card>
      )}
    </VStack>
  );
}

function MembersGroup({
  title,
  unit,
  people,
  level = 3,
  managersSaid = false,
}: {
  title: string;
  unit: string;
  people: OrganisationCardPerson[];
  /** 4 for a group inside a section that has its own heading. */
  level?: 3 | 4;
  /** The title names whom these people report to. */
  managersSaid?: boolean;
}) {
  const id = useId();
  if (!people.length) return null;
  return (
    <VStack as="section" aria-labelledby={id} gap={2}>
      <HStack gap={2} vAlign="center">
        <Heading level={level} id={id}>
          {title}
        </Heading>
        <Text type="supporting" hasTabularNumbers aria-hidden>
          {people.length}
        </Text>
      </HStack>
      <Grid columns={{ minWidth: 230, max: 3 }} gap={3} role="list" aria-label={`${title}${DOT}${unit}`}>
        {people.map(person => (
          <OrganisationPersonCard key={person.id} person={person} managersSaid={managersSaid ? 'heading' : undefined} />
        ))}
      </Grid>
    </VStack>
  );
}

/**
 * The employees of a unit in the reporting chart: the active people who belong to it and do not lead it. When they
 * report to different people they are listed under each, the unit's own leaders first in the order the chart shows
 * them, then managers elsewhere and last those who report to nobody; when all report to the same, as one list.
 */
export function ReportingMembers({
  unit,
  people,
  diagnostics,
}: {
  unit: string;
  people: readonly OrganisationCardPerson[];
  /**
   * The administrator's read, where somebody without a manager is a fault of the directory and is headed "Utan chef"
   * as their card is marked. Every other reader has the words of the person's own page, "Ingen chef angiven".
   */
  diagnostics: boolean;
}) {
  const id = useId();
  const active = people.filter(person => !('enabled' in person) || person.enabled);
  const employees = active.filter(person => person.role !== 'manager' && !person.elsewhere);
  const leaders = leaderLevels(active.filter(person => person.role === 'manager'))
    .flat()
    .map(person => person.id);
  const groups = reportingGroups(employees, leaders, diagnostics ? 'Utan chef' : 'Ingen chef angiven');
  if (groups.length < 2) return <MembersGroup title="Medarbetare" unit={unit} people={employees} />;
  return (
    <VStack as="section" aria-labelledby={id} gap={4}>
      <HStack gap={2} vAlign="center">
        <Heading level={3} id={id}>
          Medarbetare
        </Heading>
        <Text type="supporting" hasTabularNumbers aria-hidden>
          {employees.length}
        </Text>
      </HStack>
      {groups.map(group => (
        <MembersGroup key={group.key} title={group.label} unit={unit} people={group.people} level={4} managersSaid />
      ))}
    </VStack>
  );
}

export function DirectoryMembers({ data, standalone }: { data: OrganisationDirectoryUnit; standalone: boolean }) {
  if (!data.people.length) return <EmptyState isCompact headingLevel={3} title="Ingen är placerad på enheten" />;
  const leads = data.people.filter(person => person.role === 'manager');
  return (
    <VStack gap={5}>
      {standalone && (
        <MembersGroup title={leads.length === 1 ? 'Chef' : 'Chefer'} unit={data.unitLabel} people={leads} />
      )}
      <MembersGroup
        title="Medarbetare"
        unit={data.unitLabel}
        people={data.people.filter(person => person.role !== 'manager')}
      />
    </VStack>
  );
}

function ReportDetails({ person, unitHref }: { person: StaffPerson; unitHref: (id: string) => string }) {
  const groups = (['manager', 'employee'] as const)
    .map(role => ({ role, units: (person.below ?? []).filter(unit => unit.role === role) }))
    .filter(group => group.units.length);
  return (
    <Text type="supporting" wordBreak="break-word">
      {groups.map(({ role, units }, index) => (
        <Fragment key={role}>
          {index > 0 && DOT}
          {role === 'manager' ? 'Chef för ' : 'Medarbetare på '}
          {names.formatToParts(units.map((_, i) => String(i))).map((part, i) => {
            if (part.type !== 'element') return part.value;
            const unit = units[Number(part.value)]!;
            return (
              <Link key={i} href={unitHref(unit.unitId)} type="supporting" hasUnderline>
                {unit.unitLabel}
              </Link>
            );
          })}
        </Fragment>
      ))}
      {person.email && `${groups.length ? DOT : ''}${person.email}`}
    </Text>
  );
}

export function OrganisationMembers({
  data,
  unitHref,
  standalone,
}: {
  data: OrganisationUnitPeople;
  unitHref: (id: string) => string;
  /** The overview is unavailable. Include the leaders and placement count normally shown above the roster. */
  standalone: boolean;
}) {
  const reportsId = useId();
  const employees = data.people.filter(person => person.role !== 'manager');
  const managers = data.people.filter(person => person.role === 'manager');
  const activeManagers = managers.filter(person => person.enabled);
  const disabledManagers = managers.filter(person => !person.enabled);
  const belonging = data.people.filter(person => !person.elsewhere);
  const off = belonging.filter(person => !person.enabled).length;
  const active = belonging.length - off;
  const leads = activeManagers.map(person => person.name);
  const reportsTitle = `Rapporterar till ${names.format(leads)}`;
  return (
    <VStack gap={5}>
      {belonging.length > 0 && (off > 0 || standalone) && (
        <Text type="supporting" role="status">
          {`${peopleCountLabel(active)} på enheten${off ? ` och ${off} ${off === 1 ? 'avstängd' : 'avstängda'}` : ''}`}
        </Text>
      )}
      {!belonging.length && (
        <EmptyState
          isCompact
          headingLevel={3}
          title="Ingen är placerad på enheten"
          description="Katalogen har inte fört in någon som tillhör den här enheten."
        />
      )}
      {standalone && (
        <MembersGroup title={leads.length === 1 ? 'Chef' : 'Chefer'} unit={data.unitLabel} people={activeManagers} />
      )}
      <MembersGroup title="Medarbetare" unit={data.unitLabel} people={employees} />
      <MembersGroup title="Avstängda chefer" unit={data.unitLabel} people={disabledManagers} />
      {data.reports.length > 0 && (
        <VStack as="section" aria-labelledby={reportsId} gap={2}>
          <HStack gap={2} vAlign="center">
            <Heading level={3} id={reportsId}>
              {reportsTitle}
            </Heading>
            <Text type="supporting" hasTabularNumbers aria-hidden>
              {data.reports.length}
            </Text>
          </HStack>
          <Text type="supporting">
            Personer på andra enheter som enligt sin anställning rapporterar till{' '}
            {leads.length === 1 ? 'enhetens chef' : 'någon av enhetens chefer'}.
          </Text>
          <List aria-label={`${reportsTitle}${DOT}${data.unitLabel}`} edge="flush" hasDividers>
            {data.reports.map(person => (
              <ListItem
                key={person.id}
                startContent={<PersonAvatar person={person} size="md" />}
                label={<PersonNameLink person={person} />}
                description={
                  <VStack paddingBlockStart={1}>
                    <ReportDetails person={person} unitHref={unitHref} />
                  </VStack>
                }
              />
            ))}
          </List>
        </VStack>
      )}
    </VStack>
  );
}
