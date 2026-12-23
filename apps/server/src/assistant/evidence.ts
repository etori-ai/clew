import { EVIDENCE_INPUT_MAX, EVIDENCE_MAX, type EvidenceRead } from '@clew/contracts';

/**
 * What an answer rests on (`MessageMeta.evidence`; the product owner, 2026-12-21): the reads of its turn as the person
 * can open each of them again under the answer ("Underlag"). The turn records every read request as it is made and how
 * it ended (`turn.ts`); the entries are worked out here. Pure: no clock, no store, no registry.
 */

/** One read a turn asked for, as it was asked, and how it ended; `outcome` is absent while it runs. */
export interface EvidenceRequest {
  capability: string;
  /** The input as the read was asked with it: compared here and kept only for a read that can be opened again. */
  input: unknown;
  /** The capability declares its view (D38): only such a read is drawn again from its input, so only it keeps one. */
  declared: boolean;
  /**
   * A connected system made the read, over the connector protocol (D21): it is never told that a model reads, so what
   * it counts is what the person's own read counts. False for a read of Clew's own, made in process, and for one whose
   * connector cannot be told: its count is of what the assistant may have (`EvidenceRead.modelScope`, D122 item 4).
   */
  connected: boolean;
  /** How many rows it answered where it answers rows (as `TurnRead` counts them), or that it failed. */
  outcome?: { rows?: number } | { failed: true };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isPlain = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
/** A read asked without an input is asked with an empty one, as the server's runner runs it. */
const given = (input: unknown) => input ?? {};

/**
 * The request as it is compared: its capability and its input as JSON with every object's keys in order, so the same
 * request made with its keys in another order is the same request. Undefined when the input cannot be written as JSON:
 * such a request is the same as no other.
 */
function requestKey(capability: string, input: unknown): string | undefined {
  try {
    // As JSON first, which refuses a cycle at once; its keys are put in order on the plain copy it reads back.
    const json = JSON.stringify(given(input));
    if (json === undefined) return undefined;
    const sorted = JSON.stringify(JSON.parse(json), (_key, value: unknown) =>
      isRecord(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map(key => [key, value[key]]),
          )
        : value,
    );
    return `${capability}\u0000${sorted}`;
  } catch {
    return undefined;
  }
}

/**
 * The input an entry keeps, as JSON holds it: only of a read that declares its view, only a plain record, and only when
 * it is at most `EVIDENCE_INPUT_MAX` long as JSON. An empty input is kept as `{}`: the read is made again as it is.
 */
function keptInput(declared: boolean, input: unknown): Record<string, unknown> | undefined {
  const value = given(input);
  if (!declared || !isPlain(value)) return undefined;
  try {
    const json = JSON.stringify(value);
    return json.length <= EVIDENCE_INPUT_MAX ? (JSON.parse(json) as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What an answer rests on, from the read requests of its turn in the order they were made. One entry a request, in the
 * place it was first made; the same request made again (the same capability with the same input, whatever the order of
 * its keys) is that entry. A request that answered is its last answer, with that answer's count, its input where it is
 * kept, and `modelScope` unless a connected system made that answer; one that only failed says so, with its input where
 * it is kept and nothing else, so that the person can make that read again where it stands ("Läs igen"). A
 * failure never stands in for an answer of the same request, before it or after it, and two inputs of one capability
 * are two entries. A request still running has none. At most `max`, the first ones; when there are more, the request
 * `keep` names (the one the answer's view was read with) is among them.
 */
export function evidenceOf(
  requests: readonly EvidenceRequest[],
  keep?: { capability: string; input: unknown },
  max = EVIDENCE_MAX,
): EvidenceRead[] {
  const same = new Map<string, EvidenceRequest[]>();
  requests.forEach((request, index) => {
    // An input that cannot be compared is a request of its own.
    const key = requestKey(request.capability, request.input) ?? `\u0001${index}`;
    same.set(key, [...(same.get(key) ?? []), request]);
  });
  const entries: Array<{ key: string; read: EvidenceRead }> = [];
  for (const [key, made] of same) {
    const answered = made.filter(r => r.outcome && !('failed' in r.outcome)).at(-1);
    if (answered) {
      const input = keptInput(answered.declared, answered.input);
      const rows = answered.outcome && 'rows' in answered.outcome ? answered.outcome.rows : undefined;
      entries.push({
        key,
        read: {
          capability: answered.capability,
          ...(input ? { input } : {}),
          ...(rows !== undefined ? { rows } : {}),
          ...(answered.connected ? {} : { modelScope: true as const }),
        },
      });
    } else {
      const failed = made.filter(r => r.outcome && 'failed' in r.outcome).at(-1);
      if (!failed) continue;
      // Its input is kept by the same rule as an answered read's, so the person can make that one read again.
      const input = keptInput(failed.declared, failed.input);
      entries.push({ key, read: { capability: failed.capability, ...(input ? { input } : {}), failed: true } });
    }
  }
  if (entries.length <= max) return entries.map(e => e.read);
  const kept = keep ? requestKey(keep.capability, keep.input) : undefined;
  const at = kept === undefined ? -1 : entries.findIndex(e => e.key === kept);
  return (at < max ? entries.slice(0, max) : [...entries.slice(0, max - 1), entries[at]!]).map(e => e.read);
}
