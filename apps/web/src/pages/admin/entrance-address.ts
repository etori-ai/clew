/**
 * Where Administration › Ingångar is (D165, D43, D83 rule 8): `/admin/entrances` is the list, with `?entrance=new` the
 * dialog that makes one over it. `/admin/entrances/<slug>` is one entrance's first tab, Innehåll, with `view` the view
 * shown, `section` a section's dialog (`new` for a new one), `item` an item's dialog and `link` the dialog that adds a
 * link to the section it names. `/admin/entrances/<slug>/settings` is its second tab, Inställningar, with `view` a
 * view's dialog (`new` for a new one) and `editors` the editors' dialog. `/admin/entrances/<slug>/add` is the page that
 * places things of connected systems, a list that grows with every system, with `view` and `section` where they go
 * and `from` and `kind` its filters. The reader's page is `/entrances/<slug>`. Pure, so a unit test reads it.
 */
export const ENTRANCES_PATH = '/admin/entrances';
export const NEW = 'new';
export const NEW_ENTRANCE_PARAM = 'entrance';
export const VIEW_PARAM = 'view';
export const SECTION_PARAM = 'section';
export const ITEM_PARAM = 'item';
export const LINK_PARAM = 'link';
export const EDITORS_PARAM = 'editors';
export const FROM_PARAM = 'from';
export const KIND_PARAM = 'kind';
/** The editors' dialog's value in the address. */
export const EDITORS_OPEN = 'change';

const address = (path: string, params: Record<string, string | null | undefined> = {}) => {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value) query.set(name, value);
  const text = query.toString();
  return text ? `${path}?${text}` : path;
};
const base = (slug: string) => `${ENTRANCES_PATH}/${encodeURIComponent(slug)}`;
/** The list, with the new entrance's dialog over it when asked. */
export const entrancesHref = (creating = false) =>
  address(ENTRANCES_PATH, { [NEW_ENTRANCE_PARAM]: creating ? NEW : null });
/** An entrance's Innehåll, at a view, with one of its dialogs over it. */
export const entranceHref = (
  slug: string,
  params: { view?: string | null; section?: string | null; item?: string | null; link?: string | null } = {},
) =>
  address(base(slug), {
    [VIEW_PARAM]: params.view,
    [SECTION_PARAM]: params.section,
    [ITEM_PARAM]: params.item,
    [LINK_PARAM]: params.link,
  });
/** An entrance's Inställningar, with a view's or the editors' dialog over it. */
export const settingsHref = (slug: string, params: { view?: string | null; editors?: boolean } = {}) =>
  address(`${base(slug)}/settings`, {
    [VIEW_PARAM]: params.view,
    [EDITORS_PARAM]: params.editors ? EDITORS_OPEN : null,
  });
/** The page that places things of connected systems in one section of one view, with its filters. */
export const offersHref = (
  slug: string,
  params: { view: string; section: string; from?: string | null; kind?: string | null },
) =>
  address(`${base(slug)}/add`, {
    [VIEW_PARAM]: params.view,
    [SECTION_PARAM]: params.section,
    [FROM_PARAM]: params.from,
    [KIND_PARAM]: params.kind,
  });
/** The entrance as its readers get it. */
export const readerHref = (slug: string) => `/entrances/${encodeURIComponent(slug)}`;
/** The id an item's name has on the page, which the focus is sent to. */
export const itemElementId = (key: string) => `entrance-item-${key}`;
/** The id a section's heading has. */
export const sectionElementId = (key: string) => `entrance-section-${key}`;
