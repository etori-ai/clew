import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { Area, Thread } from '@clew/contracts';
import {
  Badge,
  Button,
  Card,
  CommandPalette,
  CommandPaletteInput,
  HStack,
  Icon,
  Kbd,
  SparklesIcon,
  Text,
  VStack,
  createStaticSource,
  useCommandPaletteContext,
  type SearchSource,
  type SearchableItem,
} from '@clew/ui';
import { today } from '@clew/calendar/dates';
import { areasQuery, threadsQuery } from '../../queries';
import { groupThreads } from '../../stream';
import { cardOverPage } from '../../panel-address';
import { pageLocation } from '../../page-location';
import { todoHref } from '../../work-items';
import { useConversation, type AskFrom } from '../conversation/conversation-context';
import { usePlaces } from './places';

/** What the field and the palette are named, and what the field says while nothing is typed (D167 item 3). */
export const SEARCH_LABEL = 'Sök eller fråga';
/** The heading of the palette's first group, the one row that hands what was typed to the assistant. */
export const ASK_GROUP = 'Assistenten';
/** The band's field: as wide as the design proposal draws it, and a share of a narrower window. */
export const FIELD_WIDTH = 'min(440px, 40vw)';
/** A row of the palette's first group: what was typed, after this. */
const ASK = 'fråga:';

/** A page the palette lists by name: one of Clew's places, a tool, an entrance, an administration page. */
export interface SearchPage {
  id: string;
  label: string;
  href: string;
  /** One line under the name, Swedish. */
  detail?: string;
}

/**
 * What a row of the palette opens: an address, a work item where a work item opens from the page the person is on, or
 * the assistant with what was typed; `group` is the heading Astryx's `CommandPalette` lists it under.
 */
type Found = ({ href: string } | { card: string } | { ask: string }) & { detail: string; group: string };
type Row = SearchableItem<Found>;

const EMPTY_THREADS: Thread[] = [];
const EMPTY_AREAS: Area[] = [];
/** The groups of pages the palette lists as it opens; the rest is found by what is typed. */
const PAGE_GROUPS = new Set(['Sidor', 'Verktyg', 'Ingångar', 'Administration']);
/** Asked from Start: as Start's own line asks (D138 item 9), the answer stands under the line and the person stays. */
const FROM_START: AskFrom = { chips: [], search: '', inPlace: true };
/** Asked from any other page: as every question outside a conversation is (D50), the conversation takes the column. */
const FROM_PAGE: AskFrom = { chips: [], search: '' };

/** The shortcut that opens the palette from anywhere but a conversation's page, where it starts a new one. */
const isShortcut = (e: KeyboardEvent) => (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k';

/**
 * The palette's own field. It starts with what was typed in the band's field before the palette opened (`seed`): the
 * palette searches for nothing as it opens, so the seed is handed to Astryx's own search after that, once per opening.
 * Once something is typed the first row, the assistant's, is the highlighted one (Astryx's palette leaves the highlight
 * to the arrows), so Enter asks what was typed as Enter on Start's line does, and the arrows go down to the hits.
 */
function PaletteField({ seed }: { seed: string }) {
  const palette = useCommandPaletteContext();
  const setSearch = palette?.setSearch;
  useEffect(() => {
    if (!seed || !setSearch) return;
    // The palette's opening search runs in its own effect, after this one in the same commit.
    queueMicrotask(() => setSearch(seed));
    // Once per opening: the field is drawn anew for each.
  }, []);
  const typed = !!palette?.search.trim();
  const results = palette?.searchResults;
  useEffect(() => {
    if (!palette || !typed || !results?.length || palette.highlightedIndex !== -1) return;
    palette.setHighlightedIndex(0);
    // Each time the hits change: a highlight the arrows moved stays where they put it.
  }, [results]);
  return <CommandPaletteInput label={SEARCH_LABEL} placeholder={SEARCH_LABEL} />;
}

/**
 * The one field of the header's band (D167 item 3): "Sök eller fråga", Astryx's `CommandPaletteInput` standing alone as
 * the trigger of Astryx's `CommandPalette` (as the `shell-nav` template triggers its palette from a field in its bar),
 * drawn as a field on the band by the band's theme (`createHeaderBandTheme`). It holds no text of its own: what is typed
 * in it opens the palette with the text in the palette's own field, as do a click, Enter and the arrow down, so the
 * keyboard reaches the palette without the shortcut. It is a combobox whose popup is a dialog, which says that before
 * anything is typed (3.2.2). At its end the assistant's mark and "AI", drawn in the assistant's purple (D167 item 2),
 * say that the assistant answers here too, and the shortcut; the field's name says the same, so both are hidden from a
 * screen reader.
 */
function SearchField({ open, isOpen, palette }: { open: (seed: string) => void; isOpen: boolean; palette: string }) {
  return (
    // 440 px where the window is wide, 40 % of it from 1100 px down, so the band keeps one row on most tablets; close to
    // the header's breakpoint (768 px) Astryx's TopNav wraps the bell and the person under the field, as it wraps any
    // bar whose regions do not fit, and nothing is cut.
    <VStack width={FIELD_WIDTH} maxWidth="100%" role="search" aria-label={SEARCH_LABEL}>
      <CommandPaletteInput
        label={SEARCH_LABEL}
        placeholder={SEARCH_LABEL}
        hasAutoFocus={false}
        value=""
        onValueChange={text => open(text.trimStart())}
        onClick={() => open('')}
        onKeyDown={e => {
          if (e.key !== 'Enter' && e.key !== 'ArrowDown') return;
          e.preventDefault();
          open('');
        }}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-autocomplete="none"
        aria-controls={isOpen ? palette : undefined}
        aria-keyshortcuts="Control+K Meta+K"
        endContent={
          <HStack gap={2} vAlign="center" aria-hidden>
            <Badge variant="purple" icon={<Icon icon={SparklesIcon} size="sm" color="inherit" />} label="AI" />
            <Kbd keys="mod+k" />
          </HStack>
        }
      />
    </VStack>
  );
}

/**
 * The search (D126's "Sök", D167 item 3): the band's field, on a phone the search's icon, and what both open, Astryx's
 * `CommandPalette` over the page. The palette finds Clew's places (Start, and from `usePlaces` Att göra, Kalender,
 * Personal, Läget, Organisation and Samtal as the person has them), the person's tools and "Alla verktyg", the audience
 * entrances they may read under "Ingångar" (D165 item 8, which the row's "Verktyg" listed until D167 item 3),
 * Administration's pages the person may open (`admin`), conversations, open work items and areas, so every page is
 * reachable by keyboard from every page. As soon as something is typed its first row, in a group of its own, hands the
 * text to the assistant ("Fråga AI: «…»"), as Start's line does and wherever Start's line is drawn (with or without a
 * model, D8: Clew answers what it can without one): it goes through the conversation's own `submit`, so the answer
 * comes in a conversation and never in the list. On Start it stands under Start's line, as a question asked there does;
 * on another page the conversation takes the column (D50); on a conversation's own page it is asked there. A pick
 * opens what it found: a work item where a work item opens from the page the person is on (`cardOverPage`), anything
 * else at its address. Ctrl+K or ⌘K opens the palette from anywhere but a conversation's page, where the shortcut keeps
 * starting a new conversation (the conversation's own keys).
 */
export function useSearch({ manager, admin }: { manager: boolean; admin: readonly SearchPage[] }): {
  field: ReactNode;
  button: ReactNode;
  overlay: ReactNode;
} {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const talk = useConversation();
  const { places, views, entrances } = usePlaces({ manager });
  const threads = useQuery(threadsQuery).data?.threads ?? EMPTY_THREADS;
  const areas = useQuery(areasQuery).data?.areas ?? EMPTY_AREAS;
  const todayDate = today();
  const [isOpen, setIsOpen] = useState(false);
  const openRef = useRef(isOpen);
  openRef.current = isOpen;
  // What the band's field held when the palette opened, and which opening it is: the palette's field is drawn anew.
  const [opening, setOpening] = useState({ seed: '', count: 0 });
  const paletteId = useId();
  const open = (seed: string) => {
    if (isOpen) return;
    setOpening(was => ({ seed, count: was.count + 1 }));
    setIsOpen(true);
  };
  const conversationPage = talk.open;
  useEffect(() => {
    if (conversationPage) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isShortcut(e) || e.defaultPrevented) return;
      // Before the page's own keys hear it (Start's line, the conversation's box), so the shortcut means one thing here.
      e.preventDefault();
      e.stopPropagation();
      if (openRef.current) return;
      setOpening(was => ({ seed: '', count: was.count + 1 }));
      setIsOpen(true);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [conversationPage]);
  const rows = useMemo(() => {
    const g = groupThreads(threads, new Date().toISOString(), todayDate);
    const page = (group: string) => (p: SearchPage) => ({
      id: `${group}:${p.id}`,
      label: p.label,
      auxiliaryData: { href: p.href, detail: p.detail ?? '', group },
    });
    const list: Row[] = [
      ...[{ id: 'start', label: 'Start', href: '/' }, ...places.map(p => ({ ...p, detail: p.line }))].map(
        page('Sidor'),
      ),
      ...[
        ...views.map(v => ({ ...v, detail: v.line })),
        ...(views.length
          ? [{ id: 'tools', label: 'Alla verktyg', href: '/tools', detail: 'Varje verktyg du har' }]
          : []),
      ].map(page('Verktyg')),
      ...entrances.map(e => ({ ...e, detail: e.line })).map(page('Ingångar')),
      ...[...g.nu, ...g.senare, ...g.foreslar, ...g.kannedom, ...g.waiting, ...g.snoozed].map(t => ({
        id: 'kort:' + t.id,
        label: t.title,
        auxiliaryData: { card: t.id, detail: t.trigger.source, group: 'Ärenden' },
      })),
      // Every conversation is found, also one asked beside a page and never opened as a conversation (D141 rule 6 on
      // the branch, D138 item 10).
      ...g.allQuestions.map(t => ({
        id: 'samtal:' + t.id,
        label: t.title,
        auxiliaryData: { href: `/conversations/${t.id}`, detail: '', group: 'Samtal' },
      })),
      ...areas.map(a => ({
        id: 'omrade:' + a.id,
        label: a.title,
        auxiliaryData: { href: todoHref({ area: a.id }), detail: 'Område i Att göra', group: 'Områden' },
      })),
      ...admin.map(page('Administration')),
    ];
    return list;
  }, [threads, areas, places, views, entrances, admin, todayDate]);
  const source = useMemo((): SearchSource<Row> => {
    const hits = createStaticSource(rows);
    return {
      search: query => {
        const text = query.trim();
        const found = hits.search(query) as Row[];
        if (!text) return found;
        return [{ id: ASK + text, label: query, auxiliaryData: { ask: text, detail: '', group: ASK_GROUP } }, ...found];
      },
      // Before anything is typed: the places, the tools, the entrances and the administration's pages, every one a step
      // away.
      bootstrap: () => rows.filter(r => PAGE_GROUPS.has(r.auxiliaryData!.group)),
    };
  }, [rows]);
  const byId = useMemo(() => new Map(rows.map(r => [r.id, r.auxiliaryData!])), [rows]);
  const pick = (id: string) => {
    if (id.startsWith(ASK)) {
      void talk.submit(id.slice(ASK.length), pathname === '/' ? FROM_START : FROM_PAGE);
      return;
    }
    const hit = byId.get(id);
    if (!hit || 'ask' in hit) return;
    const page = pageLocation();
    navigate('card' in hit ? cardOverPage(page.pathname, page.search, hit.card) : hit.href);
  };
  return {
    field: <SearchField open={open} isOpen={isOpen} palette={paletteId} />,
    // Below the band's breakpoint the field is the search's icon, which opens the same palette (D167 item 3).
    button: (
      <Button
        label={SEARCH_LABEL}
        variant="ghost"
        isIconOnly
        icon={<Icon icon="search" color="inherit" />}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => open('')}
      />
    ),
    overlay: (
      <CommandPalette<Row>
        id={paletteId}
        isOpen={isOpen}
        onOpenChange={next => {
          if (!next) setIsOpen(false);
        }}
        searchSource={source}
        label={SEARCH_LABEL}
        input={<PaletteField key={opening.count} seed={opening.seed} />}
        value=""
        onValueChange={pick}
        emptySearchText="Inget heter så"
        emptyBootstrapText="Inget att söka bland än"
        renderItem={item =>
          item.auxiliaryData && 'ask' in item.auxiliaryData ? (
            // The assistant's row: its round mark and what it will be asked (D167 item 2: the assistant's purple).
            <HStack gap={3} vAlign="center">
              <Card variant="ai-mark" padding={1}>
                <Icon icon={SparklesIcon} color="inherit" size="sm" />
              </Card>
              <Text>Fråga AI: «{item.auxiliaryData.ask}»</Text>
            </HStack>
          ) : (
            <VStack gap={0}>
              <Text>{item.label}</Text>
              {item.auxiliaryData?.detail && <Text type="supporting">{item.auxiliaryData.detail}</Text>}
            </VStack>
          )
        }
      />
    ),
  };
}
