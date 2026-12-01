import { useMemo, type ReactNode } from 'react';
import type { OrganisationReporting } from '@clew/contracts';
import { Collapsible, EmptyState, Text, VStack } from '@clew/ui';
import { ChartDetail, ChartUnitGrid, UnitCard, type OrganisationNode } from './organisation-chart';
import type { OrganisationCardPerson } from './organisation-members';

export function OrganisationReportingChart({
  units,
  byId,
  companyByUnit,
  company,
  unit,
  unitHref,
  overviewHref,
  people,
  team,
}: {
  units: OrganisationReporting['units'];
  byId: ReadonlyMap<string, OrganisationNode>;
  companyByUnit: ReadonlyMap<string, OrganisationNode>;
  company: OrganisationNode | undefined;
  unit: OrganisationNode | undefined;
  unitHref: (id: string) => string;
  overviewHref: string;
  people: readonly OrganisationCardPerson[] | undefined;
  team: ReactNode;
}) {
  const { nodes, parents, children, inScope, roots, isolated, withoutRoot } = useMemo(() => {
    const inScope = (id: string) => !company || companyByUnit.get(id)?.unitId === company.unitId;
    const nodes = new Map<string, OrganisationNode>();
    for (const { unitId } of units) {
      const node = byId.get(unitId);
      if (node) nodes.set(unitId, node);
    }
    const parents = new Map<string, OrganisationNode[]>();
    const children = new Map<string, OrganisationNode[]>();
    for (const { unitId, managerUnitIds } of units) {
      const report = nodes.get(unitId);
      if (!report) continue;
      const above: OrganisationNode[] = [];
      for (const managerUnitId of managerUnitIds) {
        const manager = nodes.get(managerUnitId);
        if (!manager) continue;
        above.push(manager);
        const below = children.get(managerUnitId) ?? [];
        below.push(report);
        children.set(managerUnitId, below);
      }
      if (above.length) parents.set(unitId, above);
    }
    const byLabel = (a: OrganisationNode, b: OrganisationNode) =>
      a.unitLabel.localeCompare(b.unitLabel, 'sv') || a.unitId.localeCompare(b.unitId);
    for (const siblings of [...parents.values(), ...children.values()]) siblings.sort(byLabel);
    const placed = [...nodes.values()].filter(node => inScope(node.unitId)).sort(byLabel);
    const top = placed.filter(node => !parents.get(node.unitId)?.some(above => inScope(above.unitId)));
    const roots = top.filter(node => children.has(node.unitId) || parents.has(node.unitId));
    const isolated = top.filter(node => !children.has(node.unitId) && !parents.has(node.unitId));
    const reachable = new Set(top.map(node => node.unitId));
    for (const id of reachable)
      for (const next of children.get(id) ?? []) if (inScope(next.unitId)) reachable.add(next.unitId);
    // Different people on two units can report in opposite directions. Such units still have an entry point.
    const withoutRoot = placed.filter(node => !reachable.has(node.unitId));
    return { nodes, parents, children, inScope, roots, isolated, withoutRoot };
  }, [units, byId, companyByUnit, company]);

  const focus = unit ? (nodes.get(unit.unitId) ?? unit) : roots.length === 1 ? roots[0] : undefined;
  const above = focus ? (parents.get(focus.unitId) ?? []) : [];
  const within = above.filter(parent => inScope(parent.unitId));
  const outside = above.filter(parent => !inScope(parent.unitId));
  const below = focus ? (children.get(focus.unitId) ?? []) : [];
  const localReports = below.filter(child => inScope(child.unitId));
  const externalReports = below.filter(child => !inScope(child.unitId));
  const card = (node: OrganisationNode, position: 'root' | 'parent' | 'child') => (
    <UnitCard
      key={node.unitId}
      unit={node}
      href={unitHref(node.unitId)}
      position={position}
      childCount={children.get(node.unitId)?.length ?? 0}
      reporting
    />
  );
  /**
   * A group of unit cards. `heading` is drawn over them where the group's name could as well be about people: beside
   * the leaders and the employees of the opened unit, "Rapporterar till" over a unit's card was read as naming a
   * person, so the heading says that they are units, and how many.
   */
  const group = (
    list: OrganisationNode[],
    label: string,
    position: 'root' | 'parent' | 'child',
    branch = false,
    heading?: (units: string) => string,
  ) =>
    list.length > 0 && (
      <ChartUnitGrid
        label={label}
        {...(heading && {
          heading: heading(`${list.length.toLocaleString('sv-SE')} ${list.length === 1 ? 'enhet' : 'enheter'}`),
        })}
        count={list.length}
        branch={branch}
      >
        {list.map(node => card(node, position))}
      </ChartUnitGrid>
    );
  const reports = focus && (
    <>
      {group(
        localReports,
        `Rapporterar till ${focus.unitLabel}`,
        'child',
        true,
        units => `${units} rapporterar till ${focus.unitLabel}`,
      )}
      {group(
        externalReports,
        `Rapporterar till ${focus.unitLabel} från annat företag`,
        'child',
        true,
        units => `${units} i annat företag rapporterar till ${focus.unitLabel}`,
      )}
    </>
  );
  if (unit) {
    const ancestors: OrganisationNode[] = [];
    const seen = new Set([unit.unitId]);
    let previous = parents.get(unit.unitId);
    while (previous?.length === 1 && !seen.has(previous[0]!.unitId)) {
      const parent = previous[0]!;
      ancestors.unshift(parent);
      seen.add(parent.unitId);
      previous = parents.get(parent.unitId);
    }
    return (
      <ChartDetail
        label="Rapporteringshierarki"
        unit={unit}
        ancestors={ancestors}
        overviewHref={overviewHref}
        unitHref={unitHref}
        people={people}
        childCount={below.length}
        reporting
        above={above.flatMap(parent => parent.managers.map(manager => manager.id))}
        parents={
          above.length > 0 && (
            <VStack gap={3} width="100%" className="organisation-chart-parent">
              {group(within, 'Rapporterar till', 'parent', false, units => `Rapporterar till ${units}`)}
              {group(
                outside,
                'Rapporterar till i annat företag',
                'parent',
                false,
                units => `Rapporterar till ${units} i annat företag`,
              )}
            </VStack>
          )
        }
      >
        {team && (
          <VStack className="organisation-chart-branch" gap={5}>
            {team}
          </VStack>
        )}
        {reports}
        {!above.length && !below.length && (
          <Text justify="center">Ingen rapportering mellan den här enheten och andra enheter.</Text>
        )}
      </ChartDetail>
    );
  }
  return (
    <VStack as="section" aria-label="Rapporteringshierarki" gap={5}>
      {focus && (
        <VStack as="section" aria-label={focus.unitLabel} gap={0}>
          <VStack hAlign="center">
            <VStack width="100%" maxWidth={448}>
              {card(focus, 'root')}
            </VStack>
          </VStack>
          {reports}
        </VStack>
      )}
      {roots.length > 1 && group(roots, 'Översta enheter i urvalet', 'root')}
      {group(withoutRoot, 'Rapporteringslinjer utan toppnivå', 'child')}
      {isolated.length > 0 && (
        <Collapsible
          chevronPosition="start"
          defaultIsOpen={!roots.length && !withoutRoot.length && isolated.length <= 12}
          trigger={
            <Text weight="semibold">
              Enheter utan koppling till andra enheter ({isolated.length.toLocaleString('sv-SE')})
            </Text>
          }
        >
          {group(isolated, 'Enheter utan rapporteringskoppling', 'child')}
        </Collapsible>
      )}
      {!roots.length && !withoutRoot.length && !isolated.length && (
        <EmptyState isCompact headingLevel={3} title="Inga enheter med personal i urvalet" />
      )}
    </VStack>
  );
}
