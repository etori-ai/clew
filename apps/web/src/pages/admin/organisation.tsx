import { useEffect, useId, useMemo, useRef, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { OrganisationOverview, OrganisationUnit, SessionUser } from '@clew/contracts';
import {
  Badge,
  Banner,
  Button,
  Card,
  Collapsible,
  EmptyState,
  Grid,
  Heading,
  Link,
  List,
  ListItem,
  Text,
  VStack,
} from '@clew/ui';
import { ApiError } from '../../api';
import { AsyncContent, ContentSkeleton } from '../../components/shell/loading';
import { usePageTitle } from '../../page-title';
import { adminQueries } from '../../queries';
import { errorMessage } from '../../query-policy';
import { peopleCountLabel } from './labels';
import { OrganisationChart } from './organisation-chart';
import { OrganisationMembers } from './organisation-members';
import { AdminShell } from './shell';

const PATH = '/admin/organisation';
const names = new Intl.ListFormat('sv', { type: 'conjunction' });

function unitAddress(search: URLSearchParams, id: string | null) {
  const params = new URLSearchParams(search);
  if (id) params.set('unit', id);
  else params.delete('unit');
  return params.size ? `${PATH}?${params}` : PATH;
}

function listed(nodes: ReactNode[]) {
  let at = 0;
  return names
    .formatToParts(nodes.map((_, i) => String(i)))
    .map(part => (part.type === 'element' ? nodes[at++] : part.value));
}

/** Joining the catalogue's own four diagnostics keeps the import visible without mixing it into the reporting line. */
function CatalogueProblems({
  overview,
  unitHref,
}: {
  overview: OrganisationOverview;
  unitHref: (id: string) => string;
}) {
  const heading = useId();
  const { units, unplaced, unmanaged } = overview;
  const leaderless = units.filter(u => u.line === 'none' && u.placed > 0);
  const unnamed = units.filter(u => !u.pushed);
  const gapped = units.filter(u => u.unmanaged > 0);
  const unitLink = (unit: OrganisationUnit) => (
    <Link key={unit.unitId} href={unitHref(unit.unitId)} weight="semibold" hasUnderline>
      {unit.unitLabel}
    </Link>
  );
  const problems: Array<{ mark: string; title: string; text: string; units?: OrganisationUnit[]; action?: ReactNode }> =
    [
      ...(unplaced > 0
        ? [
            {
              mark: 'Ingen åtkomst',
              title: `${peopleCountLabel(unplaced)} saknar enhet`,
              text: 'De finns i Clew men kommer inte åt något förrän katalogen har placerat dem på en enhet.',
              action: (
                <Button size="sm" variant="secondary" label="Till Användare" href="/admin/users?status=no-access" />
              ),
            },
          ]
        : []),
      ...(unmanaged > 0
        ? [
            {
              mark: 'Utan chef',
              title: `${peopleCountLabel(unmanaged)} på ${gapped.length.toLocaleString('sv-SE')} ${gapped.length === 1 ? 'enhet' : 'enheter'} har ingen chef`,
              units: gapped,
              text: 'Katalogen anger ingen aktiv chef på deras anställningar, så de står inte på någons lista i Personal och ingen kan agera som deras chef. Rätta chefen på anställningen i katalogen.',
            },
          ]
        : []),
      ...(leaderless.length > 0
        ? [
            {
              mark: 'Saknar chef',
              title: `${leaderless.length.toLocaleString('sv-SE')} ${leaderless.length === 1 ? 'enhet har' : 'enheter har'} personer men ingen chef`,
              units: leaderless,
              text: 'Ingen leder enheten. Personerna där kan ändå ha en chef: vem de rapporterar till anges på deras anställningar.',
            },
          ]
        : []),
      ...(unnamed.length > 0
        ? [
            {
              mark: 'Saknar enhetsgrupp',
              title: `${unnamed.length.toLocaleString('sv-SE')} ${unnamed.length === 1 ? 'enhet saknar' : 'enheter saknar'} enhetsgrupp`,
              units: unnamed,
              text: 'Katalogen har fört in personer på enheten men inte enheten själv, så den har varken namn eller plats i trädet.',
            },
          ]
        : []),
    ];

  if (!problems.length) return null;
  return (
    <VStack as="section" gap={3} aria-labelledby={heading}>
      <Heading level={3} accessibilityLevel={2} id={heading}>
        Att rätta i katalogen
      </Heading>
      <Card padding={0}>
        <List aria-labelledby={heading} hasDividers>
          {problems.map(problem => {
            const affected = problem.units ?? [];
            const longList = affected.length > 3;
            return (
              <ListItem
                key={problem.mark}
                label={
                  <VStack gap={1} hAlign="start">
                    <Badge variant="warning" label={problem.mark} />
                    <Text weight="semibold">
                      {problem.title}
                      {!longList && affected.length > 0 && <>: {listed(affected.map(unitLink))}</>}
                    </Text>
                  </VStack>
                }
                description={
                  <VStack gap={2} hAlign="start">
                    <Text type="supporting">{problem.text}</Text>
                    {problem.action}
                    {longList && (
                      <VStack width="100%">
                        <Collapsible
                          defaultIsOpen={false}
                          chevronPosition="start"
                          trigger={
                            <Text weight="semibold">Berörda enheter ({affected.length.toLocaleString('sv-SE')})</Text>
                          }
                        >
                          <VStack role="list" aria-label={`Berörda enheter: ${problem.mark}`} paddingBlock={2}>
                            <Grid columns={{ minWidth: 192, max: 3, repeat: 'fit' }} gap={2}>
                              {affected.map(unit => (
                                <VStack key={unit.unitId} role="listitem">
                                  {unitLink(unit)}
                                </VStack>
                              ))}
                            </Grid>
                          </VStack>
                        </Collapsible>
                      </VStack>
                    )}
                  </VStack>
                }
              />
            );
          })}
        </List>
      </Card>
    </VStack>
  );
}

function ReadError({ error, fallback, retry }: { error: Error; fallback: string; retry: () => void }) {
  // A refused request or an unknown unit is a catalogue answer. Retrying only helps temporary failures.
  const transient = !(error instanceof ApiError) || error.status >= 500;
  return (
    <Banner
      role="alert"
      status="error"
      collapsible={false}
      title={errorMessage(error, fallback)}
      endContent={transient ? <Button size="sm" variant="secondary" label="Försök igen" onClick={retry} /> : undefined}
    />
  );
}

export function AdminOrganisationPage({ user }: { user: SessionUser }) {
  const [search] = useSearchParams();
  const id = search.get('unit') || null;
  const overview = useQuery(adminQueries.organisation);
  const members = useQuery({ ...adminQueries.organisationUnit(id ?? ''), enabled: id !== null });
  const catalogue = overview.isError ? undefined : overview.data;
  const roster = members.isError ? undefined : members.data;
  const { byId, below } = useMemo(() => {
    const byId = new Map<string, OrganisationUnit>();
    const below = new Map<string | null, OrganisationUnit[]>();
    for (const unit of catalogue?.units ?? []) {
      byId.set(unit.unitId, unit);
      const siblings = below.get(unit.parentId);
      if (siblings) siblings.push(unit);
      else below.set(unit.parentId, [unit]);
    }
    return { byId, below };
  }, [catalogue]);
  const unit = id ? byId.get(id) : undefined;
  const unitHref = (to: string) => unitAddress(search, to);
  const overviewHref = unitAddress(search, null);
  const title = id ? (unit?.unitLabel ?? roster?.unitLabel ?? 'Enheten') : 'Organisation';
  usePageTitle(title);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousUnit = useRef(id);
  useEffect(() => {
    if (previousUnit.current !== id) heading.current?.focus();
    previousUnit.current = id;
  }, [id]);

  const peopleContent = id && (
    <AsyncContent pending={members.isPending} fallback={<ContentSkeleton heading={false} />} gap={4}>
      {members.isError && (
        <ReadError
          error={members.error}
          fallback="Personerna kunde inte hämtas."
          retry={() => void members.refetch()}
        />
      )}
      {roster && <OrganisationMembers data={roster} unitHref={unitHref} standalone={!unit} />}
    </AsyncContent>
  );
  let meta: string | undefined;
  if (unit) {
    meta = `${peopleCountLabel(unit.placed)} på enheten`;
    if (below.has(unit.unitId)) meta += ` · ${peopleCountLabel(unit.branch)} i hela grenen`;
  } else if (!id && catalogue) {
    const count = catalogue.units.length;
    meta = `${count.toLocaleString('sv-SE')} ${count === 1 ? 'enhet' : 'enheter'}`;
  }

  let chart: ReactNode;
  if (!id && catalogue?.units.length === 0) {
    chart = (
      <Card>
        <EmptyState
          isCompact
          headingLevel={2}
          title="Ingen organisation ännu"
          description="Katalogen har inte fört in några enheter. När provisionern har kört visas de här."
        />
      </Card>
    );
  } else if (unit || (!id && catalogue)) {
    chart = (
      <OrganisationChart
        unit={unit}
        roots={below.get(null) ?? []}
        byId={byId}
        childrenOf={key => below.get(key) ?? []}
        unitHref={unitHref}
        overviewHref={overviewHref}
        people={roster?.people}
      >
        {peopleContent}
      </OrganisationChart>
    );
  } else if (id) {
    chart = (
      <VStack gap={4} hAlign="stretch">
        <Link href={overviewHref} hasUnderline>
          Till organisationen
        </Link>
        {peopleContent}
      </VStack>
    );
  }
  return (
    <AdminShell
      user={user}
      section="organisation"
      title={title}
      titleRef={heading}
      meta={
        meta && (
          <Text as="p" type="supporting" color="secondary">
            {meta}
          </Text>
        )
      }
      pending={overview.isPending && (!id || members.isPending)}
    >
      {overview.isError && (
        <ReadError
          error={overview.error}
          fallback="Organisationen kunde inte läsas."
          retry={() => void overview.refetch()}
        />
      )}
      {chart}
      {!id && catalogue && <CatalogueProblems overview={catalogue} unitHref={unitHref} />}
    </AdminShell>
  );
}
