import type { ReactNode } from 'react';
import type { OrganisationUnit, OrganisationUnitSummary } from '@clew/contracts';
import {
  Badge,
  BreadcrumbItem,
  Breadcrumbs,
  BuildingOfficeIcon,
  Card,
  ClickableCard,
  Grid,
  Heading,
  HStack,
  Icon,
  PersonAvatar,
  StackItem,
  Text,
  VStack,
} from '@clew/ui';
import { DOT } from '../../dot';
import { peopleCountLabel } from './labels';
import { OrganisationPersonCard, type OrganisationCardPerson } from './organisation-members';
import { drawnAbove, leaderLevels } from './reporting-groups';
import './organisation-chart.css';

export type OrganisationNode = OrganisationUnitSummary &
  Partial<Pick<OrganisationUnit, 'line' | 'pushed' | 'unmanaged' | 'top'>>;

interface OrganisationChartProps {
  unit: OrganisationNode | undefined;
  root: OrganisationNode | undefined;
  childrenOf: (id: string) => readonly OrganisationNode[];
  byId: ReadonlyMap<string, OrganisationNode>;
  unitHref: (id: string) => string;
  overviewHref: string;
  people?: readonly OrganisationCardPerson[];
  children?: ReactNode;
}

const number = new Intl.NumberFormat('sv-SE');

export function UnitMarks({
  unit,
  childCount,
  opened,
}: {
  unit: OrganisationNode;
  childCount: number;
  /**
   * The unit's own page: the notice above the chart says in words what the directory left wrong, and each person
   * without a manager or at the top of a line says so on their card, so the marks would repeat both.
   */
  opened?: boolean;
}) {
  const marks = opened
    ? []
    : [
        ...(unit.pushed === false ? ['Saknar enhetsgrupp'] : []),
        ...(unit.line === 'none' && unit.placed > 0 ? ['Saknar chef'] : []),
        // Said as whom they report to: "utan chef" beside the unit's leader read as being about the leader.
        ...(unit.unmanaged ? [`${peopleCountLabel(unit.unmanaged)} rapporterar inte till någon`] : []),
      ];
  const empty = unit.placed === 0 && childCount === 0;
  const top = opened ? 0 : unit.top;
  if (!marks.length && !empty && !top) return null;
  return (
    <HStack gap={1} wrap="wrap">
      {marks.map(mark => (
        <Badge key={mark} variant="warning" label={mark} />
      ))}
      {/* Somebody others report to whose employments name no manager, as a company's head: said, and no warning. */}
      {!!top && <Badge variant="neutral" label={`${peopleCountLabel(top)} överst i rapporteringen`} />}
      {empty && <Badge variant="neutral" label="Tom" />}
    </HStack>
  );
}

type CardPosition = 'root' | 'parent' | 'child';

/**
 * Unit cards start with the building that marks a unit, lead to one place and name only who leads the unit, as many
 * as do, under "Chef" or "Chefer" so that they are not read as the people placed there; person links are on the unit's page. A leader employed on another unit is
 * said to be, by its name: the same person is then on two cards and employed on one. In the reporting chart
 * (`reporting`) the units below are those that report to it rather than those under it.
 */
export function UnitCard({
  unit,
  childCount,
  href,
  position = 'child',
  reporting = false,
}: {
  unit: OrganisationNode;
  childCount: number;
  href: string;
  position?: CardPosition;
  reporting?: boolean;
}) {
  const structural = childCount > 0 && unit.placed === 0 && unit.managers.length === 0;
  const branch = `${peopleCountLabel(unit.branch)} i hela grenen`;
  const below = reporting
    ? `${number.format(childCount)} rapporterande ${childCount === 1 ? 'enhet' : 'enheter'}`
    : `${number.format(childCount)} ${childCount === 1 ? 'direkt underenhet' : 'direkta underenheter'}`;
  return (
    <ClickableCard
      label={unit.unitLabel}
      href={href}
      width="100%"
      height="100%"
      variant={position === 'child' ? 'default' : 'muted'}
    >
      <VStack gap={3}>
        {/* The building says that the card is a unit, as on Personal; a person's card starts with their portrait. */}
        <HStack gap={2} vAlign="center">
          <Icon icon={BuildingOfficeIcon} color="secondary" />
          <StackItem size="fill">
            <Text
              type="large"
              weight="semibold"
              wordBreak="break-word"
              color={position === 'root' ? 'accent' : 'primary'}
            >
              {unit.unitLabel}
            </Text>
          </StackItem>
        </HStack>
        {unit.managers.length ? (
          <VStack gap={2}>
            <Text type="supporting" color="secondary">
              {unit.managers.length === 1 ? 'Chef' : 'Chefer'}
            </Text>
            {unit.managers.map(manager => (
              <HStack key={manager.id} gap={2} vAlign="center">
                <PersonAvatar person={manager} size="md" />
                <StackItem size="fill">
                  <VStack gap={0}>
                    <Text weight="semibold" wordBreak="break-word">
                      {manager.name}
                    </Text>
                    {manager.title && (
                      <Text type="supporting" wordBreak="break-word">
                        {manager.title}
                      </Text>
                    )}
                    {manager.home && (
                      <Text type="supporting" color="secondary" wordBreak="break-word">
                        Anställd på {manager.home.unitLabel}
                      </Text>
                    )}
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
            {structural && !reporting ? branch : `${peopleCountLabel(unit.placed)} på enheten`}
          </Text>
          {childCount > 0 && (
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {structural || reporting ? below : branch + DOT + below}
            </Text>
          )}
        </VStack>
        <UnitMarks unit={unit} childCount={childCount} />
      </VStack>
    </ClickableCard>
  );
}

export function ChartUnitGrid({
  label,
  heading,
  count,
  branch = false,
  children,
}: {
  /** What the group is named by. */
  label: string;
  /**
   * The heading drawn over the cards where it says more than the label and the count: that the cards are units
   * ("Rapporterar till 1 enhet"), where the label alone could as well be about people.
   */
  heading?: string;
  count: number;
  branch?: boolean;
  children: ReactNode;
}) {
  return (
    <VStack
      as="section"
      className={branch ? 'organisation-chart-branch' : undefined}
      data-only-child={count === 1 || undefined}
      hAlign="center"
      gap={3}
      aria-label={label}
    >
      <Heading level={3} accessibilityLevel={2} justify="center">
        {heading ?? `${label} · ${number.format(count)}`}
      </Heading>
      <Grid
        columns={{ minWidth: 212, max: 4, repeat: 'fit' }}
        width="100%"
        maxWidth={count === 1 ? 448 : '100%'}
        gap={3}
      >
        {children}
      </Grid>
    </VStack>
  );
}

function ChildUnits({
  parent,
  childrenOf,
  unitHref,
}: Pick<OrganisationChartProps, 'childrenOf' | 'unitHref'> & { parent: OrganisationNode }) {
  const units = childrenOf(parent.unitId);
  if (!units.length) return null;
  return (
    <ChartUnitGrid label={`Enheter under ${parent.unitLabel}`} count={units.length} branch>
      {units.map(child => (
        <UnitCard
          key={child.unitId}
          unit={child}
          childCount={childrenOf(child.unitId).length}
          href={unitHref(child.unitId)}
        />
      ))}
    </ChartUnitGrid>
  );
}

/**
 * Who leads the unit, as one list under one heading. In the reporting chart (`reporting`) leaders who report to
 * another leader of the unit stand on a level of their own under those who report out of the unit or to nobody, with
 * the chart's line between two levels, so that the eye reads them as under and not beside. Where the chart draws
 * exactly whom a leader reports to (`drawnAbove`: the level above, or for the first level the leaders named on the
 * cards of the units above, `above`), the card leaves the words to a screen reader; otherwise it says them.
 */
function UnitLeadership({
  unit,
  people,
  childCount,
  reporting,
  above,
}: {
  unit: OrganisationNode;
  people: readonly OrganisationCardPerson[] | undefined;
  childCount: number;
  reporting: boolean;
  above: readonly string[];
}) {
  const leaders = people?.filter(person => person.role === 'manager' && (!('enabled' in person) || person.enabled));
  const levels = reporting && leaders ? leaderLevels(leaders) : leaders && [leaders];
  // Where a leader employed on another unit is employed, which the overview's row of the unit says.
  const homes = new Map(unit.managers.map(manager => [manager.id, manager.home]));
  const card = (person: OrganisationCardPerson, over: ReadonlySet<string>) => (
    <OrganisationPersonCard
      key={person.id}
      person={person}
      home={homes.get(person.id)}
      highlighted
      managersSaid={reporting && drawnAbove(person, over) ? 'chart' : undefined}
    />
  );
  const count = leaders?.length ?? unit.managers.length;
  const title = (count > 1 ? 'Chefer för ' : 'Chef för ') + unit.unitLabel;
  return (
    <VStack as="section" aria-label={title} gap={2} width="100%" maxWidth={448}>
      <Heading level={3} accessibilityLevel={2} justify="center" wordBreak="break-word">
        {title}
      </Heading>
      {count > 0 ? (
        <VStack role="list" aria-label={title} gap={2}>
          {levels
            ? levels.map((level, index) => (
                // A level is a plain group inside the list; the line after it leads down to the next level.
                <VStack
                  key={level[0]!.id}
                  gap={2}
                  className={index < levels.length - 1 ? 'organisation-chart-parent' : undefined}
                >
                  {level.map(person => card(person, new Set(index ? levels[index - 1]!.map(over => over.id) : above)))}
                </VStack>
              ))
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
                          {manager.home && (
                            <Text type="supporting" wordBreak="break-word">
                              Anställd på {manager.home.unitLabel}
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
      <UnitMarks unit={unit} childCount={childCount} opened />
    </VStack>
  );
}

/** A company's root and its immediate units, or one unit with its neighbours and leaders. */
export function OrganisationChart({
  unit,
  root,
  byId,
  childrenOf,
  unitHref,
  overviewHref,
  people,
  children,
}: OrganisationChartProps) {
  if (!unit) {
    return (
      root && (
        <VStack as="section" aria-label="Organisationsschema">
          <VStack as="section" aria-label={root.unitLabel} gap={0}>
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
        </VStack>
      )
    );
  }
  const ancestors: OrganisationNode[] = [];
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
    <ChartDetail
      label="Organisationsschema"
      unit={unit}
      ancestors={ancestors}
      overviewHref={overviewHref}
      unitHref={unitHref}
      people={people}
      childCount={childrenOf(unit.unitId).length}
      parents={
        parent && (
          <VStack
            as="section"
            aria-label="Överordnad enhet"
            width="100%"
            maxWidth={448}
            className="organisation-chart-parent"
          >
            <VStack paddingBlockEnd={2}>
              <Heading level={3} accessibilityLevel={2} justify="center">
                Överordnad enhet
              </Heading>
            </VStack>
            <UnitCard
              unit={parent}
              href={unitHref(parent.unitId)}
              childCount={childrenOf(parent.unitId).length}
              position="parent"
            />
          </VStack>
        )
      }
    >
      <ChildUnits parent={unit} childrenOf={childrenOf} unitHref={unitHref} />
      {children && (
        <VStack className="organisation-chart-branch" gap={5}>
          {children}
        </VStack>
      )}
    </ChartDetail>
  );
}

export function ChartDetail({
  label,
  unit,
  ancestors,
  overviewHref,
  unitHref,
  people,
  childCount,
  parents,
  reporting = false,
  above = [],
  children,
}: {
  label: string;
  unit: OrganisationNode;
  ancestors: readonly OrganisationNode[];
  overviewHref: string;
  unitHref: (id: string) => string;
  people: readonly OrganisationCardPerson[] | undefined;
  childCount: number;
  parents: ReactNode;
  /** The reporting chart, where the unit's leaders are laid out by how they report to each other. */
  reporting?: boolean;
  /** In the reporting chart: the leaders named on the cards of `parents`, whom the line from them leads down from. */
  above?: readonly string[];
  children: ReactNode;
}) {
  return (
    <VStack as="section" aria-label={label} gap={5}>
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
          {parents}
          <UnitLeadership unit={unit} people={people} childCount={childCount} reporting={reporting} above={above} />
        </VStack>
        {children}
      </VStack>
    </VStack>
  );
}
