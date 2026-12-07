import { Fragment, useCallback, useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { useQueries, useQuery } from '@tanstack/react-query';
import type { AnimatedLayout } from '@clew/ui';
import type {
  EntityColumn,
  EntityGroup,
  EntityList,
  EntityRef,
  EntitySource,
  EntitySummary,
  SessionUser,
  ViewField,
} from '@clew/contracts';
import {
  Badge,
  BoardCard,
  BuildingOfficeIcon,
  Button,
  EmptyState,
  HStack,
  Icon,
  Link,
  List,
  ListItem,
  MoreMenu,
  Pagination,
  PersonAvatar,
  pixel,
  proportional,
  registerTable,
  resolveColumnWidths,
  Table,
  Text,
  useAnnounce,
  useMediaQuery,
  VisuallyHidden,
  VStack,
} from '@clew/ui';
import { FieldCell, FieldValue, badgeVariant, fieldText, fieldWord, isBadged } from '../components/views/view';
import { personTitle } from '../components/people/entity-sections';
import { useNav } from '../components/shell/nav';
import { ThingTabs } from '../components/people/entity-page';
import { PageFrame } from '../components/shell/page-frame';
import type { PageSubject } from '../components/conversation/page-conversation';
import { Shell, shortQuery } from '../components/shell/shell';
import type { EntityActionStart } from '../entity-actions';
import { pageOnly } from '../panel-address';
import { NEEDS_YOU, personPageHref, sourceWayHref, wayBack } from '../person-address';
import { itemPageHref } from '../work-items';
import { MATRIX_PATH, SEARCH_PATH } from '../competence-address';
import { BOARDING_PATH } from '../boarding-address';
import { areasQuery, entityListQuery, entityMatchQuery } from '../queries';
import { lensesOpening, openFields, type PeopleReads, type ViewTarget } from '../view-address';
import { useHeldRelations } from '../capabilities';
import { groupFields, present, rowGroups, type FieldGroup } from '../view-fields';
import {
  cardLinkTexts,
  columnValue,
  marksFor,
  peopleLine,
  rowOf,
  SHOW,
  silentText,
  sizeAsked,
  STAFF_PAGE_SIZES,
  STAFF_SIZE,
  STAFF_UNIT,
  viewFields,
  type Answer,
  type UnitPage,
  type Row,
  type Silent,
} from './staff-model';

/**
 * The parts of Personal (D97; D126, board Personal), each an Astryx composition: the register's frame with its tabs,
 * the row's menu, a unit's table on "Medarbetare" and under a lens, and the sentence that says which system did not
 * answer. `staff.tsx` reads the API and puts them together; the competence and boarding pages draw their tab in the
 * same frame.
 */

type MenuItems = ComponentProps<typeof MoreMenu>['items'];
type Answers = ReadonlyMap<string, Answer>;
/** Each person's link to themselves, by Clew's id, so the talk's drawer can give the focus back after a reload. */
export type Openers = (id: string | undefined) => (el: HTMLElement | null) => void;
/**
 * What every part needs from the page: the list as the API gave it, each source's answer, the people's links, and the
 * page's one way to start an action (its refusal is shown once, at the top of the list).
 */
export interface Context {
  list: EntityList;
  answers: Answers;
  openers: Openers;
  start: EntityActionStart['start'];
}

/**
 * One person's menu (artboard A3, board Personal): every action about a person, one section per system with the system
 * as its title, and a source's way in under that source ("Öppna samtalet", which leads to the person's talk tab since
 * D126). Under a lens its own source comes first. A propose opens the action dialog and nothing is created before its
 * last button; an execute opens its work item with the decision over it (`useEntityAction`). The menu holds what can be
 * done about the person, never a choice of where Clew shows them (the product owner, 2026-11-11).
 */
export function RowMenu({ entity, ctx, lens }: { entity: EntityRef; ctx: Context; lens?: EntitySource }) {
  const { list, start } = ctx;
  const location = useLocation();
  const here = { pathname: location.pathname, search: location.search };
  const sections = new Map<string, Array<MenuItems[number]>>();
  const add = (source: string, item: MenuItems[number]) =>
    sections.set(source, [...(sections.get(source) ?? []), item]);
  if (lens) sections.set(lens.source, []);
  for (const a of list.actions)
    add(a.source, {
      id: `action:${a.capability}`,
      label: a.title,
      onClick: () => start(a, { key: entity.key, name: entity.name }),
    });
  for (const s of list.lenses) {
    const href = sourceWayHref(s, entity, here, wayBack(pageOnly(here.pathname, here.search)));
    if (s.page && href) add(s.source, { id: `page:${s.capability}`, label: s.page.title, href });
  }
  const items: MenuItems = [...sections]
    .filter(([, rows]) => rows.length > 0)
    .map(([title, rows]) => ({ type: 'section' as const, id: title, title, items: rows }) as MenuItems[number]);
  if (!items.length) return null;
  return (
    <MoreMenu size="sm" label={`Åtgärder för ${entity.name}`} alignment="end" presentation="adaptive" items={items} />
  );
}

/**
 * The person's work items as links in "Just nu" (artboard A2, D97 item 5): "1 att agera på" and "1 förslag" (or "N …"),
 * each leading to the work item's own page when the server named the one item there is (D126 rule 1), with the
 * register as its way back. With several the link leads to the person's page at Ärenden, where each is a row.
 */
export function cardLinks(
  list: EntityList,
  entity: EntityRef,
  here: { pathname: string; search: string },
): ReactNode[] {
  const from = pageOnly(here.pathname, here.search);
  return cardLinkTexts(list, entity.key).map(link => (
    <Link
      key={link.kind}
      href={
        link.threadId ? itemPageHref(link.threadId, from) : personPageHref(entity.key, { section: NEEDS_YOU, from })
      }
      hasUnderline
    >
      {link.text}
    </Link>
  ));
}

/**
 * Where a name in the register leads (D126 rule 1): the person's page with the register as its way back; under a lens,
 * at the lens's own tab of that page, which holds the same source's fuller read about them.
 */
const nameHref = (pathname: string, search: string, key: string, lens?: string) =>
  personPageHref(key, { ...(lens ? { section: lens } : {}), from: pageOnly(pathname, search) });

/** A person's title as the directory says it, without the unit the register already names ("Lärare 4–6"). */
const roleOf = (entity: EntityRef, unit: string) => personTitle({ ...entity, unit: { id: '', label: unit } });

/**
 * The person as the register's first cell (board Personal): their avatar, their name as the link to their page with
 * the register as its way back, and their title under it where the directory knows one.
 */
function Person({
  entity,
  unit,
  lens,
  openers,
}: {
  entity: EntityRef;
  unit: string;
  lens?: string | undefined;
  openers: Openers;
}) {
  const location = useLocation();
  const role = roleOf(entity, unit);
  return (
    <HStack gap={3} vAlign="center">
      <PersonAvatar person={entity} size={40} />
      <VStack gap={0}>
        <Link
          ref={openers(entity.id)}
          href={nameHref(location.pathname, location.search, entity.key, lens)}
          color="primary"
          weight="semibold"
        >
          {entity.name}
        </Link>
        {role && (
          <Text type="supporting" color="secondary">
            {role}
          </Text>
        )}
      </VStack>
    </HStack>
  );
}
/** A column's heading in two lines (artboard A2): the field's label, and the system it comes from under it. */
const columnHeader = (column: EntityColumn) => (
  <VStack gap={0}>
    {/* The label in small capitals, as the reference heads its register's columns (D130 item 16), and its source in
        ordinary letters under it. */}
    <Text type="eyebrow">{column.field.label}</Text>
    <Text type="supporting" weight="normal">
      {column.source}
    </Text>
  </VStack>
);
/** "Just nu" (artboard A2): the person's cards as links, then the marks of every chosen source with the source's words. */
function Marks({ entity, ctx }: { entity: EntityRef; ctx: Context }) {
  const location = useLocation();
  const marks = marksFor(ctx.list, ctx.answers, entity.sourceKey);
  const links = cardLinks(ctx.list, entity, location);
  if (!marks.length && !links.length) return null;
  return (
    <HStack gap={2} vAlign="center" wrap="wrap">
      {links}
      {marks.map(m => (
        <Badge key={m.id} variant={badgeVariant(m.tone)} label={m.text} />
      ))}
    </HStack>
  );
}

interface TableRow extends Record<string, unknown> {
  id: string;
  entity: EntityRef;
}
type Group = EntityGroup;
/** The page of a unit that is drawn, as the server cut it: the unit, its people on this page and the first one's place in it. */
type Part = UnitPage;
/**
 * A table that draws a page of its unit says where its rows stand in the whole of it, so a screen reader reads "row 21
 * of 268" (Astryx's `rowIndexStart` and `rowCount`). A unit drawn whole needs neither.
 */
const partRows = ({ group, people, first }: Part) =>
  people.length < group.total ? { rowIndexStart: first, rowCount: group.total } : {};
/** A unit's people with its pager under them, where it has one. */
const withFoot = (people: ReactNode, foot: ReactNode) =>
  foot ? (
    <VStack gap={4}>
      {people}
      {foot}
    </VStack>
  ) : (
    people
  );
/** The heading of a unit's card: what its region is named by, and what a step to another of its pages brings into view. */
export const unitHeadingId = (unitId: string) => `enhet-${unitId}`;
/**
 * A unit's pages, under its people, where the unit holds more than the smallest page: numbered, with how many a page
 * draws; on a phone the compact pager alone (the users' list on Administration has the same two). Every unit is stepped
 * through on its own, so each of the reader's units stands on the page with its first people. The size is the
 * register's: chosen under one unit, it holds for all of them.
 */
export function UnitPager({
  part,
  single,
  size,
  mobile,
  onTurn,
  onSize,
}: {
  part: Part;
  single: boolean;
  size: number;
  mobile: boolean;
  onTurn: (unitId: string, page: number) => void;
  onSize: (size: number) => void;
}) {
  // The pager stands on the page stepped to from the press, before its people are there (`UnitPage.asked`).
  const { group, asked: page } = part;
  if (group.total <= STAFF_PAGE_SIZES[0]) return null;
  return (
    <HStack hAlign="center">
      <Pagination
        label={single ? 'Sidor med medarbetare' : `Sidor med medarbetare på ${group.label}`}
        size="sm"
        variant={mobile ? 'compact' : 'pages'}
        page={page}
        totalItems={group.total}
        pageSize={size}
        onChange={next => onTurn(group.id, next)}
        {...(mobile ? {} : { pageSizeOptions: [...STAFF_PAGE_SIZES], onPageSizeChange: onSize })}
      />
    </HStack>
  );
}
/**
 * A unit's people (D130 item 16), as the startsidan prototype draws its register: one card with its heading inside,
 * "Medarbetare" and how many, what searches it under the heading (`tools`), and the table inside the card's inset, so
 * its first column stands under the heading (measured in the prototype: the table starts where the heading does).
 * With several units each is such a card under its own name. A unit with nobody else on it says so. The count is how
 * many of the unit the list holds (`total`: everybody, or those a search leaves), also where the card draws one page
 * of them, and `foot` is what steps through its pages, under its people.
 */
function UnitCard({
  group,
  single,
  busy,
  tools,
  empty,
  failed,
  foot,
  children,
}: {
  group: Group;
  single: boolean;
  /** A step to another page of the unit waits for its people: the page before stands, and the region says it is busy. */
  busy: boolean;
  tools?: ReactNode;
  empty?: ReactNode;
  /** What says that the unit's people could not be read: it takes the place of the rows, under the card's tools. */
  failed?: ReactNode;
  foot?: ReactNode;
  children: ReactNode;
}) {
  return (
    <BoardCard
      id={unitHeadingId(group.id)}
      title={single ? 'Medarbetare' : group.label}
      headingIcon={<Icon icon={BuildingOfficeIcon} color="secondary" size="sm" />}
      count={group.total}
      countLabel="medarbetare"
      showCountLabel
      tools={tools}
      busy={busy}
    >
      {failed ??
        (group.total > 0
          ? withFoot(children, foot)
          : (empty ?? (
              <EmptyState
                isCompact
                title="Ingen medarbetare på enheten"
                description="Katalogen har inte fört in någon annan än dig på den här enheten."
              />
            )))}
    </BoardCard>
  );
}
/**
 * A value as a phone row says it, with no column heading above it: the field's label first ("Nästa samtal: tors 12
 * nov"), unless the words already carry it or a yes or no is its own word.
 */
function labelledWord(f: ViewField, value: unknown): string {
  const word = fieldWord(f, value);
  return typeof value === 'boolean' || word.startsWith(`${f.label}: `) ? word : `${f.label}: ${word}`;
}
/**
 * A row under a lens as a phone says it (D97): each cell of the lens, the states that are badges as badges, the rest as
 * words, the cell's label before the first word ("Åtgärdspunkter: 3 öppna") and a word beside another after it without
 * one ("tors 12 nov. kl. 09:00").
 */
function phoneParts(groups: FieldGroup[], row: Row): { badges: ViewField[]; words: string[] } {
  const badges: ViewField[] = [],
    words: string[] = [];
  for (const g of groups) {
    const said: string[] = [];
    for (const f of groupFields(g)) {
      const value = row[f.key];
      if (!present(value)) continue;
      if (f.format === 'status' && isBadged(f, value)) badges.push(f);
      else said.push(f === g.lead ? labelledWord(f, value) : fieldText(f, value));
    }
    if (said.length) words.push(said.join(' '));
  }
  return { badges, words };
}
/**
 * One person as a row where the table does not fit, on a phone and in a window narrower than its columns (the shape the
 * page had before D97): the avatar and the name, which leads to their page, the states that are badges, the rest as
 * one line of words, and the row's menu at the end.
 */
function PhoneRow({
  entity,
  ctx,
  lens,
  badges,
  words,
  links = [],
  menu,
}: {
  entity: EntityRef;
  ctx: Context;
  /** The lens the row is under: the name leads to the person's tab for it. */
  lens?: string | undefined;
  badges: ReactNode[];
  words: string[];
  /** "Just nu"'s links, at the end of the line of words: a link in a line of text, not a target beside the name. */
  links?: ReactNode[];
  menu: ReactNode;
}) {
  const location = useLocation();
  return (
    <ListItem
      itemKey={entity.key}
      align="start"
      startContent={<PersonAvatar person={entity} size="md" />}
      label={
        <Link
          ref={ctx.openers(entity.id)}
          href={nameHref(location.pathname, location.search, entity.key, lens)}
          color="primary"
          weight="semibold"
        >
          {entity.name}
        </Link>
      }
      description={
        badges.length || words.length || links.length ? (
          <VStack gap={1} hAlign="start">
            {badges.length > 0 && (
              <HStack gap={2} wrap="wrap">
                {badges}
              </HStack>
            )}
            {(words.length > 0 || links.length > 0) && (
              <Text type="supporting">
                {[...words, ...links].map((part, i) => (
                  <Fragment key={i}>
                    {i > 0 && '\u00a0· '}
                    {part}
                  </Fragment>
                ))}
              </Text>
            )}
          </VStack>
        ) : undefined
      }
      endContent={menu}
    />
  );
}
/** The widths of the list's columns: the name, a value on "Alla", Just nu and the menu. */
const PERSON_WIDTH = proportional(2, { minWidth: 220 }),
  VALUE_WIDTH = proportional(1, { minWidth: 160 }),
  NOW_WIDTH = proportional(2, { minWidth: 200 }),
  MENU_WIDTH = pixel(60);
/** A cell of a lens: a state with its moment ("Bokat", "tors 12 nov. kl. 09:00") has room for both on one line. */
const cellWidth = (g: FieldGroup) =>
  proportional(1, { minWidth: groupFields(g).some(f => f.format === 'instant') ? 240 : g.beside.length ? 200 : 140 });
/**
 * The least width the whole list needs as a table, under a lens or on "Medarbetare", as Astryx's Table works it out
 * from its columns' widths (below it the table scrolls sideways). A window that does not keep this much beside the rail
 * draws the list as its rows instead, as a phone does, so the page never scrolls sideways (1.4.10).
 */
export function listMinWidth(list: EntityList | undefined, lens: EntitySource | undefined): number {
  const widths = lens
    ? [PERSON_WIDTH, ...rowGroups(viewFields(lens.view)).map(cellWidth), MENU_WIDTH]
    : [PERSON_WIDTH, ...(list?.columns ?? []).map(() => VALUE_WIDTH), NOW_WIDTH, MENU_WIDTH];
  return resolveColumnWidths(widths.map((width, i) => ({ key: String(i), width }))).tableMinWidth;
}
const personColumn = (ctx: Context, unit: string, lens?: string) => ({
  key: 'person',
  header: <Text type="eyebrow">Namn</Text>,
  width: PERSON_WIDTH,
  renderCell: (r: TableRow) => <Person entity={r.entity} unit={unit} lens={lens} openers={ctx.openers} />,
});
const menuColumn = (ctx: Context, lens?: EntitySource) => ({
  key: 'menu',
  header: <VisuallyHidden>Åtgärder</VisuallyHidden>,
  width: MENU_WIDTH,
  renderCell: (r: TableRow) => <RowMenu entity={r.entity} ctx={ctx} {...(lens ? { lens } : {})} />,
});

/**
 * A unit on "Medarbetare" (artboard A2, board Personal): Namn, one column per field an administrator chose, each from its
 * source, "Just nu" and the row's menu. `narrow` (on a phone, and where the table does not fit) the same people as rows:
 * the name, the columns' words and the marks, the menu. It draws the people of the unit's page (`part.people`), with
 * what steps through its pages under them (`pager`).
 */
export function AllUnit({
  part,
  pager,
  single,
  ctx,
  narrow,
  animatedLayout,
  tools,
  empty,
  failed,
}: {
  part: Part;
  pager?: ReactNode;
  single: boolean;
  ctx: Context;
  narrow: boolean;
  animatedLayout: AnimatedLayout;
  /** What searches the register, under the card's heading. */
  tools?: ReactNode;
  empty?: ReactNode;
  /** The list could not be read: said in the place of the rows, so the search above it stays where the reader types. */
  failed?: ReactNode;
}) {
  const location = useLocation();
  const { group, people } = part;
  return (
    <UnitCard
      group={group}
      single={single}
      busy={part.asked !== part.page}
      tools={tools}
      empty={empty}
      failed={failed}
      foot={pager}
    >
      {narrow ? (
        <List aria-label={group.label} hasDividers animatedLayout={animatedLayout}>
          {people.map(e => {
            const values = ctx.list.columns
              .map(c => ({ c, value: columnValue(c, ctx.answers, e.sourceKey) }))
              .filter(({ value }) => present(value));
            const toned = values.filter(({ c, value }) => c.field.format === 'status' && isBadged(c.field, value));
            return (
              <PhoneRow
                key={e.key}
                entity={e}
                ctx={ctx}
                links={cardLinks(ctx.list, e, location)}
                badges={[
                  ...toned.map(({ c, value }) => (
                    <FieldValue key={`${c.capability}:${c.field.key}`} field={c.field} value={value} />
                  )),
                  ...marksFor(ctx.list, ctx.answers, e.sourceKey).map(m => (
                    <Badge key={m.id} variant={badgeVariant(m.tone)} label={m.text} />
                  )),
                ]}
                words={values.filter(v => !toned.includes(v)).map(({ c, value }) => labelledWord(c.field, value))}
                menu={<RowMenu entity={e} ctx={ctx} />}
              />
            );
          })}
        </List>
      ) : (
        <Table<TableRow>
          data={people.map(entity => ({ id: entity.key, entity }))}
          idKey="id"
          {...partRows(part)}
          columns={[
            personColumn(ctx, group.label),
            ...ctx.list.columns.map(c => ({
              key: `column:${c.capability}:${c.field.key}`,
              header: columnHeader(c),
              width: VALUE_WIDTH,
              // A value without a tone is ordinary text, as the artboard draws "I tjänst" and "mån 16 nov".
              renderCell: (r: TableRow) => {
                const row = rowOf(ctx.answers.get(c.capability), r.entity.sourceKey);
                return row ? <FieldValue field={c.field} value={row[c.field.key]} text="ordinary" /> : null;
              },
            })),
            {
              key: 'now',
              header: <Text type="eyebrow">Just nu</Text>,
              width: NOW_WIDTH,
              renderCell: (r: TableRow) => <Marks entity={r.entity} ctx={ctx} />,
            },
            menuColumn(ctx),
          ]}
          {...registerTable}
        />
      )}
    </UnitCard>
  );
}

/**
 * One cell of a lens (artboard B): the cell's first value as ordinary text or its badge, and what the view puts beside
 * it after it, in supporting text unless it is a badge ("Bokat" and "tors 12 nov. kl. 09:00", "3 öppna" and "2
 * försenade").
 */
function LensCell({ group, row }: { group: FieldGroup; row: Row }) {
  const value = row[group.lead.key];
  return (
    <FieldCell
      group={group}
      row={row}
      {...(present(value) ? { lead: <FieldValue field={group.lead} value={value} text="ordinary" /> } : {})}
    />
  );
}

/**
 * A unit under a lens (artboard B, a tab of the register since D126): Namn, one column per cell of the lens's view (a
 * field and what it puts beside it, the compact one left out, D97), and the row's menu; the people sorted by need, those
 * the source has no row for last with nothing in its columns. The server sorts the whole unit before it cuts its pages
 * (D161), so `part.people` are already in that order, and `pager` steps through them. `narrow` (on
 * a phone, and where the table does not fit) the same rows with the badges and the words under the name.
 */
export function LensUnit({
  part,
  pager,
  single,
  lens,
  ctx,
  narrow,
  animatedLayout,
}: {
  part: Part;
  pager?: ReactNode;
  single: boolean;
  lens: EntitySource;
  ctx: Context;
  narrow: boolean;
  animatedLayout: AnimatedLayout;
}) {
  const { group, people } = part;
  const answer = ctx.answers.get(lens.capability);
  const groups = rowGroups(viewFields(lens.view));
  return (
    <UnitCard group={group} single={single} busy={part.asked !== part.page} foot={pager}>
      {narrow ? (
        <List aria-label={group.label} hasDividers animatedLayout={animatedLayout}>
          {people.map(e => {
            const row = rowOf(answer, e.sourceKey);
            const parts = row ? phoneParts(groups, row) : { badges: [], words: [] };
            return (
              <PhoneRow
                key={e.key}
                entity={e}
                ctx={ctx}
                lens={lens.capability}
                badges={parts.badges.map(f => (
                  <FieldValue key={f.key} field={f} value={row![f.key]} />
                ))}
                words={parts.words}
                menu={<RowMenu entity={e} ctx={ctx} lens={lens} />}
              />
            );
          })}
        </List>
      ) : (
        <Table<TableRow>
          data={people.map(entity => ({ id: entity.key, entity }))}
          idKey="id"
          {...partRows(part)}
          columns={[
            personColumn(ctx, group.label, lens.capability),
            ...groups.map(g => ({
              key: `field:${g.lead.key}`,
              header: <Text type="eyebrow">{g.lead.label}</Text>,
              width: cellWidth(g),
              ...(g.lead.format === 'number' && !g.beside.length ? { align: 'end' as const } : {}),
              renderCell: (r: TableRow) => {
                const row = rowOf(answer, r.entity.sourceKey);
                return row ? <LensCell group={g} row={row} /> : null;
              },
            })),
            menuColumn(ctx, lens),
          ]}
          {...registerTable}
        />
      )}
    </UnitCard>
  );
}

/**
 * The one sentence that says which system did not answer, with Försök igen (the in-section pattern of the errand list),
 * spoken once when it appears or changes (4.1.3).
 */
export function SilentSources({
  silent,
  retrying,
  onRetry,
}: {
  silent: Silent[];
  retrying: boolean;
  onRetry: () => void;
}) {
  const announce = useAnnounce();
  const text = silentText(silent);
  const said = useRef('');
  useEffect(() => {
    if (text && text !== said.current) announce(text);
    said.current = text;
  }, [text, announce]);
  if (!text) return null;
  return (
    <HStack gap={3} vAlign="center" wrap="wrap">
      <Text as="p">{text}</Text>
      <Button size="sm" variant="secondary" label="Försök igen" isLoading={retrying} onClick={onRetry} />
    </HStack>
  );
}

/**
 * What a lens's tab carries (the Visa menu's count before D126): how many of its rows need the reader, in their tone,
 * over everybody the tab lists (the server's summary, D161).
 */
export function LensBadge({ summary }: { summary: Pick<EntitySummary, 'marked' | 'tone'> | undefined }) {
  if (!summary?.tone) return null;
  return (
    <HStack gap={0} vAlign="center">
      <Badge variant={badgeVariant(summary.tone)} label={summary.marked} />
      <VisuallyHidden> med varningsmarkering</VisuallyHidden>
    </HStack>
  );
}

/** The register's own tabs that are not a lens (a lens's tab is its capability, which always holds a dot). */
export const ALL_TAB = 'all';
export const COMPETENCE_TAB = 'competence';
export const BOARDING_TAB = 'boarding';
/**
 * Personal's address at a tab: "Medarbetare" without `show`, a lens with its capability as `show` (D43). A tab opens
 * every unit at its first page and keeps how many the reader chose to see on one (`size`), which is theirs across the
 * register's tabs.
 */
export { SHOW, STAFF_UNIT };
export function lensHref(capability: string | null, unitId?: string, size?: number) {
  const search = new URLSearchParams();
  if (capability) search.set(SHOW, capability);
  if (unitId) search.set(STAFF_UNIT, unitId);
  if (size && size !== STAFF_PAGE_SIZES[0]) search.set(STAFF_SIZE, String(size));
  return search.size ? `/staff?${search}` : '/staff';
}
/** The register's heading, which takes the focus back where nothing else on the page can (D83 rule 7). */
export const PERSONAL_TITLE_ID = 'personal-rubrik';
/**
 * The tab pressed on the page before: a tab that is another route (Kompetens, Introduktion och avslut) draws a new page,
 * which would leave the focus nowhere, so the page it leads to gives the pressed tab the focus once drawn, as Att göra's
 * tabs leave it (the review of 2026-11-13). A tab of the same route keeps the focus by itself.
 */
let pressedTab: string | null = null;

/**
 * Personal as one register (D126 rule 8, board Personal, the `table-page` template): the title with the unit and the
 * count under it, the page's own controls at the end of the title's line (a search, at most one primary action), then
 * the views of the same people as tabs, each a link with its own address so Back and a reload land on it: Medarbetare
 * (`/staff`), one tab per lens an administrator offers (`/staff?show=<capability>`, D97 item 3: Frånvaro,
 * Utvecklingssamtal), Kompetens (the manager's matrix with what waits for approval, `/competence/matrix`, and the
 * registrar's search, `/competence/search`, D121) and Introduktion och avslut (`/boarding`, D124). A tab is drawn only
 * for someone the server would answer: the lenses and the competence matrix for a manager, the search for a registrar,
 * Kompetens and Introduktion och avslut while their module is visible to the person (D23). The rail marks Personal on
 * every tab. The content scrolls under the header; on a short screen nothing is pinned and the page scrolls as one
 * (1.4.10). Every tab sits in the one page frame (`PageFrame`, D126), which provides the assistant's pane beside the
 * tab, opened by the corner's "Fråga AI" (D141, D138): each tab says what it shows (`subject`), and the frame draws the
 * pane.
 */
export function PersonalFrame({
  user,
  admin,
  tab,
  subject,
  end,
  badges,
  register,
  selectedUnit,
  label,
  children,
}: {
  user: SessionUser;
  admin: boolean;
  /** The tab shown: `ALL_TAB`, a lens's capability, `COMPETENCE_TAB` or `BOARDING_TAB`. */
  tab: string;
  /**
   * What the tab shows, as the assistant beside it is about it (D141 rules 1 and 4): required, so no tab leaves the
   * button out; null until the tab knows it.
   */
  subject: PageSubject | null;
  /** The page's own controls at the end of the title's line. */
  end?: ReactNode;
  /** What a lens's tab carries beside its name: how many have a warning or alert, where the page knows it. */
  badges?: ReadonlyMap<string, ReactNode>;
  /** The register supplies its current selection. Other surfaces read the default list for their header. */
  register?: EntityList | null;
  /** The unit the register is narrowed to, with how many people it holds. */
  selectedUnit?: EntityList['allGroups'][number] | undefined;
  /** What the content is named while it scrolls. */
  label: string;
  children: ReactNode;
}) {
  const short = useMediaQuery(shortQuery);
  const manager = user.role === 'manager';
  const nav = useNav({ current: { surface: 'staff' }, admin, manager });
  const size = sizeAsked(new URLSearchParams(useLocation().search));
  const defaultList = useQuery({ ...entityListQuery('person'), enabled: manager && register === undefined }).data;
  const list = register === undefined ? defaultList : register;
  const systems = useQuery(areasQuery).data?.systems;
  // A place whose system the person cannot see is not drawn (D23); until `/api/areas` answers, the tab is drawn.
  const sees = (connector: string) => !systems || systems.some(s => s.connector === connector);
  const registrar = useHeldRelations().includes('registrar');
  // The line under the title: the unit and its people, or how many units and how many people in all, each person once.
  const units = selectedUnit ? [selectedUnit] : (list?.allGroups ?? []);
  const people = selectedUnit ? selectedUnit.count : (list?.people ?? 0);
  const current = useCallback(
    (el: HTMLElement | null) => {
      if (!el || pressedTab !== tab) return;
      pressedTab = null;
      requestAnimationFrame(() => el.focus());
    },
    [tab],
  );
  return (
    <Shell user={user} nav={nav} height={short ? 'auto' : 'fill'}>
      <PageFrame
        ask={{ subject }}
        cards
        title="Personal"
        titleId={PERSONAL_TITLE_ID}
        meta={units.length > 0 ? peopleLine(units, people) : undefined}
        actions={end}
        label={label}
        tabs={
          <ThingTabs
            label="Personal"
            value={tab}
            onPress={value => {
              if (value !== tab) pressedTab = value;
            }}
            tabRef={current}
            tabs={[
              ...(manager
                ? [{ value: ALL_TAB, label: 'Medarbetare', href: lensHref(null, selectedUnit?.id, size) }]
                : []),
              ...(manager
                ? (list?.lenses ?? []).map(l => {
                    const badge = badges?.get(l.capability);
                    return {
                      value: l.capability,
                      label: l.title,
                      href: lensHref(l.capability, selectedUnit?.id, size),
                      ...(badge ? { badge } : {}),
                    };
                  })
                : []),
              ...(sees('competence') && (manager || registrar)
                ? [{ value: COMPETENCE_TAB, label: 'Kompetens', href: manager ? MATRIX_PATH : SEARCH_PATH }]
                : []),
              ...(sees('boarding') && manager
                ? [{ value: BOARDING_TAB, label: 'Introduktion och avslut', href: BOARDING_PATH }]
                : []),
            ]}
          />
        }
      >
        {children}
      </PageFrame>
    </Shell>
  );
}

/**
 * What Clew knows of the reader's people for `peopleReadHref` (`view-address.ts`): the lenses from the list, and, for
 * each lens whose fuller read is the one opened, which person the row it was opened from is about. The server finds
 * that person among everybody the reader may ask about (`POST /api/entities/person/match`, D161), so the browser holds
 * neither every person nor every row. Null while the list is on its way; a manager's only, as the lenses are.
 */
export function usePeopleReads(view: ViewTarget | null, enabled: boolean): PeopleReads | null {
  const list = useQuery({ ...entityListQuery('person'), enabled }).data;
  const asked = (list && view ? lensesOpening(list, view.capability) : []).flatMap(lens => {
    const fields = openFields(lens.view, view?.input);
    return fields ? [{ lens: lens.capability, fields }] : [];
  });
  const matchQs = useQueries({
    queries: asked.map(a => ({ ...entityMatchQuery('person', a.lens, a.fields), enabled })),
  });
  if (!list) return null;
  const named = new Map(
    asked.map((a, i) => {
      const q = matchQs[i];
      return [a.lens, q?.data ? (q.data.key ?? null) : q?.isError ? null : undefined];
    }),
  );
  return { lenses: list.lenses, named: lens => named.get(lens) };
}
