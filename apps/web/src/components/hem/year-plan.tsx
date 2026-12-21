import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  yearPlanByText,
  yearPlanDaysText,
  yearPlanLinkOf,
  yearPlanSpanText,
  type Thread,
  type YearPlanItem,
} from '@clew/contracts';
import { Badge, BoardCard, Button, Card, Heading, HStack, Icon, Link, List, ListItem, Text, VStack } from '@clew/ui';
import { DOT } from '../../dot';
import {
  yearPlanDismissed,
  yearPlanKey,
  yearPlanLifted,
  yearPlanListed,
  yearPlanMark,
} from '../../pages/year-plan-model';
import { yearPlanNowQuery } from '../../queries';
import { closedYearPlanKeys, keepYearPlanClosed } from '../../year-plan-closed';

/** The year's page (D168): the person's next twelve months of the year plan. */
export const YEAR_PLAN_PATH = '/year-plan';
/** The block's name on Hem, the reference's, and the words of its way to the year's page. */
export const YEAR_PLAN_ON_HEM = 'Återkommande händelser';
export const YEAR_PLAN_WAY = 'Årshjul';
/** When an entry is on and how far off that is, as a row's supporting line reads: "1–28 februari 2027 · 12 dagar kvar". */
export const yearPlanItemLine = (item: YearPlanItem) => [yearPlanSpanText(item), yearPlanDaysText(item)].join(DOT);

/**
 * An entry's link as a row draws it: the text the administrator gave it, out of Clew in a new tab or to a page of
 * Clew's own. An address the page does not read (`yearPlanLinkOf`, which the server holds an entry to) draws nothing.
 * `inherit`: inside a line of text, in that line's size.
 */
export function YearPlanLink({ item, inherit = false }: { item: YearPlanItem; inherit?: boolean }) {
  const link = item.link ? yearPlanLinkOf(item.link.href) : null;
  if (!item.link || !link) return null;
  return (
    <Link href={link.href} isExternalLink={link.kind === 'external'} {...(inherit ? { type: 'inherit' as const } : {})}>
      {item.link.label}
    </Link>
  );
}

/**
 * One entry as a row on Hem, as the reference draws "Återkommande händelser" (D130): its title, one quiet line with the
 * day it turns on and its link, and at the row's end how far off that is. What the entry asks is on the year's page.
 */
export function YearPlanRow({ item, itemKey }: { item: YearPlanItem; itemKey: string }) {
  const mark = yearPlanMark(item);
  const link = item.link && yearPlanLinkOf(item.link.href) ? item.link : null;
  return (
    <ListItem
      itemKey={itemKey}
      label={
        <Text weight="bold" maxLines={3}>
          {item.title}
        </Text>
      }
      description={
        <Text type="supporting" color="secondary">
          {yearPlanByText(item)}
          {link && (
            <>
              {DOT}
              <YearPlanLink item={item} inherit />
            </>
          )}
        </Text>
      }
      endContent={<Badge variant={mark.variant} label={mark.label} />}
    />
  );
}

const NONE: YearPlanItem[] = [];
/**
 * The year plan on Hem (D168): the entry Hem lifts, the ones it lists, and the way to close the lifted one.
 * `newsDay`: the day the focus news that asks for the same surface was published, when there is one; the newer of the
 * two has the surface and the other is a row (`yearPlanLifted`). `ready`: what needs the person has been read, so it is
 * known whether there is such a news; nothing is drawn before, so that the lifted entry does not change place as the
 * page fills. `work`: the person's work items, among them the ones the scan made of what the year plan asks (D168
 * item 14), and `needs`: those of them that need the person now. An entry whose item the person dismissed, set aside
 * or handed on is not lifted, and a dismissed one is kept closed in this browser for the rest of its occurrence
 * (`yearPlanDismissed`). `liftedWork` is the lifted entry's own item, which Hem does not draw as a row while the
 * entry has the surface. `list` answers the entries beside the board once Hem knows which work items it draws as rows
 * (`yearPlanListed`): an entry whose item is one of them is not in the list too. `settled`: the year plan has answered
 * or failed, so it is known whether an entry asks for the surface; Hem draws its focus news only then, for the same
 * reason. Someone who is no manager (`manager` false) is answered with nothing, so their news waits for nothing.
 * Someone the year plan is not for, a day with nothing on and a read that fails give nothing.
 */
export function useYearPlanOnHem(
  userId: string,
  {
    newsDay,
    ready,
    manager,
    work,
    needs,
  }: {
    newsDay?: string | undefined;
    ready: boolean;
    manager: boolean;
    work: readonly Thread[];
    needs: readonly Thread[];
  },
) {
  const read = useQuery(yearPlanNowQuery);
  const [closed, setClosed] = useState(() => closedYearPlanKeys(userId));
  const items = (ready && read.data?.items) || NONE;
  // An occurrence whose work item the person dismissed is kept closed here as Stäng keeps it: the list of work items
  // holds a dismissed one for a week, and the occurrence may last longer.
  const dismissed = useMemo(() => yearPlanDismissed(items, { closed: new Set(closed), work }), [items, closed, work]);
  useEffect(() => {
    if (!dismissed.length) return;
    for (const key of dismissed) keepYearPlanClosed(userId, key);
    // Beside what is already closed here, also in a browser that keeps nothing.
    setClosed(kept => [...kept.filter(key => !dismissed.includes(key)), ...dismissed]);
  }, [dismissed, userId]);
  const { lifted, liftedWork } = useMemo(
    () => yearPlanLifted(items, { closed: new Set(closed), newsDay, work, needs: new Set(needs.map(t => t.id)) }),
    [items, closed, newsDay, work, needs],
  );
  const list = useCallback(
    (rows: readonly Thread[]) => yearPlanListed(items, { lifted, work, drawn: new Set(rows.map(t => t.id)) }),
    [items, lifted, work],
  );
  const close = useCallback(() => {
    if (lifted) setClosed(keepYearPlanClosed(userId, yearPlanKey(lifted)));
  }, [lifted, userId]);
  return { lifted, liftedWork, list, close, settled: !manager || !read.isPending };
}

const FOCUS_ID = 'arshjul-fokus';
/**
 * An entry that asks the manager to do something, lifted to Hem's focus surface while it is on, as the reference lifts
 * a period of its year (D130, D168): the card the focus news has, with what it is and the day it ends in small
 * capitals, the title large, what it asks, how long is left and whom it is for, and then the entry's link as the one
 * filled button, the way to the whole year, and Stäng. Closing leaves the occurrence as a row: its work item where Hem
 * draws that under "Behöver dig", else in the list beside the board;
 * `onClose` gives the focus somewhere to go, since the button leaves with the card.
 */
export function YearPlanFocus({ item, onClose }: { item: YearPlanItem; onClose: () => void }) {
  const link = item.link ? yearPlanLinkOf(item.link.href) : null;
  const whom = item.unitLabel ? `Gäller chefer i ${item.unitLabel}` : 'Gäller alla chefer';
  return (
    <VStack gap={2} as="section" aria-labelledby={FOCUS_ID}>
      <Card variant="blue" padding={8}>
        <VStack gap={4}>
          <VStack gap={1}>
            <Text type="eyebrow" color="primary">{`Årshjulet${DOT}${yearPlanByText(item)}`}</Text>
            <Heading id={FOCUS_ID} level={2} type="display-3">
              {item.title}
            </Heading>
            {item.text && <Text>{item.text}</Text>}
            <Text type="supporting" color="secondary">
              {[yearPlanDaysText(item), whom].join(DOT)}
            </Text>
          </VStack>
          <HStack gap={2} vAlign="center" wrap="wrap">
            {item.link && link && (
              <Button
                variant="primary"
                label={item.link.label}
                href={link.href}
                {...(link.kind === 'external'
                  ? { target: '_blank', endContent: <Icon icon="externalLink" label="(öppnas i ny flik)" /> }
                  : {})}
              />
            )}
            <Button variant="secondary" label="Hela årshjulet" href={YEAR_PLAN_PATH} />
            <Button variant="ghost" label="Stäng" clickAction={onClose} />
          </HStack>
        </VStack>
      </Card>
    </VStack>
  );
}

/**
 * "Återkommande händelser" on Hem (D168): what the year plan holds for the person today beside what Hem lifts, the
 * entries that are on and the ones that have begun to show, in a board card in the board's narrow column, with the way
 * to the whole year. Drawn only when there is something to list. It never stands above what needs the person (D168).
 */
export function YearPlanBlock({ items }: { items: readonly YearPlanItem[] }) {
  if (!items.length) return null;
  return (
    <BoardCard
      id="aterkommande"
      title={YEAR_PLAN_ON_HEM}
      list
      action={<Link href={YEAR_PLAN_PATH}>{YEAR_PLAN_WAY}</Link>}
    >
      <List hasDividers aria-label={YEAR_PLAN_ON_HEM}>
        {items.map(item => (
          <YearPlanRow key={item.id} item={item} itemKey={item.id} />
        ))}
      </List>
    </BoardCard>
  );
}
