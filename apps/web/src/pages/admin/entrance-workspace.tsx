import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConnectorAudience, SessionUser } from '@clew/contracts';
import {
  entranceItemRef,
  type EntranceAdminView,
  type EntranceDocument,
  type EntranceNames,
  type EntranceOffer,
  type EntrancePage,
  type EntranceSection,
  type EntranceView,
} from '@clew/contracts/entrances';
import {
  AdjustmentsHorizontalIcon,
  AlertDialog,
  Badge,
  Button,
  Card,
  DropdownMenu,
  EditorFold,
  EditorPanel,
  EditorTabs,
  EmptyState,
  HStack,
  Icon,
  PlusIcon,
  Text,
  ToggleButton,
  focusEditorBlock,
  useAnnounce,
  useMediaQuery,
  type EditorTab,
  type EditorViewport,
} from '@clew/ui';
import { api } from '../../api';
import { ApiError } from '../../api-error';
import { adminQueries, areasQuery } from '../../queries';
import { keys } from '../../query-keys';
import { useAdminAction } from '../../mutations';
import { mobileQuery } from '../../media';
import { AdminShell } from './shell';
import { STOPPED, type EntranceDraft } from './entrance-save';
import { useAfterDraw, useHeldEditing } from './entrance-parts';
import {
  ADD_PARAM,
  ENTRANCES_PATH,
  ITEM_PARAM,
  LINK_PARAM,
  NEW,
  PAGE_PARAM,
  PLACE_PARAM,
  VIEW_DIALOG_PARAM,
  VIEW_PARAM,
  entranceHref,
  fieldIdOf,
  itemElementId,
  pageEditorHref,
  readerHref,
  sectionElementId,
} from './entrance-address';
import {
  addItem,
  addProblem,
  addSection,
  addView,
  browserBytes,
  cardOf,
  changeEntranceField,
  changeItemField,
  changeSectionField,
  changeView,
  itemOf,
  itemOfOffer,
  keysOf,
  linkItem,
  mayAddSection,
  mayAddView,
  moveItem,
  moveItemToSection,
  moveProblem,
  moveSection,
  moveView,
  newKey,
  onAPage,
  pageChoiceProblem,
  pageChoices,
  placedRefs,
  problemId,
  removeItem,
  removeSection,
  removeView,
  sectionName,
  sectionOf,
  viewOf,
  type ItemField,
  type ProblemAt,
} from './entrance-draft';
import { addPage, pageByKey, pointerWords, pointersTo, removePage } from './entrance-page-draft';
import { CardTargetDialog } from './entrance-page-fields';
import { stateOf, workspaceMeta } from './entrance-words';
import {
  ContentTab,
  LinkDialog,
  PLACE_PAGE,
  PageDialog,
  SectionMoves,
  addRowId,
  addWords,
  pageRowId,
  sectionButtonId,
  sectionRowId,
  type AddKind,
} from './entrance-content';
import { OFFERS_SEARCH_ID, OffersPanel, offerAddId, offerPlacedId } from './entrance-offers';
import {
  CardProperties,
  EntranceProperties,
  NEW_VIEW_ID,
  PROPERTIES_HEAD,
  ViewDialog,
  cardButtonId,
  viewButtonId,
  viewRowId,
} from './entrance-properties';
import { CANVAS_NEW_VIEW_ID, DragHandle, EntranceCanvas, EntrancePreview, NEW_SECTION_ID } from './entrance-canvas';

/**
 * The workspace an entrance is edited in (D169; canvas boards 2 to 6 and 8), at `/admin/entrances/<slug>`, for whoever
 * keeps it: the guidance page's editor's workspace (`editor-workspace.tsx`, Astryx's `editor` template) in the
 * administration's frame, in place of its sections' panel. The head is the entrance's: the way to its page ("Till
 * ingången", or Ingångar while it was never published), its name and state, "Förhandsvisa", and either "Publicera" or,
 * while something is not saved, "Osparade ändringar" with "Ångra ändringar" and "Spara ändringar"; on a phone "Redigera
 * ingången" opens the panel's tabs over the window. The canvas is the entrance as its reader meets it, view by view: a
 * section's heading and line are written where they stand, sections (by their handles) and cards (anywhere on them,
 * or from the keyboard by their handles) are sorted by dragging as well as by the buttons, and each card is selected to
 * be changed in the panel. The panel's first tab, Innehåll, adds to
 * the view and lists its sections and the entrance's guidance pages, or holds the offers of connected systems for the
 * section they go in; its second, Egenskaper, holds the selected card's fields, or the entrance's own.
 *
 * Every change is held in the entrance's one saving and drawn at once, and nothing is sent until "Spara ändringar" (the
 * product owner, 2026-12-04): then the whole draft goes once, against the revision it was made over. The held draft
 * goes with the editor to the entrance's guidance pages' editors and back, unsaved (`useHeldEditing`, shared with
 * them). What the browser can see the server would refuse is said at its field before anything is sent, with the focus
 * there (on the page of the entrance that draws it); a refusal the server gives is said under the head; nothing written
 * is thrown away. A draft saved by someone else since stops every change and keeps what was written until the editor
 * reads the entrance in again. Leaving the entrance with something unsaved asks first: save, let go, or stay; closing
 * the tab gets the browser's own question.
 *
 * What is selected, the view shown, the section added to and each dialog are in the address (D83 rule 8). A move is
 * said as it is made and keeps the focus on the button pressed; a removal sends the focus to what stood after; a card
 * added stands in its section, selected, with the focus on it, or, added from the offers, on its row there.
 */
/** The line that says why "Spara ändringar" saved nothing. */
/** What an action's or an assistant's card says when pressed in the preview: nothing is started from a preview. */
const sameAudience = (a: ConnectorAudience, b: ConnectorAudience) => JSON.stringify(a) === JSON.stringify(b);
/** A section's heading field on the canvas, where the focus goes to a section. */
const sectionField = (key: string) => fieldIdOf(problemId({ kind: 'section', key, field: 'heading' }));
const focusSectionHeading = (key: string) => document.getElementById(sectionField(key))?.focus();
/** The first button under a section's heading: its "Lägg till". */
const sectionAddButton = (key: string) =>
  document.getElementById(sectionElementId(key))?.closest('section')?.querySelector<HTMLElement>('button');
const focusRow = (id: string) =>
  document.getElementById(id)?.querySelector<HTMLElement>('button, a')?.focus() ?? document.getElementById(id)?.focus();

export function EntranceWorkspace({
  user,
  slug,
  draft,
  view,
  doc: saved,
}: {
  user: SessionUser;
  slug: string;
  draft: EntranceDraft;
  view: EntranceAdminView;
  /** The draft as it is saved. */
  doc: EntranceDocument;
}) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const mobile = useMediaQuery(mobileQuery);
  const announce = useAnnounce();
  const after = useAfterDraw();
  const offersQ = useQuery(adminQueries.entranceOffers(slug));
  const areas = useQuery(areasQuery).data?.areas;
  const units = useQuery(adminQueries.units);
  const groups = useQuery(adminQueries.groups);
  const title = useRef<HTMLHeadingElement>(null);
  const stopped = !!draft.conflict;
  const offers = offersQ.data?.offers;
  const names: EntranceNames = useMemo(
    () => ({
      units: { ...Object.fromEntries((units.data?.units ?? []).map(u => [u.id, u.label])), ...view.names.units },
      groups: { ...Object.fromEntries((groups.data?.groups ?? []).map(g => [g.id, g.label])), ...view.names.groups },
    }),
    [units.data, groups.data, view.names],
  );

  // --- The draft the workspace holds -------------------------------------------------------------------------------

  // Every change is held in the entrance's one saving and drawn at once, on whichever of the entrance's pages is open;
  // nothing is sent until "Spara ändringar" (`useHeldEditing`).
  const doc = draft.document ?? saved;
  const savedHeadings = useMemo(
    () => Object.fromEntries(saved.views.flatMap(v => v.sections.map(s => [s.key, s.heading] as const))),
    [saved],
  );
  const problems = draft.problems;
  /** A change made in the page, or refused where it is made while a conflict stops the page. */
  const edit = (change: (document: EntranceDocument) => EntranceDocument): boolean => {
    if (draft.hold(change)) return true;
    announce(STOPPED, 'assertive');
    return false;
  };
  const clearProblem = (id: string) => draft.clearProblems(id);

  // What the address names: the card selected (and the view it stands in), the view shown, where the panel adds.
  const itemParam = params.get(ITEM_PARAM);
  const viewParam = params.get(VIEW_PARAM);
  const addParam = params.get(ADD_PARAM);
  const viewDialogParam = params.get(VIEW_DIALOG_PARAM);
  const linkParam = params.get(LINK_PARAM);
  const pageParam = params.get(PAGE_PARAM);
  const placeParam = params.get(PLACE_PARAM);
  const found = itemOf(doc, itemParam);
  // A view the address is about to name (the views reordered while none was named): drawn until the address names it,
  // so the canvas never shows whichever view has just become first.
  const naming = useRef<string | null>(null);
  if (naming.current && viewParam === naming.current) naming.current = null;
  const shown = found?.view ?? viewOf(doc, viewParam ?? naming.current) ?? doc.views[0];
  // What is said of a view the address is about to show, once the canvas has drawn it: in the same commit as an empty
  // view's own words (Astryx's `EmptyState` says itself as it appears), so the two are said together, in that order,
  // rather than one taking the other's place. The address changes in a transition, which a slow frame can delay past
  // any fixed number of frames.
  const [sayOnView, setSayOnView] = useState<{ view: string; words: string } | null>(null);
  useEffect(() => {
    if (!sayOnView || shown?.key !== sayOnView.view) return;
    announce(sayOnView.words);
    setSayOnView(null);
  }, [sayOnView, shown?.key, announce]);
  const addTo = sectionOf(doc, addParam);
  const adding = addTo && addTo.view.key === shown?.key ? addTo : undefined;
  const editingView = viewDialogParam && viewDialogParam !== NEW ? viewOf(doc, viewDialogParam) : undefined;
  const addingView = viewDialogParam === NEW;
  const linkTo = sectionOf(doc, linkParam);
  const pageTo = sectionOf(doc, pageParam);
  const placeTo = sectionOf(doc, placeParam);
  // An address that names what the draft no longer has loses that part, in place of the address before (D83 rule 8).
  const gone = [
    viewParam && !viewOf(doc, viewParam) ? VIEW_PARAM : null,
    itemParam && !found ? ITEM_PARAM : null,
    addParam && !addTo ? ADD_PARAM : null,
    viewDialogParam && viewDialogParam !== NEW && !editingView ? VIEW_DIALOG_PARAM : null,
    linkParam && !linkTo ? LINK_PARAM : null,
    pageParam && !pageTo ? PAGE_PARAM : null,
    placeParam && !placeTo ? PLACE_PARAM : null,
    // A section's dialog from before the in-place heading: the section is written where it stands now.
    params.has('section') ? 'section' : null,
  ].filter((name): name is string => !!name);
  useEffect(() => {
    if (!gone.length) return;
    setParams(
      current => {
        const next = new URLSearchParams(current);
        for (const name of gone) next.delete(name);
        return next;
      },
      { replace: true },
    );
  }, [gone.join(), setParams]);
  /** The address changed in place: the panel's state, a selection, the view shown. */
  const update = (changes: Record<string, string | null>, replace = true) =>
    setParams(
      current => {
        const next = new URLSearchParams(current);
        for (const [name, value] of Object.entries(changes))
          if (value) next.set(name, value);
          else next.delete(name);
        return next;
      },
      { replace },
    );
  /** The workspace as it stands, with one of its dialogs over it. */
  const here = (extra: Parameters<typeof entranceHref>[1] = {}) =>
    entranceHref(slug, { view: shown?.key ?? null, item: found?.item.key ?? null, add: adding?.section.key, ...extra });
  // Closing replaces the dialog's address, so Back never opens it again (D83 rule 8).
  const close = () => navigate(here(), { replace: true });

  const [tab, setTab] = useState<EditorTab>(itemParam ? 'properties' : 'blocks');
  const [viewport, setViewport] = useState<EditorViewport>('board');
  const [preview, setPreview] = useState(false);
  const [folded, setFolded] = useState(false);
  // The card whose selection on the canvas opened the fold: closing gives the focus back to it.
  const foldedFrom = useRef<string | null>(null);
  // What opened the offers in the panel: "Tillbaka" gives the focus back to it.
  const offersFrom = useRef<string | null>(null);
  const [offerProblem, setOfferProblem] = useState<string | null>(null);
  const [previewRefusals, setPreviewRefusals] = useState<Record<string, string>>({});
  const [removingSection, setRemovingSection] = useState<{ section: EntranceSection; from: 'canvas' | 'panel' } | null>(
    null,
  );
  const [removingPage, setRemovingPage] = useState<EntrancePage | null>(null);
  const [removingView, setRemovingView] = useState<EntranceView | null>(null);
  // The focus moved once the panel has drawn what the address now says (the offers in it, or Innehåll again): the
  // address changes after the press, so a frame or two is not always enough.
  const [focusWhen, setFocusWhen] = useState<{ offers: boolean; run: () => void } | null>(null);
  useEffect(() => {
    if (!focusWhen || focusWhen.offers !== !!adding) return;
    setFocusWhen(null);
    after(focusWhen.run);
  }, [focusWhen, adding, after]);
  // The element the focus goes to once the page has drawn it: a field of a card to be selected first, the line that
  // says why nothing was saved. Let go when a conflict stops the page, whose banner then has the focus.
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  useEffect(() => {
    if (!focusTarget) return;
    if (stopped) return setFocusTarget(null);
    if (!document.getElementById(focusTarget)) return;
    setFocusTarget(null);
    after(() => document.getElementById(focusTarget)?.focus());
  });
  // A card added from a dialog takes the focus once the dialog has closed and given the focus back to what opened it.
  const [focusAfter, setFocusAfter] = useState<string | null>(null);
  const dialogOpen = !!linkTo || !!placeTo || !!pageTo;
  useEffect(() => {
    if (!focusAfter || dialogOpen) return;
    after(() => (mobile ? document.getElementById(PROPERTIES_HEAD)?.focus() : focusEditorBlock(focusAfter)));
    setFocusAfter(null);
  }, [focusAfter, dialogOpen, after, mobile]);

  // --- Saving, letting go and publishing ---------------------------------------------------------------------------

  /** Where a problem stands: the view and the card or the tab it is in drawn, and its field given the focus. */
  const goToProblem = (at: ProblemAt) => {
    if (at.kind === 'section') {
      const where = sectionOf(doc, at.key);
      update({ [VIEW_PARAM]: where?.view.key ?? null, [ITEM_PARAM]: null });
      if (mobile) setFolded(false);
    } else if (at.kind === 'item') {
      update({ [ITEM_PARAM]: at.key, [ADD_PARAM]: null });
      setTab('properties');
      if (mobile) setFolded(true);
    } else {
      update({ [ITEM_PARAM]: null, [ADD_PARAM]: null });
      setTab('properties');
      if (mobile) setFolded(true);
    }
    setFocusTarget(at.kind === 'view' ? viewRowId(at.key) : fieldIdOf(problemId(at)));
  };
  // The draft held, saved, let go and left with: one implementation with the entrance's other pages. A guidance page's
  // problems are its editor's to show.
  const editing = useHeldEditing({ slug, draft, title, handles: at => !onAPage(at), goTo: goToProblem });
  const dirty = draft.dirty;

  const publishing = useAdminAction({ invalidate: [keys.admin.entrances], toastId: 'entrance:' + slug });
  // A publish names the revision of the draft as it is saved; a draft saved since by someone else is the same conflict
  // as a save's: the page stops and offers to read it in again.
  const publish = () =>
    publishing.run(async () => {
      const current = draft.current() ?? view;
      let answer: EntranceAdminView;
      try {
        answer = await api.admin.publishEntrance(slug, { revision: current.revision });
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          draft.conflicted(error.message);
          return;
        }
        throw error;
      }
      client.setQueryData(keys.admin.entrance(slug), answer);
      // The button goes with what it published; the focus goes to the entrance's name, where its state now stands.
      requestAnimationFrame(() => title.current?.focus());
      return `${answer.draft.name} är publicerad. Läsarna ser nu ingången så som den ser ut här.`;
    });
  // Why there is nothing to publish now, said on the disabled button.
  const notPublishable = stopped
    ? STOPPED
    : !view.mayPublish
      ? 'Den här ingången publiceras av en administratör.'
      : !view.changed
        ? 'Det som är sparat är redan publicerat.'
        : undefined;

  // --- Selection ---------------------------------------------------------------------------------------------------

  /**
   * A card selected, or let go. On the canvas its fields open in Egenskaper (and on a phone over the canvas, as the
   * template does), and the focus stays on the card; a card just added is selected and the panel stays where it was.
   */
  const select = (key: string | null, from: 'canvas' | 'added') => {
    update({ [ITEM_PARAM]: key, ...(from === 'canvas' ? { [ADD_PARAM]: null } : {}) });
    if (from === 'canvas') setTab('properties');
    if (mobile && from === 'canvas' && key) {
      foldedFrom.current = key;
      setFolded(true);
    }
  };
  const chooseView = (key: string) => {
    const next = viewOf(doc, key);
    if (!next || next.key === shown?.key) return;
    update({ [VIEW_PARAM]: key, [ITEM_PARAM]: null, [ADD_PARAM]: null });
    setSayOnView({ view: key, words: `Visar vyn ${next.name}.` });
  };

  // --- Sections ----------------------------------------------------------------------------------------------------

  const placeSection = (key: string, to: number, focus?: () => void) => {
    if (!shown) return;
    const section = shown.sections.find(s => s.key === key);
    if (!section) return;
    const count = shown.sections.length;
    if (to < 0 || to >= count) return;
    if (!edit(d => moveSection(d, key, to)))
      return announce(`Avsnittet ${sectionName(section)} flyttades inte. ${STOPPED}`, 'assertive');
    announce(`Avsnittet ${sectionName(section)}, plats ${to + 1} av ${count}.`);
    if (focus) after(focus);
  };
  const moveSectionBy = (section: EntranceSection, index: number, by: -1 | 1, from: 'canvas' | 'panel') =>
    // The section moves under the button pressed; the focus stays on it.
    placeSection(section.key, index + by, () =>
      document.getElementById(sectionButtonId(from, by < 0 ? 'up' : 'down', section.key))?.focus(),
    );
  const addSectionHere = () => {
    if (!shown) return;
    if (!mayAddSection(shown)) return announce('En vy rymmer högst 20 avsnitt.', 'assertive');
    const key = newKey('section', keysOf(doc), browserBytes);
    if (!edit(d => addSection(d, shown.key, { key, heading: '', line: '' }))) return;
    // The new section stands last in the view, its heading's field taking the focus to be written in.
    if (mobile) setFolded(false);
    announce('Ett nytt avsnitt står sist i vyn. Skriv dess rubrik.');
    setFocusTarget(sectionField(key));
  };
  const writeSection = (key: string, field: 'heading' | 'line', value: string) => {
    if (field === 'heading') clearProblem(problemId({ kind: 'section', key, field: 'heading' }));
    edit(d => changeSectionField(d, key, field, value));
  };
  const dropSection = (section: EntranceSection, from: 'canvas' | 'panel') => {
    if (!shown) return;
    const index = shown.sections.findIndex(s => s.key === section.key);
    const next = shown.sections[index + 1] ?? shown.sections[index - 1];
    if (!edit(d => removeSection(d, section.key))) return;
    if (found?.section.key === section.key) update({ [ITEM_PARAM]: null });
    // Said once the canvas is drawn without it: with the last section gone, the view's empty state says itself as it
    // appears (Astryx's `EmptyState`), which would otherwise take the place of what was said.
    after(() => announce(`Avsnittet ${sectionName(section)} är borttaget.`));
    // The section after it takes the focus where the removal was made; with the last, the way to add a section.
    after(() => {
      if (from === 'panel' && next) focusRow(sectionRowId(next.key));
      else if (from === 'panel') focusRow(addRowId('section'));
      else if (next) focusSectionHeading(next.key);
      else document.getElementById(NEW_SECTION_ID)?.focus();
    });
  };
  // A section that holds something is asked for first: what is in it goes with it.
  const removeSectionAsked = (section: EntranceSection, from: 'canvas' | 'panel') =>
    section.items.length ? setRemovingSection({ section, from }) : dropSection(section, from);
  /** A section's row in the panel: its heading on the canvas takes the focus (on a phone, once the fold is closed). */
  const focusSection = (section: EntranceSection) => {
    if (mobile) setFolded(false);
    after(() => focusSectionHeading(section.key));
  };

  // --- Adding ------------------------------------------------------------------------------------------------------

  const openOffers = (section: EntranceSection, opener: string | null) => {
    offersFrom.current = opener;
    setOfferProblem(null);
    update({ [ADD_PARAM]: section.key });
    setTab('blocks');
    if (mobile) setFolded(true);
    // The row or the menu that opened them is gone or closed: the focus goes to the offers' search, once they stand.
    setFocusWhen({ offers: true, run: () => document.getElementById(OFFERS_SEARCH_ID)?.focus() });
  };
  const closeOffers = () => {
    const opener = offersFrom.current;
    offersFrom.current = null;
    const section = adding?.section.key;
    update({ [ADD_PARAM]: null });
    setFocusWhen({
      offers: false,
      run: () => {
        if (opener === 'section' && section && !mobile) sectionAddButton(section)?.focus();
        else focusRow(addRowId('offers'));
      },
    });
  };
  const addOffer = (offer: EntranceOffer) => {
    if (!adding) return;
    const refused = addProblem(doc, adding.section.key, offer.kind);
    if (refused) return setOfferProblem(refused);
    setOfferProblem(null);
    const key = newKey('item', keysOf(doc), browserBytes);
    if (!edit(d => addItem(d, adding.section.key, itemOfOffer(offer, key)))) return setOfferProblem(STOPPED);
    // The thing stands in its section at once, selected on the canvas, and the focus stays in the list, on its row,
    // where "Tillagd" now stands: the next thing is added from here. The server checks it for the editor when saved;
    // until then its card is named by its offer.
    select(key, 'added');
    announce(`${offer.name} står nu i ${sectionName(adding.section)}.`);
    after(() => document.getElementById(offerPlacedId(offer.ref))?.focus());
  };
  /** "Lägg till" in the panel: in the view's last section, or a section of its own. */
  const addFromPanel = (kind: AddKind) => {
    const last = shown?.sections.at(-1);
    if (kind === 'section') return addSectionHere();
    if (!last) return;
    if (kind === 'offers') return openOffers(last, 'row');
    navigate(here(kind === 'link' ? { link: last.key } : { page: last.key }));
  };

  // --- Cards -------------------------------------------------------------------------------------------------------

  const nameOf = (key: string) => {
    const at = itemOf(doc, key);
    return at
      ? cardOf(
          doc,
          at.item,
          view.items[key],
          { view: at.view.key, section: at.section.key, order: 0 },
          { entrance: slug, offers },
        ).name
      : key;
  };
  const moveCard = (key: string, by: -1 | 1) => {
    const at = itemOf(doc, key);
    if (!at) return;
    const total = at.section.items.length;
    const to = at.index + by;
    if (to < 0 || to >= total) return;
    if (!edit(d => moveItem(d, key, to))) return;
    announce(`${nameOf(key)}, plats ${to + 1} av ${total} i ${sectionName(at.section)}.`);
    after(() => document.getElementById(cardButtonId(by < 0 ? 'up' : 'down'))?.focus());
  };
  /** A card dropped on the canvas: within its section, or in another of the view at a place. */
  const placeCard = (key: string, sectionKey: string, to: number) => {
    const at = itemOf(doc, key);
    const target = sectionOf(doc, sectionKey);
    if (!at || !target) return;
    if (at.section.key === sectionKey) {
      if (!edit(d => moveItem(d, key, to))) return;
      return announce(
        `${nameOf(key)}, plats ${to + 1} av ${at.section.items.length} i ${sectionName(target.section)}.`,
      );
    }
    const refused = moveProblem(doc, sectionKey);
    if (refused) return announce(`${nameOf(key)} flyttades inte. ${refused}`, 'assertive');
    if (!edit(d => moveItemToSection(d, key, sectionKey, to))) return;
    const count = target.section.items.length + 1;
    announce(`${nameOf(key)} står nu i ${sectionName(target.section)}, plats ${to + 1} av ${count}.`);
  };
  const moveCardTo = (key: string, sectionKey: string) => {
    const to = sectionOf(doc, sectionKey);
    if (!to || !itemOf(doc, key)) return;
    const refused = moveProblem(doc, sectionKey);
    if (refused) return announce(`${nameOf(key)} flyttades inte. ${refused}`, 'assertive');
    const name = nameOf(key);
    if (!edit(d => moveItemToSection(d, key, sectionKey))) return;
    // Said once the selector's list has closed: words said while it stood open over the page are not heard.
    const place = to.section.items.length + 1;
    after(() =>
      after(() => announce(`${name} står nu sist i ${sectionName(to.section)}, plats ${place} av ${place}.`)),
    );
  };
  const writeCard = (key: string, field: ItemField, value: string) => {
    if (field !== 'line') clearProblem(problemId({ kind: 'item', key, field }));
    edit(d => changeItemField(d, key, field, value));
  };
  const removeCard = (key: string) => {
    const at = itemOf(doc, key);
    if (!at) return;
    const name = nameOf(key);
    const next = at.section.items[at.index + 1] ?? at.section.items[at.index - 1];
    if (!edit(d => removeItem(d, key))) return;
    update({ [ITEM_PARAM]: null });
    announce(`${name} är borttagen ur ${sectionName(at.section)}.`);
    // The card after it takes the focus on the canvas, or the section's heading when it was the last; on a phone the
    // canvas lies under the fold, so the focus stays there, on Egenskaper's heading.
    after(() => {
      if (mobile) document.getElementById(PROPERTIES_HEAD)?.focus();
      else if (next) focusEditorBlock(itemElementId(next.key));
      else focusSectionHeading(at.section.key);
    });
  };

  // --- Pages and views ---------------------------------------------------------------------------------------------

  const dropPage = (page: EntrancePage) => {
    const pages = doc.pages ?? [];
    const index = pages.findIndex(p => p.key === page.key);
    const next = pages[index + 1] ?? pages[index - 1];
    if (!edit(d => removePage(d, page.key))) return;
    announce(`Sidan ${page.title} är borttagen.`);
    after(() => focusRow(next ? pageRowId(next.key) : addRowId('page')));
  };
  const moveViewBy = (target: EntranceView, index: number, by: -1 | 1) => {
    const to = index + by;
    if (to < 0 || to >= doc.views.length) return;
    if (stopped) return announce(`Vyn ${target.name} flyttades inte. ${STOPPED}`, 'assertive');
    // The view on the canvas stays the one shown, though another may now be first: the address names it.
    if (shown && !viewParam) {
      naming.current = shown.key;
      update({ [VIEW_PARAM]: shown.key });
    }
    edit(d => moveView(d, target.key, to));
    announce(`Vyn ${target.name}, plats ${to + 1} av ${doc.views.length}.`);
    after(() => document.getElementById(viewButtonId(by < 0 ? 'up' : 'down', target.key))?.focus());
  };
  const dropView = (target: EntranceView) => {
    const index = doc.views.findIndex(v => v.key === target.key);
    const next = doc.views[index + 1] ?? doc.views[index - 1];
    if (!edit(d => removeView(d, target.key))) return;
    if (shown?.key === target.key) update({ [VIEW_PARAM]: null, [ITEM_PARAM]: null, [ADD_PARAM]: null });
    announce(`Vyn ${target.name} är borttagen.`);
    after(() => focusRow(next ? viewRowId(next.key) : NEW_VIEW_ID));
  };
  const setAudience = (audience: ConnectorAudience) => {
    if (sameAudience(audience, doc.audience)) return;
    edit(d => ({ ...d, audience }));
  };
  const writeEntrance = (field: 'name' | 'line', value: string) => {
    if (field === 'name') clearProblem(problemId({ kind: 'entrance', field: 'name' }));
    edit(d => changeEntranceField(d, field, value));
  };

  // --- The panel ---------------------------------------------------------------------------------------------------

  const why = stopped ? STOPPED : undefined;
  // A page the entrance already has, placed in the section: offered while one is not in it yet, otherwise it says why.
  const placePage = (section: EntranceSection) => {
    const none = pageChoiceProblem(pageChoices(doc, section.key));
    return none
      ? { isDisabled: true, description: none }
      : { description: PLACE_PAGE.about, href: here({ place: section.key }) };
  };
  const sectionTools = (section: EntranceSection, index: number) => (
    <HStack gap={1} vAlign="center" wrap="wrap">
      {/* The words of the panel's "Lägg till" (board 2), here for this section; the button is named for it. */}
      <DropdownMenu
        button={{
          label: 'Lägg till',
          'aria-label': `Lägg till i ${sectionName(section)}`,
          variant: 'secondary',
          size: 'sm',
          icon: <Icon icon={PlusIcon} size="sm" />,
          isDisabled: stopped,
          tooltip: why,
        }}
        items={[
          {
            id: 'offers',
            label: addWords('offers').label,
            description: addWords('offers').about,
            onClick: () => openOffers(section, 'section'),
          },
          {
            id: 'page',
            label: addWords('page').label,
            description: addWords('page').about,
            href: here({ page: section.key }),
          },
          { id: 'placed-page', label: PLACE_PAGE.label, ...placePage(section) },
          {
            id: 'link',
            label: addWords('link').label,
            description: addWords('link').about,
            href: here({ link: section.key }),
          },
        ]}
      />
      {/* Dragged to sort, or picked up with Space or Enter and moved with the arrow keys; the buttons beside it move a
          place at a time, the way that needs no dragging (2.5.7). */}
      <DragHandle name={`Flytta avsnittet ${sectionName(section)}`} stopped={stopped} />
      <SectionMoves
        section={section}
        index={index}
        count={shown!.sections.length}
        from="canvas"
        stopped={stopped}
        onMove={by => moveSectionBy(section, index, by, 'canvas')}
        onRemove={() => removeSectionAsked(section, 'canvas')}
      />
    </HStack>
  );
  const contentTab = adding ? (
    <OffersPanel
      offers={offersQ}
      heading={sectionName(adding.section)}
      placed={placedRefs(doc, adding.section.key)}
      stopped={stopped}
      problem={offerProblem}
      onBack={closeOffers}
      onAdd={addOffer}
    />
  ) : (
    <ContentTab
      slug={slug}
      doc={doc}
      shown={shown}
      stopped={stopped}
      onAdd={addFromPanel}
      onFocusSection={focusSection}
      onMoveSection={(section, index, by) => moveSectionBy(section, index, by, 'panel')}
      onReorderSection={(key, to) => placeSection(key, to)}
      onRemoveSection={section => removeSectionAsked(section, 'panel')}
      onRemovePage={setRemovingPage}
    />
  );
  const selectedCard = found
    ? cardOf(
        doc,
        found.item,
        view.items[found.item.key],
        { view: found.view.key, section: found.section.key, order: found.index },
        { entrance: slug, offers },
      )
    : null;
  const selectedOffer = found ? offers?.find(o => o.ref === entranceItemRef(found.item)) : undefined;
  const propertiesTab =
    found && selectedCard ? (
      <CardProperties
        key={found.item.key}
        slug={slug}
        item={found.item}
        card={selectedCard}
        check={view.items[found.item.key]}
        offered={offers ? (selectedOffer ? selectedOffer.offered : null) : null}
        view={found.view}
        section={found.section}
        index={found.index}
        problems={problems}
        stopped={stopped}
        onField={(field, value) => writeCard(found.item.key, field, value)}
        onMove={by => moveCard(found.item.key, by)}
        onMoveTo={key => moveCardTo(found.item.key, key)}
        onRemove={() => removeCard(found.item.key)}
      />
    ) : (
      <EntranceProperties
        view={view}
        doc={doc}
        names={names}
        units={units}
        groups={groups}
        problems={problems}
        stopped={stopped}
        onField={writeEntrance}
        onAudience={setAudience}
        onOpenView={v => navigate(here({ changeView: v.key }))}
        onNewView={() => navigate(here({ changeView: NEW }))}
        onMoveView={moveViewBy}
        onRemoveView={v => (v.sections.length ? setRemovingView(v) : dropView(v))}
      />
    );
  const tabs = (
    <EditorTabs
      label="Redigera ingången"
      first="Innehåll"
      tab={tab}
      onTabChange={setTab}
      blocks={contentTab}
      properties={propertiesTab}
    />
  );

  const canvas = !shown ? null : preview ? (
    <EntrancePreview
      slug={slug}
      doc={doc}
      shown={shown}
      checks={view.items}
      offers={offers}
      areas={areas}
      from={entranceHref(slug, { view: shown.key })}
      pagePath={pageSlug => pageEditorHref(slug, pageSlug)}
      refusals={previewRefusals}
      onPress={(key, words) => {
        setPreviewRefusals(r => ({ ...r, [key]: words }));
        announce(words);
      }}
      onChooseView={chooseView}
    />
  ) : (
    <EntranceCanvas
      slug={slug}
      doc={doc}
      shown={shown}
      checks={view.items}
      offers={offers}
      areas={areas}
      viewport={mobile ? 'board' : viewport}
      panel={!mobile}
      selected={found?.item.key ?? null}
      stopped={stopped}
      problems={problems}
      savedHeadings={savedHeadings}
      onSelect={key => select(key, 'canvas')}
      onChooseView={chooseView}
      onNewView={() => navigate(here({ changeView: NEW }))}
      onNewSection={addSectionHere}
      onSectionField={writeSection}
      onMoveSection={(key, to) => placeSection(key, to)}
      onMoveCard={placeCard}
      say={announce}
      sectionTools={sectionTools}
    />
  );

  const state = stateOf(view);
  return (
    <AdminShell
      user={user}
      section="ingangar"
      title={doc.name.trim() || saved.name}
      titleRef={title}
      thing={{
        // The way out is the entrance's own page; one never published has none, and leads back to the list.
        back: view.published
          ? { label: 'Till ingången', href: readerHref(slug) }
          : { label: 'Ingångar', href: ENTRANCES_PATH },
        status: (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Badge variant={state.tone} label={state.label} />
            {editing.status}
          </HStack>
        ),
        meta: workspaceMeta(view, doc, names),
        // Who publishes, for an editor who does not: a second line the frame draws under the facts line.
        ...(view.mayPublish ? {} : { note: 'Den här ingången publiceras av en administratör.' }),
        // At the end of the title's line, as board 2 draws an editor's head; under it on a phone.
        actionsOnLine: true,
        actions: (
          <>
            <ToggleButton label="Förhandsvisa" isPressed={preview} onPressedChange={setPreview} />
            {mobile && !preview && (
              <Button
                variant="secondary"
                label="Redigera ingången"
                icon={<Icon icon={AdjustmentsHorizontalIcon} />}
                onClick={() => {
                  foldedFrom.current = null;
                  setFolded(true);
                }}
              />
            )}
            {dirty ? (
              editing.actions
            ) : (
              // Nothing to publish is said on the button, which stays where it is.
              <Button
                variant="primary"
                label="Publicera"
                isLoading={publishing.busy}
                isDisabled={!!notPublishable}
                tooltip={notPublishable}
                onClick={() => void publish()}
              />
            )}
          </>
        ),
      }}
      workspace={
        mobile
          ? undefined
          : preview
            ? { panel: null, pinned: false }
            : {
                panel: (
                  <EditorPanel
                    label="Redigera ingången"
                    viewport={viewport}
                    onViewportChange={setViewport}
                    wide="board"
                  >
                    {tabs}
                  </EditorPanel>
                ),
                // The whole page scrolls under the shell's header, the panel with it (product owner, 2026-12-04): a
                // scroll inside the card left too little room.
                pinned: false,
              }
      }
    >
      {editing.trouble}
      {publishing.error && (
        <Text as="p" role="alert" color="accent">
          {publishing.error}
        </Text>
      )}
      {canvas}
      {!shown && <EmptyView stopped={stopped} onNewView={() => navigate(here({ changeView: NEW }))} />}
      {/* Only on a phone: elsewhere the same tabs stand in the panel, and one set of them is in the page. */}
      {mobile && (
        <EditorFold
          isOpen={folded && !preview}
          onOpenChange={open => {
            setFolded(open);
            if (open) return;
            // Opened by a card selected on the canvas, it gives the focus back to the card selected now.
            const from = foldedFrom.current;
            foldedFrom.current = null;
            const back = found?.item.key ?? from;
            if (from && back) after(() => focusEditorBlock(itemElementId(back)));
          }}
          title="Redigera ingången"
        >
          {tabs}
        </EditorFold>
      )}
      <ViewDialog
        isOpen={addingView || !!editingView}
        target={editingView ?? null}
        isFull={addingView && !mayAddView(doc)}
        units={units}
        groups={groups}
        onClose={close}
        onSave={fields => {
          if (editingView) {
            if (!edit(d => changeView(d, editingView.key, fields))) return false;
            close();
            return true;
          }
          const key = newKey('view', keysOf(doc), browserBytes);
          if (!edit(d => addView(d, { key, ...fields }))) return false;
          // Said once the new view is drawn, with its empty state's own words.
          setSayOnView({ view: key, words: `Vyn ${fields.name.trim()} är tillagd.` });
          // The new view is drawn on the canvas, in place of the dialog.
          navigate(entranceHref(slug, { view: key }), { replace: true });
          return true;
        }}
      />
      <LinkDialog
        section={linkTo?.section ?? null}
        problem={linkTo ? addProblem(doc, linkTo.section.key, 'link') : undefined}
        onClose={close}
        onSave={fields => {
          if (!linkTo) return false;
          const key = newKey('item', keysOf(doc), browserBytes);
          if (!edit(d => addItem(d, linkTo.section.key, linkItem(key, fields)))) return false;
          announce(`Länken ${fields.name.trim()} står nu i ${sectionName(linkTo.section)}.`);
          // The card is drawn at once, selected: the focus goes to it once the dialog has closed.
          setTab('properties');
          setFocusAfter(itemElementId(key));
          navigate(entranceHref(slug, { view: linkTo.view.key, item: key }), { replace: true });
          return true;
        }}
      />
      {/* "Sida i ingången": the page editor's own chooser of a page, here for a card in a section. */}
      <CardTargetDialog
        kind={placeTo ? 'page' : null}
        document={doc}
        pages={
          placeTo
            ? pageChoices(doc, placeTo.section.key).map(({ page, placed }) =>
                placed ? { page, placed: 'Finns redan i avsnittet.' } : { page },
              )
            : []
        }
        where={placeTo ? `I avsnittet ${sectionName(placeTo.section)}. En sida som ingången redan har.` : ''}
        none="Ingången har ingen sida ännu."
        problem={placeTo ? addProblem(doc, placeTo.section.key, 'page') : undefined}
        onClose={close}
        onAdd={item => {
          if (!placeTo || item.kind !== 'page') return 'Avsnittet finns inte längre.';
          if (!edit(d => addItem(d, placeTo.section.key, item))) return STOPPED;
          announce(`Sidan ${pageByKey(doc, item.page)?.title ?? item.page} står nu i ${sectionName(placeTo.section)}.`);
          // As for a link: the card is drawn at once, selected, and the focus goes to it.
          setTab('properties');
          setFocusAfter(itemElementId(item.key));
          navigate(entranceHref(slug, { view: placeTo.view.key, item: item.key }), { replace: true });
          return null;
        }}
      />
      <PageDialog
        slug={slug}
        doc={doc}
        section={pageTo?.section ?? null}
        onClose={close}
        onSave={async fields => {
          if (!pageTo) return 'Avsnittet finns inte längre.';
          const taken = keysOf(doc);
          const pageKey = newKey('page', taken, browserBytes);
          const itemKey = newKey('item', new Set([...taken, pageKey]), browserBytes);
          // The page and its card are one change, held with the others: its editor opens from its row or its card at once,
          // and the held draft goes there with the editor, so the page is written before anything is saved.
          if (
            !edit(d =>
              addPage(
                d,
                { key: pageKey, slug: fields.slug, title: fields.title },
                { section: pageTo.section.key, itemKey, line: fields.line },
              ),
            )
          )
            return STOPPED;
          announce(`Sidan ${fields.title.trim()} står nu i ${sectionName(pageTo.section)}.`);
          setTab('properties');
          setFocusAfter(itemElementId(itemKey));
          navigate(entranceHref(slug, { view: pageTo.view.key, item: itemKey }), { replace: true });
          return null;
        }}
      />
      <AlertDialog
        isOpen={!!removingSection}
        onOpenChange={open => {
          if (!open) setRemovingSection(null);
        }}
        title={removingSection ? `Ta bort avsnittet ${sectionName(removingSection.section)}` : 'Ta bort avsnittet'}
        description={
          removingSection
            ? `Avsnittet och ${removingSection.section.items.length === 1 ? 'kortet' : `de ${removingSection.section.items.length} korten`} i det tas bort.`
            : ''
        }
        actionLabel="Ta bort"
        cancelLabel="Avbryt"
        onAction={() => {
          if (removingSection) dropSection(removingSection.section, removingSection.from);
          setRemovingSection(null);
        }}
      />
      <AlertDialog
        isOpen={!!removingPage}
        onOpenChange={open => {
          if (!open) setRemovingPage(null);
        }}
        title={removingPage ? `Ta bort sidan ${removingPage.title}` : 'Ta bort sidan'}
        description={
          removingPage
            ? `Sidan tas bort med allt den innehåller. ${pointerWords(pointersTo(doc, removingPage.key))}`
            : ''
        }
        actionLabel="Ta bort"
        cancelLabel="Avbryt"
        onAction={() => {
          if (removingPage) dropPage(removingPage);
          setRemovingPage(null);
        }}
      />
      <AlertDialog
        isOpen={!!removingView}
        onOpenChange={open => {
          if (!open) setRemovingView(null);
        }}
        title={removingView ? `Ta bort vyn ${removingView.name}` : 'Ta bort vyn'}
        description={
          removingView
            ? removingView.sections.length === 1
              ? 'Vyn tas bort med sitt avsnitt och allt i det.'
              : `Vyn tas bort med sina ${removingView.sections.length} avsnitt och allt i dem.`
            : ''
        }
        actionLabel="Ta bort"
        cancelLabel="Avbryt"
        onAction={() => {
          if (removingView) dropView(removingView);
          setRemovingView(null);
        }}
      />
      {editing.dialogs}
    </AdminShell>
  );
}

/** An entrance with no view at all (one taken in from a file without any): it needs one before anything else. */
function EmptyView({ stopped, onNewView }: { stopped: boolean; onNewView: () => void }) {
  return (
    <Card padding={6}>
      <EmptyState
        headingLevel={2}
        title="Ingången har ingen vy ännu"
        description="En vy är det en yrkesgrupp ser först när den öppnar ingången. Ingången behöver minst en vy för att kunna publiceras."
        actions={
          <Button
            id={CANVAS_NEW_VIEW_ID}
            variant="primary"
            label="Ny vy"
            icon={<Icon icon={PlusIcon} color="inherit" />}
            isDisabled={stopped}
            tooltip={stopped ? STOPPED : undefined}
            onClick={onNewView}
          />
        }
      />
    </Card>
  );
}
