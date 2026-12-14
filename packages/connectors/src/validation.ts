import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import {
  ENTITY_KEYS_MAX,
  HOLDINGS_PER_ROW_MAX,
  HOLDINGS_ROWS_MAX,
  HOLDING_KINDS,
  rowsKey,
  type Ask,
} from '@clew/contracts';
import { menuProblem, viewProblem, type ViewSubject } from './views';
import { namedInputs, plainStringProperty } from './named';
import { INSTALLATION_PROFILES } from './protocol';

/** Rules shared by manifest preview, remote loading and in-process registration. No installation state. */
interface Descriptor {
  id: string;
  /** `core` for Clew's own connectors; a manifest says `passthrough` or `derived`. */
  kind?: string;
  capabilities: Array<
    ViewSubject & {
      model: boolean;
      follows?: string[];
      creates?: string;
      kinds?: unknown[];
      /** Either form (D97, D137): `{ entity, param?, page? }` or `{ record, params }`; flat here so the rules can say which is wrong. */
      about?: { entity?: string; param?: string; page?: unknown; record?: string; params?: Record<string, string> };
      person?: { param?: string; admits?: readonly string[]; ids?: boolean };
      unit?: { admits?: readonly string[]; identifiers?: readonly string[] };
      asks?: Ask[];
      effect?: string;
      undo?: { capability: string; minutes: number };
    }
  >;
  /** The reads Clew makes as the installation (D119); never capabilities. */
  installation?: Array<{ name: string; input: unknown; output: unknown }>;
  /** The settings an administrator fills in for the connector (D167). */
  settings?: Array<{ key: string; kind: string; belongsTo?: string }>;
  facts?: Array<{ kind: string; attributes: object }>;
  areas: Array<{ id: string; standing: string[] }>;
  documents?: unknown;
  /** The manifest names the capability in an object; a Connector carries its name. */
  header?: string | { capability: string };
  /** The assistants profile: the manifest names the listing read in an object; a Connector carries it beside `ask`. */
  assistants?: { list: string };
  /** The tools profile (D179): the manifest names three of its reads in an object; a Connector carries them beside the run's routes. */
  tools?: { list: string; describe: string; result: string };
  /** The workbench profile (D176 item 5): five of its reads, named in an object; a Connector carries them beside the two routes. */
  workbench?: { material: string; inspect: string; query: string; bars: string; lines: string };
  /** The protocol a remote connector's manifest is written to (D60); absent for Clew's own, which follow the current one. */
  protocol?: number;
}
/** A schema compiled: whether a value is valid. */
export type SchemaValidator = (value: unknown) => boolean;
/**
 * A compiler for one manifest's schemas, the loader's and the dry run's alike (CB-6). It is made per use and never kept:
 * Ajv holds every schema it compiles, so a compiler shared across manifests grew with each one. It registers no schema
 * by its `$id` (`addUsedSchema: false`), so two capabilities whose inputs carry the same `$id` compile apart, and it
 * compiles each schema object once, so the rules and the question of empty input share one compilation.
 */
export function schemaCompiler(): (schema: object) => SchemaValidator {
  const ajv = addFormats(new Ajv({ strict: false, addUsedSchema: false }));
  const compiled = new WeakMap<object, SchemaValidator>();
  return schema => {
    let validate = compiled.get(schema);
    if (!validate) {
      validate = ajv.compile(schema);
      compiled.set(schema, validate);
    }
    return validate;
  };
}
type Schema = { type?: unknown; properties?: Record<string, Schema>; items?: Schema; required?: unknown };
const asSchema = (value: unknown): Schema | undefined =>
  value && typeof value === 'object' ? (value as Schema) : undefined;
const requires = (schema: Schema | undefined, name: string) =>
  Array.isArray(schema?.required) && schema.required.includes(name);
/** The names whose shape a profile of the protocol fixes (D26, D35, D89, D96, D112, D123): none of them is about an entity. */
const PROFILES = ['search', 'fetch', 'errands', 'requests', 'talks', 'commitments', 'news'];

/** The view kinds that draw one record (D137 item 1): what an action may be about, never rows. */
const ONE_RECORD = ['record', 'detail', 'text', 'document'];
/**
 * Why a capability's record form of `about` (D137) may not be used, or undefined when it may. It belongs to a propose or
 * an execute; `record` names a read of this connector whose view draws one record; `params` maps at least one input
 * property of the action to an input property of that read; and the action requires nothing but what the record fills
 * and what it asks, so the record's page can start it with its own input and the person's answers.
 */
function recordAboutProblem(c: Descriptor['capabilities'][number], connector: Descriptor): string | undefined {
  const about = c.about!;
  if (about.entity !== undefined || about.param !== undefined || about.page !== undefined)
    return `Capability ${c.name}: about is either { entity, param } or { record, params }, never both (D97, D137).`;
  if (c.kind === 'read')
    return `Capability ${c.name}: a read is never about a record; about.record belongs to a propose or an execute (D137).`;
  const read = connector.capabilities.find(r => r.name === about.record);
  if (!read || read.kind !== 'read')
    return `Capability ${c.name}: about.record names ${about.record}, which is not a read of this connector (D137).`;
  if (!ONE_RECORD.includes(read.view?.kind ?? ''))
    return `Capability ${c.name}: about.record names ${about.record}, which ${read.view ? `answers ${read.view.kind === 'table' || read.view.kind === 'list' ? 'rows' : 'a ' + read.view.kind}` : 'declares no view'}; an action is about one record, a read whose view is record, detail, text or document (D137).`;
  const params = Object.entries(about.params ?? {});
  if (!params.length)
    return `Capability ${c.name}: about.params maps nothing; name the input properties the record fills, at least one (D137).`;
  const input = asSchema(c.input);
  const own = params.find(([property]) => !input?.properties?.[property]);
  if (own) return `Capability ${c.name}: about.params maps ${own[0]}, which is not a property of its input (D137).`;
  const theirs = params.find(([, from]) => !asSchema(read.input)?.properties?.[from]);
  if (theirs)
    return `Capability ${c.name}: about.params fills ${theirs[0]} from ${theirs[1]}, which is not a property of the input of ${about.record} (D137).`;
  const required = Array.isArray(input?.required) ? (input.required as unknown[]) : [];
  const filled = new Set([...params.map(([property]) => property), ...(c.asks ?? []).map(a => a.property)]);
  const missing = required.find(r => !filled.has(r as string));
  if (missing !== undefined)
    return `Capability ${c.name}: an action about a record requires only what about.params fills and what it asks, so the record's page can start it; ${String(missing)} is neither (D137, D112).`;
  return undefined;
}
/**
 * Why a capability's `about` (D97) may not be used, or undefined when it may. A read is asked with `{ keys }`, at most
 * `ENTITY_KEYS_MAX` strings, and answers rows that each carry the string `key` they were asked with, drawn as a table or
 * list, never a tool. An action names the string input that takes one key, and requires nothing else, so it can be started
 * from the entity's menu without a question. A follower, a profile read and the header have shapes of their own and are
 * about nothing.
 */
function aboutProblem(
  c: Descriptor['capabilities'][number],
  connector: Descriptor,
  header?: string,
  assistants?: string,
) {
  const about = c.about!;
  if (c.follows)
    return `Capability ${c.name}: follows and about exclude each other; a follower answers for a fact (D97).`;
  const tools = [
    ...(connector.tools ? [connector.tools.list, connector.tools.describe, connector.tools.result] : []),
    ...(connector.workbench ? workbenchReads(connector.workbench) : []),
  ];
  if (
    c.kinds ||
    PROFILES.some(p => c.name === `${connector.id}.${p}`) ||
    c.name === header ||
    c.name === assistants ||
    tools.includes(c.name)
  )
    return `Capability ${c.name}: a profile read or the header has a shape of its own and cannot declare about (D97).`;
  if (about.record !== undefined || about.params !== undefined) return recordAboutProblem(c, connector);
  if (about.page !== undefined && connector.kind !== 'core')
    return `Capability ${c.name}: only Clew's own connectors name a page in about (D97).`;
  const input = asSchema(c.input);
  if (c.kind === 'read') {
    if (about.param !== undefined)
      return `Capability ${c.name}: a read about an entity takes its keys in keys and declares no param (D97).`;
    const keys = input?.properties?.keys as (Schema & { maxItems?: unknown }) | undefined;
    if (
      input?.type !== 'object' ||
      !requires(input, 'keys') ||
      keys?.type !== 'array' ||
      asSchema(keys.items)?.type !== 'string' ||
      typeof keys.maxItems !== 'number' ||
      keys.maxItems > ENTITY_KEYS_MAX
    )
      return `Capability ${c.name}: a read about an entity takes { keys }, a required array of strings with maxItems at most ${ENTITY_KEYS_MAX} (D97).`;
    if (c.view?.kind !== 'table' && c.view?.kind !== 'list')
      return `Capability ${c.name}: a read about an entity declares a table or list view (D97).`;
    const rows = rowsKey(c.view)!;
    const items = asSchema(asSchema(c.output)?.properties?.[rows]?.items);
    if (
      asSchema(c.output)?.properties?.[rows]?.type !== 'array' ||
      !requires(items, 'key') ||
      asSchema(items?.properties?.key)?.type !== 'string'
    )
      return `Capability ${c.name}: a read about an entity answers each row with the key it was asked with; its output ${rows} must be an array whose items require a string key (D97).`;
    if (c.model) return `Capability ${c.name}: a read about an entity is never a tool; declare model: false (D97).`;
    return undefined;
  }
  if (about.param === undefined || asSchema(input?.properties?.[about.param])?.type !== 'string')
    return `Capability ${c.name}: an action about an entity names in param a string property of its input that takes the key (D97).`;
  // The entity's menu starts the action with the key (D97, D8); anything else it requires, the person is asked (D112).
  const required = Array.isArray(input?.required) ? (input.required as unknown[]) : [];
  const asked = new Set((c.asks ?? []).map(a => a.property));
  if (!required.includes(about.param) || required.some(r => r !== about.param && !asked.has(r as string)))
    return `Capability ${c.name}: an action about an entity requires ${about.param} and otherwise only what it asks, so the entity's menu can start it with the key and the person's answers; anything more is optional with a default the source chooses (D97, D112).`;
  return undefined;
}

/**
 * Why a capability's `person` or `unit` (D117) may not be used, or undefined when it may. A capability about a person
 * has its key where `about` says and declares only `admits`; any other names in `param` a string property of its input
 * that takes one person's key. `unit` belongs to a capability about a unit, and `person` never does. Only Clew's own
 * connectors take a person by Clew's id (`ids`).
 */
function accessProblem(c: Descriptor['capabilities'][number], connector: Descriptor): string | undefined {
  if (c.unit && c.about?.entity !== 'unit')
    return `Capability ${c.name}: unit belongs to a capability about a unit; declare who it may be asked about in person (D117).`;
  // A type is matched exactly against what the directory pushed, so one written with space around it matches nothing.
  const padded = c.unit?.identifiers?.find(type => type !== type.trim() || /\p{Cc}/u.test(type));
  if (padded !== undefined)
    return `Capability ${c.name}: the unit identifier type ${JSON.stringify(padded)} must be spelled as the directory sends it, with no space at either end and no control character (D148).`;
  const person = c.person;
  if (!person) return undefined;
  if (c.about?.entity === 'unit')
    return `Capability ${c.name}: person is about people; a capability about a unit declares who it may be asked about in unit (D117).`;
  if (person.ids && connector.kind !== 'core')
    return `Capability ${c.name}: only Clew's own connectors take a person by Clew's id (D117).`;
  // A manifest cannot name it (the protocol's relations leave it out); an in-process connector of another kind may not
  // either, so the grant opens Clew's own competence reads and nothing else (D121 item 3).
  if (person.admits?.includes('registrar') && connector.kind !== 'core')
    return `Capability ${c.name}: only Clew's own connectors admit registrar (D121).`;
  if (c.about?.entity === 'person') {
    if (person.param !== undefined)
      return `Capability ${c.name}: a capability about a person takes its key in keys or about.param and declares no person.param (D117).`;
    return undefined;
  }
  if (person.param === undefined)
    return `Capability ${c.name}: person names no input; a capability not about a person names in person.param the input that takes the key (D117).`;
  return undefined;
}

/** Why an ask does not fit the property it names (D112), as the end of a sentence; undefined when it does. */
function fitProblem(ask: Ask, property: Schema & { format?: unknown; enum?: unknown }): string | undefined {
  const values = Array.isArray(property.enum) ? (property.enum as unknown[]) : undefined;
  const string = property.type === 'string' || (property.type === undefined && !!values);
  switch (ask.kind) {
    case 'meeting':
      return !string || values || (property.format !== undefined && property.format !== 'date-time')
        ? 'is a meeting, which takes a string property without enum (format date-time when it declares one)'
        : undefined;
    case 'date':
      return !string || values || (property.format !== undefined && property.format !== 'date')
        ? 'is a date, which takes a string property without enum (format date when it declares one)'
        : undefined;
    case 'text':
    case 'long-text':
      return !string || values || property.format !== undefined
        ? `is ${ask.kind}, which takes a string property without enum or format`
        : undefined;
    case 'choice': {
      const offered = ask.options.map(o => o.value);
      return !string ||
        !values ||
        new Set(offered).size !== offered.length ||
        offered.length !== values.length ||
        values.some(v => !offered.includes(v as string))
        ? "is a choice, whose options name every value of the property's enum once"
        : undefined;
    }
  }
}
/**
 * Why a text ask's `search` (D163) may not be used, as the end of a sentence: it names a read of the same connector that
 * is about nobody, is never offered to the model and takes the query and nothing else.
 */
function searchProblem(ask: Ask, connector: Descriptor): string | undefined {
  if (ask.kind !== 'text' || ask.search === undefined) return undefined;
  const read = connector.capabilities.find(r => r.name === ask.search);
  if (!read || read.kind !== 'read') return `names ${ask.search}, which is not a read of this connector`;
  if (read.model) return `${ask.search} is offered to the model; a search read declares model: false`;
  const input = asSchema(read.input);
  const properties = Object.keys(input?.properties ?? {});
  if (
    read.about ||
    read.person ||
    read.unit ||
    properties.length !== 1 ||
    asSchema(input?.properties?.query)?.type !== 'string'
  )
    return `${ask.search} takes something else than { query }, a string`;
  return undefined;
}
/**
 * Why a capability's asks (D112) may not be used: an ask belongs to a propose or an execute that is not a follower; it
 * names a property of the input once, never the entity's key, of a type its kind takes; a property the input requires
 * is a required ask; and a text ask's search is a read of the same connector.
 */
function asksProblems(c: Descriptor['capabilities'][number], connector: Descriptor): string[] {
  if (!c.asks) return [];
  if (c.kind !== 'propose' && c.kind !== 'execute')
    return [`Capability ${c.name}: asks belong to a propose or an execute (D112).`];
  if (c.follows) return [`Capability ${c.name}: a follower is asked with a fact and asks the person nothing (D112).`];
  const input = asSchema(c.input);
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const ask of c.asks) {
    const name = ask.property;
    const property = asSchema(input?.properties?.[name]);
    if (seen.has(name)) problems.push(`Capability ${c.name}: ask "${name}" is asked twice (D112).`);
    else if (!property) problems.push(`Capability ${c.name}: ask "${name}" names no property of the input (D112).`);
    else if (c.about?.param === name)
      problems.push(`Capability ${c.name}: ask "${name}" names the input that takes the entity's key (D112).`);
    else if (c.about?.params && Object.prototype.hasOwnProperty.call(c.about.params, name))
      problems.push(`Capability ${c.name}: ask "${name}" names an input the record fills (D112, D137).`);
    else {
      const fit = fitProblem(ask, property);
      if (fit) problems.push(`Capability ${c.name}: ask "${name}" ${fit} (D112).`);
      if (requires(input, name) && !ask.required)
        problems.push(`Capability ${c.name}: ask "${name}" is optional, but the input requires ${name} (D112).`);
      const search = searchProblem(ask, connector);
      if (search) problems.push(`Capability ${c.name}: ask "${name}" search ${search} (D163).`);
    }
    seen.add(name);
  }
  return problems;
}
/** JSON with its keys in order: two schemas written alike compare alike. */
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([k, v]) => [k, canonical(v)]),
        )
      : value;
const sameSchema = (a: unknown, b: unknown) =>
  JSON.stringify(canonical(JSON.parse(JSON.stringify(a ?? {})))) ===
  JSON.stringify(canonical(JSON.parse(JSON.stringify(b ?? {}))));
/**
 * Why a capability's `effect` (D112) may not be used: it belongs to an execute and names a read of the same connector
 * that takes the same input and is never offered to the model. A read writes nothing by contract.
 */
function effectProblem(c: Descriptor['capabilities'][number], connector: Descriptor): string | undefined {
  if (c.kind !== 'execute') return `Capability ${c.name}: effect belongs to an execute (D112).`;
  const read = connector.capabilities.find(r => r.name === c.effect);
  if (!read || read.kind !== 'read')
    return `Capability ${c.name}: effect names ${c.effect}, which is not a read of this connector (D112).`;
  if (read.model)
    return `Capability ${c.name}: effect ${c.effect} is offered to the model; an effect read declares model: false (D112).`;
  if (!sameSchema(read.input, c.input))
    return `Capability ${c.name}: effect ${c.effect} takes another input than ${c.name}; it declares the same input schema (D112).`;
  return undefined;
}
/** The longest undo window a manifest may declare, in minutes: the protocol's bound on `undoMinutes`. */
const UNDO_MINUTES_MAX = 1440;
/**
 * Why a capability's `undo` (D176 item 8) may not be used: it belongs to an execute and names another execute of the
 * same connector, the one that takes the write back, for a whole number of minutes the protocol allows. Every problem
 * starts `undo` after the capability, so the dry run places it at the field.
 */
function undoProblem(
  c: Descriptor['capabilities'][number],
  connector: Pick<Descriptor, 'capabilities'>,
): string | undefined {
  const undo = c.undo!;
  if (c.kind !== 'execute') return `Capability ${c.name}: undo belongs to an execute (D176).`;
  if (undo.capability === c.name)
    return `Capability ${c.name}: undo names the execute itself; it names the execute of this connector that takes the write back (D176).`;
  const target = connector.capabilities.find(x => x.name === undo.capability);
  if (!target || target.kind !== 'execute')
    return `Capability ${c.name}: undo names ${undo.capability}, which is not an execute of this connector (D176).`;
  if (!Number.isInteger(undo.minutes) || undo.minutes < 1 || undo.minutes > UNDO_MINUTES_MAX)
    return `Capability ${c.name}: undo gives ${undo.minutes} minutes; it gives a whole number from 1 to ${UNDO_MINUTES_MAX} (D176).`;
  return undefined;
}
/**
 * The executes of a connector that declare their `undo` (D176 item 8), each with what it declares, in the manifest's
 * order: the actions an administrator may let Clew's assistant carry out alone ("Får utföras av assistenten"). One whose
 * declaration the loader refuses is never among them.
 */
export function undoableExecutes(
  connector: Pick<Descriptor, 'capabilities'>,
): Array<{ name: string; undo: { capability: string; minutes: number } }> {
  return connector.capabilities.flatMap(c =>
    c.undo && !undoProblem(c, connector) ? [{ name: c.name, undo: { ...c.undo } }] : [],
  );
}

/**
 * Why a view's `byKey` (D127) may not be used, or undefined when it may: the rows name their entity (`subject`), the read
 * opens without input, and `byKey` names another read of the same connector about that kind of entity, with a table or
 * list view, which answers the same rows asked by key.
 */
function byKeyProblem(c: Descriptor['capabilities'][number], connector: Descriptor): string | undefined {
  const view = c.view;
  if ((view?.kind !== 'table' && view?.kind !== 'list') || view.byKey === undefined) return undefined;
  if (!view.subject)
    return `Capability ${c.name}: byKey names the read about the entities the rows name; declare them in subject (D127).`;
  const required = asSchema(c.input)?.required;
  if (Array.isArray(required) && required.length)
    return `Capability ${c.name}: byKey stands for this read opened without input; a read that requires input cannot declare it (D127).`;
  const read = connector.capabilities.find(r => r.name === view.byKey);
  if (
    !read ||
    read.name === c.name ||
    read.kind !== 'read' ||
    read.about?.entity !== view.subject.entity ||
    (read.view?.kind !== 'table' && read.view?.kind !== 'list')
  )
    return `Capability ${c.name}: byKey names ${view.byKey}, which is not a read of this connector about a ${view.subject.entity} with a table or list view (D127).`;
  return undefined;
}

/** The properties a schema lists. */
const listed = (schema: Schema | undefined) => Object.keys(schema?.properties ?? {});
/** Whether a schema's `enum` or `const`, where it has one, stays within `allowed`. */
const within = (schema: (Schema & { enum?: unknown; const?: unknown }) | undefined, allowed: readonly unknown[]) =>
  !schema ||
  ((!Array.isArray(schema.enum) || schema.enum.every(v => allowed.includes(v))) &&
    (schema.const === undefined || allowed.includes(schema.const)));
/**
 * Why an installation read named `<id>.holdings` does not fit the holdings profile (D108 item 9, D119), at load: its
 * input takes `{ cursor? }` and nothing else, and its output is a HoldingsOutput with nothing more and bounds no wider.
 * Clew also validates every answer against the profile itself; this catches a declaration that could never fit.
 */
function holdingsProblems(read: { name: string; input: unknown; output: unknown }): string[] {
  const problems: string[] = [];
  const input = asSchema(read.input);
  if (
    input?.type !== 'object' ||
    listed(input).some(k => k !== 'cursor') ||
    (Array.isArray(input.required) && input.required.length > 0) ||
    (listed(input).includes('cursor') && !plainStringProperty(read.input, 'cursor'))
  )
    problems.push(
      `Installation read ${read.name}: the holdings profile takes { cursor? }, an object whose only property is an optional string cursor and which requires nothing (D119).`,
    );
  const output = asSchema(read.output);
  const rows = asSchema(output?.properties?.rows) as (Schema & { maxItems?: unknown }) | undefined;
  const row = asSchema(rows?.items);
  const held = asSchema(row?.properties?.holdings) as (Schema & { maxItems?: unknown }) | undefined;
  const holding = asSchema(held?.items);
  const reported = asSchema(output?.properties?.withdrawalsReported) as (Schema & { const?: unknown }) | undefined;
  if (
    output?.type !== 'object' ||
    !requires(output, 'rows') ||
    !requires(output, 'withdrawalsReported') ||
    listed(output).some(k => !['rows', 'next', 'withdrawalsReported'].includes(k)) ||
    !(reported?.type === 'boolean' || typeof reported?.const === 'boolean') ||
    (listed(output).includes('next') && asSchema(output.properties?.next)?.type !== 'string') ||
    rows?.type !== 'array' ||
    row?.type !== 'object' ||
    !requires(row, 'key') ||
    !requires(row, 'holdings') ||
    listed(row).some(k => !['key', 'holdings', 'partial'].includes(k)) ||
    asSchema(row.properties?.key)?.type !== 'string' ||
    held?.type !== 'array' ||
    holding?.type !== 'object' ||
    ['id', 'type', 'label', 'kind', 'issuedOn'].some(k => !requires(holding, k)) ||
    listed(holding).some(k => !['id', 'type', 'label', 'kind', 'issuedOn', 'expiresOn'].includes(k)) ||
    !within(asSchema(holding.properties?.kind), HOLDING_KINDS)
  )
    problems.push(
      `Installation read ${read.name}: the holdings profile answers a HoldingsOutput: rows (each a required string key and holdings, optionally partial), withdrawalsReported (a boolean) and optionally next (a string), each holding requiring id, type, label, kind (one of ${HOLDING_KINDS.join(', ')}) and issuedOn, optionally expiresOn, and nothing else (D119).`,
    );
  else if (
    typeof rows.maxItems !== 'number' ||
    rows.maxItems > HOLDINGS_ROWS_MAX ||
    typeof held.maxItems !== 'number' ||
    held.maxItems > HOLDINGS_PER_ROW_MAX
  )
    problems.push(
      `Installation read ${read.name}: a page of the holdings profile is bounded: rows declares maxItems at most ${HOLDINGS_ROWS_MAX} and holdings at most ${HOLDINGS_PER_ROW_MAX} (D119).`,
    );
  return problems;
}

export function connectorProblems(
  connector: Descriptor,
  compile: (schema: object) => unknown = schemaCompiler(),
): string[] {
  const problems: string[] = [],
    names = new Set<string>(),
    facts = new Set<string>(),
    areas = new Set<string>();
  const header = typeof connector.header === 'string' ? connector.header : connector.header?.capability;
  const schemaProblem = (label: string, schema: object) => {
    try {
      compile(schema);
    } catch (error) {
      problems.push(`${label}: ${error instanceof Error ? error.message : 'Invalid JSON Schema.'}`);
    }
  };
  for (const c of connector.capabilities) {
    if (!c.name.startsWith(connector.id + '.'))
      problems.push(`Capability ${c.name} must be prefixed with ${connector.id}.`);
    if (names.has(c.name)) problems.push(`Capability ${c.name} is already registered.`);
    names.add(c.name);
    if (c.kind === 'execute' && c.model)
      problems.push(`Capability ${c.name}: execute capabilities are never tools (D8).`);
    const view = viewProblem(c, connector.capabilities);
    if (view) problems.push(`Capability ${view} (D38).`);
    const byKey = byKeyProblem(c, connector);
    if (byKey) problems.push(byKey);
    const menu = menuProblem(c);
    if (menu) problems.push(`Capability ${menu} (D40).`);
    if ((c.view?.kind === 'document' || (c.view?.kind === 'record' && c.view.document)) && !connector.documents)
      problems.push(`Capability ${c.name}: document views require the connector's documents transport.`);
    if (c.review) {
      const read = connector.capabilities.find(r => r.name === c.review);
      if (
        c.kind !== 'execute' ||
        !read ||
        read.kind !== 'read' ||
        !(read.view?.kind === 'document' || (read.view?.kind === 'record' && read.view.document))
      )
        problems.push(`Capability ${c.name}: review must name a document read of the same connector.`);
    }
    if (c.follows && c.kind !== 'propose')
      problems.push(`Capability ${c.name}: only a propose can follow a fact (D55).`);
    if (c.creates && !connector.facts?.some(f => f.kind === c.creates))
      problems.push(`Capability ${c.name} creates ${c.creates}, which ${connector.id} does not declare (D55).`);
    if (c.about) {
      const about = aboutProblem(c, connector, header, connector.assistants?.list);
      if (about) problems.push(about);
    }
    const access = accessProblem(c, connector);
    if (access) problems.push(access);
    problems.push(...asksProblems(c, connector));
    if (c.effect !== undefined) {
      const effect = effectProblem(c, connector);
      if (effect) problems.push(effect);
    }
    if (c.undo !== undefined) {
      const undo = undoProblem(c, connector);
      if (undo) problems.push(undo);
    }
    schemaProblem(`Capability ${c.name} input`, c.input as object);
    schemaProblem(`Capability ${c.name} output`, c.output as object);
  }
  // Every input that names a person or a unit, declared or not, is a plain string property (D117), so what the loader
  // let in is what the registry resolves: never an array, an object or a property the schema does not list.
  for (const [name, inputs] of namedInputs(connector)) {
    const c = connector.capabilities.find(x => x.name === name)!;
    for (const param of inputs.params)
      if (!plainStringProperty(c.input, param))
        problems.push(
          `Capability ${name}: ${param} names a ${inputs.entity}, so it must be a plain string property of the input: listed under properties with type string, in an object schema without allOf, anyOf, oneOf or patternProperties (D117).`,
        );
  }
  // The reads Clew makes as the installation (D119): a profile Clew knows, named for this connector, unique across both
  // lists, of the profile's shape.
  const installation = connector.installation ?? [];
  for (const read of installation) {
    if (names.has(read.name)) problems.push(`Capability ${read.name} is already registered.`);
    names.add(read.name);
    const profile = read.name.startsWith(connector.id + '.') ? read.name.slice(connector.id.length + 1) : undefined;
    if (!profile || !(INSTALLATION_PROFILES as readonly string[]).includes(profile)) {
      problems.push(
        `Installation read ${read.name}: Clew reads only its profiles as the installation, named for this connector: ${INSTALLATION_PROFILES.map(p => `${connector.id}.${p}`).join(', ')} (D119).`,
      );
      continue;
    }
    schemaProblem(`Installation read ${read.name} input`, read.input as object);
    schemaProblem(`Installation read ${read.name} output`, read.output as object);
    if (profile === 'holdings') problems.push(...holdingsProblems(read));
  }
  for (const f of connector.facts ?? []) {
    if (!f.kind.startsWith(connector.id + ':'))
      problems.push(`Fact ${f.kind} must be prefixed with ${connector.id}: (D55).`);
    if (facts.has(f.kind)) problems.push(`Fact ${f.kind} is declared twice.`);
    facts.add(f.kind);
    schemaProblem(`Fact ${f.kind} attributes`, f.attributes);
  }
  for (const a of connector.areas) {
    if (areas.has(a.id)) problems.push(`Area ${a.id} is declared twice.`);
    areas.add(a.id);
    for (const s of a.standing)
      if (!names.has(s)) problems.push(`Area ${a.id} lists unknown standing capability ${s}.`);
  }
  // The settings an administrator fills in (D167): each key once, and a secret's address one of the manifest's own.
  const settings = new Map<string, string>();
  for (const setting of connector.settings ?? []) {
    if (settings.has(setting.key)) problems.push(`Setting ${setting.key} is declared twice (D167).`);
    settings.set(setting.key, setting.kind);
  }
  for (const setting of connector.settings ?? []) {
    if (setting.belongsTo === undefined) continue;
    if (setting.kind !== 'secret') problems.push(`Setting ${setting.key}: only a secret belongs to an address (D167).`);
    else if (settings.get(setting.belongsTo) !== 'url')
      problems.push(
        `Setting ${setting.key}: belongsTo names ${setting.belongsTo}, which is not a url setting of this manifest (D167).`,
      );
  }
  // The shared header (D88): the capability it names must be one of the connector's reads that opens without a question.
  if (header) {
    const c = connector.capabilities.find(x => x.name === header);
    if (!c) problems.push(`Header names unknown capability ${header} (D88).`);
    else if (c.kind !== 'read') problems.push(`Header capability ${c.name} must be a read (D88).`);
    else if (menuProblem({ ...c, menu: { label: 'x', icon: 'link' }, view: c.view ?? { kind: 'text', body: 'x' } }))
      problems.push(`Header capability ${c.name} must take no input (D88).`);
  }
  // The assistants profile: the read it names lists whom the person may ask, as the person, without a question, and is
  // never a model tool: Clew's model neither picks an assistant of another system nor speaks to one.
  if (connector.assistants) {
    const list = connector.assistants.list;
    const c = connector.capabilities.find(x => x.name === list);
    if (!c) problems.push(`Assistants names unknown capability ${list}.`);
    else if (c.kind !== 'read') problems.push(`Assistants capability ${c.name} must be a read.`);
    else {
      if (c.model) problems.push(`Assistants capability ${c.name} is never a tool; declare model: false.`);
      if (menuProblem({ ...c, menu: { label: 'x', icon: 'link' }, view: c.view ?? { kind: 'text', body: 'x' } }))
        problems.push(`Assistants capability ${c.name} must take no input.`);
    }
  }
  problems.push(...toolsProblems(connector));
  problems.push(...workbenchProblems(connector, header));
  return problems;
}

/** The one input each of the tools profile's reads takes besides nothing (D179 item 2). */
const TOOLS_INPUT = { describe: 'tool', result: 'run' } as const;
/**
 * Why a manifest's `tools` (D179) may not be used: it names three different reads of this manifest, none of them ever
 * a tool of the model (Clew's model starts no run and reads no result, D179 item 6); `list` takes no input, and
 * `describe` and `result` take `{ tool }` and `{ run }`, a plain string each and nothing else required, and declare no
 * view, since their answers have shapes of their own that Clew checks against the profile.
 */
function toolsProblems(connector: Descriptor): string[] {
  const tools = connector.tools;
  if (!tools) return [];
  const problems: string[] = [];
  const named = new Map<string, string>();
  for (const which of ['list', 'describe', 'result'] as const) {
    const name = tools[which];
    const c = connector.capabilities.find(x => x.name === name);
    if (!c || c.kind !== 'read') {
      problems.push(`Tools ${which} names ${name}, which is not a read of this manifest (D179).`);
      continue;
    }
    if (named.has(name)) {
      problems.push(`Tools ${which} names ${name}, which tools.${named.get(name)} names too; name three reads (D179).`);
      continue;
    }
    named.set(name, which);
    if (c.model)
      problems.push(`Tools ${which} capability ${name} is never a tool of the model; declare model: false (D179).`);
    if (which === 'list') {
      if (menuProblem({ ...c, menu: { label: 'x', icon: 'link' }, view: c.view ?? { kind: 'text', body: 'x' } }))
        problems.push(`Tools list capability ${name} must take no input (D179).`);
      continue;
    }
    const property = TOOLS_INPUT[which];
    const required = asSchema(c.input)?.required;
    if (!plainStringProperty(c.input, property) || (Array.isArray(required) && required.some(r => r !== property)))
      problems.push(
        `Tools ${which} capability ${name} takes { ${property} }: a plain string property ${property} of an object input that requires nothing else (D179).`,
      );
    if (c.view) problems.push(`Tools ${which} capability ${name} has a shape of its own and declares no view (D179).`);
  }
  return problems;
}

export type ProfileReads = Pick<Descriptor, 'tools' | 'workbench'>;
/** The five reads of the workbench profile (D176 item 5), in the order a manifest names them. */
export const WORKBENCH_READS = ['material', 'inspect', 'query', 'bars', 'lines'] as const;
export type WorkbenchRead = (typeof WORKBENCH_READS)[number];
/** The names of a workbench profile's five reads. */
export const workbenchReads = (workbench: Record<WorkbenchRead, string>) =>
  WORKBENCH_READS.map(which => workbench[which]);
/** The chart each of the profile's two drawn reads declares (D176 item 5): the same query drawn as bars or as lines. */
const WORKBENCH_CHARTS = { bars: 'bar', lines: 'line' } as const;
/**
 * Why a manifest's `workbench` (D176 item 5) may not be used: it names five different reads of this manifest, none of
 * them a read with a shape of its own elsewhere (a profile's name, the header, the assistants' or the tools' reads) and
 * none of them a tool of the model, since Clew's assistant reaches them through its own tools and never shows a
 * reference. `material`, `inspect` and `query` declare no view, since their answers have shapes of their own that Clew
 * checks on every call; `bars` and `lines` declare a `series` view over the property `series`, with `chart: 'bar'` and
 * `chart: 'line'`, so a chart Clew drew under an answer is drawn again from the read.
 */
function workbenchProblems(connector: Descriptor, header: string | undefined): string[] {
  const workbench = connector.workbench;
  if (!workbench) return [];
  const problems: string[] = [];
  const named = new Map<string, string>();
  const elsewhere = new Set<string>([
    ...PROFILES.map(p => `${connector.id}.${p}`),
    ...(header ? [header] : []),
    ...(connector.assistants ? [connector.assistants.list] : []),
    ...(connector.tools ? [connector.tools.list, connector.tools.describe, connector.tools.result] : []),
  ]);
  for (const which of WORKBENCH_READS) {
    const name = workbench[which];
    const c = connector.capabilities.find(x => x.name === name);
    if (!c || c.kind !== 'read') {
      problems.push(`Workbench ${which} names ${name}, which is not a read of this manifest (D176).`);
      continue;
    }
    if (named.has(name)) {
      problems.push(
        `Workbench ${which} names ${name}, which workbench.${named.get(name)} names too; name five reads (D176).`,
      );
      continue;
    }
    named.set(name, which);
    if (elsewhere.has(name))
      problems.push(
        `Workbench ${which} names ${name}, which has a shape of its own elsewhere (a profile, the header, assistants or tools); name a read of the workbench's own (D176).`,
      );
    if (c.model)
      problems.push(
        `Workbench ${which} capability ${name} is reached only through Clew's workbench entry points; declare model: false (D176).`,
      );
    if (which === 'bars' || which === 'lines') {
      const chart = WORKBENCH_CHARTS[which];
      const view = c.view;
      if (view?.kind !== 'series' || view.body !== 'series' || view.chart !== chart)
        problems.push(
          `Workbench ${which} capability ${name} declares a series view over the property series with chart: '${chart}' (D176).`,
        );
    } else if (c.view)
      problems.push(`Workbench ${which} capability ${name} has a shape of its own and declares no view (D176).`);
  }
  return problems;
}
/**
 * The reads of a connector whose answers are rows, a `table` or a `list` view (D176 item 5): what an administrator may
 * let be handed to the workbench as a table when an answer is too long for a model ("Svar får räknas på"). A read a
 * profile gives a shape of its own and reaches only through its entry points is not one: the tools' three, the
 * workbench's five, the assistants' listing and the header's read. In the manifest's order.
 */
export function computableReads(
  connector: Pick<Descriptor, 'capabilities' | 'tools' | 'workbench' | 'assistants' | 'header'>,
): string[] {
  const header = typeof connector.header === 'string' ? connector.header : connector.header?.capability;
  const own = new Set<string>([
    ...(connector.tools ? [connector.tools.list, connector.tools.describe, connector.tools.result] : []),
    ...(connector.workbench ? workbenchReads(connector.workbench) : []),
    ...(connector.assistants ? [connector.assistants.list] : []),
    ...(header ? [header] : []),
  ]);
  return connector.capabilities
    .filter(c => c.kind === 'read' && (c.view?.kind === 'table' || c.view?.kind === 'list') && !own.has(c.name))
    .map(c => c.name);
}
