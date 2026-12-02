import { useCallback, useMemo, useState, type ReactNode } from 'react';
import {
  Badge,
  BuildingOfficeIcon,
  Button,
  Card,
  EmptyState,
  HStack,
  Icon,
  Link,
  StackItem,
  Text,
  TreeCanvas,
  Typeahead,
  TypeaheadItem,
  VStack,
  createStaticSource,
  type SearchableItem,
  type TreeCanvasItem,
} from '@clew/ui';
import { DOT } from '../../dot';
import { peopleCountLabel } from './labels';
import { UnitMarks, type OrganisationNode } from './organisation-chart';

/**
 * The unit tree as one surface (D162, "Karta"): a company's units from the left, each a card that says what the unit
 * tree's cards say, and a unit's direct units in a column beside it. A unit shows all of its direct units or none of
 * them, never some: the button on its card says how many there are and draws every one. The surface starts at the
 * unit the address names, otherwise at the reader's own, with the way down to it open; "Visa alla enheter" draws the
 * whole company. The unit tree's cards (`OrganisationChart`) hold the same facts for a phone and for a reader who
 * does not use a surface, and a unit's name leads to its page there.
 */
interface CanvasUnit extends TreeCanvasItem {
  unit: OrganisationNode;
  /** How many direct units it has, drawn or not. */
  below: number;
  open: boolean;
}

const swedish = new Intl.Collator('sv');
const number = new Intl.NumberFormat('sv-SE');
const unitsBelow = (count: number) => `${number.format(count)} ${count === 1 ? 'underenhet' : 'underenheter'}`;

interface UnitChoice extends SearchableItem {
  description: string;
}

function UnitNode({
  item,
  href,
  asked,
  own,
  onToggle,
}: {
  item: CanvasUnit;
  href: string;
  /** The unit the address names. */
  asked: boolean;
  /** The reader's own unit. */
  own: boolean;
  onToggle: (id: string) => void;
}) {
  const { unit, below } = item;
  // A unit that only holds other units says how many people its branch has, as its card in the unit tree does.
  const structural = below > 0 && unit.placed === 0 && unit.managers.length === 0;
  const branch = `${peopleCountLabel(unit.branch)} i hela grenen`;
  return (
    <Card padding={3} width="100%" variant={asked ? 'muted' : 'default'}>
      <VStack gap={2}>
        <HStack gap={2} vAlign="start">
          <Icon icon={BuildingOfficeIcon} color="secondary" />
          <StackItem size="fill">
            <Text weight="semibold" wordBreak="break-word">
              <Link href={href}>{unit.unitLabel}</Link>
            </Text>
          </StackItem>
        </HStack>
        {unit.managers.length ? (
          <VStack gap={1}>
            <Text type="supporting" color="secondary">
              {unit.managers.length === 1 ? 'Chef' : 'Chefer'}
            </Text>
            {unit.managers.map(manager => {
              const facts = [manager.title, manager.home && `Anställd på ${manager.home.unitLabel}`].filter(Boolean);
              return (
                <VStack key={manager.id} gap={0}>
                  <Text weight="medium" wordBreak="break-word">
                    {manager.name}
                  </Text>
                  {facts.length > 0 && (
                    <Text type="supporting" color="secondary" wordBreak="break-word">
                      {facts.join(DOT)}
                    </Text>
                  )}
                </VStack>
              );
            })}
          </VStack>
        ) : !structural ? (
          <Text type="supporting" color="secondary">
            Ingen chef
          </Text>
        ) : null}
        <VStack gap={0}>
          <Text type="supporting" hasTabularNumbers>
            {structural ? branch : `${peopleCountLabel(unit.placed)} på enheten`}
          </Text>
          {below > 0 && !structural && (
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {branch}
            </Text>
          )}
        </VStack>
        <UnitMarks unit={unit} childCount={below} />
        {(own || asked) && (
          <HStack gap={1} wrap="wrap">
            {own && <Badge variant="info" label="Din enhet" />}
            {asked && !own && <Badge variant="info" label="Vald" />}
          </HStack>
        )}
        {below > 0 && (
          <HStack>
            <Button
              size="sm"
              variant="secondary"
              label={`${item.open ? 'Dölj' : 'Visa'} ${unitsBelow(below)}`}
              onClick={() => onToggle(unit.unitId)}
            />
          </HStack>
        )}
      </VStack>
    </Card>
  );
}

export function OrganisationCanvas({
  company,
  byId,
  below: unitsUnder,
  ownUnitId,
  asked,
  unitPageHref,
  onGo,
  notice,
  picker,
}: {
  /** The company that is drawn. Without one, the picker is the way in. */
  company: OrganisationNode | undefined;
  byId: ReadonlyMap<string, OrganisationNode>;
  /** Every unit's direct units, by the unit they are under. */
  below: ReadonlyMap<string | null, readonly OrganisationNode[]>;
  /** The reader's own unit: where the surface starts when the address names none. */
  ownUnitId: string;
  /** The unit the address names, when it is one of the company's. */
  asked: OrganisationNode | undefined;
  /** A unit's page in the unit tree. Keep the function the same between renders. */
  unitPageHref: (id: string) => string;
  /** The reader asked for a unit by name: the address is told, and answers with `asked`. */
  onGo: (id: string) => void;
  /** What the page says above the surface: that the organisation could not be read. */
  notice?: ReactNode;
  /** The page's company picker, which stands first among the surface's tools. */
  picker?: ReactNode;
}) {
  // The company's units by the unit they are under, in Swedish order, and each unit's way up.
  const { under, all, parents } = useMemo(() => {
    const under = new Map<string, OrganisationNode[]>();
    const all: OrganisationNode[] = [];
    const parents: string[] = [];
    const seen = new Set<string>();
    const walk = (unit: OrganisationNode) => {
      if (seen.has(unit.unitId)) return;
      seen.add(unit.unitId);
      all.push(unit);
      const below = [...(unitsUnder.get(unit.unitId) ?? [])].sort((a, b) => swedish.compare(a.unitLabel, b.unitLabel));
      under.set(unit.unitId, below);
      if (below.length) parents.push(unit.unitId);
      for (const child of below) walk(child);
    };
    if (company) walk(company);
    return { under, all, parents };
  }, [company, unitsUnder]);
  const inCompany = useMemo(() => new Set(all.map(unit => unit.unitId)), [all]);
  const own = inCompany.has(ownUnitId) ? byId.get(ownUnitId) : undefined;
  const at = asked ?? own;
  const wayTo = (unit: OrganisationNode | undefined) => {
    const way = company ? [company.unitId] : [];
    const seen = new Set<string>();
    for (let above = unit?.parentId; above && inCompany.has(above) && !seen.has(above);) {
      way.push(above);
      seen.add(above);
      above = byId.get(above)?.parentId;
    }
    return way;
  };
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(wayTo(at)));
  // What is open is reset here and not by drawing the component anew, so that the company picker, which stands among
  // the surface's tools, keeps the keyboard focus when it is used.
  const [seen, setSeen] = useState({ company: company?.unitId, at: at?.unitId });
  if (seen.company !== company?.unitId) {
    // Another company: its surface starts as the first one did.
    setSeen({ company: company?.unitId, at: at?.unitId });
    setOpen(new Set(wayTo(at)));
  } else if (seen.at !== at?.unitId) {
    // Another unit in the address: the way down to it is opened in the same render, so that the surface can go to
    // it. Nothing else is closed, and the reader may fold the way again.
    setSeen({ company: seen.company, at: at?.unitId });
    setOpen(new Set([...open, ...wayTo(at)]));
  }
  const toggle = useCallback(
    (id: string) =>
      setOpen(before => {
        const next = new Set(before);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const items = useMemo(() => {
    const drawn: CanvasUnit[] = [];
    const walk = (unit: OrganisationNode, parent: OrganisationNode | null) => {
      const below = under.get(unit.unitId) ?? [];
      const isOpen = below.length > 0 && open.has(unit.unitId);
      const structural = below.length > 0 && unit.placed === 0 && unit.managers.length === 0;
      drawn.push({
        id: unit.unitId,
        parentId: parent?.unitId ?? null,
        // The card's facts in its name, for a reader who hears the surface by the focus (`TreeCanvasItem.label`).
        label: [
          parent ? `${unit.unitLabel}, under ${parent.unitLabel}` : unit.unitLabel,
          unit.managers.length
            ? `${unit.managers.length === 1 ? 'Chef' : 'Chefer'}: ${unit.managers.map(manager => manager.name).join(', ')}`
            : structural
              ? null
              : 'Ingen chef',
          structural ? `${peopleCountLabel(unit.branch)} i hela grenen` : `${peopleCountLabel(unit.placed)} på enheten`,
        ]
          .filter(Boolean)
          .join('. '),
        unit,
        below: below.length,
        open: isOpen,
      });
      if (isOpen) for (const child of below) walk(child, unit);
    };
    if (company) walk(company, null);
    return drawn;
  }, [company, under, open]);
  const askedId = asked?.unitId;
  const renderItem = useCallback(
    (item: CanvasUnit) => (
      <UnitNode
        item={item}
        href={unitPageHref(item.id)}
        asked={item.id === askedId}
        own={item.id === ownUnitId}
        onToggle={toggle}
      />
    ),
    [unitPageHref, askedId, ownUnitId, toggle],
  );
  // Keyboard focus follows a unit the reader asked for by name, and nothing else. The address answers a render later,
  // so the surface is told once it stands at the unit that was asked for: before that it would move the focus to the
  // unit it is leaving.
  const [ask, setAsk] = useState({ id: '', count: 0 });
  const [focus, setFocus] = useState(0);
  if (ask.id === at?.unitId && focus !== ask.count) setFocus(ask.count);
  const source = useMemo(
    () =>
      createStaticSource<UnitChoice>(
        all.map(unit => ({
          id: unit.unitId,
          label: unit.unitLabel,
          description: unit.managers.length ? unit.managers.map(manager => manager.name).join(', ') : 'Ingen chef',
        })),
      ),
    [all],
  );
  const everyOpen = parents.every(id => open.has(id));
  // Folded, the company stands with its direct units: one card alone says nothing about the organisation.
  const folded = parents.every(id => open.has(id) === (id === company?.unitId));
  return (
    <>
      <VStack padding={4} paddingInline={6} gap={4}>
        {notice}
        <HStack gap={3} wrap="wrap" vAlign="end">
          {picker}
          {company && (
            <StackItem size="fill">
              <Typeahead<UnitChoice>
                label="Gå till enhet"
                isLabelHidden
                placeholder="Gå till enhet"
                searchSource={source}
                value={null}
                onChange={choice => {
                  if (!choice) return;
                  setAsk(before => ({ id: choice.id, count: before.count + 1 }));
                  onGo(choice.id);
                }}
                debounceMs={0}
                emptySearchText="Ingen enhet heter så"
                renderItem={item => <TypeaheadItem item={item} description={item.description} />}
              />
            </StackItem>
          )}
          {company && (
            <Button
              size="sm"
              variant="secondary"
              label="Visa alla enheter"
              isDisabled={everyOpen}
              onClick={() => setOpen(new Set(parents))}
            />
          )}
          {company && (
            <Button
              size="sm"
              variant="secondary"
              label="Fäll ihop alla"
              isDisabled={folded}
              onClick={() => setOpen(new Set([company.unitId]))}
            />
          )}
          {company && (
            <Text type="supporting" color="secondary" role="status" hasTabularNumbers>
              {`${number.format(items.length)} av ${number.format(all.length)} ${all.length === 1 ? 'enhet' : 'enheter'} visas`}
            </Text>
          )}
        </HStack>
        {/* Several companies and none that is the reader's own: the picker is the way in, as in the other views. */}
        {!company && <EmptyState isCompact headingLevel={2} title="Välj företag för att visa kartan" />}
      </VStack>
      {company && (
        <StackItem size="fill">
          <TreeCanvas<CanvasUnit>
            // Another company is another surface, which starts where a first one does.
            key={company.unitId}
            label={`Karta över ${company.unitLabel}`}
            items={items}
            renderItem={renderItem}
            at={at?.unitId}
            focus={focus}
          />
        </StackItem>
      )}
    </>
  );
}
