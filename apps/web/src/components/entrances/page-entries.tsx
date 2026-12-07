import { Fragment, useContext, useEffect, useMemo } from 'react';
import type { EntrancePageReading } from '@clew/contracts/entrances';
import { Heading, READING_COLUMN, VStack } from '@clew/ui';
import {
  browserStorage,
  partAnchor,
  partsOf,
  readTicks,
  ticksKey,
  ticksStillOnPage,
  writeTicks,
  type PageBlock,
} from '../../entrance-page';
import { SiteName } from '../shell/shell';
import { CardsBlock, type CardLeads } from './cards-block';
import { ChecklistBlock } from './checklist-block';
import { ChooserBlock } from './chooser-block';
import { ComparisonBlock } from './comparison-block';
import { ContactBlock } from './contact-block';
import { CopyBlock } from './copy-block';
import { NoticeBlock } from './notice-block';
import { PageParts } from './page-markdown';
import { QuestionsBlock } from './questions-block';
import { TextBlock } from './text-block';

export interface PageEntriesProps {
  /** The page's parts and blocks in order, as the reader is given them (`GET /api/entrances/<name>/pages/<page>`). */
  entries: EntrancePageReading['blocks'];
  /**
   * The address of the page the entries stand on: the way back from a view or a page a card opens (`from`, D116), with
   * what it was opened from left out (`wayBack`). None (the page's editor): a card leads to its page with no way back.
   */
  from?: string | undefined;
  /**
   * Where the checklists keep their ticks in the reader's browser: the entrance's address name and the page's key. Null
   * (the default, as in the page's editor) keeps them only while the entries are drawn.
   */
  ticks?: { entrance: string; page: string } | null | undefined;
  /** A card that leads to an action, pressed: the page opens the action dialog (`useStandaloneAction`). */
  onAction?: ((capability: string) => void) | undefined;
  /** The action whose list is read before its dialog opens: its card says it is busy. */
  actionReading?: string | null | undefined;
  /** Why an action's card could not open its dialog, by capability, said in its card. */
  actionRefusals?: Readonly<Record<string, string>> | undefined;
  /** A contact person's page, by their id; null (or none given) draws their name as text. */
  personHref?: ((id: string) => string | null) | undefined;
  /**
   * Whether `entries` stand after a part of the page that is not among them (the editor's canvas, which draws one entry
   * at a time): their blocks' headings then start at the third level, as they do on the page. By default the entries
   * are the page from its start, and a block before the first part among them has its headings start at the second.
   */
  afterPart?: boolean | undefined;
  /**
   * The ids of every part of the page, where `entries` are only some of it: a link in a text to `#<part>` leads to one
   * of these. By default the parts among `entries`.
   */
  partIds?: readonly string[] | undefined;
}

/**
 * A guidance page's entries, in order (D165 items 3 and 8; canvas boards 12 and 29): what stands before the first part,
 * then each part, its heading at the second level (the page's title is the first) with its blocks under it, the blocks'
 * own headings, and those in their texts, at the third (at the second before the first part, so no level is skipped). Each kind of block is one file beside this one and drawn with the Astryx component the
 * guide's review names. The reader's page draws it with what a card, an action and a person lead to; the page's editor
 * draws its canvas with the same component, so a page looks the same where it is written and where it is read. Nothing
 * here reads the router, a query or the session: a card's way and an action's press come in as props.
 */
export function PageEntries({
  entries,
  from = '',
  ticks = null,
  onAction,
  actionReading,
  actionRefusals,
  personHref,
  afterPart = false,
  partIds,
}: PageEntriesProps) {
  // A link on the address Clew is served at says the site's name rather than the host every page has (`kindLine`).
  const site = { origin: typeof window === 'undefined' ? '' : window.location.origin, site: useContext(SiteName) };
  const leads: CardLeads = { from, site, onAction, actionReading, actionRefusals };
  const ids = partIds ?? entries.flatMap(entry => (entry.kind === 'part' ? [entry.id] : []));
  const parts = useMemo(() => new Set(ids), [ids.join('\n')]);
  // Ticks of a checklist item the page no longer has are forgotten once the page is read (D165 item 9: what the reader's
  // browser keeps is the page's, and no more of it).
  const keptKey = ticks ? ticksKey(ticks.entrance, ticks.page) : null;
  useEffect(() => {
    if (!keptKey) return;
    const storage = browserStorage();
    const onPage = entries.flatMap(e => (e.kind === 'checklist' ? e.groups.flatMap(g => g.items.map(i => i.id)) : []));
    const still = ticksStillOnPage(readTicks(storage, keptKey), onPage);
    if (still) writeTicks(storage, keptKey, still);
  }, [keptKey]);
  const block = (entry: PageBlock, level: 2 | 3) => {
    switch (entry.kind) {
      case 'text':
        return <TextBlock block={entry} level={level} />;
      case 'notice':
        return <NoticeBlock block={entry} level={level} />;
      case 'cards':
        return <CardsBlock block={entry} leads={leads} level={level} />;
      case 'comparison':
        return <ComparisonBlock block={entry} level={level} />;
      case 'checklist':
        return <ChecklistBlock block={entry} keep={ticks} />;
      case 'chooser':
        return <ChooserBlock block={entry} level={level} />;
      case 'questions':
        return <QuestionsBlock block={entry} level={level} />;
      case 'copy':
        return <CopyBlock block={entry} />;
      case 'contact':
        return <ContactBlock block={entry} personHref={personHref} />;
    }
  };
  return (
    <PageParts.Provider value={parts}>
      <VStack gap={8} maxWidth={READING_COLUMN}>
        {partsOf(entries).map(({ part, blocks }) =>
          part ? (
            <VStack as="section" key={part.id} gap={4} aria-labelledby={partAnchor(part.id)}>
              <Heading level={2} id={partAnchor(part.id)} tabIndex={-1}>
                {part.heading}
              </Heading>
              {blocks.map(entry => (
                <Fragment key={entry.id}>{block(entry, 3)}</Fragment>
              ))}
            </VStack>
          ) : (
            <VStack key="lead" gap={4}>
              {blocks.map(entry => (
                <Fragment key={entry.id}>{block(entry, afterPart ? 3 : 2)}</Fragment>
              ))}
            </VStack>
          ),
        )}
      </VStack>
    </PageParts.Provider>
  );
}
