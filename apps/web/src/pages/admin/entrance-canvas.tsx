import { Fragment, useContext, type ReactNode } from 'react';
import type { Area } from '@clew/contracts';
import {
  entranceItemRef,
  type EntranceDocument,
  type EntranceItem,
  type EntranceItemCheck,
  type EntranceOffer,
  type EntranceSection,
  type EntranceView,
} from '@clew/contracts/entrances';
import {
  ArrowsUpDownIcon,
  Badge,
  BoardSection,
  BoardSections,
  Button,
  Card,
  EDITOR_PANEL_WIDTH,
  EditorBlock,
  EditorCanvas,
  EmptyState,
  HStack,
  Icon,
  IconButton,
  InlineText,
  KeyFigure,
  KeyFigureWords,
  PlusIcon,
  SegmentedControl,
  SectionGrid,
  SegmentedControlItem,
  Selector,
  SortableBoard,
  SortableGroup,
  SortableHandle,
  SortableItem,
  Text,
  TONE_WORDS,
  VStack,
  useMediaQuery,
  useSortableLifted,
  type EditorViewport,
  type KeyFigureFace,
  type SortablePlace,
  type SortableWords,
} from '@clew/ui';
import { DOT } from '../../dot';
import { mobileQuery } from '../../media';
import { holdsFigures, viewsFitQuery, type EntranceCard } from '../../entrance-address';
import { SiteName } from '../../components/shell/shell';
import { useColumnQuery } from '../../components/shell/page-frame-context';
import { ItemCard, ItemCardWords } from '../../components/entrances/item-card';
import { fieldIdOf, itemElementId, sectionElementId } from './entrance-address';
import { cardOf, sectionName, type CardPlace } from './entrance-draft';
import { KIND_WORD, cardMark } from './entrance-words';
import { STOPPED } from './entrance-save';

/**
 * The entrance as its reader meets it, on the workspace's canvas (D169, boards 2, 5 and 8) and in its preview: the view
 * chosen with the reader's own "Visa som", its sections in order with their headings and lines, and in each its items
 * as the reader's page draws them, figures and cards alike in the section's one grid (`SectionGrid`), each drawn by the
 * reader's own words (`ItemCardWords`, `KeyFigureWords`). On the canvas every card is a selectable card whose inside is
 * inert (`EditorBlock`), named by its kind, its name and its place, and marked with what the editor is told of it; a
 * section's heading and line are written where they stand (`InlineText`), it carries its tools at the end of its
 * heading's line, sections and cards are sorted by dragging (`SortableBoard`) as well as by the buttons, and "Nytt
 * avsnitt" stands under the last. Every change is held in the workspace until "Spara ändringar". In the preview
 * (`EntrancePreview`) everything the view places is drawn as a reader with every right meets it, the cards the reader's
 * own targets; what the editor may not use is drawn too, with the canvas's mark, and its card leads nowhere and says why.
 *
 * A figure is drawn with the editor's own value where they have one (Hem's figure of the area), since the reader sees
 * theirs; without one it says that the reader sees their own.
 */
/** The id of "Nytt avsnitt" under the last section, and of the empty view's "Lägg till ett avsnitt". */
export const NEW_SECTION_ID = 'entrance-new-section';
/** The id of "Ny vy" beside "Visa som". */
export const CANVAS_NEW_VIEW_ID = 'entrance-canvas-new-view';

/**
 * A placed figure's face: the editor's own value of the area where they have one, as Hem's tile draws it, with its
 * status in words and the system it is from; else its name, and that each reader sees their own value.
 */
export function figureFace(card: EntranceCard, areas: readonly Area[] | undefined): KeyFigureFace {
  const source = card.kind === 'figure' ? card.source : '';
  const area =
    card.kind === 'figure' ? areas?.find(a => a.connector === card.connector && a.id === card.area) : undefined;
  const figure = area?.figure;
  if (figure?.value && !figure.unavailable) {
    const tone = figure.tone === 'none' ? null : TONE_WORDS[figure.tone];
    return {
      label: figure.label,
      value: figure.value,
      tone: tone?.variant,
      line: [tone?.word, figure.comparison].filter(Boolean).join(DOT),
      foot: source,
    };
  }
  return { label: card.name, value: '–', line: 'Varje läsare ser sitt eget värde.', foot: source };
}

/**
 * "Visa som" (the reader's own control, boards 10 and 2): the views as segments while every label fits whole, by the
 * reader's own measure (`viewsFitQuery`, "Ny vy" standing where the reader's "Fråga AI" does), with the editor's panel
 * taken from the window where it stands beside the canvas (`panel`); else a selector named the same, so no view's name
 * is ever cut (1.4.10). One view has none.
 */
export function ViewChooser({
  views,
  value,
  onChange,
  panel,
}: {
  views: readonly EntranceView[];
  value: string;
  onChange: (key: string) => void;
  /** The editor's panel stands beside the canvas: its width is not the canvas's. */
  panel: boolean;
}) {
  const mobile = useMediaQuery(mobileQuery);
  const names = views.map(v => v.name);
  const fitsWide = useColumnQuery(viewsFitQuery(names, false, panel ? EDITOR_PANEL_WIDTH : 0));
  const fitsPhone = useColumnQuery(viewsFitQuery(names, true));
  if (views.length < 2) return null;
  return (mobile ? fitsPhone : fitsWide) ? (
    <SegmentedControl
      label="Visa som"
      value={value}
      onChange={key => onChange(key)}
      {...(mobile ? { layout: 'fill' as const } : {})}
    >
      {views.map(v => (
        <SegmentedControlItem key={v.key} value={v.key} label={v.name} />
      ))}
    </SegmentedControl>
  ) : (
    <Selector
      label="Visa som"
      variant="secondary"
      options={views.map(v => ({ value: v.key, label: v.name }))}
      value={value}
      onChange={key => onChange(key)}
    />
  );
}

export function EntranceCanvas({
  slug,
  doc,
  shown,
  checks,
  offers,
  areas,
  viewport,
  panel,
  selected,
  stopped,
  problems,
  savedHeadings,
  onSelect,
  onChooseView,
  onNewView,
  onNewSection,
  onSectionField,
  onMoveSection,
  onMoveCard,
  say,
  sectionTools,
}: {
  slug: string;
  doc: EntranceDocument;
  shown: EntranceView;
  checks: Readonly<Record<string, EntranceItemCheck>>;
  offers: readonly EntranceOffer[] | undefined;
  areas: readonly Area[] | undefined;
  viewport: EditorViewport;
  /** The editor's panel stands beside the canvas (not on a phone, where it is folded). */
  panel: boolean;
  selected: string | null;
  stopped: boolean;
  /** What the draft holds that cannot be saved, by its field (`problemId`): said where it stands. */
  problems: Readonly<Record<string, string>>;
  /** Each section's heading as it is saved: what its fields are named by, so a name does not change while it is written. */
  savedHeadings: Readonly<Record<string, string>>;
  onSelect: (key: string | null) => void;
  onChooseView: (key: string) => void;
  onNewView: () => void;
  onNewSection: () => void;
  /** A section's heading or line, as written where it stands. */
  onSectionField: (key: string, field: 'heading' | 'line', value: string) => void;
  /** A section dropped at a new place in the view. */
  onMoveSection: (key: string, to: number) => void;
  /** A card dropped in a section of the view, at a place counted after the move. */
  onMoveCard: (key: string, section: string, to: number) => void;
  /** The page's live region. */
  say: (words: string) => void;
  /** What a section carries at the end of its heading's line: its handle among them. */
  sectionTools: (section: EntranceSection, index: number) => ReactNode;
}) {
  const sections = shown.sections;
  const why = stopped ? STOPPED : undefined;
  // How many readers the offers say a card's thing is offered to; null where the editor is not offered it.
  const offeredOf = (item: EntranceItem) => {
    const ref = entranceItemRef(item);
    return offers?.find(o => o.ref === ref)?.offered ?? null;
  };
  const items = new Map(sections.flatMap(section => section.items.map(item => [item.key, item] as const)));
  const nameOf = (key: string) => {
    const section = sections.find(s => s.key === key);
    if (section) return `Avsnittet ${sectionName(section)}`;
    const item = items.get(key);
    return item ? cardOf(doc, item, checks[item.key], PLACE, { entrance: slug, offers }).name : key;
  };
  const headingOf = (key: string | null) => sectionName(sections.find(s => s.key === key) ?? { heading: '' });
  const placeWords = (key: string, place: SortablePlace) =>
    place.group === null
      ? `${nameOf(key)}, plats ${place.index + 1} av ${place.count}.`
      : `${nameOf(key)}, plats ${place.index + 1} av ${place.count} i ${headingOf(place.group)}.`;
  const words: SortableWords = {
    instructions:
      'Tryck på mellanslag eller Enter för att lyfta. Flytta med piltangenterna. Mellanslag eller Enter släpper, Escape lägger tillbaka.',
    lifted: (key, place) => `Lyft: ${placeWords(key, place)}`,
    moved: (key, place) => placeWords(key, place),
    cancelled: key => `${nameOf(key)} står kvar där det stod.`,
  };
  /** A card as it stands on the canvas, or (`copy`) the copy of it that follows the pointer, which has no id. */
  const face = (item: EntranceItem, section: EntranceSection, at: number, of: number, copy = false) => {
    const check = checks[item.key];
    const card = cardOf(
      doc,
      item,
      check,
      { view: shown.key, section: section.key, order: at },
      { entrance: slug, offers },
    );
    const mark = cardMark(item, check, offeredOf(item));
    // A state ("Visas inte för dig", "Erbjuds ingen läsare") is a badge; how many are offered it is a count, which
    // Astryx draws as text (a badge is one line and is cut in a figure's narrow cell).
    const state = check?.resolves === false || !!check?.nobody;
    const problem = (['name', 'address'] as const).map(f => problems[`item:${item.key}:${f}`]).find(Boolean);
    return (
      <CanvasCard
        id={copy ? undefined : itemElementId(item.key)}
        label={`${KIND_WORD[item.kind]}, ${card.name}, ${at + 1} av ${of} i ${sectionName(section)}`}
        isSelected={selected === item.key}
        onSelectedChange={on => onSelect(on ? item.key : null)}
        inset={item.kind === 'figure' ? 5 : 4}
        handleName={`Flytta ${card.name}`}
        stopped={stopped}
        marks={
          mark || problem ? (
            <VStack gap={1} hAlign="start">
              {mark &&
                (state ? (
                  <Badge variant="warning" label={mark} />
                ) : (
                  <Text type="supporting" color="secondary">
                    {mark}
                  </Text>
                ))}
              {problem && (
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Badge variant="error" label="Inte sparat" />
                  <Text type="supporting">{problem}</Text>
                </HStack>
              )}
            </VStack>
          ) : undefined
        }
      >
        {item.kind === 'figure' ? <KeyFigureWords {...figureFace(card, areas)} /> : <ItemCardWords item={card} />}
      </CanvasCard>
    );
  };
  /** A section's things in one grid, as the reader's page draws them (`SectionGrid`); as copies in the pointer's copy. */
  const things = (section: EntranceSection, keys: readonly string[], copy = false) => {
    const arranged = keys.flatMap(key => items.get(key) ?? []);
    if (arranged.length === 0)
      return (
        <Text type="supporting" color="secondary">
          Inget i avsnittet ännu. Välj Lägg till, eller dra hit ett kort.
        </Text>
      );
    return (
      <SectionGrid hasFigures={holdsFigures(arranged)}>
        {arranged.map((item, at) =>
          copy ? (
            <Fragment key={item.key}>{face(item, section, at, arranged.length, true)}</Fragment>
          ) : (
            <SortableItem key={item.key} id={item.key}>
              {face(item, section, at, arranged.length)}
            </SortableItem>
          ),
        )}
      </SectionGrid>
    );
  };
  /** A section's heading and line, written where they stand; in the pointer's copy, fields without ids of their own. */
  const head = (section: EntranceSection, copy = false) => {
    const known = savedHeadings[section.key];
    const own = (field: string) => fieldIdOf(`section:${section.key}:${field}`) + (copy ? '-copy' : '');
    return (
      <VStack gap={0.5}>
        <InlineText
          id={own('heading')}
          kind="heading"
          label={known ? `Rubrik för avsnittet ${known}` : 'Rubrik för det nya avsnittet'}
          placeholder="Rubrik"
          value={section.heading}
          problem={copy ? undefined : problems[`section:${section.key}:heading`]}
          waiting={why}
          onChange={value => onSectionField(section.key, 'heading', value)}
        />
        <InlineText
          id={own('line')}
          kind="line"
          label={known ? `Rad under rubriken för avsnittet ${known}` : 'Rad under rubriken för det nya avsnittet'}
          placeholder="Rad under rubriken (valfri)"
          value={section.line ?? ''}
          waiting={why}
          onChange={value => onSectionField(section.key, 'line', value)}
        />
      </VStack>
    );
  };
  /** What follows the pointer while something is carried: the card, or the section with its things and its handle. */
  const overlay = (key: string) => {
    const section = sections.find(s => s.key === key);
    if (section)
      return (
        <BoardSection
          heading={sectionName(section)}
          head={head(section, true)}
          end={<DragHandle name={`Flytta avsnittet ${sectionName(section)}`} stopped={stopped} />}
        >
          {things(
            section,
            section.items.map(i => i.key),
            true,
          )}
        </BoardSection>
      );
    const home = sections.find(s => s.items.some(i => i.key === key));
    const item = items.get(key);
    if (!home || !item) return null;
    return face(item, home, home.items.indexOf(item), home.items.length, true);
  };
  return (
    <EditorCanvas viewport={viewport} label="Ingången">
      <BoardSections>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <ViewChooser views={doc.views} value={shown.key} onChange={onChooseView} panel={panel} />
          <Button
            id={CANVAS_NEW_VIEW_ID}
            size="sm"
            variant="ghost"
            label="Ny vy"
            icon={<Icon icon={PlusIcon} size="sm" />}
            isDisabled={stopped}
            tooltip={why}
            onClick={onNewView}
          />
        </HStack>
        {sections.length === 0 ? (
          <Card padding={6}>
            <EmptyState
              headingLevel={2}
              title={
                doc.views.length === 1
                  ? 'Ingången har inget innehåll ännu'
                  : `Vyn ${shown.name} har inget innehåll ännu`
              }
              description="Börja med ett avsnitt: en rubrik och det som hör till den. Lägg sedan till verktyg, siffror, sidor och länkar i det."
              actions={
                <Button
                  id={NEW_SECTION_ID}
                  variant="primary"
                  label="Lägg till ett avsnitt"
                  icon={<Icon icon={PlusIcon} color="inherit" />}
                  isDisabled={stopped}
                  tooltip={why}
                  onClick={onNewSection}
                />
              }
            />
          </Card>
        ) : (
          // Sections in their column (by their handles) and cards in their grids (anywhere on them; from the keyboard by
          // their handles) are sorted by dragging, a card also into another section of the view, where it takes that
          // section's cell; each drop is one change, said as the buttons' moves are.
          <SortableBoard
            groups={sections.map(s => ({ id: s.key, items: s.items.map(i => i.key) }))}
            onMoveGroup={onMoveSection}
            onMoveItem={onMoveCard}
            say={say}
            words={words}
            overlay={overlay}
          >
            {groups => (
              <BoardSections>
                {groups.map((group, index) => {
                  const section = sections.find(s => s.key === group.id)!;
                  return (
                    <SortableGroup key={section.key} id={section.key} items={group.items}>
                      <BoardSection
                        heading={sectionName(section)}
                        headingId={sectionElementId(section.key)}
                        head={head(section)}
                        end={sectionTools(section, index)}
                      >
                        {things(section, group.items)}
                      </BoardSection>
                    </SortableGroup>
                  );
                })}
              </BoardSections>
            )}
          </SortableBoard>
        )}
        {sections.length > 0 && (
          <HStack>
            <Button
              id={NEW_SECTION_ID}
              variant="secondary"
              label="Nytt avsnitt"
              icon={<Icon icon={PlusIcon} />}
              isDisabled={stopped}
              tooltip={why}
              onClick={onNewSection}
            />
          </HStack>
        )}
      </BoardSections>
    </EditorCanvas>
  );
}
const PLACE: CardPlace = { view: '', section: '', order: 0 };

/** A card on the canvas, with the handle that moves it: drawn raised as the copy that follows the pointer. */
function CanvasCard({
  handleName,
  stopped,
  ...block
}: Omit<Parameters<typeof EditorBlock>[0], 'handle' | 'isLifted' | 'isFill'> & {
  handleName: string;
  stopped: boolean;
}) {
  const lifted = useSortableLifted();
  return (
    <EditorBlock {...block} isFill isLifted={lifted} handle={<DragHandle name={handleName} stopped={stopped} />} />
  );
}

/**
 * The handle a section or a card is moved by (dnd-kit through `SortableHandle`): an Astryx button named for what it
 * carries, the keyboard's way in (Space or Enter picks up) and the sign that it is dragged. A section is dragged by it;
 * a card anywhere on it. A press without moving does nothing.
 */
export function DragHandle({ name, stopped }: { name: string; stopped: boolean }) {
  return (
    <SortableHandle>
      {props => (
        <IconButton
          {...props}
          variant="ghost"
          size="sm"
          label={name}
          tooltip={stopped ? STOPPED : 'Dra för att flytta'}
          icon={<Icon icon={ArrowsUpDownIcon} size="sm" />}
          isDisabled={stopped}
        />
      )}
    </SortableHandle>
  );
}

/** What the preview says once at its top, of what it cannot show (the product owner, 2026-12-04). */
export const PREVIEW_LINE =
  'Varje läsare ser bara det som hen själv får använda. I siffrorna ser varje läsare sitt eget värde.';
/** What an action's or an assistant's card says in the preview when pressed. */
export const PREVIEW_PRESS = 'I förhandsvisningen startas inget. Läsaren gör det från ingången när den är publicerad.';
/** What the card of a thing the editor may not use says, when focused and when pressed. */
export const PREVIEW_BLOCKED = 'Du får inte använda det här själv, så kortet leder ingenstans i förhandsvisningen.';
/** What the card of a thing whose system did not answer says there instead: nothing is known of the editor's right. */
export const previewSilent = (source: string) =>
  `${source} svarar inte just nu, så kortet leder ingenstans i förhandsvisningen.`;

/**
 * "Förhandsvisa": the entrance's page drawn whole as a reader with every right meets it, from the draft (unsaved changes
 * too), with no panel and no editing tools: every section of the view and every thing it places, in the section's one
 * grid (`SectionGrid`) at the page's full width. Its cards are the reader's targets: a view's leads to its page and a
 * guidance page's to its editor (a draft page has no reader's page yet), each with the workspace as the way back, a link
 * leaves in a new tab, and an action or an assistant says in its card that nothing is started from a preview. A thing the
 * editor may not use themselves is drawn all the same, with the canvas's quiet mark ("Visas inte för dig"); its card
 * leads nowhere and says why, as its description and in the card when pressed. A thing offered to no reader keeps its
 * mark too, and a figure shows the editor's own value, or "–" and that each reader sees their own. One line at the top
 * says what a preview cannot show (`PREVIEW_LINE`).
 */
export function EntrancePreview({
  slug,
  doc,
  shown,
  checks,
  offers,
  areas,
  from,
  pagePath,
  refusals,
  onPress,
  onChooseView,
}: {
  slug: string;
  doc: EntranceDocument;
  shown: EntranceView;
  checks: Readonly<Record<string, EntranceItemCheck>>;
  offers: readonly EntranceOffer[] | undefined;
  areas: readonly Area[] | undefined;
  /** The workspace at this view: the way back from what a card opens. */
  from: string;
  pagePath: (slug: string) => string;
  /** What a card says once pressed, by the item's key. */
  refusals: Readonly<Record<string, string>>;
  /** A card that starts nothing here was pressed, and what it says. */
  onPress: (key: string, words: string) => void;
  onChooseView: (key: string) => void;
}) {
  const site = { origin: window.location.origin, site: useContext(SiteName) };
  /** The canvas's mark where it is one of the preview's: the editor may not use it, or no reader is offered it. */
  const markOf = (item: EntranceItem) => {
    const check = checks[item.key];
    return check?.resolves === false || check?.nobody ? cardMark(item, check, null) : null;
  };
  return (
    <EditorCanvas viewport="board" label="Förhandsvisning">
      <BoardSections>
        <VStack gap={3}>
          <Text color="secondary">{PREVIEW_LINE}</Text>
          <ViewChooser views={doc.views} value={shown.key} onChange={onChooseView} panel={false} />
        </VStack>
        {/* A section with nothing in it is drawn for no reader, so not here either. */}
        {shown.sections.every(s => s.items.length === 0) ? (
          <Text color="secondary">Vyn har inget innehåll ännu.</Text>
        ) : (
          shown.sections.flatMap(section =>
            section.items.length === 0
              ? []
              : [
                  <BoardSection key={section.key} heading={sectionName(section)} line={section.line}>
                    <SectionGrid hasFigures={holdsFigures(section.items)}>
                      {section.items.map(item => {
                        const card = cardOf(
                          doc,
                          item,
                          checks[item.key],
                          { view: shown.key, section: section.key, order: section.items.indexOf(item) },
                          { entrance: slug, pagePath, offers },
                        );
                        const mark = markOf(item);
                        const marks = mark ? <Badge variant="warning" label={mark} /> : undefined;
                        if (item.kind === 'figure') {
                          const face = figureFace(card, areas);
                          return (
                            <KeyFigure key={item.key} {...face} name={`${face.label} ${face.value}`} marks={marks} />
                          );
                        }
                        const check = checks[item.key];
                        const blocked = check?.resolves === false;
                        const why = check?.silent && check.source ? previewSilent(check.source) : PREVIEW_BLOCKED;
                        return (
                          <Fragment key={item.key}>
                            <ItemCard
                              item={card}
                              from={from}
                              site={site}
                              onAction={() => onPress(item.key, PREVIEW_PRESS)}
                              onAssistant={() => onPress(item.key, PREVIEW_PRESS)}
                              refusal={refusals[item.key]}
                              mark={mark}
                              blocked={blocked ? why : undefined}
                              onBlocked={() => onPress(item.key, why)}
                            />
                          </Fragment>
                        );
                      })}
                    </SectionGrid>
                  </BoardSection>,
                ],
          )
        )}
      </BoardSections>
    </EditorCanvas>
  );
}
