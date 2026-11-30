import type { ReactNode } from 'react';
import type { OrganisationPerson, OrganisationUnit } from '@clew/contracts';
import {
  Badge,
  BreadcrumbItem,
  Breadcrumbs,
  Card,
  ClickableCard,
  Grid,
  Heading,
  HStack,
  PersonAvatar,
  StackItem,
  Text,
  VStack,
} from '@clew/ui';
import { DOT } from '../../dot';
import { peopleCountLabel } from './labels';
import { OrganisationPersonCard } from './organisation-members';
import './organisation-chart.css';

interface OrganisationChartProps {
  unit: OrganisationUnit | undefined;
  roots: readonly OrganisationUnit[];
  childrenOf: (id: string) => readonly OrganisationUnit[];
  byId: ReadonlyMap<string, OrganisationUnit>;
  unitHref: (id: string) => string;
  overviewHref: string;
  people?: readonly OrganisationPerson[];
  children?: ReactNode;
}

const number = new Intl.NumberFormat('sv-SE');

function UnitMarks({ unit, childCount }: { unit: OrganisationUnit; childCount: number }) {
  const marks = [
    ...(!unit.pushed ? ['Saknar enhetsgrupp'] : []),
    ...(unit.line === 'none' && unit.placed > 0 ? ['Saknar chef'] : []),
    ...(unit.unmanaged > 0 ? [`${peopleCountLabel(unit.unmanaged)} utan chef`] : []),
  ];
  const empty = unit.placed === 0 && childCount === 0;
  if (!marks.length && !empty) return null;
  return (
    <HStack gap={1} wrap="wrap">
      {marks.map(mark => (
        <Badge key={mark} variant="warning" label={mark} />
      ))}
      {empty && <Badge variant="neutral" label="Tom" />}
    </HStack>
  );
}

/** Unit cards lead to one place; person links are on the page of the unit they lead. */
function UnitCard({
  unit,
  childCount,
  href,
  position = 'child',
}: {
  unit: OrganisationUnit;
  childCount: number;
  href: string;
  position?: 'root' | 'parent' | 'child';
}) {
  const structural = childCount > 0 && unit.placed === 0 && unit.managers.length === 0;
  const branch = `${peopleCountLabel(unit.branch)} i hela grenen`;
  const below = `${number.format(childCount)} ${childCount === 1 ? 'underenhet' : 'underenheter'}`;
  return (
    <ClickableCard
      label={unit.unitLabel}
      href={href}
      width="100%"
      height="100%"
      variant={position === 'child' ? 'default' : 'muted'}
    >
      <VStack gap={3}>
        <Text type="large" weight="semibold" wordBreak="break-word" color={position === 'root' ? 'accent' : 'primary'}>
          {unit.unitLabel}
        </Text>
        {unit.managers.length ? (
          <VStack gap={2}>
            {unit.managers.map(manager => (
              <HStack key={manager.id} gap={2} vAlign="center">
                <PersonAvatar person={manager} size="md" />
                <StackItem size="fill">
                  <VStack gap={0}>
                    <Text weight="semibold" wordBreak="break-word">
                      {manager.name}
                    </Text>
                    <Text type="supporting" wordBreak="break-word">
                      {manager.title ?? 'Chef'}
                    </Text>
                  </VStack>
                </StackItem>
              </HStack>
            ))}
          </VStack>
        ) : !structural ? (
          <Text type="supporting" color="secondary">
            Ingen chef
          </Text>
        ) : null}
        <VStack gap={0}>
          <Text type={structural ? 'body' : 'supporting'} weight={structural ? 'medium' : 'normal'} hasTabularNumbers>
            {structural ? branch : `${peopleCountLabel(unit.placed)} på enheten`}
          </Text>
          {childCount > 0 && (
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {structural ? below : branch + DOT + below}
            </Text>
          )}
        </VStack>
        <UnitMarks unit={unit} childCount={childCount} />
      </VStack>
    </ClickableCard>
  );
}

function ChildUnits({
  parent,
  childrenOf,
  unitHref,
}: Pick<OrganisationChartProps, 'childrenOf' | 'unitHref'> & { parent: OrganisationUnit }) {
  const units = childrenOf(parent.unitId);
  if (!units.length) return null;
  return (
    <VStack
      as="section"
      className="organisation-chart-branch"
      data-only-child={units.length === 1 || undefined}
      hAlign="center"
      gap={3}
      aria-label={`Enheter under ${parent.unitLabel}`}
    >
      <Heading level={3} accessibilityLevel={2} justify="center">
        Enheter under {parent.unitLabel} · {number.format(units.length)}
      </Heading>
      <Grid
        columns={{ minWidth: 212, max: 4, repeat: 'fit' }}
        width="100%"
        maxWidth={units.length === 1 ? 448 : '100%'}
        gap={3}
      >
        {units.map(child => (
          <UnitCard
            key={child.unitId}
            unit={child}
            childCount={childrenOf(child.unitId).length}
            href={unitHref(child.unitId)}
          />
        ))}
      </Grid>
    </VStack>
  );
}

function UnitLeadership({
  unit,
  people,
  childCount,
}: {
  unit: OrganisationUnit;
  people: readonly OrganisationPerson[] | undefined;
  childCount: number;
}) {
  const managers = people?.filter(person => person.enabled && person.role === 'manager');
  const count = managers?.length ?? unit.managers.length;
  const title = (count > 1 ? 'Chefer för ' : 'Chef för ') + unit.unitLabel;
  return (
    <VStack as="section" aria-label={title} gap={2} width="100%" maxWidth={448}>
      <Heading level={3} accessibilityLevel={2} justify="center" wordBreak="break-word">
        {title}
      </Heading>
      {count > 0 ? (
        <VStack role="list" aria-label={title} gap={2}>
          {managers
            ? managers.map(person => <OrganisationPersonCard key={person.id} person={person} highlighted />)
            : unit.managers.map(manager => (
                <VStack key={manager.id} role="listitem">
                  <Card padding={3} variant="muted">
                    <HStack gap={3} vAlign="center">
                      <PersonAvatar person={manager} size="lg" />
                      <StackItem size="fill">
                        <VStack gap={1}>
                          <Text weight="semibold" wordBreak="break-word">
                            {manager.name}
                          </Text>
                          {manager.title && (
                            <Text type="supporting" wordBreak="break-word">
                              {manager.title}
                            </Text>
                          )}
                        </VStack>
                      </StackItem>
                    </HStack>
                  </Card>
                </VStack>
              ))}
        </VStack>
      ) : (
        <Card padding={3} variant="muted">
          <Text>Ingen chef</Text>
        </Card>
      )}
      <UnitMarks unit={unit} childCount={childCount} />
    </VStack>
  );
}

/** The catalogue supplies a forest. Opening one unit reveals its immediate children and its own leaders. */
export function OrganisationChart({
  unit,
  roots,
  byId,
  childrenOf,
  unitHref,
  overviewHref,
  people,
  children,
}: OrganisationChartProps) {
  if (!unit) {
    return (
      <VStack as="section" aria-label="Organisationsschema">
        <Grid columns={{ minWidth: 356, max: 2, repeat: 'fit' }} gap={5} align="start">
          {roots.map(root => (
            <VStack key={root.unitId} as="section" aria-label={root.unitLabel} gap={0}>
              <VStack hAlign="center">
                <VStack width="100%" maxWidth={448}>
                  <UnitCard
                    unit={root}
                    href={unitHref(root.unitId)}
                    childCount={childrenOf(root.unitId).length}
                    position="root"
                  />
                </VStack>
              </VStack>
              <ChildUnits parent={root} childrenOf={childrenOf} unitHref={unitHref} />
            </VStack>
          ))}
        </Grid>
      </VStack>
    );
  }
  const ancestors: OrganisationUnit[] = [];
  const seen = new Set([unit.unitId]);
  for (let parentId = unit.parentId; parentId && !seen.has(parentId);) {
    const parent = byId.get(parentId);
    if (!parent) break;
    ancestors.unshift(parent);
    seen.add(parentId);
    parentId = parent.parentId;
  }
  const parent = ancestors.at(-1);
  return (
    <VStack as="section" aria-label="Organisationsschema" gap={5}>
      <Breadcrumbs label="Plats i organisationen" variant="supporting">
        <BreadcrumbItem href={overviewHref}>Organisation</BreadcrumbItem>
        {ancestors.map(above => (
          <BreadcrumbItem key={above.unitId} href={unitHref(above.unitId)}>
            {above.unitLabel}
          </BreadcrumbItem>
        ))}
        <BreadcrumbItem isCurrent>{unit.unitLabel}</BreadcrumbItem>
      </Breadcrumbs>
      <VStack gap={0}>
        <VStack hAlign="center" gap={0}>
          {parent && (
            <VStack
              as="section"
              aria-label="Överordnad enhet"
              width="100%"
              maxWidth={448}
              className="organisation-chart-parent"
            >
              <UnitCard
                unit={parent}
                href={unitHref(parent.unitId)}
                childCount={childrenOf(parent.unitId).length}
                position="parent"
              />
            </VStack>
          )}
          <UnitLeadership unit={unit} people={people} childCount={childrenOf(unit.unitId).length} />
        </VStack>
        <ChildUnits parent={unit} childrenOf={childrenOf} unitHref={unitHref} />
        {children && (
          <VStack className="organisation-chart-branch" gap={5}>
            {children}
          </VStack>
        )}
      </VStack>
    </VStack>
  );
}
