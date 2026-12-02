import { useCallback, useEffect, useId, useMemo, useRef, type ReactNode } from 'react';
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
  SegmentedControl,
  SegmentedControlItem,
  Selector,
  Text,
  VStack,
  useMediaQuery,
} from '@clew/ui';
import { ApiError } from '../../api';
import { AsyncContent, ContentSkeleton } from '../../components/shell/loading';
import { mobileQuery, shortQuery } from '../../media';
import { usePageTitle } from '../../page-title';
import { organisationQueries } from '../../queries';
import { errorMessage } from '../../query-policy';
import { useNav } from '../../components/shell/nav';
import { PageFrame } from '../../components/shell/page-frame';
import { Shell } from '../../components/shell/shell';
import { peopleCountLabel } from './labels';
import { OrganisationCanvas } from './organisation-canvas';
import { OrganisationChart, type OrganisationNode } from './organisation-chart';
import { DirectoryMembers, OrganisationMembers, ReportingMembers } from './organisation-members';
import { OrganisationReportingChart } from './organisation-reporting';
import { AdminShell } from './shell';

const names = new Intl.ListFormat('sv', { type: 'conjunction' });

function unitAddress(path: string, search: URLSearchParams, id: string | null, company?: string) {
  const params = new URLSearchParams(search);
  params.delete('company');
  if (id) params.set('unit', id);
  else params.delete('unit');
  if (company) params.set('company', company);
  return params.size ? `${path}?${params}` : path;
}

function listed(nodes: ReactNode[]) {
  let at = 0;
  return names
    .formatToParts(nodes.map((_, i) => String(i)))
    .map(part => (part.type === 'element' ? nodes[at++] : part.value));
}

/**
 * What a problem the directory left means and where it is mended, in the words the overview's list and an opened
 * unit's notice share.
 */
const PROBLEM_TEXT = {
  unmanaged:
    'Katalogen anger ingen aktiv chef på deras anställningar, så de står inte på någons lista i Personal och ingen kan agera som deras chef. Rätta chefen på anställningen i katalogen.',
  leaderless:
    'Ingen leder enheten. Personerna där kan ändå ha en chef: vem de rapporterar till anges på deras anställningar.',
  unnamed:
    'Katalogen har fört in personer på enheten men inte enheten själv, så den har varken namn eller plats i trädet.',
};

/**
 * What the directory left wrong on the opened unit, said once above its chart (D158): among other units the unit's
 * card has it as marks, and here the page has room to say what the problem is and where it is mended. The people it
 * is about carry "Utan chef" on their own cards below. One notice whatever the number of problems: Astryx's Banner is
 * not stacked.
 */
function UnitProblems({ unit }: { unit: OrganisationNode }) {
  const problems = [
    ...(unit.unmanaged
      ? [
          {
            title: `${peopleCountLabel(unit.unmanaged)} på enheten har ingen chef`,
            text:
              unit.unmanaged === 1
                ? 'Katalogen anger ingen aktiv chef på personens anställning, så personen står inte på någons lista i Personal och ingen kan agera som chef. Personen är märkt ”Utan chef” här nedanför. Rätta chefen på anställningen i katalogen.'
                : 'Katalogen anger ingen aktiv chef på deras anställningar, så de står inte på någons lista i Personal och ingen kan agera som deras chef. De är märkta ”Utan chef” här nedanför. Rätta chefen på anställningen i katalogen.',
          },
        ]
      : []),
    ...(unit.line === 'none' && unit.placed > 0
      ? [{ title: 'Enheten har personer men ingen chef', text: PROBLEM_TEXT.leaderless }]
      : []),
    ...(unit.pushed === false ? [{ title: 'Enheten saknar enhetsgrupp', text: PROBLEM_TEXT.unnamed }] : []),
  ];
  const [first] = problems;
  if (!first) return null;
  if (problems.length === 1) return <Banner status="warning" title={first.title} description={first.text} />;
  return (
    <Banner
      status="warning"
      title="Att rätta i katalogen för enheten"
      description={
        <VStack gap={2}>
          {problems.map(problem => (
            <Text key={problem.title}>
              <Text weight="semibold">{problem.title}.</Text> {problem.text}
            </Text>
          ))}
        </VStack>
      }
    />
  );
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
              text: PROBLEM_TEXT.unmanaged,
            },
          ]
        : []),
      ...(leaderless.length > 0
        ? [
            {
              mark: 'Saknar chef',
              title: `${leaderless.length.toLocaleString('sv-SE')} ${leaderless.length === 1 ? 'enhet har' : 'enheter har'} personer men ingen chef`,
              units: leaderless,
              text: PROBLEM_TEXT.leaderless,
            },
          ]
        : []),
      ...(unnamed.length > 0
        ? [
            {
              mark: 'Saknar enhetsgrupp',
              title: `${unnamed.length.toLocaleString('sv-SE')} ${unnamed.length === 1 ? 'enhet saknar' : 'enheter saknar'} enhetsgrupp`,
              units: unnamed,
              text: PROBLEM_TEXT.unnamed,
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

export function OrganisationPage({
  user,
  admin,
  catalogueAdmin = false,
}: {
  user: SessionUser;
  admin: boolean;
  catalogueAdmin?: boolean;
}) {
  const [search, setSearch] = useSearchParams();
  const path = catalogueAdmin ? '/admin/organisation' : '/organisation';
  // The reporting chart is what the page opens with, for every reader (D158); the unit tree is `view=units`, and its
  // other drawing, the surface, is `view=canvas` (D162). The surface needs a window with room: on a phone and on a short
  // screen the address draws the unit tree's cards, which hold the same facts, and the control does not offer it.
  const view = search.get('view');
  const mobile = useMediaQuery(mobileQuery);
  const short = useMediaQuery(shortQuery);
  const roomy = !mobile && !short;
  const canvas = view === 'canvas' && roomy;
  const reporting = view !== 'units' && view !== 'canvas';
  const id = search.get('unit') || null;
  const overview = useQuery(organisationQueries.overview(catalogueAdmin));
  // On the surface a unit in the address is where the surface stands, and nobody's page is read.
  const members = useQuery({
    ...organisationQueries.unit(id ?? '', catalogueAdmin),
    enabled: id !== null && !canvas,
  });
  const hierarchy = useQuery({ ...organisationQueries.reporting(catalogueAdmin), enabled: reporting });
  const catalogue = overview.isError ? undefined : overview.data;
  const roster = members.isError ? undefined : members.data;
  const { byId, below, companies, companyByUnit, companySize } = useMemo(() => {
    const byId = new Map<string, OrganisationNode>();
    const below = new Map<string | null, OrganisationNode[]>();
    for (const unit of catalogue?.diagnostics?.units ?? catalogue?.units ?? []) {
      byId.set(unit.unitId, unit);
      const siblings = below.get(unit.parentId);
      if (siblings) siblings.push(unit);
      else below.set(unit.parentId, [unit]);
    }
    const companies = (below.get(null) ?? []).filter(unit => unit.pushed !== false);
    const companyByUnit = new Map<string, OrganisationNode>();
    const companySize = new Map<string, number>();
    for (const company of companies) {
      const pending = [company];
      let count = 0;
      while (pending.length) {
        const unit = pending.pop()!;
        if (companyByUnit.has(unit.unitId)) continue;
        companyByUnit.set(unit.unitId, company);
        count++;
        for (const child of below.get(unit.unitId) ?? []) pending.push(child);
      }
      companySize.set(company.unitId, count);
    }
    return { byId, below, companies, companyByUnit, companySize };
  }, [catalogue]);
  const unit = id ? byId.get(id) : undefined;
  const homeCompany = companyByUnit.get(user.unitId) ?? (companies.length === 1 ? companies[0] : undefined);
  const company =
    (id ? companyByUnit.get(id) : undefined) ??
    companies.find(root => root.unitId === search.get('company')) ??
    homeCompany;
  const unitHref = (to: string) => unitAddress(path, search, to);
  const overviewHref = unitAddress(path, search, null, company !== homeCompany ? company?.unitId : undefined);
  const title = id && !canvas ? (unit?.unitLabel ?? roster?.unitLabel ?? 'Enheten') : 'Organisation';
  const unitPageHref = useCallback(
    (to: string) => {
      const params = new URLSearchParams({ view: 'units', unit: to });
      return `${path}?${params}`;
    },
    [path],
  );
  usePageTitle(title);
  const heading = useRef<HTMLHeadingElement>(null);
  const pickedCompany = useRef(false);
  const previousSelection = useRef({ reporting, id });
  useEffect(() => {
    // On the surface the unit in the address is a place on it and the page is the same one: the focus stays where the
    // reader has it, or goes to the unit's card when they asked for it by name (`OrganisationCanvas`).
    if (
      !canvas &&
      !pickedCompany.current &&
      previousSelection.current.reporting === reporting &&
      previousSelection.current.id !== id
    )
      heading.current?.focus();
    previousSelection.current = { reporting, id };
    pickedCompany.current = false;
  }, [company, reporting, id, canvas]);
  const nav = useNav({ current: { surface: 'organisation' }, admin, manager: user.role === 'manager' });

  const peopleContent = id && (
    <AsyncContent pending={members.isPending} fallback={<ContentSkeleton heading={false} />} gap={4}>
      {members.isError && (
        <ReadError
          error={members.error}
          fallback="Personerna kunde inte hämtas."
          retry={() => void members.refetch()}
        />
      )}
      {roster &&
        (reporting ? (
          <ReportingMembers
            key={roster.unitId}
            unit={roster.unitLabel}
            people={roster.people}
            diagnostics={'reports' in roster}
          />
        ) : 'reports' in roster ? (
          <OrganisationMembers data={roster} unitHref={unitHref} standalone={!unit} />
        ) : (
          <DirectoryMembers data={roster} standalone={!unit} />
        ))}
    </AsyncContent>
  );
  let meta: string | undefined;
  if (unit && !canvas) {
    meta = `${peopleCountLabel(unit.placed)} på enheten`;
    if (!reporting && below.has(unit.unitId)) meta += ` · ${peopleCountLabel(unit.branch)} i hela grenen`;
  } else if ((!id || canvas) && company) {
    const count = companySize.get(company.unitId) ?? 0;
    meta = `${count.toLocaleString('sv-SE')} ${count === 1 ? 'enhet' : 'enheter'}`;
  }

  let chart: ReactNode;
  if (reporting) {
    chart = (
      <AsyncContent
        pending={hierarchy.isPending || overview.isPending}
        fallback={<ContentSkeleton label="Hämtar rapporteringshierarkin …" heading={false} />}
        gap={4}
      >
        {hierarchy.isError && (
          <ReadError
            error={hierarchy.error}
            fallback="Rapporteringshierarkin kunde inte läsas."
            retry={() => void hierarchy.refetch()}
          />
        )}
        {hierarchy.isSuccess &&
          catalogue &&
          (id && !unit ? (
            <Text role="status">Enheten finns inte i organisationen.</Text>
          ) : companies.length > 1 && !company && !unit ? (
            <EmptyState isCompact headingLevel={3} title="Välj företag för att visa rapporteringen" />
          ) : (
            <OrganisationReportingChart
              units={hierarchy.data.units}
              people={roster?.people}
              team={peopleContent}
              byId={byId}
              companyByUnit={companyByUnit}
              company={company}
              unit={unit}
              unitHref={unitHref}
              overviewHref={overviewHref}
            />
          ))}
      </AsyncContent>
    );
  } else if (!id && catalogue?.units.length === 0) {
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
  } else if (unit || (!id && company)) {
    chart = (
      <OrganisationChart
        unit={unit}
        root={company}
        byId={byId}
        childrenOf={key => below.get(key) ?? []}
        unitHref={unitHref}
        overviewHref={overviewHref}
        people={roster?.people}
      >
        {peopleContent}
      </OrganisationChart>
    );
  } else if (!id && catalogue && companies.length > 1) {
    // Several companies and none that is the reader's own: the picker above is the way in, as in the reporting chart.
    chart = <EmptyState isCompact headingLevel={3} title="Välj företag för att visa enhetsträdet" />;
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
  const summary = meta && (
    <Text as="p" type="supporting" color="secondary">
      {meta}
    </Text>
  );
  const pending = !reporting && overview.isPending && (!id || canvas || members.isPending);
  const notice = overview.isError && (
    <ReadError
      error={overview.error}
      fallback="Organisationen kunde inte läsas."
      retry={() => void overview.refetch()}
    />
  );
  const picker = companies.length > 1 && (
    <Selector
      label="Företag"
      placeholder="Välj företag"
      presentation="adaptive"
      options={companies.map(root => ({ value: root.unitId, label: root.unitLabel }))}
      value={company?.unitId}
      onChange={value => {
        if (!value || value === company?.unitId) return;
        pickedCompany.current = true;
        const next = new URLSearchParams(search);
        next.delete('unit');
        next.set('company', value);
        setSearch(next);
      }}
    />
  );
  // The surface is the page's own frame, as Kalender's grid is: it takes the height the window has left.
  const surface = canvas && catalogue && (company || companies.length > 1) && (
    <OrganisationCanvas
      company={company}
      byId={byId}
      below={below}
      ownUnitId={user.unitId}
      asked={unit && company && companyByUnit.get(unit.unitId) === company ? unit : undefined}
      unitPageHref={unitPageHref}
      onGo={to => setSearch(new URLSearchParams(unitAddress(path, search, to).split('?')[1] ?? ''))}
      notice={
        <>
          {notice}
          {id && !unit && <Text role="status">Enheten finns inte i organisationen.</Text>}
        </>
      }
      picker={picker}
    />
  );
  const content = (
    <>
      {notice}
      {picker}
      {/* What the directory left wrong is the administrator's to read; no other reader has the figures for it. */}
      {catalogueAdmin && unit && <UnitProblems unit={unit} />}
      {chart}
      {/* Under either view: the list is what an administrator opens the page for, whichever chart stands first. */}
      {!id && catalogue?.diagnostics && <CatalogueProblems overview={catalogue.diagnostics} unitHref={unitHref} />}
    </>
  );
  const views = (
    <SegmentedControl
      label="Organisationsvy"
      size="sm"
      value={canvas ? 'canvas' : reporting ? 'reporting' : 'units'}
      onChange={to => {
        const next = new URLSearchParams(search);
        if (to === 'reporting') next.delete('view');
        else next.set('view', to);
        setSearch(next);
      }}
    >
      <SegmentedControlItem value="reporting" label="Rapportering" />
      <SegmentedControlItem value="units" label="Enhetsträd" />
      {roomy && <SegmentedControlItem value="canvas" label="Karta" />}
    </SegmentedControl>
  );
  if (!catalogueAdmin)
    return (
      <Shell user={user} nav={nav}>
        <PageFrame
          ask={{ subject: null }}
          title={title}
          titleRef={heading}
          label={title}
          meta={summary}
          actions={views}
          bleed={!!surface}
        >
          {surface || (
            <AsyncContent pending={pending} fallback={<ContentSkeleton heading={false} />} gap={5}>
              {content}
            </AsyncContent>
          )}
        </PageFrame>
      </Shell>
    );
  return (
    <AdminShell
      user={user}
      section="organisation"
      title={title}
      titleRef={heading}
      meta={summary}
      pending={pending}
      action={views}
      fill={!!surface}
    >
      {surface || content}
    </AdminShell>
  );
}
