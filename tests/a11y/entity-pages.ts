import type { EntityList, EntityMatch, EntityRows, EntitySelect, EntitySource, EntitySummary } from '@clew/contracts';
import {
  byNeed,
  distinctOf,
  matchedRow,
  nameHolds,
  noSummary,
  pageSizeOf,
  pagesOf,
  rowsByEntity,
  searchTerms,
  shownGroups,
  summaryOf,
  type Roster,
} from '../../apps/server/src/modules/entities/domain';

/**
 * The people of the mock, whole: every unit with everybody on it, and what "Just nu" says of each of them. A spec
 * changes this; the mock answers a request from it as the entities module does (D161), by the module's own pure rules,
 * so a page of a unit, a search and a lens's order are the same in the suite as on the server.
 */
export type EntityRoster = Omit<EntityList, 'people' | 'found' | 'allGroups' | 'groups' | 'lens'> & {
  groups: Roster[];
};

const lensOf = (roster: EntityRoster, capability: string | undefined): EntitySource | undefined =>
  roster.lenses.find(l => l.capability === capability);
const rowsOf = (roster: EntityRoster, answer: EntityRows) =>
  answer.status === 'ok' ? rowsByEntity(roster.kind, answer.rows) : undefined;

/**
 * `GET /api/entities/:kind` and `POST /api/entities/:kind/list`: a page of each unit, searched and ordered over
 * everybody, with "Just nu" and the lens's rows for the people drawn. `answerOf` is how a source answers in the mock.
 */
export function entityPages(
  roster: EntityRoster,
  select: EntitySelect,
  answerOf: (capability: string) => EntityRows,
): EntityList {
  const { groups: whole, ...rest } = roster;
  const shown = shownGroups(whole, select.group);
  const everyone = distinctOf(shown);
  const lens = lensOf(roster, select.lens);
  const answer = lens ? answerOf(lens.capability) : undefined;
  const rowOf = answer ? rowsOf(roster, answer) : undefined;
  const groups = pagesOf(
    shown,
    select,
    pageSizeOf(roster.kind, select),
    lens && rowOf ? entities => byNeed(entities, lens.view, rowOf) : undefined,
  );
  // The page of one unit alone, where it is one of the units drawn; any other unit narrows nothing (D161 item 4).
  const only = groups.some(g => g.id === select.pageUnit) ? select.pageUnit : undefined;
  const paged = groups.filter(g => only === undefined || g.id === only);
  const drawn = distinctOf(paged);
  const keys = new Set(drawn.map(e => e.key));
  const terms = searchTerms(select.words);
  return {
    ...rest,
    people: everyone.length,
    found: terms.length ? everyone.filter(e => nameHolds(e.name, terms)).length : everyone.length,
    allGroups: whole.map(g => ({ id: g.id, label: g.label, count: g.entities.length })),
    groups: paged,
    attention: roster.attention.filter(a => keys.has(a.key)),
    ...(lens && answer
      ? {
          lens: {
            ...answer,
            rows: drawn.flatMap(e => {
              const row = rowOf?.(e);
              return row ? [row] : [];
            }),
            summary: {
              capability: lens.capability,
              status: answer.status,
              ...(rowOf ? summaryOf(lens.view, everyone, rowOf) : noSummary(everyone.length)),
            },
          },
        }
      : {}),
  };
}
/** `POST /api/entities/:kind/rows`: one source about the entities named by Clew's key, those of the list only. */
export function entityRowsFor(roster: EntityRoster, keys: readonly string[], answer: EntityRows): EntityRows {
  const rowOf = rowsOf(roster, answer);
  if (!rowOf) return answer;
  const wanted = new Set(keys);
  return {
    ...answer,
    rows: distinctOf(roster.groups).flatMap(e => {
      const row = wanted.has(e.key) ? rowOf(e) : undefined;
      return row ? [row] : [];
    }),
  };
}
/** `POST /api/entities/:kind/summary`: a lens over everybody, or over one unit, as numbers. Undefined for no lens. */
export function entitySummaryFor(
  roster: EntityRoster,
  capability: string,
  group: string | undefined,
  answer: EntityRows,
): EntitySummary | undefined {
  const lens = lensOf(roster, capability);
  if (!lens) return undefined;
  const everyone = distinctOf(shownGroups(roster.groups, group));
  const rowOf = rowsOf(roster, answer);
  return {
    capability,
    status: answer.status,
    ...(rowOf ? summaryOf(lens.view, everyone, rowOf) : noSummary(everyone.length)),
  };
}
/** `POST /api/entities/:kind/match`: the entity whose row in a lens holds these values. Undefined for no lens. */
export function entityMatchFor(
  roster: EntityRoster,
  capability: string,
  fields: Readonly<Record<string, string>>,
  answer: EntityRows,
): EntityMatch | undefined {
  if (!lensOf(roster, capability)) return undefined;
  const row = answer.status === 'ok' ? matchedRow(answer.rows, fields) : undefined;
  if (!row) return {};
  const about = rowsByEntity(roster.kind, [row]);
  const entity = distinctOf(roster.groups).find(e => about(e));
  return entity ? { key: entity.key } : {};
}
