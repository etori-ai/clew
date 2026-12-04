import { useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Capability } from '@clew/contracts';
import { areasQuery } from '../../queries';
import { viewPageHref } from '../../view-address';
import { useHeldCapabilities, useKeepsEntrance } from '../../capabilities';
import { useSearch, type SearchPage } from './search';

/**
 * What a page hands the shell for the shared header (D167 item 3): the band's field "Sök eller fråga" on a wide window,
 * the search's icon that stands for it on a phone, the palette both open over the page, and whether the person menu
 * leads to Administration.
 */
export interface ShellNav {
  /** The person may open a section of the administration: "Administration" in the person menu. */
  admin: boolean;
  /** The band's field (`useSearch`). */
  field: ReactNode;
  /** The field's compact form below the band's breakpoint: the search's icon. */
  button: ReactNode;
  /** What the field and the icon open over the page. */
  overlay: ReactNode;
}

/** The administration's sections (D45). The person menu has one row for all of them; the administration lists them itself. */
export type AdminSection =
  'anslutningar' | 'modeller' | 'anvandare' | 'organisation' | 'utseende' | 'ingangar' | 'kompetens' | 'introduktion';
/**
 * Each section of the administration with the capability its page is behind on the server (D85), so a section is
 * offered only to a person who holds it and none leads to a refusal. Kompetens and Introduktion och avslut also need
 * their module switched on and visible to the person (D108 item 13, D124 item 9), which `/api/areas` says by listing the
 * system. Ingångar is also offered to whoever keeps an entrance (`keepers`, D165 item 6): an entrance's editors are an
 * audience and hold no capability (`useEntranceKeeper`). The person menu's one Administration row is drawn when the
 * person may open any of them (D167 item 3); the search lists each, and the administration's own panel lists them from
 * here.
 */
export const ADMIN_ROWS: ReadonlyArray<{
  section: AdminSection;
  label: string;
  href: string;
  capability: Capability;
  system?: string;
  keepers?: true;
}> = [
  { section: 'anslutningar', label: 'Anslutna system', href: '/admin/connectors', capability: 'admin.connectors' },
  { section: 'modeller', label: 'Modeller', href: '/admin/models', capability: 'admin.connectors' },
  { section: 'anvandare', label: 'Användare', href: '/admin/users', capability: 'admin.users' },
  { section: 'organisation', label: 'Organisation', href: '/admin/organisation', capability: 'admin.users' },
  { section: 'utseende', label: 'Utseende', href: '/admin/appearance', capability: 'admin.appearance' },
  {
    section: 'ingangar',
    label: 'Ingångar',
    href: '/admin/entrances',
    capability: 'admin.entrances',
    keepers: true,
  },
  {
    section: 'kompetens',
    label: 'Kompetens',
    href: '/admin/competence',
    capability: 'admin.competence',
    system: 'competence',
  },
  {
    section: 'introduktion',
    label: 'Introduktion och avslut',
    href: '/admin/boarding',
    capability: 'admin.boarding',
    system: 'boarding',
  },
];
/**
 * Whether the person keeps an entrance (D165 item 6), so Ingångar is theirs under Administration: they hold
 * `admin.entrances`, or they are among an entrance's editors, which the session says (`keepsEntrance`) since it is an
 * audience and no capability. Known with the session, so the row is there from the first frame.
 */
export const useEntranceKeeper = (): boolean => useKeepsEntrance();
/**
 * What a page is among Clew's places: the place, and within the start page the conversation. Since the row under the
 * header went (D167 item 3) nothing in the header marks it; a page still says it, and the parts that ask what a read's
 * page belongs to read it (`placeOfRead`).
 */
export interface NavCurrent {
  surface:
    | 'start'
    | 'todo'
    | 'calendar'
    | 'verktyg'
    /** Alla verktyg, the catalogue of every tool (D126 rule 7). */
    | 'tools'
    | 'staff'
    | 'units'
    | 'organisation'
    | 'competence'
    | 'boarding'
    | 'conversations'
    | 'admin';
  conversationId?: string | null;
  /** A conversation takes the start page's column, a new one (`/conversations/new`) included. */
  conversation?: boolean;
  /** Ny fråga's own page is open (`/conversations/new` naming nothing, D126 item 14). */
  newQuestion?: boolean;
  /** The capability whose tool page is open (D42); null on a tool's page that does not know it is a tool. */
  view?: string | null;
  /**
   * The audience entrance whose page is open, or that a view's page or a work item was opened from (D165 item 8); on an
   * entrance's own page the address says it too.
   */
  entrance?: string | null;
  /** The administration's section that is open (D45), for the administration's own panel. */
  section?: AdminSection;
}
/**
 * The places that belong to one connector: a view of one of their reads is a page of that place, wherever it was opened
 * from (the review of 2026-11-13). Kalender for the calendar; the competence module's reads are a tab of Personal
 * (D126), so its pages belong to Personal.
 */
const CONNECTOR_PLACES: Readonly<Record<string, NavCurrent['surface']>> = {
  calendar: 'calendar',
  competence: 'competence',
};
/** The place a read's page belongs to, by its connector (a capability's name begins with its connector's id), or null. */
export function placeOfRead(capability: string): NavCurrent | null {
  const surface = CONNECTOR_PLACES[capability.split('.')[0] ?? ''];
  return surface ? { surface } : null;
}
/**
 * The address of a tool (D42): its own page, `/tools/:capability`, and with `from` the page it was opened from as its
 * way back (Alla verktyg). Every other read the person may open has the same page (D116, `view-address.ts`, which also
 * names the way back to it).
 */
export const toolHref = (capability: string, from?: string) => viewPageHref({ capability }, from);
/** Alla verktyg's address (D126 rule 7): every tool the person may open. */
export const TOOLS_HREF = '/tools';

/**
 * The administration's sections the person may open: those whose capability they hold, of a module that is switched on
 * and theirs to see, and Ingångar for whoever keeps an entrance (`keepers`). Until `/api/areas` has answered, a section
 * that needs a module is left out.
 */
function useAdminPages(admin: boolean): SearchPage[] {
  const systems = useQuery(areasQuery).data?.systems;
  const held = useHeldCapabilities();
  const keeps = useEntranceKeeper();
  return useMemo(
    () =>
      ADMIN_ROWS.filter(
        r =>
          (admin && held.includes(r.capability) && (!r.system || !!systems?.some(s => s.connector === r.system))) ||
          (!!r.keepers && keeps),
      ).map(r => ({ id: r.section, label: r.label, href: r.href, detail: 'Administration' })),
    [admin, held, systems, keeps],
  );
}

/**
 * The shared header's part of a page (D167 item 3, which took away the row "Mina sidor" under the band and its
 * "Verktyg" menu): the band holds one field, "Sök eller fråga", whose palette finds every one of Clew's places, the
 * person's tools, the audience entrances they may read, the administration's pages and what the person works on, and
 * whose first row asks the assistant (`useSearch`); on a phone the search's icon. Administration is in the person menu,
 * for a person who may open any of its sections (`ADMIN_ROWS`). Start's "Mina verktyg" and the trail on every page are
 * the other ways to a place. `current` says what the page is; the header no longer marks it.
 */
export function useNav({
  admin,
  manager,
}: {
  current: NavCurrent;
  admin: boolean;
  /** The session's role is manager (D94): Personal and Läget are among the places; the server checks the assignments again. */
  manager: boolean;
}): ShellNav {
  const adminPages = useAdminPages(admin);
  const search = useSearch({ manager, admin: adminPages });
  return { admin: adminPages.length > 0, ...search };
}
