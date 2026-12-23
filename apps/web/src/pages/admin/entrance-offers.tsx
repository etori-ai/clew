import { useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { SessionUser } from '@clew/contracts';
import {
  ENTRANCE_CARDS_MAX,
  entranceItemRef,
  type EntranceDocument,
  type EntranceItemKind,
  type EntranceOffer,
} from '@clew/contracts/entrances';
import {
  ArrowLeftIcon,
  Badge,
  Button,
  Card,
  EmptyState,
  Heading,
  HStack,
  Icon,
  List,
  ListItem,
  Section,
  Selector,
  StatusDot,
  Table,
  Text,
  TextInput,
  VStack,
  pixel,
  proportional,
  useAnnounce,
  useMediaQuery,
} from '@clew/ui';
import { ApiError } from '../../api-error';
import { adminQueries } from '../../queries';
import { errorMessage } from '../../query-policy';
import { usePageTitle } from '../../page-title';
import { mobileQuery } from '../../media';
import { DOT } from '../../dot';
import { AdminShell } from './shell';
import { STOPPED, useEntranceDraft } from './entrance-save';
import { useFocusLater, useHeldEditing } from './entrance-parts';
import {
  BLOCK_PARAM,
  ENTRANCES_PATH,
  FROM_PARAM,
  KIND_PARAM,
  PAGE_PARAM,
  entranceHref,
  pageEditorHref,
} from './entrance-address';
import { browserBytes, drawKey, itemOfOffer, keysOf } from './entrance-draft';
import { KIND_WORD, SORTS, offerLine, offeredWords } from './entrance-words';
import { changeEntry, idsOf, pageByKey } from './entrance-page-draft';

/**
 * What the connected systems declare that the editor may use themselves, and nothing else, so an entrance cannot be
 * used to learn what exists (the system design, section 7), offered to place (D178 items 6 and 7).
 *
 * In the entrance's workspace (D169, board 5) the offers stand in the panel, for the section they go in: searched by
 * name and system and narrowed by the system, each row the thing's name, its kind and system, and how many of the
 * entrance's readers Clew would offer it ("Erbjuds …", a sum that names nobody, that only its source can say, or that
 * the audience is too few to count). The source's own description is not shown: it is written for the model. What is
 * already in the section says so in place of its button; the same thing may stand in another section or view.
 *
 * Opened from a group of cards on a guidance page (`page` and `block`, from its editor's "Lägg till kort"), the offers
 * are a page of their own (`/admin/entrances/<slug>/add`), which places a card that leads to the thing in that group,
 * and offers only what a card may lead to, a view or an action ("Verktyg"); "Klar" goes back to the page's editor with
 * the group selected. A row says the same as the panel's, never the source's description; searched by name and system,
 * and narrowed by the system it is from and its kind (`from`, `kind`, in the address), as Användare's list is.
 */
/** What a card on a guidance page may lead to, of what the connected systems offer (`EntrancePageCardSchema`). */
const CARD_KINDS: readonly EntranceItemKind[] = ['view', 'action'];
/** The group of cards on a guidance page named by the address, when the page and the group are in the draft. */
function cardsOf(doc: EntranceDocument | undefined, page: string | null, block: string | null) {
  const found = doc ? pageByKey(doc, page) : undefined;
  const entry = found?.blocks.find(e => e.id === block);
  return found && entry?.kind === 'cards' ? { page: found, block: entry } : undefined;
}
const SEARCH_MAX = 120;
const idOf = (ref: string) => ref.replace(/[^a-zA-Z0-9-]/g, '_');
/** The row's "Tillagd", which takes the focus once a thing is added. */
const placedId = (ref: string) => `entrance-offer-${idOf(ref)}`;
/** The row's "Lägg till", which the focus goes back to when the server refused what it added. */
const addId = (ref: string) => `entrance-offer-add-${idOf(ref)}`;
interface Row extends Record<string, unknown> {
  id: string;
  offer: EntranceOffer;
}

export function AdminEntranceOffersPage({ user }: { user: SessionUser }) {
  const { slug = '' } = useParams<{ slug: string }>();
  const [params, setParams] = useSearchParams();
  const mobile = useMediaQuery(mobileQuery);
  const draft = useEntranceDraft(slug);
  const { view, document: doc, query } = draft;
  const offers = useQuery(adminQueries.entranceOffers(slug, view));
  const focusLater = useFocusLater();
  const announce = useAnnounce();
  const title = useRef<HTMLHeadingElement>(null);
  // The entrance's held draft, as on its workspace and its pages' editors: what is added here is held until "Spara
  // ändringar", and goes back with the editor to the page's editor. A problem a save finds is shown where it is drawn.
  const editing = useHeldEditing({ slug, draft, title, handles: () => false, goTo: () => undefined });
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const cards = cardsOf(doc, params.get(PAGE_PARAM), params.get(BLOCK_PARAM));
  const from = params.get(FROM_PARAM);
  const kind = params.get(KIND_PARAM);
  const missing = query.isError && query.error instanceof ApiError && query.error.status === 404;
  const back = cards ? pageEditorHref(slug, cards.page.slug, { block: cards.block.id }) : entranceHref(slug);
  usePageTitle(missing ? 'Ingången finns inte' : doc ? `Lägg till · ${doc.name}` : null);
  // A card may lead to a view or an action, never to a figure or an assistant.
  const all = offers.data?.offers.filter(o => CARD_KINDS.includes(o.kind));
  // What is already in the group being added to: the same thing may stand elsewhere too.
  const placed = useMemo(
    () => new Set(cards ? cards.block.cards.flatMap(c => ('item' in c ? [entranceItemRef(c.item)] : [])) : []),
    [cards],
  );
  const sorts = SORTS.filter(s => s.kinds.some(k => CARD_KINDS.includes(k)));
  const sort = sorts.find(s => s.value === kind);
  const sources = useMemo(
    () => [...new Set((all ?? []).map(o => o.source))].sort((a, b) => a.localeCompare(b, 'sv')),
    [all],
  );
  const words = text.trim().toLocaleLowerCase('sv');
  const shown = useMemo(
    () =>
      (all ?? [])
        .filter(
          o =>
            (!from || o.source === from) &&
            (!sort || (sort.kinds as readonly string[]).includes(o.kind)) &&
            (!words ||
              o.name.toLocaleLowerCase('sv').includes(words) ||
              o.source.toLocaleLowerCase('sv').includes(words)),
        )
        .sort((a, b) => a.source.localeCompare(b.source, 'sv') || a.name.localeCompare(b.name, 'sv')),
    [all, from, sort, words],
  );
  const filtering = !!(words || from || sort);
  const filter = (name: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  };
  const add = (offer: EntranceOffer) => {
    if (!doc || !cards) return;
    if (cards.block.cards.length >= ENTRANCE_CARDS_MAX) {
      setProblem(`En grupp rymmer högst ${ENTRANCE_CARDS_MAX} kort.`);
      return;
    }
    setProblem(null);
    const key = drawKey('item', keysOf(doc), browserBytes);
    const item = itemOfOffer(offer, key);
    const held = draft.hold(d => {
      // The group as the draft has it when the change is made, with the card last in it.
      const block = cardsOf(d, cards.page.key, cards.block.id)?.block;
      if (!block || (item.kind !== 'view' && item.kind !== 'action')) return d;
      const card = { id: drawKey('card', idsOf(cards.page), browserBytes), item };
      return changeEntry(d, cards.page.key, block.id, { ...block, cards: [...block.cards, card] });
    });
    if (!held) {
      setProblem(STOPPED);
      return;
    }
    // The button gives way to "Tillagd", which takes the focus, so the editor stays on the row they were on.
    focusLater(placedId(offer.ref));
    announce(`${offer.name} står nu bland korten på ${cards.page.title}.`);
  };
  const inEntrance = (o: EntranceOffer) =>
    placed.has(o.ref) ? (
      <HStack id={placedId(o.ref)} tabIndex={-1} gap={2} vAlign="center">
        <StatusDot variant="success" label="Tillagd" aria-hidden />
        <Text>Tillagd</Text>
      </HStack>
    ) : (
      <Button
        id={addId(o.ref)}
        size="sm"
        variant="secondary"
        label="Lägg till"
        aria-label={`Lägg till ${o.name}`}
        isDisabled={!!draft.conflict}
        tooltip={draft.conflict ? STOPPED : undefined}
        onClick={() => add(o)}
      />
    );
  // The thing's name: never the source's description, which is written for the model (D169 item 4).
  const name = (o: EntranceOffer) => <Text weight="semibold">{o.name}</Text>;
  const columns = [
    { key: 'name', header: 'Namn', width: proportional(3, { minWidth: 300 }), renderCell: (r: Row) => name(r.offer) },
    { key: 'kind', header: 'Sort', width: pixel(120), renderCell: (r: Row) => <Text>{KIND_WORD[r.offer.kind]}</Text> },
    { key: 'source', header: 'Från', width: pixel(210), renderCell: (r: Row) => <Text>{r.offer.source}</Text> },
    {
      key: 'offered',
      header: 'Erbjuds ingångens läsare',
      width: pixel(210),
      renderCell: (r: Row) => <Text hasTabularNumbers>{offeredWords(r.offer.offered, r.offer.source)}</Text>,
    },
    // Whether it is already among the cards being added to: the facts line names the page.
    { key: 'placed', header: 'Bland korten', width: pixel(170), renderCell: (r: Row) => inEntrance(r.offer) },
  ];
  if (missing)
    return (
      <AdminShell user={user} section="ingangar" title={null} thing={{}}>
        <EmptyState
          headingLevel={1}
          title="Ingången finns inte"
          description="Den kan ha tagits bort, eller så är du inte redaktör för den."
          actions={<Button label="Till Ingångar" href={ENTRANCES_PATH} />}
        />
      </AdminShell>
    );
  const readError =
    (query.isError && query.data === undefined ? errorMessage(query.error, 'Ingången kunde inte läsas.') : null) ??
    (offers.isError && offers.data === undefined
      ? errorMessage(offers.error, 'Det som går att lägga till kunde inte läsas.')
      : null);
  return (
    <AdminShell
      user={user}
      section="ingangar"
      title={doc ? 'Lägg till från anslutna system' : null}
      titleRef={title}
      // The skeleton names the page only until the entrance is read: the title does from then on.
      {...(doc ? {} : { name: 'Lägg till från anslutna system' })}
      pending={query.isPending || (!!view && offers.isPending)}
      thing={{
        // The way back is named by where it leads: the page's editor, or the entrance.
        back: { label: cards ? cards.page.title : (doc?.name ?? 'Ingången'), href: back },
        status: editing.status,
        meta: cards
          ? `Till korten på sidan ${cards.page.title}. Du ser det du själv får använda.`
          : 'Du ser det du själv får använda.',
        // "Klar" goes back to the page's editor, which the held draft goes with: it saves nothing.
        actionsOnLine: true,
        actions: (
          <>
            {editing.actions}
            <Button variant={draft.dirty ? 'secondary' : 'primary'} label="Klar" href={back} />
          </>
        ),
      }}
    >
      {readError && (
        <Text as="p" role="alert" color="accent">
          {readError}
        </Text>
      )}
      {editing.trouble}
      {problem && (
        <Text as="p" role="alert" color="accent">
          {problem}
        </Text>
      )}
      {doc && view && !cards && (
        <Card>
          <EmptyState
            headingLevel={2}
            title="Korten finns inte längre"
            description="Gruppen av kort kan ha tagits bort sedan sidan öppnades. Välj Lägg till kort på sidan igen."
            actions={<Button label={`Till ${doc.name}`} href={back} />}
          />
        </Card>
      )}
      {doc && cards && all && (
        <Card padding={0}>
          {/* Searched and narrowed as Användare's list is: the bar over the rows, inside their card. */}
          <Section variant="transparent" padding={3}>
            <HStack gap={2} wrap="wrap" vAlign="center" role="search" aria-label="Sök och filtrera">
              <TextInput
                label="Sök"
                isLabelHidden
                type="search"
                size="sm"
                width={mobile ? '100%' : 280}
                placeholder="Namn eller system"
                startIcon="search"
                hasClear
                value={text}
                onChange={value => setText(value.slice(0, SEARCH_MAX))}
              />
              <Selector
                label="Från"
                isLabelHidden
                placeholder="Från"
                size="sm"
                presentation="adaptive"
                hasClear
                options={sources.map(s => ({ value: s, label: s }))}
                value={from && sources.includes(from) ? from : null}
                onChange={(value: string | null) => filter(FROM_PARAM, value)}
                renderValue={o => `Från: ${o.label}`}
              />
              <Selector
                label="Sort"
                isLabelHidden
                placeholder="Sort"
                size="sm"
                presentation="adaptive"
                hasClear
                options={sorts.map(s => ({ value: s.value, label: s.label }))}
                value={sort?.value ?? null}
                onChange={(value: string | null) => filter(KIND_PARAM, value)}
                renderValue={o => `Sort: ${o.label}`}
              />
              {/* What the search and the filters found, read out when it changes (4.1.3). */}
              <Text color="secondary" role="status">
                {filtering ? `${shown.length} av ${all.length} matchar` : ''}
              </Text>
            </HStack>
          </Section>
          {all.length === 0 ? (
            <Section variant="transparent" padding={6}>
              <EmptyState
                isCompact
                headingLevel={2}
                title="Inget att lägga till"
                description="De anslutna systemen erbjuder inget som du själv får använda."
              />
            </Section>
          ) : shown.length === 0 ? (
            <Section variant="transparent" padding={6}>
              <EmptyState
                isCompact
                headingLevel={2}
                title="Inget matchar"
                description="Ändra sökningen eller filtren för att se mer."
              />
            </Section>
          ) : mobile ? (
            <List aria-label="Att lägga till" hasDividers>
              {shown.map(o => (
                <ListItem
                  key={o.ref}
                  label={<Text weight="semibold">{o.name}</Text>}
                  description={<OfferFacts offer={o} />}
                  endContent={inEntrance(o)}
                />
              ))}
            </List>
          ) : (
            <Table<Row>
              aria-label="Att lägga till"
              data={shown.map(o => ({ id: o.ref, offer: o }))}
              idKey="id"
              columns={columns}
              density="balanced"
              hasHover
            />
          )}
        </Card>
      )}
      {editing.dialogs}
    </AdminShell>
  );
}

/** The id of an offer's row's button in the workspace's panel, which the focus goes back to after a refusal. */
export const offerAddId = (ref: string) => `entrance-panel-add-${idOf(ref)}`;
/** The id of an offer's row's "Tillagd" in the workspace's panel, which takes the focus where the canvas is not beside it. */
export const offerPlacedId = (ref: string) => `entrance-panel-placed-${idOf(ref)}`;
/** The id of the panel's way back from the offers. */
export const OFFERS_BACK_ID = 'entrance-offers-back';
/** The id of the offers' search in the panel, where the focus goes when they open. */
export const OFFERS_SEARCH_ID = 'entrance-offers-search';

/**
 * The offers in the workspace's panel (board 5), for the section they go in: "Tillbaka" to Innehåll, the section named,
 * a search by name and system and a filter by system, and the offers as a list, each with "Lägg till" or, where the
 * section already holds it, "Tillagd". `onAdd` places the thing and says why it could not, in words shown over the list.
 */
export function OffersPanel({
  offers,
  heading,
  placed,
  stopped,
  problem,
  onBack,
  onAdd,
}: {
  offers: {
    data?: { offers: EntranceOffer[] } | undefined;
    isError: boolean;
    isFetching: boolean;
    error: unknown;
    refetch: () => unknown;
  };
  /** The section the offers go in. */
  heading: string;
  /** What the section already holds, by reference. */
  placed: ReadonlySet<string>;
  stopped: boolean;
  problem: string | null;
  onBack: () => void;
  onAdd: (offer: EntranceOffer) => void;
}) {
  const [text, setText] = useState('');
  const [from, setFrom] = useState<string | null>(null);
  const all = offers.data?.offers;
  const sources = useMemo(
    () => [...new Set((all ?? []).map(o => o.source))].sort((a, b) => a.localeCompare(b, 'sv')),
    [all],
  );
  const words = text.trim().toLocaleLowerCase('sv');
  // Searched by what the row shows, its name and its system, never by the source's description, which it does not.
  const shown = useMemo(
    () =>
      (all ?? [])
        .filter(
          o =>
            (!from || o.source === from) &&
            (!words ||
              o.name.toLocaleLowerCase('sv').includes(words) ||
              o.source.toLocaleLowerCase('sv').includes(words)),
        )
        .sort((a, b) => a.source.localeCompare(b.source, 'sv') || a.name.localeCompare(b.name, 'sv')),
    [all, from, words],
  );
  const filtering = !!(words || from);
  const readError =
    offers.isError && !all ? errorMessage(offers.error, 'Det som går att lägga till kunde inte läsas.') : null;
  return (
    <VStack gap={4}>
      <HStack>
        <Button
          id={OFFERS_BACK_ID}
          size="sm"
          variant="ghost"
          label="Tillbaka"
          icon={<Icon icon={ArrowLeftIcon} size="sm" />}
          onClick={onBack}
        />
      </HStack>
      <VStack gap={0.5}>
        <Heading level={3} accessibilityLevel={2}>
          {`Lägg till i ${heading}`}
        </Heading>
        <Text type="supporting" color="secondary">
          Du ser det du själv får använda.
        </Text>
      </VStack>
      <VStack gap={2} role="search" aria-label="Sök och filtrera">
        <TextInput
          id={OFFERS_SEARCH_ID}
          label="Sök"
          isLabelHidden
          type="search"
          size="sm"
          width="100%"
          placeholder="Namn eller system"
          startIcon="search"
          hasClear
          value={text}
          onChange={value => setText(value.slice(0, SEARCH_MAX))}
        />
        <Selector
          label="Från"
          isLabelHidden
          placeholder="Från alla system"
          size="sm"
          hasClear
          options={sources.map(s => ({ value: s, label: s }))}
          value={from && sources.includes(from) ? from : null}
          onChange={(value: string | null) => setFrom(value)}
          renderValue={o => `Från ${o.label}`}
        />
        {/* What the search and the filter found, read out when it changes (4.1.3). */}
        <Text type="supporting" color="secondary" role="status">
          {filtering && all ? `${shown.length} av ${all.length} matchar` : ''}
        </Text>
      </VStack>
      {problem && (
        <Text as="p" role="alert" color="accent">
          {problem}
        </Text>
      )}
      {readError ? (
        <VStack gap={2}>
          <Text as="p" role="alert" color="accent">
            {readError}
          </Text>
          <HStack>
            <Button
              size="sm"
              variant="secondary"
              label="Försök igen"
              isLoading={offers.isFetching}
              onClick={() => void offers.refetch()}
            />
          </HStack>
        </VStack>
      ) : !all ? (
        <Text type="supporting" role="status">
          Läser det du kan lägga till …
        </Text>
      ) : all.length === 0 ? (
        <EmptyState
          isCompact
          headingLevel={3}
          title="Inget att lägga till"
          description="De anslutna systemen erbjuder inget som du själv får använda."
        />
      ) : shown.length === 0 ? (
        <EmptyState isCompact headingLevel={3} title="Inget matchar" description="Ändra sökningen eller filtret." />
      ) : (
        <List aria-label="Det du kan lägga till" hasDividers>
          {shown.map(o => (
            <ListItem
              key={o.ref}
              label={<Text>{o.name}</Text>}
              description={<OfferFacts offer={o} />}
              endContent={
                placed.has(o.ref) ? (
                  <HStack id={offerPlacedId(o.ref)} tabIndex={-1}>
                    <Badge variant="success" label="Tillagd" />
                  </HStack>
                ) : (
                  <Button
                    id={offerAddId(o.ref)}
                    size="sm"
                    variant="secondary"
                    label="Lägg till"
                    aria-label={`Lägg till ${o.name}`}
                    isDisabled={stopped}
                    tooltip={stopped ? STOPPED : undefined}
                    onClick={() => onAdd(o)}
                  />
                )
              }
            />
          ))}
        </List>
      )}
    </VStack>
  );
}

/**
 * What an offer's row says under its name, in the panel and on a phone on the page of offers: its kind and the system
 * it is from, and how many of the entrance's readers Clew would offer it ("Erbjuds …"). Never the source's description.
 */
function OfferFacts({ offer }: { offer: EntranceOffer }) {
  return (
    <VStack gap={0}>
      <Text type="supporting" color="secondary">
        {`${KIND_WORD[offer.kind]}${DOT}${offer.source}`}
      </Text>
      <Text type="supporting" color="secondary" hasTabularNumbers>
        {offerLine(offer.offered, offer.source)}
      </Text>
    </VStack>
  );
}
