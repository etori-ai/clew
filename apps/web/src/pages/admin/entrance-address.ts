/**
 * Where Administration › Ingångar is (D165, D43, D83 rule 8): `/admin/entrances` is the list, and
 * `/admin/entrances/new` the page that makes an entrance. `/admin/entrances/<slug>` is the workspace an entrance is
 * edited in (D169), with
 * `view` the view drawn on its canvas, `item` the card selected on it, `add` the section the panel adds to from
 * connected systems, `section` a section's dialog (`new` for a new one), `change-view` a view's dialog (`new` for a new
 * one), and `link`, `page` and `place` the dialogs that add a link, a new guidance page or a card to a page the entrance
 * already has to the section they name. `/admin/entrances/<slug>/settings` and `/admin/entrances/<slug>/add` are
 * addresses from before the workspace, which lead to it; `/add` with `page` and `block` is still the page that places
 * things of connected systems among a guidance page's cards, with `from` and `kind` its filters.
 * `/admin/entrances/<slug>/pages/<page>` is the editor of one guidance page, with `block` the entry selected on its
 * canvas. The reader's page is `/entrances/<slug>`. Pure, so a unit test reads it.
 */
export const ENTRANCES_PATH = '/admin/entrances';
export const NEW = 'new';
export const VIEW_PARAM = 'view';
export const SECTION_PARAM = 'section';
/** In the workspace, the card selected on the canvas. */
export const ITEM_PARAM = 'item';
/** In the workspace, the section the panel adds to from connected systems. */
export const ADD_PARAM = 'add';
/** In the workspace, a view's dialog: its name and whom it opens first for (`new` for a new view). */
export const VIEW_DIALOG_PARAM = 'change-view';
export const LINK_PARAM = 'link';
/** On Innehåll, the dialog that makes a new guidance page in the section it names; on the offers' page, the page whose group of cards is added to. */
export const PAGE_PARAM = 'page';
/** On Innehåll, the dialog that places a page the entrance already has in the section it names ("Sida i ingången"). */
export const PLACE_PARAM = 'place';
/** The entry selected on a guidance page's canvas, and on the offers' page the group of cards added to. */
export const BLOCK_PARAM = 'block';
export const FROM_PARAM = 'from';
export const KIND_PARAM = 'kind';

const address = (path: string, params: Record<string, string | null | undefined> = {}) => {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value) query.set(name, value);
  const text = query.toString();
  return text ? `${path}?${text}` : path;
};
const base = (slug: string) => `${ENTRANCES_PATH}/${encodeURIComponent(slug)}`;
/** An entrance's workspace, at a view, with a card selected, the panel adding to a section, or one of its dialogs. */
export const entranceHref = (
  slug: string,
  params: {
    view?: string | null;
    item?: string | null;
    add?: string | null;
    section?: string | null;
    changeView?: string | null;
    link?: string | null;
    page?: string | null;
    place?: string | null;
  } = {},
) =>
  address(base(slug), {
    [VIEW_PARAM]: params.view,
    [ITEM_PARAM]: params.item,
    [ADD_PARAM]: params.add,
    [SECTION_PARAM]: params.section,
    [VIEW_DIALOG_PARAM]: params.changeView,
    [LINK_PARAM]: params.link,
    [PAGE_PARAM]: params.page,
    [PLACE_PARAM]: params.place,
  });
/**
 * Where an address from before the workspace leads (`/settings`, and `/add` for a section): the workspace, at the view
 * it named, with the panel adding to the section it named. Null for `/add` with a guidance page's group of cards, which
 * is still a page of its own.
 */
export function workspaceOf(slug: string, kind: 'settings' | 'add', search: URLSearchParams): string | null {
  if (kind === 'settings') return entranceHref(slug);
  if (search.get(PAGE_PARAM) && search.get(BLOCK_PARAM)) return null;
  return entranceHref(slug, { view: search.get(VIEW_PARAM), add: search.get(SECTION_PARAM) });
}
/** The same page placing in a group of cards on a guidance page: `page` the page's key, `block` the group's id. */
export const cardOffersHref = (
  slug: string,
  params: { page: string; block: string; from?: string | null; kind?: string | null },
) =>
  address(`${base(slug)}/add`, {
    [PAGE_PARAM]: params.page,
    [BLOCK_PARAM]: params.block,
    [FROM_PARAM]: params.from,
    [KIND_PARAM]: params.kind,
  });
/** The editor of one guidance page, by its address name, with an entry selected on its canvas. */
export const pageEditorHref = (slug: string, page: string, params: { block?: string | null } = {}) =>
  address(`${base(slug)}/pages/${encodeURIComponent(page)}`, { [BLOCK_PARAM]: params.block });
/** The entrance's draft as a file, which `POST /api/admin/entrances` takes in as `document` (D165, answer 8). */
export const exportHref = (slug: string) => `/api${base(slug)}/export`;
/** The entrance as its readers get it. */
export const readerHref = (slug: string) => `/entrances/${encodeURIComponent(slug)}`;
/** The id an item's name has on the page, which the focus is sent to. */
export const itemElementId = (key: string) => `entrance-item-${key}`;
/** The id a section's heading has. */
export const sectionElementId = (key: string) => `entrance-section-${key}`;
/** The id of the field a draft's text is written in, by what it writes (`problemId`): where a problem takes the focus. */
export const fieldIdOf = (id: string) => `entrance-field-${id.replace(/[^a-zA-Z0-9-]/g, '-')}`;
/**
 * Where a link pressed on a page of an entrance's editing leads when it leaves the entrance, which unsaved changes ask
 * about first: the address inside Clew it goes to, or null for one that stays with the entrance (its workspace, a
 * guidance page's editor, the page of offers for a page's cards: the held draft goes with the editor there), that is
 * another site (a new tab, or the browser's own question before the page unloads), or a file to download.
 */
export function leavingTo(href: string, origin: string, entrancePath: string): string | null {
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }
  const staying = url.pathname === entrancePath || url.pathname.startsWith(`${entrancePath}/`);
  if (url.origin !== origin || staying || url.pathname.startsWith('/api/')) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}
