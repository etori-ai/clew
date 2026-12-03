import { Type } from 'typebox';
import { CLEW_SOURCE, CapabilityError, SEARCH_CONNECTOR, type Connector } from '@clew/connectors';
import { SearchHitSchema, SearchKind, SearchResultSchema, SourceLinkSchema } from '@clew/contracts';
import { FetchInputSchema, SearchInputSchema, type FetchInput, type SearchInput } from './contracts';
import type { SearchUsecases } from './usecases';

/**
 * The composite search as a core connector (D26): `clew.search` is the one search tool the model sees and the
 * router's catch-all; `clew.openSource` turns a ref back into a link for a card's button; `clew.cardFromAnswer`
 * is the propose that turns a cited answer into a card. It owns the question area, where the conversations already
 * live. The use cases come built from `connectors/registry.ts`, over the registry itself as the list of sources; the
 * card is the stream's business and is handed in as a slot the composition root fills (the stream is built after the registry).
 */
/** The refs Clew hands out for found text: `<connector id>:<the connector's own ref>`; a chip prefixes `document:`. */
export const sourceRef = (connectorId: string, ref: string) => `${connectorId}:${ref}`;
export function parseSourceRef(value: string): { connectorId: string; ref: string } | undefined {
  const m = /^([a-z][a-z0-9-]*):([A-Za-z0-9:_.@-]+)$/.exec(value);
  return m ? { connectorId: m[1]!, ref: m[2]! } : undefined;
}
export const CardFromAnswerInputSchema = Type.Object(
  {
    conversationId: Type.String({ minLength: 1, maxLength: 80 }),
    messageId: Type.String({ minLength: 1, maxLength: 80 }),
  },
  { additionalProperties: false },
);
export type CardFromAnswerInput = { conversationId: string; messageId: string };
/** Filled by the composition root with the stream's `cardFromAnswer`; absent in a registry that has no stream (a test of the search alone). */
export interface AnswerCards {
  create?: (actorId: string, input: CardFromAnswerInput) => Promise<{ threadId: string }>;
}
export function searchConnector(search: SearchUsecases, cards: AnswerCards = {}): Connector {
  return {
    id: SEARCH_CONNECTOR,
    kind: 'core',
    source: CLEW_SOURCE,
    areas: [{ id: 'fragor', title: 'Dina frågor', roles: ['manager', 'employee'], standing: [], schedules: [] }],
    capabilities: [
      {
        name: SEARCH_CONNECTOR + '.search',
        kind: 'read',
        title: 'Sök i rutiner och dokument',
        model: true,
        description:
          'Söker i alla rutiner, dokument och register personen får se, i alla anslutna källor samtidigt. Använd när frågan handlar om hur något ska göras, vad som gäller eller var något står. Ange frågan som query.',
        input: SearchInputSchema,
        output: SearchResultSchema,
        scope: () => true,
        kinds: [...SearchKind.anyOf.map(k => k.const)],
        // The model's search asks only the sources it may have (D122 item 4).
        run: (actor, input: SearchInput, clew) =>
          search.search(actor, input, clew.call, { forModel: clew.forModel === true }),
      },
      {
        name: SEARCH_CONNECTOR + '.openSource',
        kind: 'read',
        title: 'Öppna källan',
        model: false,
        description: 'Länken till ett dokument som en tidigare sökning hittade.',
        input: Type.Object({ ref: Type.String({ minLength: 3, maxLength: 260 }) }, { additionalProperties: false }),
        output: Type.Object({ url: SourceLinkSchema }),
        scope: () => true,
        run: async (actor, input: { ref: string }, clew) => {
          const parsed = parseSourceRef(input.ref);
          const hit =
            parsed &&
            (await search.fetch(actor, parsed.connectorId, { ref: parsed.ref }, clew.call, {
              forModel: clew.forModel === true,
            }));
          if (!hit?.link) throw new CapabilityError('Källan går inte att öppna härifrån.', 'not-found');
          return { url: hit.link };
        },
      },
      {
        name: SEARCH_CONNECTOR + '.fetchSource',
        kind: 'read',
        title: 'Hämta ett avsnitt',
        model: false,
        description: 'Ett avsnitt som en tidigare sökning hittade, hämtat igen från sin källa.',
        input: FetchInputSchema,
        output: SearchHitSchema,
        scope: () => true,
        run: async (actor, input: FetchInput, clew) => {
          const parsed = parseSourceRef(input.ref);
          const hit =
            parsed &&
            (await search.fetch(actor, parsed.connectorId, { ref: parsed.ref }, clew.call, {
              forModel: clew.forModel === true,
            }));
          if (!hit) throw new CapabilityError('Avsnittet finns inte längre.', 'not-found');
          return hit;
        },
      },
      {
        name: SEARCH_CONNECTOR + '.cardFromAnswer',
        kind: 'propose',
        title: 'Lägg under Att agera på',
        model: false,
        description:
          'Ett ärende under Att agera på av ett svar som bygger på dokument: källorna som rader, länken som knapp.',
        input: CardFromAnswerInputSchema,
        output: Type.Object({ threadId: Type.String() }),
        scope: () => true,
        run: async (actor, input: CardFromAnswerInput) => {
          if (!cards.create) throw new CapabilityError('Ärenden kan inte skapas här.', 'unavailable');
          return cards.create(actor.id, input);
        },
      },
    ],
  };
}
