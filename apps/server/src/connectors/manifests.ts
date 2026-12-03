import { createHash } from 'node:crypto';
import type { ManifestDiff, ManifestLoss } from '@clew/contracts';
import { menuEligible, standsAlone } from '@clew/connectors';
import type { ConnectorManifest } from '@clew/connectors/protocol';

/**
 * Comparing manifests (D144): pure functions shared by the admin use cases, the boot loader, the reconciler and the
 * stores. A manifest is compared by content, never by its text, since a jsonb round trip reorders its keys.
 */

/** The same document whatever order its keys come back in from the store, so a jsonb round trip is not a change. */
export const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : v,
  );

/** A manifest's `uses` is a set, so its order is no change; the order of capabilities and areas is (`manifestDiff`). */
const comparable = (value: unknown): unknown =>
  isManifest(value) && Array.isArray(value.uses) ? { ...value, uses: [...value.uses].sort() } : value;

export const sameManifest = (a: unknown, b: unknown) =>
  canonical(comparable(a ?? null)) === canonical(comparable(b ?? null));

export const isManifest = (value: unknown): value is ConnectorManifest =>
  !!value && typeof value === 'object' && Array.isArray((value as ConnectorManifest).capabilities);

/**
 * The offer that waits for an administrator (D144): the manifest the service serves and since when, while it differs
 * from the approved one. An offer that came to equal the approved one waits for nothing.
 */
export const pendingOffer = (row: {
  manifest: unknown;
  offered: unknown;
  offeredAt: string | null;
  version: number;
  registrationId: string;
}): { manifest: ConnectorManifest; at: string; revision: string } | undefined =>
  isManifest(row.offered) && row.offeredAt && !sameManifest(row.manifest, row.offered)
    ? {
        manifest: row.offered,
        at: row.offeredAt,
        revision: createHash('sha256')
          .update(canonical([row.registrationId, row.version, row.offeredAt, row.offered]))
          .digest('hex'),
      }
    : undefined;

/** The top-level fields the diff names on their own lines; every other field that changed is listed in `fields`. */
const NAMED = new Set(['id', 'capabilities', 'areas', 'uses', 'delegation']);

/** The fields of two objects whose values differ, by name, sorted. */
const changedKeys = (before: object | undefined, after: object | undefined, skip: ReadonlySet<string> = new Set()) =>
  [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])]
    .filter(
      k =>
        !skip.has(k) &&
        !sameManifest(
          (before as Record<string, unknown> | undefined)?.[k],
          (after as Record<string, unknown> | undefined)?.[k],
        ),
    )
    .sort();

/**
 * What changed between the approved manifest and an offered one, as the review and the audit row show it: capabilities
 * and areas, each changed one with the fields that changed in it (a widened `scope` or `roles` is what an administrator
 * weighs), the other systems' reads the connector calls back as the person (`uses`), the audience whose token it is
 * handed (`delegation`), and every other field by name.
 */
export function manifestDiff(approved: ConnectorManifest | undefined, offered: ConnectorManifest): ManifestDiff {
  const names = (m?: ConnectorManifest) => new Set((m?.capabilities ?? []).map(c => c.name));
  const areas = (m?: ConnectorManifest) => new Set((m?.areas ?? []).map(a => a.id));
  const minus = <T>(a: Set<T>, b: Set<T>) => [...a].filter(x => !b.has(x));
  const before = names(approved),
    after = names(offered);
  const changed = [...after]
    .filter(n => before.has(n))
    .map(name => ({
      name,
      fields: changedKeys(
        approved!.capabilities.find(c => c.name === name),
        offered.capabilities.find(c => c.name === name),
      ),
    }))
    .filter(c => c.fields.length);
  const areasBefore = areas(approved),
    areasAfter = areas(offered);
  const areasChanged = [...areasAfter]
    .filter(id => areasBefore.has(id))
    .map(id => ({
      id,
      fields: changedKeys(
        approved!.areas.find(a => a.id === id),
        offered.areas.find(a => a.id === id),
      ),
    }))
    .filter(a => a.fields.length);
  const usesBefore = new Set(approved?.uses ?? []),
    usesAfter = new Set(offered.uses ?? []);
  const from = approved?.delegation?.audience ?? null,
    to = offered.delegation?.audience ?? null;
  // The capabilities and areas both manifests have, in another order: a change of what is drawn in which order, which
  // the review names, so an offer is never a review with nothing in it.
  const reordered = (a: string[], b: string[]) => a.join('\n') !== b.join('\n');
  const kept = <T>(list: T[], key: (x: T) => string, other: Set<string>) => list.map(key).filter(k => other.has(k));
  const fields = [
    ...changedKeys(approved, offered, NAMED),
    ...(reordered(
      kept(approved?.capabilities ?? [], c => c.name, after),
      kept(offered.capabilities, c => c.name, before),
    )
      ? ['capabilities']
      : []),
    ...(reordered(
      kept(approved?.areas ?? [], a => a.id, areasAfter),
      kept(offered.areas ?? [], a => a.id, areasBefore),
    )
      ? ['areas']
      : []),
  ].sort();
  return {
    added: minus(after, before),
    removed: minus(before, after),
    changed,
    areasAdded: minus(areasAfter, areasBefore),
    areasRemoved: minus(areasBefore, areasAfter),
    areasChanged,
    usesAdded: minus(usesAfter, usesBefore),
    usesRemoved: minus(usesBefore, usesAfter),
    ...(from !== to ? { delegation: { from, to } } : {}),
    fields,
    same: sameManifest(approved, offered),
  };
}

/**
 * What of a connector the offered manifest takes away that an audience entrance may point at (D165; the system design
 * for entrances, section 4), as the warning beside the offered change names it: a view that goes or would no longer
 * open without input, an action that goes or would no longer stand by itself, an area's figure whose area goes or that
 * is no longer declared, the connector's assistants when its assistants' list goes, and its tools when its tools
 * profile goes, or when it keeps them and stops serving documents (D166). Only what qualifies under the approved manifest: a thing that could not be placed before breaks
 * nothing now. Scope and roles are not losses: a narrower one still resolves for whoever it reaches.
 */
export function manifestLosses(approved: ConnectorManifest | undefined, offered: ConnectorManifest): ManifestLoss[] {
  if (!approved) return [];
  const losses: ManifestLoss[] = [];
  const next = new Map(offered.capabilities.map(c => [c.name, c]));
  for (const before of approved.capabilities) {
    const after = next.get(before.name);
    if (menuEligible(before) && !(after && menuEligible(after)))
      losses.push({ kind: 'view', capability: before.name, reason: after ? 'not-a-view' : 'removed' });
    if (standsAlone(before) && !(after && standsAlone(after)))
      losses.push({ kind: 'action', capability: before.name, reason: after ? 'not-standalone' : 'removed' });
  }
  const areas = new Map((offered.areas ?? []).map(a => [a.id, a]));
  for (const before of approved.areas ?? []) {
    if (!before.figure) continue;
    const after = areas.get(before.id);
    if (!after?.figure) losses.push({ kind: 'figure', area: before.id, reason: after ? 'no-figure' : 'removed' });
  }
  const lists = (m: ConnectorManifest) => !!m.assistants && m.capabilities.some(c => c.name === m.assistants!.list);
  if (lists(approved) && !lists(offered)) losses.push({ kind: 'assistant', reason: 'removed' });
  const hasTools = (m: ConnectorManifest) => !!m.tools && m.capabilities.some(c => c.name === m.tools!.list);
  if (hasTools(approved) && !hasTools(offered)) losses.push({ kind: 'tool', reason: 'removed' });
  // A manifest cannot say which of its tools answer a document (they are listed per person, D166 item 2): once it no
  // longer serves documents, every placed tool of it may stop working, and each is said so.
  else if (hasTools(approved) && approved.documents && !offered.documents)
    losses.push({ kind: 'tool', reason: 'no-documents' });
  return losses;
}

/** What the `connector.manifest` audit row says changed: the whole diff, every capability's and area's fields included. */
export const diffDetails = ({ same: _same, ...changes }: ManifestDiff): Record<string, unknown> => ({ ...changes });
