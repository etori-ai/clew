import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { SessionUser } from '@clew/contracts';
import type { EntranceItemKind, EntranceOffer } from '@clew/contracts/entrances';
import {
  Button,
  Card,
  EmptyState,
  FormLayout,
  Grid,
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
import { useEntranceDraft } from './entrance-save';
import { useFocusLater, useSaidWhenSaved } from './entrance-parts';
import { ENTRANCES_PATH, FROM_PARAM, KIND_PARAM, SECTION_PARAM, VIEW_PARAM, entranceHref } from './entrance-address';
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
import { KIND_WORD, offeredWords } from './entrance-words';

/**
 * "Lägg till från anslutna system" (D165 items 6 and 7, board 30): everything the connected systems declare that the
 * editor may use themselves, and nothing else, so an entrance cannot be used to learn what exists (the system design,
 * section 7). A page of its own, since the list grows with every connected system, reached from a section's "Lägg
 * till" and placing into that section (`view`, `section`). Searched by its words, and narrowed by the system it is from
 * and its kind (`from`, `kind`, in the address). "Erbjuds ingångens läsare" says how many of the entrance's readers
 * Clew would offer the thing, a sum that names nobody, or that only its source can say; what is already in the entrance
 * says so in place of its button. A thing placed takes the line its source declares as the line under its name.
 */
const SEARCH_MAX = 120;
/** The filters' first choice, every system or every kind: never in the address. */
const ANY = 'any';
const KINDS: EntranceItemKind[] = ['view', 'figure', 'action', 'assistant'];
const placedId = (ref: string) => `entrance-offer-${ref.replace(/[^a-zA-Z0-9-]/g, '_')}`;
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
  const said = useSaidWhenSaved(draft.settled, slug);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const viewKey = params.get(VIEW_PARAM);
  const target = doc ? sectionOf(doc, params.get(SECTION_PARAM)) : undefined;
  const from = params.get(FROM_PARAM);
  const kind = params.get(KIND_PARAM);
  const missing = query.isError && query.error instanceof ApiError && query.error.status === 404;
  const back = entranceHref(slug, { view: target?.view.key ?? viewKey });
  usePageTitle(missing ? 'Ingången finns inte' : doc ? `Lägg till · ${doc.name}` : null);
  const all = offers.data?.offers;
  const placed = useMemo(() => (doc ? placedRefs(doc) : new Set<string>()), [doc]);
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
            (!kind || o.kind === kind) &&
            (!words ||
              o.name.toLocaleLowerCase('sv').includes(words) ||
              (o.description ?? '').toLocaleLowerCase('sv').includes(words)),
        )
        .sort((a, b) => a.source.localeCompare(b.source, 'sv') || a.name.localeCompare(b.name, 'sv')),
    [all, from, kind, words],
  );
  const filtering = !!(words || from || kind);
  const found = `${shown.length} av ${all?.length ?? 0} matchar`;
  // What the search and the filters found, said when it changes (4.1.3); the words are drawn under the filters too.
  const announce = useAnnounce({ hasReplace: true });
  useEffect(() => {
    if (filtering && all) announce(found);
  }, [found, filtering, all, announce]);
  const filter = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value && value !== ANY) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  };
  const add = (offer: EntranceOffer) => {
    if (!doc || !target) return;
    const refused = addProblem(doc, target.section.key, offer.kind);
    if (refused) {
      setProblem(refused);
      return;
    }
    setProblem(null);
    const key = newKey('item', keysOf(doc), browserBytes);
    if (!draft.change(d => addItem(d, target.section.key, itemOfOffer(offer, key)))) return;
    // The button gives way to "Tillagd", which takes the focus, so the editor stays on the row they were on.
    focusLater(placedId(offer.ref));
    said(`${offer.name} är tillagd i ${target.section.heading}.`);
  };
  const inEntrance = (o: EntranceOffer) =>
    placed.has(o.ref) ? (
      <HStack id={placedId(o.ref)} tabIndex={-1} gap={2} vAlign="center">
        <StatusDot variant="success" label="Tillagd" aria-hidden />
        <Text>Tillagd</Text>
      </HStack>
    ) : (
      <Button
        size="sm"
        variant="secondary"
        label="Lägg till"
        aria-label={`Lägg till ${o.name}`}
        isDisabled={!!draft.conflict}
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
      renderCell: (r: Row) => {
        const words = offeredWords(r.offer.offered, r.offer.source);
        return words ? <Text hasTabularNumbers>{words}</Text> : null;
      },
    },
    { key: 'placed', header: 'I ingången', width: pixel(170), renderCell: (r: Row) => inEntrance(r.offer) },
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
        back: { label: doc?.name ?? 'Ingången', href: back },
        meta: target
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
      {(problem ?? draft.failure ?? draft.conflict) && (
        <Text as="p" role="alert" color="accent">
          {problem ?? draft.failure ?? draft.conflict}
        </Text>
      )}
      {doc && view && !target && (
        <Card>
          <EmptyState
            headingLevel={2}
            title="Avsnittet finns inte längre"
            description="Det kan ha tagits bort sedan sidan öppnades. Välj Lägg till i ett avsnitt på ingångens sida."
            actions={<Button label={`Till ${doc.name}`} href={back} />}
          />
        </Card>
      )}
      {doc && target && all && (
        <>
          <FormLayout>
            <Grid columns={{ minWidth: 220 }} gap={4}>
              <TextInput
                label="Sök"
                type="search"
                placeholder="Namn eller beskrivning"
                startIcon="search"
                hasClear
                value={text}
                onChange={value => setText(value.slice(0, SEARCH_MAX))}
              />
              <Selector
                label="Från"
                options={[{ value: ANY, label: 'Alla anslutna system' }, ...sources.map(s => ({ value: s, label: s }))]}
                value={from && sources.includes(from) ? from : ANY}
                onChange={value => filter(FROM_PARAM, value)}
                presentation="adaptive"
              />
              <Selector
                label="Sort"
                options={[{ value: ANY, label: 'Alla sorter' }, ...KINDS.map(k => ({ value: k, label: KIND_WORD[k] }))]}
                value={kind && (KINDS as string[]).includes(kind) ? kind : ANY}
                onChange={value => filter(KIND_PARAM, value)}
                presentation="adaptive"
              />
            </Grid>
          </FormLayout>
          {filtering && <Text type="supporting">{found}</Text>}
          <Card padding={0}>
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
                          {offeredWords(o.offered, o.source)
                            ? `${DOT}Erbjuds: ${offeredWords(o.offered, o.source)}`
                            : ''}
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
