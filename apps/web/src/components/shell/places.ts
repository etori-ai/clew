import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Area, MenuEntry, Thread } from '@clew/contracts';
import { BuildingOfficeIcon, ChatBubbleLeftRightIcon, InboxIcon, clewIcon } from '@clew/ui';
import { today } from '@clew/calendar/dates';
import { areasQuery, entityListQuery, threadsQuery } from '../../queries';
import { groupThreads } from '../../stream';
import { unitPageHref } from '../../person-address';
import { toolsOf, whatItIs } from '../../tool-catalogue';
import { viewPageHref } from '../../view-address';
import { needsYouOf } from '../../work-items';

/**
 * The icons a place is drawn with, by name: Clew's icons a connector may name for a view (D40, D41) and three more for
 * Clew's own places that no view names. A place carries the name; whoever draws it looks the icon up here.
 */
export const PLACE_ICONS = {
  ...clewIcon,
  inbox: InboxIcon,
  building: BuildingOfficeIcon,
  chat: ChatBubbleLeftRightIcon,
} as const;
export type PlaceIcon = keyof typeof PLACE_ICONS;

/** What a count on a place says to a screen reader after the number: Att göra's, how many wait under Att agera på. */
export const COUNT_LABEL = 'att agera på';

/**
 * A place a person goes to inside Clew (D167 item 3): one of Clew's own, or a view an administrator placed in the menu
 * (D40). `id` is stable across renders and releases: Clew's own by name, a view as `tool:<capability>`.
 */
export interface Place {
  id: string;
  /** The place's name, Swedish, as the person reads it. */
  label: string;
  /** Where it leads: a path inside Clew. */
  href: string;
  icon: PlaceIcon;
  /** One short line, Swedish, that says what the place is; a view has one only when its read's title says more than its name. */
  line?: string;
  /** How much waits there for the person: Att göra's, what stands under Att agera på. Absent at nought. */
  count?: number;
  /** What `count` counts, for a screen reader after the number (`COUNT_LABEL`). */
  countLabel?: string;
  /** A view's capability (D42); absent on Clew's own places. */
  capability?: string;
  /** A view an administrator moved to the row under the header (D152): it stands first among the views. */
  row?: boolean;
}
export interface Places {
  /**
   * Clew's own places the person has, in the order the row under the header drew them: Att göra with its count,
   * Kalender while the calendar is the person's to see (D23), for a manager Personal and Läget (D94, D117),
   * Organisation (D158) and Samtal. Administration is not a place: it is in the person menu (D167 item 3).
   */
  places: Place[];
  /**
   * The person's tools: the views an administrator placed in the menu (D40), the ones moved to the row first (D152,
   * `row`), then the rest, each group in Swedish alphabetical order; Clew's own lists the person has (Mina ärenden,
   * Mina beställningar, `toolsOf`) are among them.
   */
  views: Place[];
}

const EMPTY_THREADS: Thread[] = [];
const EMPTY_AREAS: Area[] = [];
const EMPTY_MENU: MenuEntry[] = [];

/** A view as a place: its page (D42), its name and icon as the menu has them, and what it is when that says more. */
const viewPlace = (e: MenuEntry): Place => {
  const what = whatItIs(e);
  return {
    id: 'tool:' + e.capability,
    label: e.label,
    href: viewPageHref({ capability: e.capability }),
    icon: e.icon,
    capability: e.capability,
    ...(what ? { line: what } : {}),
    ...(e.row ? { row: true } : {}),
  };
};

/**
 * The places the signed-in person goes to inside Clew (D167 item 3), from what the page already reads: the cards for
 * Att göra's count, `/api/areas` for the calendar's system and the tools, and for a manager the units they follow up
 * for Läget's address. A place whose system the person cannot see is left out (D23); until `/api/areas` answers it is
 * drawn. The server checks every read again.
 */
export function usePlaces({
  manager,
}: {
  /** The session's role is manager (D94): Personal and Läget are among the places. */
  manager: boolean;
}): Places {
  const threads = useQuery(threadsQuery).data?.threads ?? EMPTY_THREADS;
  const areasData = useQuery(areasQuery).data;
  const areas = areasData?.areas ?? EMPTY_AREAS;
  const systems = areasData?.systems;
  const sees = (connector: string) => !systems || systems.some(s => s.connector === connector);
  // Läget (D117): the one unit a manager follows up is its page; with several, the list of them. Until the list has
  // answered, and if it fails, the list's address, which holds one unit as well as many.
  const units = useQuery({ ...entityListQuery('unit'), enabled: manager }).data;
  const followed = units?.groups.flatMap(g => g.entities) ?? [];
  const lageHref = followed.length === 1 ? unitPageHref(followed[0]!.key) : '/units';
  const todayDate = today();
  const waiting = useMemo(
    () => needsYouOf(groupThreads(threads, new Date().toISOString(), todayDate)).length,
    [threads, todayDate],
  );
  const views = useMemo(() => {
    const tools = toolsOf(areasData?.menu ?? EMPTY_MENU, areas, areasData?.views);
    return [...tools.filter(e => e.row), ...tools.filter(e => !e.row)].map(viewPlace);
  }, [areasData?.menu, areasData?.views, areas]);
  const places: Place[] = [
    {
      id: 'todo',
      label: 'Att göra',
      href: '/todo',
      icon: 'inbox',
      line: 'Dina ärenden från alla system',
      ...(waiting ? { count: waiting, countLabel: COUNT_LABEL } : {}),
    },
    ...(sees('calendar')
      ? [
          {
            id: 'calendar',
            label: 'Kalender',
            href: '/calendar',
            icon: 'calendar',
            line: 'Dina möten och bokningar',
          } as const,
        ]
      : []),
    ...(manager
      ? ([
          { id: 'staff', label: 'Personal', href: '/staff', icon: 'people', line: 'Medarbetarna på dina enheter' },
          { id: 'units', label: 'Läget', href: lageHref, icon: 'chart', line: 'Nyckeltalen för dina enheter' },
        ] as const)
      : []),
    {
      id: 'organisation',
      label: 'Organisation',
      href: '/organisation',
      icon: 'building',
      line: 'Enheterna och vem som leder dem',
    },
    { id: 'conversations', label: 'Samtal', href: '/conversations', icon: 'chat', line: 'Dina samtal med assistenten' },
  ];
  return { places, views };
}
