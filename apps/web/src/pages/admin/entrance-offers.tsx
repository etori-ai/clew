import { useMemo, useState } from 'react';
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
  Button,
  Card,
  EmptyState,
  HStack,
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
import { DraftTrouble, useFocusLater, useSaidWhenSaved } from './entrance-parts';
import {
  BLOCK_PARAM,
  ENTRANCES_PATH,
  FROM_PARAM,
  KIND_PARAM,
  PAGE_PARAM,
  SECTION_PARAM,
  VIEW_PARAM,
  entranceHref,
  pageEditorHref,
} from './entrance-address';
import {
  addItem,
  addProblem,
  browserBytes,
  itemOfOffer,
  keysOf,
  newKey,
  placedRefs,
  sectionOf,
} from './entrance-draft';
import { KIND_WORD, SORTS, offeredWords } from './entrance-words';
import { changeEntry, idsOf, pageByKey } from './entrance-page-draft';
import { drawKey } from './entrance-draft';

/**
 * "Lägg till från anslutna system" (D165 items 6 and 7, board 30): everything the connected systems declare that the
 * editor may use themselves, and nothing else, so an entrance cannot be used to learn what exists (the system design,
 * section 7). A page of its own, since the list grows with every connected system, reached from a section's "Lägg
 * till" and placing into that section (`view`, `section`). Searched by its words, and narrowed by the system it is from
 * and its kind (`from`, `kind`, in the address), as Användare's list is. "Erbjuds ingångens läsare" says how many of
 * the entrance's readers Clew would offer the thing, a sum that names nobody, that only its source can say, or that the
 * audience is too few to count; what is already in the section says so in place of its button, and the same thing may
 * be placed in another section or view. A thing placed takes the line its source declares as the line under its name.
 *
 * Opened from a group of cards on a guidance page (`page` and `block`, from its editor's "Lägg till kort"), it places a
 * card that leads to the thing in that group instead, and offers only what a card may lead to, a view or an action
 * ("Verktyg"); "Klar" goes back to the page's editor with the group selected.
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
  const offers = useQuery(adminQueries.entranceOffers(slug));
  const focusLater = useFocusLater();
  const said = useSaidWhenSaved(slug);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const viewKey = params.get(VIEW_PARAM);
  const cards = cardsOf(doc, params.get(PAGE_PARAM), params.get(BLOCK_PARAM));
  const target = doc && !cards ? sectionOf(doc, params.get(SECTION_PARAM)) : undefined;
  const from = params.get(FROM_PARAM);
  const kind = params.get(KIND_PARAM);
  const missing = query.isError && query.error instanceof ApiError && query.error.status === 404;
  const back = cards
    ? pageEditorHref(slug, cards.page.slug, { block: cards.block.id })
    : entranceHref(slug, { view: target?.view.key ?? viewKey });
  usePageTitle(missing ? 'Ingången finns inte' : doc ? `Lägg till · ${doc.name}` : null);
  // A card may lead to a view or an action, never to a figure or an assistant.
  const all = cards ? offers.data?.offers.filter(o => CARD_KINDS.includes(o.kind)) : offers.data?.offers;
  // What is already in the section or the group being added to: the same thing may stand elsewhere too.
  const placed = useMemo(
    () =>
      cards
        ? new Set(cards.block.cards.flatMap(c => ('item' in c ? [entranceItemRef(c.item)] : [])))
        : doc && target
          ? placedRefs(doc, target.section.key)
          : new Set<string>(),
    [doc, target?.section.key, cards],
  );
  const sorts = cards ? SORTS.filter(s => s.kinds.some(k => CARD_KINDS.includes(k))) : SORTS;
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
              (o.description ?? '').toLocaleLowerCase('sv').includes(words)),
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
    if (!doc || (!target && !cards)) return;
    const refused = cards
      ? cards.block.cards.length >= ENTRANCE_CARDS_MAX
        ? `En grupp rymmer högst ${ENTRANCE_CARDS_MAX} kort.`
        : undefined
      : addProblem(doc, target!.section.key, offer.kind);
    if (refused) {
      setProblem(refused);
      return;
    }
    setProblem(null);
    const key = newKey('item', keysOf(doc), browserBytes);
    const item = itemOfOffer(offer, key);
    const answer = draft.change(d => {
      if (!cards) return addItem(d, target!.section.key, item);
      // The group as the draft has it when the change is made, with the card last in it.
      const block = cardsOf(d, cards.page.key, cards.block.id)?.block;
      if (!block || (item.kind !== 'view' && item.kind !== 'action')) return d;
      const card = { id: drawKey('card', idsOf(cards.page), browserBytes), item };
      return changeEntry(d, cards.page.key, block.id, { ...block, cards: [...block.cards, card] });
    });
    if (!answer) {
      setProblem(STOPPED);
      return;
    }
    // The button gives way to "Tillagd", which takes the focus, so the editor stays on the row they were on; when the
    // server refuses it, "Tillagd" goes and the button is back, and so is the focus.
    focusLater(placedId(offer.ref));
    void answer.then(saved => {
      if (!saved) focusLater(addId(offer.ref));
    });
    said(
      cards
        ? `${offer.name} är tillagd bland korten på ${cards.page.title}.`
        : `${offer.name} är tillagd i ${target!.section.heading}.`,
      answer,
    );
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
  const name = (o: EntranceOffer) => (
    <VStack gap={0}>
      <Text weight="semibold">{o.name}</Text>
      {o.description && (
        <Text type="supporting" color="secondary">
          {o.description}
        </Text>
      )}
    </VStack>
  );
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
    // Whether it is already where it is being added: the facts line names the section and the view, or the page.
    {
      key: 'placed',
      header: cards ? 'Bland korten' : 'I avsnittet',
      width: pixel(170),
      renderCell: (r: Row) => inEntrance(r.offer),
    },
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
      // The skeleton names the page only until the entrance is read: the title does from then on.
      {...(doc ? {} : { name: 'Lägg till från anslutna system' })}
      pending={query.isPending || offers.isPending}
      thing={{
        // The way back is named by where it leads: the page's editor, or the entrance.
        back: { label: cards ? cards.page.title : (doc?.name ?? 'Ingången'), href: back },
        meta: cards
          ? `Till korten på sidan ${cards.page.title}. Du ser det du själv får använda.`
          : target
            ? `Till ${target.section.heading} i vyn ${target.view.name}. Du ser det du själv får använda.`
            : 'Du ser det du själv får använda.',
        actions: <Button variant="primary" label="Klar" href={back} />,
      }}
    >
      {readError && (
        <Text as="p" role="alert" color="accent">
          {readError}
        </Text>
      )}
      <DraftTrouble draft={draft} />
      {problem && (
        <Text as="p" role="alert" color="accent">
          {problem}
        </Text>
      )}
      {doc && view && !target && !cards && (
        <Card>
          <EmptyState
            headingLevel={2}
            title="Avsnittet finns inte längre"
            description="Det kan ha tagits bort sedan sidan öppnades. Välj Lägg till i ett avsnitt på ingångens sida."
            actions={<Button label={`Till ${doc.name}`} href={back} />}
          />
        </Card>
      )}
      {doc && (target || cards) && all && (
        <>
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
                  placeholder="Namn eller beskrivning"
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
                    description={
                      <VStack gap={0}>
                        {o.description && <Text type="supporting">{o.description}</Text>}
                        <Text type="supporting">
                          {KIND_WORD[o.kind]}
                          {DOT}
                          {o.source}
                          {`${DOT}Erbjuds: ${offeredWords(o.offered, o.source)}`}
                        </Text>
                      </VStack>
                    }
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
        </>
      )}
    </AdminShell>
  );
}
