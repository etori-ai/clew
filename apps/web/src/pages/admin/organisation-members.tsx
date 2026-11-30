import { Fragment, useId } from 'react';
import type { OrganisationPerson, OrganisationUnitPeople, StaffPerson } from '@clew/contracts';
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
  VStack,
} from '@clew/ui';
import { PersonNameLink, usePersonPageHref } from '../../components/people/person-name-link';
import { DOT } from '../../dot';
import { peopleCountLabel } from './labels';

const names = new Intl.ListFormat('sv', { type: 'conjunction' });

/** D147. A person's reporting line comes from their employments, including a gap or a reciprocal link. */
function organisationReportingLine(person: OrganisationPerson): string | null {
  if (!person.enabled) return null;
  if (person.gap === 'none') return 'Ingen chef angiven';
  if (person.gap === 'inactive') return 'Chefen är avstängd';
  if (person.gap === 'round') return `Rapporterar i cirkel med ${names.format((person.circle ?? []).map(m => m.name))}`;
  if (!person.managers.length) return null;
  return `${person.managers.length === 1 ? 'Chef' : 'Chefer'}: ${names.format(person.managers.map(m => m.name))}`;
}

export function OrganisationPersonCard({ person, highlighted }: { person: OrganisationPerson; highlighted?: boolean }) {
  const href = usePersonPageHref(person);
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
          {!person.enabled && <Badge variant="neutral" label="Avstängd" />}
          {person.enabled && person.gap && <Badge variant="warning" label="Utan chef" />}
          {person.elsewhere && <Text type="supporting">Anställd på en annan enhet</Text>}
          {line && (
            <Text type="supporting" wordBreak="break-word">
              {line}
            </Text>
          )}
          {person.email && (
            <Text type="supporting" wordBreak="break-word">
              {person.email}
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

function MembersGroup({ title, unit, people }: { title: string; unit: string; people: OrganisationPerson[] }) {
  const id = useId();
  if (!people.length) return null;
  return (
    <VStack as="section" aria-labelledby={id} gap={2}>
      <HStack gap={2} vAlign="center">
        <Heading level={3} id={id}>
          {title}
        </Heading>
        <Text type="supporting" hasTabularNumbers aria-hidden>
          {people.length}
        </Text>
      </HStack>
      <Grid columns={{ minWidth: 230, max: 3 }} gap={3} role="list" aria-label={`${title}${DOT}${unit}`}>
        {people.map(person => (
          <OrganisationPersonCard key={person.id} person={person} />
        ))}
      </Grid>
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
