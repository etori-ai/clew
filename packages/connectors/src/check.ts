import type {
  Area,
  AuthenticatedContext,
  CheckFinding,
  CheckGroup,
  CheckItem,
  CheckLevel,
  CheckReport,
  EntityKind,
  Relation,
  Role,
} from '@clew/contracts';
import { aboutEntity, aboutRecord } from '@clew/contracts';
import {
  TOOL_POLL_MS,
  isToolDocuments,
  type SourceTool,
  type ToolDeclaration,
  type ToolField,
  type ToolProgress,
  type ToolResult,
  type ToolValue,
  type ToolValues,
} from '@clew/contracts/tools';
import {
  CapabilityError,
  InstallationReadError,
  ToolAnswerRefusedError,
  ToolChangedError,
  ToolRunError,
  installationReadText,
  type SourceErrorCode,
  Registry,
  UNKNOWN,
  actorOf,
  namedInputs,
  openGovernance,
  type Actor,
  type Clew,
  type NamedInputs,
  type RelationResolver,
} from './index';
import {
  failureCode,
  fetchManifest,
  handOverSettings,
  manifestFailure,
  remoteConnector,
  ScanRefused,
  type AssertionBinding,
  type FetchLike,
  type RemoteTransport,
  type TransportSettings,
} from './remote';
import {
  INSTALLATION_ROUTE,
  SETTINGS_REVISION_HEADER,
  SETTINGS_ROUTE,
  type AboutPlace,
  type ConnectorManifest,
} from './protocol';
import { menuRowOf, placesOf, rowsKey, viewRows, viewOutputProblem } from './views';

/**
 * The conformance check of a connector service (D21, D23): what `scripts/connector-check.ts` prints and what the admin
 * page runs as "Testa anslutning". It does what Clew's loader does and then exercises the connector as a manager and
 * as an employee. Signing is handed in (`assert` from Clew's authority, `assertForeign` for an invalid assertion)
 * so this package stays free of JWT libraries. The separate `key` is transport authentication only.
 *
 * Two readers, two results (D44-the-connector-check-reads-as-a-result-not-a-log): `findings` is the English log the CLI prints, answers included, for the person who
 * builds the connector. `items` is the Swedish account the administrator reads, one row per fact, with no answer in it:
 * an administrator sees structure, never people's data (D23).
 */
export interface CheckOptions {
  url: string;
  key?: string;
  id?: string;
  assert: (actor: Actor, chain?: string[], binding?: AssertionBinding) => Promise<string>;
  assertForeign: (actor: Actor) => Promise<string>;
  /**
   * The installation's own assertion (D119), for the reads the manifest declares under `installation`: the check reads
   * their first pages as Clew would. Absent, they are not read; a person's assertion on their route is probed either way.
   */
  assertInstallation?: (binding: AssertionBinding) => Promise<string>;
  /**
   * The values for the settings the manifest declares (D167), as Clew holds them or as the CLI was given them: the
   * check hands them over first, as Clew does, and every call after carries their revision. Without them, or while a
   * required one has no value, a connector that declares settings is checked no further than its manifest.
   */
  settings?: TransportSettings;
  fetch?: FetchLike;
  /** Validates `{}` against a capability's input schema with a real validator. Absent, a schema that lists `required` properties is taken to need input. */
  acceptsEmptyInput?: (schema: object) => boolean;
  /**
   * For the reads about an entity (D97): `keys` are asked in one batch, signed as `as`, a person who may see them
   * (the check's manager when absent, for whom every real key is out of scope). Without keys the rows are not checked;
   * an unknown key and the keys asked from another unit are checked anyway. `relations` is the installation's rule of
   * who may be asked about (D117), which the batch passes through as any call does and which tells the connector how
   * `as` stands to each key. With `as` and without `relations` (a test's harness) the check vouches for the keys given,
   * for `as` alone, under the first relation the read admits. Without `as` it vouches for nobody: the check's own
   * manager is no one's manager, so no real key is sent with a relation Clew would never give it. `as` is handed to the
   * registry as given: the CLI passes the person's whole context, as the refresh and a connector's callback do.
   */
  about?: { keys?: string[]; as?: Actor; relations?: RelationResolver };
  /**
   * How the check waits for its own run of a tool to end (D179 item 12): how often it asks for the state and for how
   * long at most. `TOOL_POLL_MS` and `TOOL_CHECK_WAIT_MS` unless a test says otherwise.
   */
  toolWait?: { pollMs?: number; limitMs?: number };
}
/** How long a read about an entity may take before Clew shows its section as not answering (D97 item 7, D75). */
export const ABOUT_BUDGET_MS = 1500;
/** A key no installation gives a person or a unit: an unknown key must be no row and no error. */
export const UNKNOWN_KEY = 'clew-check-unknown-key';
/** A read that needs input is not called by the check: its refusal of `{}` is the right answer, not a fault. This is the rule without a validator library. */
const listsNothingRequired = (schema: object) =>
  !((schema as { required?: unknown }).required as unknown[] | undefined)?.length;
/**
 * The check's people as the published actor says them (D149): a manager carries the units they lead in `leads`, which
 * is what a source reads to know them, and an employee carries none. The manager leads the unit they are employed on.
 */
export const CHECK_MANAGER: Actor = {
  id: 'check-manager',
  name: 'Kontroll Chef',
  unitId: 'unit-check',
  unitLabel: 'Kontrollenheten',
  role: 'manager',
  userName: 'check-manager',
  leads: [{ unitId: 'unit-check', unitLabel: 'Kontrollenheten' }],
};
export const CHECK_EMPLOYEE: Actor = {
  id: 'check-employee',
  name: 'Kontroll Medarbetare',
  unitId: 'unit-check',
  unitLabel: 'Kontrollenheten',
  role: 'employee',
  userName: 'check-employee',
};
/**
 * The check's manager as a person with two assignments (D135): manager on the check's unit and employee on a second
 * unit no installation has either. It shows that a source takes the actor's `assignments`; since no installation has
 * these units, it cannot show that the source keeps the two roles apart.
 */
export const CHECK_ASSIGNED: Actor = {
  ...CHECK_MANAGER,
  assignments: [
    { unitId: 'unit-check', unitLabel: 'Kontrollenheten', role: 'manager' },
    { unitId: 'unit-check-second', unitLabel: 'Andra kontrollenheten', role: 'employee' },
  ],
};
/**
 * The check's manager as someone employed on one unit who leads another (D149): `unitId` is the check's unit, where
 * they belong, and `leads` a unit no installation has either. `role` says only that the person is a manager and
 * `unitId` where they are employed, so a source that pairs the two answers this person for a unit that is somebody
 * else's to lead. It is sent to every connector with a scan: `leads` reaches them all, and the assignments only one
 * whose manifest takes them.
 */
export const CHECK_LEADS_ELSEWHERE: Actor = {
  ...CHECK_MANAGER,
  leads: [{ unitId: 'unit-check-led', unitLabel: 'Ledda kontrollenheten' }],
  assignments: [
    { unitId: 'unit-check', unitLabel: 'Kontrollenheten', role: 'employee' },
    { unitId: 'unit-check-led', unitLabel: 'Ledda kontrollenheten', role: 'manager' },
  ],
};
/**
 * One of the check's people in the fullest shape the server hands a person to the registry: the whole authenticated
 * context, provisioned groups and session fields included, as the refresh and a connector's callback do (a request
 * hands the published actor with the groups, `audiencedActorOf`). Either way only the published actor leaves the
 * process, so a connector that refuses anything more is reached as in production; a check with a bare actor would pass
 * a connector that then refuses every scan.
 */
export const asInProduction = (actor: Actor): AuthenticatedContext => ({
  ...actor,
  organisationId: 'check',
  principal: { id: 'person:' + actor.id, kind: 'person' },
  capabilities: [],
  groups: ['check-group'],
  authorizationVersion: 'check',
  sessionBinding: 'operator:connector-check',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'check' }),
});
/** The most listed tools the check reads the declaration of (D179 item 12): enough to find one out of bounds. */
export const TOOLS_DESCRIBED_MAX = 20;
/** How long the check waits for its own run of a tool to end, asking for its state as Clew does. */
export const TOOL_CHECK_WAIT_MS = 30_000;
/** A version no source publishes: a start with it must be refused `invalid`, and nothing run (D179 item 7). */
export const STALE_TOOL_VERSION = 'clew-check-stale-version';
/**
 * What the check answers a tool's required field with, to start one run of it (D179 item 12): a line, a date, the
 * smallest number the field takes, the first option. Optional fields are left out. A source that refuses these is
 * not failed for it; the runs are then not checked.
 */
function sampleValue(field: ToolField): ToolValue {
  switch (field.kind) {
    case 'text':
      return 'Kontroll';
    case 'long-text':
      return 'Kontroll från Clew.';
    case 'date':
      return new Date().toISOString().slice(0, 10);
    case 'number': {
      const { minimum, maximum, integer } = field;
      if (minimum !== undefined) return integer ? Math.ceil(minimum) : minimum;
      if (maximum !== undefined && maximum < 0) return integer ? Math.floor(maximum) : maximum;
      return 0;
    }
    case 'choice':
      return field.options[0]!.value;
    case 'choices':
      return [field.options[0]!.value];
    case 'list':
      return ['Kontroll'];
  }
}
const sampleValues = (declaration: ToolDeclaration): ToolValues =>
  Object.fromEntries(declaration.fields.filter(f => f.required).map(f => [f.name, sampleValue(f)]));
const UNAVAILABLE = /svarar inte just nu/;
const ROLE: Record<Role, string> = { manager: 'chef', employee: 'medarbetare' };
const VIEW: Record<NonNullable<ConnectorManifest['capabilities'][number]['view']>['kind'], string> = {
  table: 'tabell',
  list: 'lista',
  detail: 'detaljvy',
  text: 'text',
  document: 'dokument',
  record: 'post med underlag',
  metrics: 'nyckeltal',
  series: 'diagram och tabell',
  activity: 'historik',
};
/** An entity kind as the administrator reads it (D97): about "en person", out of scope "En person utanför…". */
const ENTITY: Record<EntityKind, { one: string; plural: string }> = {
  person: { one: 'person', plural: 'personer' },
  unit: { one: 'enhet', plural: 'enheter' },
};
/** How the caller stands to a person a capability is asked about (D117), in the administrator's words. */
const RELATION: Record<Relation, string> = {
  self: 'den inloggade själv',
  managed: 'den inloggades medarbetare',
  colleague: 'andra i organisationen',
  registrar: 'alla i organisationen för den med kompetenssökning',
  manages: 'enheter den inloggade är chef för',
  member: 'enheter den inloggade är placerad på',
  below: 'enheter vars chef rapporterar till den inloggade',
};
/** The relations a person-naming capability admits, in the order of the closed list. */
const relationWords = (admits: readonly Relation[]) => admits.map(r => RELATION[r]).join(' och ');
/**
 * Without the installation's rule (D117) the check vouches for the operator's keys alone, and only as the person the
 * operator named to sign the batch: their own user name as `self` when the capability admits it, any other key under the
 * first other relation it admits, a unit under the first it admits. Any other caller, and any key the operator did not
 * give, is no one's.
 */
const vouchedFor =
  (as: Actor, given: readonly string[]): RelationResolver =>
  async (actor, entity, keys, admits) => {
    if (actor.id !== as.id) return [];
    const fold = (k: string) => (entity === 'person' ? k.toLowerCase() : k);
    const known = new Set(given.map(fold));
    return keys.flatMap(asked => {
      if (!known.has(fold(asked))) return [];
      const own = entity === 'person' && !!actor.userName && fold(actor.userName) === fold(asked);
      const relation =
        entity === 'unit' ? admits[0] : own ? admits.find(r => r === 'self') : admits.find(r => r !== 'self');
      return relation ? [{ asked, key: asked, relation }] : [];
    });
  };
/** Nobody may be asked about by anyone: what the check signs without a person named to sign as. */
const vouchesForNobody: RelationResolver = async () => [];
/** Where a capability about an entity or a record would show (D97 item 2, D137 item 2), in the administrator's words. */
const PLACE: Record<AboutPlace, (entity: EntityKind) => string> = {
  menu: e => `i menyn för en ${ENTITY[e].one}`,
  section: e => `som avsnitt när en ${ENTITY[e].one} öppnas`,
  lens: () => 'som lins över listan',
  mark: () => 'som markering på raden',
  record: () => 'under rubriken på sidan för en post',
};
const worst = (a: CheckLevel, b: CheckLevel): CheckLevel =>
  a === 'fail' || b === 'fail' ? 'fail' : a === 'warn' || b === 'warn' ? 'warn' : 'ok';
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const who = (roles: Role[]) => roles.map(r => ROLE[r]).join(' och ');
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The check's result. Without `manifest`, the service's manifest could not be read, and `failure` says whether it did
 * not answer or answered with an error status (`unreachable`), or served one Clew does not load (`manifest-invalid`),
 * by the loader's rule (`manifestFailure`).
 */
export async function checkConnector(options: CheckOptions): Promise<
  CheckReport & {
    findings: CheckFinding[];
    manifest?: ConnectorManifest;
    failure?: 'unreachable' | 'manifest-invalid';
    /** Why a connector that declares settings was checked no further (D167): one is missing, or it refused them. */
    settings?: 'missing' | 'refused';
  }
> {
  const findings: CheckFinding[] = [];
  const items: CheckItem[] = [];
  const ok = (text: string) => findings.push({ level: 'ok', text });
  const warn = (text: string) => findings.push({ level: 'warn', text });
  const fail = (text: string) => findings.push({ level: 'fail', text });
  const item = (
    level: CheckLevel,
    group: CheckGroup,
    label: string,
    description?: string,
    capability?: string,
    cause?: string,
  ) =>
    items.push({
      level,
      group,
      label,
      ...(description ? { description } : {}),
      ...(capability ? { capability } : {}),
      ...(cause ? { cause } : {}),
    });
  const fetchImpl = options.fetch ?? fetch;
  const url = options.url.replace(/\/+$/, '');
  let manifest: ConnectorManifest;
  try {
    manifest = await fetchManifest(url, options.id, fetchImpl);
  } catch (error) {
    // A refused connection, a name that does not resolve and a certificate that does not hold all read "fetch failed":
    // the cause's code says which, and never its message, which can carry what the other end said.
    const said = (error as Error).message,
      code = failureCode(error);
    const message = code && !said.includes(code) ? `${said} (${code})` : said;
    fail('manifest: ' + message);
    item(
      'fail',
      'connection',
      'Systemets beskrivning kunde inte hämtas',
      'Adressen svarade inte, eller inte med en beskrivning i protokollets form.',
      undefined,
      message,
    );
    return { ok: false, items, findings, failure: manifestFailure(error) };
  }
  ok(
    `manifest valid: ${manifest.capabilities.length} capabilities, ${manifest.areas.length} areas, scan ${manifest.scan}`,
  );
  item(
    'ok',
    'connection',
    'Systemets beskrivning är giltig',
    `${count(manifest.capabilities.length, 'funktion', 'funktioner')}, ${count(manifest.areas.length, 'område', 'områden')}. ${manifest.scan ? 'Skickar ärenden.' : 'Skickar inga ärenden.'}`,
  );
  if (manifest.delegation) {
    warn(
      `delegation: acts as the person for audience "${manifest.delegation.audience}"; not verified by this check (it has no session), so a "denied" answer below is the expected one`,
    );
    item(
      'warn',
      'connection',
      'Agerar som personen',
      `Använder personens egen behörighet mot ${manifest.delegation.audience}. Kontrollen har ingen inloggning och kan inte pröva det, så nekade svar är väntade.`,
    );
  }
  const transport: RemoteTransport = {
    url,
    key: options.key,
    assert: options.assert,
    ...(options.assertInstallation ? { installation: options.assertInstallation } : {}),
    ...(manifest.settings?.length && options.settings ? { settings: options.settings } : {}),
    fetch: fetchImpl,
  };
  // The settings an administrator fills in (D167). First what the connector itself must refuse: a person on the
  // settings route, with a valid assertion bound to that very request. Then the values are handed over as Clew hands
  // them, since nothing else answers before they are applied.
  if (manifest.settings?.length) {
    const labels = manifest.settings.map(s => s.label).join(', ');
    try {
      const text = JSON.stringify({ revision: 'clew-check', values: {} });
      const r = await fetchImpl(url + SETTINGS_ROUTE, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: {
          'content-type': 'application/json',
          authorization:
            'Bearer ' + (await options.assert(actorOf(CHECK_MANAGER), [], { path: SETTINGS_ROUTE, body: text })),
          ...(options.key ? { 'x-clew-connector-key': options.key } : {}),
        },
        body: text,
      });
      await r.body?.cancel().catch(() => undefined);
      if (r.status === 401) {
        ok("settings: a person's assertion on /clew/settings is refused (401)");
        item(
          'ok',
          'connection',
          'Inställningar tas bara emot från Clew',
          'En persons anrop till inställningarna nekas.',
        );
      } else {
        fail(`settings: a person's assertion on /clew/settings answered ${r.status}, expected 401`);
        item(
          'fail',
          'connection',
          'Inställningar tas emot från fel avsändare',
          `En persons anrop till inställningarna fick svaret ${r.status}. Tjänsten ska svara 401.`,
        );
      }
    } catch (error) {
      fail(`settings: the person probe failed: ${(error as Error).message}`);
      item('fail', 'connection', 'Inställningarna kunde inte prövas', undefined, undefined, (error as Error).message);
    }
    const stopped = (settings: 'missing' | 'refused') => ({
      ok: !findings.some(f => f.level === 'fail'),
      items,
      findings,
      manifest,
      settings,
    });
    if (!options.assertInstallation) {
      warn('settings: not handed over; the check was given no installation signer, so calls below answer 428');
      item('warn', 'connection', 'Inställningar', 'Kontrollen kunde inte lämna över inställningarna.');
    } else if (!options.settings?.complete) {
      const required = manifest.settings.filter(s => s.required).map(s => s.key);
      warn(
        `settings: declares ${manifest.settings.map(s => s.key).join(', ')}; no value was given for every required one (${required.join(', ')}), so nothing else is checked`,
      );
      item(
        'warn',
        'connection',
        'Inställningar saknas',
        `Systemet behöver inställningar som inte är ifyllda: ${labels}. Fyll i dem under Inställningar; resten prövas när de finns.`,
      );
      return stopped('missing');
    } else {
      const answer = await handOverSettings(transport);
      if (answer.state === 'applied') {
        ok(`settings: ${Object.keys(options.settings.values()).length} values handed over and applied`);
        item('ok', 'connection', 'Inställningarna togs emot', `Systemet svarar med: ${labels}.`);
        // What the connector could not check is its warning to the administrator, in its own words (D167).
        for (const p of answer.problems) {
          warn(`settings: applied with a warning${p.key ? ' about ' + p.key : ''}: ${p.message}`);
          const label = manifest.settings.find(s => s.key === p.key)?.label;
          item('warn', 'connection', label ?? 'Inställningar', p.message);
        }
      } else if (answer.state === 'refused') {
        // The connector's own words about each setting are for the administrator who typed it; never a value (D167).
        fail(
          `settings: refused: ${answer.problems.map(p => (p.key ? p.key + ': ' : '') + p.message).join('; ') || 'no problem named'}`,
        );
        item(
          'fail',
          'connection',
          'Systemet tog inte emot inställningarna',
          answer.problems
            .map(p => {
              const label = manifest.settings!.find(s => s.key === p.key)?.label;
              return (label ? label + ': ' : '') + p.message;
            })
            .join(' ') || 'Systemet sade inte varför.',
        );
        return stopped('refused');
      } else {
        fail(
          answer.state === 'rejected'
            ? "settings: POST /clew/settings answered 401 to the installation's own assertion"
            : "settings: POST /clew/settings was not answered in the protocol's shape",
        );
        item(
          'fail',
          'connection',
          'Inställningarna kunde inte lämnas över',
          answer.state === 'rejected'
            ? 'Tjänsten nekade Clews eget anrop (401). Kontrollera nyckeln.'
            : 'Tjänsten svarade inte på överlämningen.',
        );
        return { ok: false, items, findings, manifest };
      }
    }
  }
  // The probes below that go past the transport name the settings' revision as every call of Clew's does (D167).
  const revision: Record<string, string> = transport.settings
    ? { [SETTINGS_REVISION_HEADER]: transport.settings.revision }
    : {};
  const remote = remoteConnector(manifest, transport);
  /** While the header is asked below, why it failed for that role: the header reports it, not as a refused draft. */
  let header: { problem?: string } | undefined;
  /** How many answers of the tools profile the registry refused (D179), each reported as a failure with its reason. */
  let toolsRefused = 0;
  const registry = new Registry({
    onRefused: (_id, topic, problem) => {
      if (header && topic === 'header') {
        header.problem = problem;
        return;
      }
      // The tools profile's own rows say what failed (D179 item 12); this is why, for the builder.
      if (topic === 'tools') {
        toolsRefused++;
        fail(`tools: ${problem}`);
        return;
      }
      // So do the workbench's (D176 item 5): the reason names the answer's shape, never a value of the material.
      if (topic === 'workbench') {
        fail(`workbench: ${problem}`);
        return;
      }
      if (topic.startsWith('figure:')) {
        fail(`${topic}: ${problem}`);
        item(
          'fail',
          'surfaces',
          'Nyckeltal',
          `Nyckeltalet för ${topic.slice(7)} kan inte vara en länk.`,
          undefined,
          problem,
        );
        return;
      }
      fail(`draft ${topic} refused: ${problem}`);
      item('fail', 'surfaces', 'Ärenden', `Ärendet ${topic} avvisades.`, undefined, problem);
    },
    relations:
      options.about?.relations ??
      (options.about?.as ? vouchedFor(options.about.as, options.about.keys ?? []) : vouchesForNobody),
  }).register(remote);
  registry.govern(manifest.id, openGovernance());
  /** The inputs that name a person or a unit, and what each capability admits (D117), as the registry reads them. */
  const named = namedInputs(remote);
  /**
   * A call straight to the service, past Clew's rule of who may be asked about (D117) and with no `about` claim: what the
   * connector does with a key Clew did not vouch for. Clew never sends one; the check does, to see the source's own
   * narrowing, which must answer it as no row.
   */
  const unvouched = (actor: Actor, name: string, input: unknown) =>
    remote.capabilities
      .find(x => x.name === name)!
      .run(actor, input, {
        chain: [name],
        call: async () => {
          throw new CapabilityError(UNKNOWN);
        },
      });
  /** What a capability that names a person or a unit admits (D117): a finding for the builder, a note for the administrator. */
  const admitted = (name: string, inputs: NamedInputs, row: { note(level: CheckLevel, text: string): void }) => {
    const where = [...(inputs.keys ? ['keys'] : []), ...inputs.params].join(', ');
    if (inputs.entity === 'unit') {
      if (inputs.declared)
        ok(`${name} names a unit in ${where}: Clew sends only ${inputs.admits.join(', ')} (unit.admits)`);
      else
        warn(
          `${name} names a unit in ${where} and declares no unit.admits, so Clew sends only the units the caller manages; declare what it admits`,
        );
      const words = relationWords(inputs.admits);
      if (inputs.declared) row.note('ok', `Clew frågar bara om ${words}.`);
      else row.note('warn', `Anger inte vilka enheter den gäller, så Clew frågar bara om ${words}.`);
    } else if (inputs.declared) {
      ok(`${name} names a person in ${where}: Clew sends only ${inputs.admits.join(', ')} (person.admits)`);
      row.note('ok', `Clew frågar bara om ${relationWords(inputs.admits)}.`);
    } else {
      warn(
        `${name} names a person in ${where} and declares no person.admits, so Clew sends only self and managed; declare what it admits`,
      );
      row.note('warn', `Anger inte vilka personer den gäller, så Clew frågar bara om ${relationWords(inputs.admits)}.`);
    }
  };
  // The check's two people with the whole context, as the refresh and a callback hand a person to the registry; only the
  // published actor leaves the process.
  const manager = asInProduction(CHECK_MANAGER),
    employee = asInProduction(CHECK_EMPLOYEE),
    people = [manager, employee];
  const accepts = options.acceptsEmptyInput ?? listsNothingRequired;
  /** What one capability came to, for the row the administrator reads: every finding about it folds into one sentence each. */
  type Row = {
    level: CheckLevel;
    answered: Role[];
    refused: Role[];
    notes: string[];
    note(level: CheckLevel, text: string): void;
  };
  const newRow = (): Row => ({
    level: 'ok',
    answered: [],
    refused: [],
    notes: [],
    note(level, text) {
      this.level = worst(this.level, level);
      if (!this.notes.includes(text)) this.notes.push(text);
    },
  });
  const rowText = (row: Row) => {
    const answered = row.answered.length
      ? `Svarar för ${who(row.answered)}${row.refused.length ? `, ${who(row.refused)} nekas som väntat` : ''}.`
      : row.refused.length
        ? `${sentence(who(row.refused))} nekas som väntat.`
        : '';
    return [answered, ...row.notes].filter(Boolean).join(' ');
  };
  /** A declared view (D38) against a real answer: the rows are where the view says, and no field is missing from every row. */
  const checkView = (c: ConnectorManifest['capabilities'][number], output: unknown, row: Row) => {
    const view = c.view;
    if (!view) return;
    if (
      view.kind === 'document' ||
      view.kind === 'record' ||
      view.kind === 'metrics' ||
      view.kind === 'series' ||
      view.kind === 'activity'
    ) {
      const problem = viewOutputProblem(view, output);
      if (problem) {
        fail(`${c.name}: invalid ${view.kind} payload`);
        row.note('fail', problem);
      } else {
        ok(`${c.name}: validated ${view.kind} view`);
        row.note('ok', `Visas som ${VIEW[view.kind]}.`);
      }
      return;
    }
    if (view.kind === 'text') {
      if (typeof (output as Record<string, unknown> | null)?.[view.body] === 'string') {
        ok(`${c.name}: view text drawn from "${view.body}"`);
        row.note('ok', 'Visas som text.');
      } else {
        fail(`${c.name}: view text expects a string at "${view.body}"`);
        row.note('fail', `Vyn väntar sig text i fältet "${view.body}".`);
      }
      return;
    }
    if (view.kind === 'detail') {
      if (output && typeof output === 'object' && !Array.isArray(output)) {
        ok(`${c.name}: view detail, ${view.fields.length} fields`);
        row.note('ok', `Visas som ${VIEW.detail} med ${view.fields.length} fält.`);
      } else {
        fail(`${c.name}: view detail expects one record`);
        row.note('fail', 'Vyn väntar sig en post.');
      }
      return;
    }
    const rows = viewRows(view, output);
    if (!rows) {
      fail(`${c.name}: view ${view.kind} expects an array of records at "${rowsKey(view)}"`);
      row.note('fail', `Vyn väntar sig en lista med poster i fältet "${rowsKey(view)}".`);
      return;
    }
    ok(`${c.name}: view ${view.kind} drawn from "${rowsKey(view)}", ${view.fields.length} fields`);
    row.note('ok', `Visas som ${VIEW[view.kind]} med ${view.fields.length} fält.`);
    const unseen = rows.length ? view.fields.filter(f => rows.every(r => r[f.key] === undefined)).map(f => f.key) : [];
    if (unseen.includes(view.title)) {
      fail(`${c.name}: no row has the view's title field "${view.title}"`);
      row.note('fail', `Ingen rad har vyns titelfält "${view.title}".`);
    } else if (unseen.length) {
      warn(`${c.name}: no row has ${unseen.map(k => `"${k}"`).join(', ')}; the column is drawn empty`);
      row.note('warn', `Ingen rad har ${unseen.map(k => `"${k}"`).join(', ')}, så kolumnen blir tom.`);
    }
  };
  type Declared = ConnectorManifest['capabilities'][number];
  const inRoles = (c: Declared) => people.filter(a => !c.scope.roles || c.scope.roles.includes(a.role));
  const rowsOf = (c: Declared, output: unknown) => (c.view ? (viewRows(c.view, output) ?? []) : []);
  /**
   * Whether a call was refused for want of the person's own token: a delegating connector's `denied` (its 403), which it
   * answers before it looks at what was asked. The check has no session and so no such token to send.
   */
  const withoutToken = (error: unknown) =>
    !!manifest.delegation && error instanceof CapabilityError && error.code === 'denied';
  /**
   * A call that should answer with no row, sent past the rule and without a claim: whether it did, refused, or answered
   * rows. `unasked` is a delegating connector refusing the check itself, which says nothing about the key.
   */
  const noRow = async (c: Declared, actor: Actor, keys: string[]) => {
    try {
      const rows = rowsOf(c, await unvouched(actor, c.name, { keys }));
      return rows.length ? { rows: rows.length } : { ok: true as const };
    } catch (error) {
      return withoutToken(error) ? { unasked: (error as Error).message } : { error: (error as Error).message };
    }
  };
  /**
   * A read about an entity (D97 item 7), asked as Clew asks it: a batch of keys answered one row per key, each row
   * carrying a key it was asked with, within the budget; an unknown key and keys asked from another unit are no row and
   * no error. The rows are checked only with the keys an operator gives, signed as a person who may see them.
   */
  const probeAboutRead = async (c: Declared, row: Row) => {
    const entity = aboutEntity(c.about)!.entity;
    const head = `${c.name} about ${entity}`;
    const actors = inRoles(c);
    const keys = [...new Set(options.about?.keys ?? [])];
    const as = options.about?.as ?? actors[0] ?? manager;
    if (!keys.length) {
      warn(`${head}, batch: no keys given; pass --keys (and --as a person who may see them) to check the rows`);
      row.note('warn', 'Inga nycklar gavs, så raderna är inte prövade.');
    } else {
      const started = Date.now();
      try {
        const output = await registry.run(as, c.name, { keys });
        const ms = Date.now() - started;
        const rows = rowsOf(c, output);
        const asked = new Set(keys.map(k => k.toLowerCase()));
        const keyOf = (r: Record<string, unknown>) => (typeof r.key === 'string' ? r.key.toLowerCase() : undefined);
        if (!row.answered.includes(as.role)) row.answered.push(as.role);
        if (rows.length) {
          ok(`${head}, batch: ${keys.length} keys asked, ${rows.length} rows, ${ms} ms (budget ${ABOUT_BUDGET_MS} ms)`);
          row.note('ok', `${count(keys.length, 'nyckel', 'nycklar')} gav ${count(rows.length, 'rad', 'rader')}.`);
        } else {
          warn(
            `${head}, batch: ${keys.length} keys asked, no row, ${ms} ms; sign --as a person who may see them to check the rows`,
          );
          row.note('warn', `${count(keys.length, 'nyckel', 'nycklar')} gav ingen rad, så raderna är inte prövade.`);
        }
        const strangers = rows.filter(r => !asked.has(keyOf(r) ?? ''));
        if (strangers.length) {
          fail(
            `${head}, key: ${strangers.length} rows carry a key that was not asked (${strangers.map(r => JSON.stringify(r.key)).join(', ')})`,
          );
          row.note('fail', 'En rad bär en nyckel som inte efterfrågades.');
        } else if (rows.length) ok(`${head}, key: every row carries a key it was asked with`);
        const seen = new Set<string>();
        const twice = rows.map(keyOf).filter(k => k !== undefined && (seen.has(k) || !seen.add(k)));
        if (twice.length) {
          fail(`${head}, one row per key: ${twice.length} keys answered more than once`);
          row.note('fail', 'Samma nyckel besvaras med flera rader.');
        } else if (rows.length) ok(`${head}, one row per key`);
        if (ms > ABOUT_BUDGET_MS) {
          warn(
            `${head}, budget: answered in ${ms} ms, over ${ABOUT_BUDGET_MS} ms; Clew shows the section as not answering`,
          );
          row.note('warn', `Svaret tog ${ms} ms, mer än ${ABOUT_BUDGET_MS} ms. Då visar Clew att källan inte svarade.`);
        }
        if (rows.length) checkView(c, output, row);
      } catch (error) {
        if (withoutToken(error)) {
          warn(
            `${head}, batch as ${as.userName ?? as.id}: refused without the person's token (${(error as Error).message}); the rows are not checked`,
          );
          row.note('warn', 'Nekas utan personens egen inloggning, så raderna är inte prövade.');
        } else {
          fail(`${head}, batch as ${as.userName ?? as.id}: ${(error as Error).message}`);
          row.note('fail', `Frågan med nycklarna gav fel: ${(error as Error).message}`);
        }
      }
    }
    // An unknown key, asked by the same person: no row and no error.
    const unknown = await noRow(c, as, [UNKNOWN_KEY]);
    if ('unasked' in unknown) {
      // The connector refused the check before it read the key: what it does with an unknown key, and with one out of
      // scope below, is the source's own narrowing for the person, which only a call with their token shows.
      ok(
        `${head}, unknown key: refused without the person's token, as a delegating connector should (${unknown.unasked})`,
      );
      row.note('ok', 'Nekas utan personens egen inloggning, som väntat.');
      return;
    }
    if ('ok' in unknown) {
      ok(`${head}, unknown key: no row, no error`);
      row.note('ok', 'En okänd nyckel ger ingen rad.');
    } else if ('error' in unknown) {
      fail(`${head}, unknown key: refused (${unknown.error}); answer an unknown key as no row`);
      row.note('fail', `En okänd nyckel ger fel i stället för ingen rad: ${unknown.error}`);
    } else {
      fail(`${head}, unknown key: answered ${unknown.rows} rows`);
      row.note('fail', 'En okänd nyckel ger en rad.');
    }
    // The same keys from a unit no installation has: every real key is out of scope for the check's own people.
    const outside = keys.length ? keys : [UNKNOWN_KEY];
    for (const actor of actors) {
      const result = await noRow(c, actor, outside);
      const who = `the check's ${actor.role} on ${actor.unitId}`;
      if ('ok' in result) {
        ok(
          `${head}, out of scope: ${keys.length ? `the ${keys.length} keys asked by ${who}` : `asked by ${who} (no keys given, so the key is synthetic)`}: no row, no error`,
        );
        if (!row.answered.includes(actor.role)) row.answered.push(actor.role);
      } else if ('unasked' in result) {
        ok(`${head}, out of scope: refused for ${who} without the person's token (${result.unasked})`);
      } else if ('error' in result) {
        fail(`${head}, out of scope: refused for ${who} (${result.error}); answer a key out of scope as no row`);
        row.note('fail', `En ${ENTITY[entity].one} utanför behörigheten ger fel i stället för ingen rad.`);
      } else {
        fail(`${head}, out of scope: ${who} was answered ${result.rows} rows`);
        row.note('fail', `En ${ENTITY[entity].one} utanför behörigheten besvaras med en rad.`);
      }
    }
    if (keys.length && !row.notes.some(n => n.includes('utanför behörigheten')))
      row.note('ok', `En ${ENTITY[entity].one} utanför behörigheten ger ingen rad.`);
  };
  /** An action about an entity (D97): the input takes the key in `param`, and a person decides, not the model. */
  const probeAboutAction = (c: Declared, row: Row) => {
    const { entity, param } = aboutEntity(c.about)!;
    const head = `${c.name} about ${entity}, ${c.kind}`;
    const input = (c.input as { properties?: Record<string, { type?: unknown }> }).properties;
    if (param && input?.[param]?.type === 'string') {
      ok(`${head}, input: takes ${param}`);
      row.note('ok', `Tar emot en ${ENTITY[entity].one} i "${param}".`);
    } else {
      fail(`${head}, input: param "${param ?? ''}" is not a string property of the input`);
      row.note('fail', `Fältet "${param ?? ''}" finns inte i indata.`);
    }
    offeredToModel(c, head, "an action in an entity's menu", row);
  };
  /** Whether the model is offered an action a person starts from an entity or a record: a warning when it is. */
  const offeredToModel = (c: Declared, head: string, where: string, row: Row) => {
    const offered = people.some(a => registry.tools(a).some(t => t.name === c.name));
    if (offered) {
      warn(`${head}, model tool: offered to the model; ${where} is a person's decision`);
      row.note('warn', 'Erbjuds till modellen som verktyg.');
    } else {
      ok(`${head}, model tool: not offered to the model`);
      row.note('ok', 'Erbjuds inte till modellen.');
    }
  };
  /**
   * An action about a record of one of the connector's reads (D137): the registry indexes it under that read, for the
   * check's people as their scopes allow, and the record fills what `params` maps. Neither the action nor the read is
   * called: the check has no record of its own to name, and an execute runs only after a human decision.
   */
  const probeRecordAction = (c: Declared, row: Row) => {
    const about = aboutRecord(c.about)!;
    const read = manifest.capabilities.find(r => r.name === about.record);
    const head = `${c.name} about a record of ${about.record}, ${c.kind}`;
    const mapped = Object.entries(about.params).map(([p, from]) => (p === from ? p : `${p} from ${from}`));
    const listed = inRoles(c).filter(a => registry.recordActions(a, about.record).some(x => x.name === c.name));
    if (listed.length) {
      ok(
        `${head}: listed on the record's page for ${listed.map(a => a.role).join(' and ')}; the record fills ${mapped.join(', ')}`,
      );
      row.note(
        'ok',
        `Visas på sidan för en post ur "${read?.title ?? about.record}", där ${Object.keys(about.params)
          .map(p => `"${p}"`)
          .join(', ')} fylls i från posten.`,
      );
    } else {
      fail(`${head}: not listed on the record's page for anyone the scopes of both admit`);
      row.note('fail', `Visas inte på sidan för en post ur "${read?.title ?? about.record}" för någon.`);
    }
    offeredToModel(c, head, "an action on a record's page", row);
  };
  /**
   * The tools profile (D179 item 12), as Clew uses it, through the registry's tools entry points: the listing for each
   * of the check's people in the profile's shape; the declaration of each tool listed, at most `TOOLS_DESCRIBED_MAX`,
   * inside the profile's bounds; and one run of one tool that takes no file, its required fields answered with the
   * check's samples. The tool is one that is not kept when one is listed, else one that is kept, either way preferring
   * one without a model. A start repeated with the same operation id gives the same run, and the same id from the
   * check's other person or with other values is refused and never answers the run; a start with a version that is not
   * the published one is refused `invalid` and runs nothing; the run answers `not-found` to the other person, its
   * state, its result and its document alike, and their release erases nothing; and once it is `done` (asked for
   * within a bounded time; a run that does not end in it is a note, not a failure) its result is in the profile's
   * shape and its document is served to its starter. A run that is not kept answers `not-found` once released: its
   * state, its result and its document. A kept run is released too, and the release must be answered 2xx, but it stays
   * in the source by design, so that case is skipped and the output says the run is left there. Every other run the
   * check learnt of is released, one whose answer Clew withheld included. What the answers hold stays out of the
   * administrator's rows (D23, D44).
   */
  async function probeTools(tools: NonNullable<ConnectorManifest['tools']>) {
    const label = 'Verktyg';
    const profile = remote.tools!;
    // A call straight to the service, as `unvouched` makes one: what the source itself answers, past the registry.
    const direct: Clew = {
      chain: [],
      call: async () => {
        throw new CapabilityError(UNKNOWN);
      },
    };
    const holds = (actor: Actor) => registry.toolSources(actor).some(s => s.connector === manifest.id);
    const listed = new Map<Actor, SourceTool[]>();
    for (const actor of people) {
      if (!holds(actor)) continue;
      const before = toolsRefused;
      try {
        const tools = await registry.toolListing(actor, manifest.id);
        listed.set(actor, tools);
        ok(`tools: the listing as ${actor.role} is a SourceToolsOutput with ${tools.length} tools`);
      } catch (error) {
        if (toolsRefused > before)
          item('fail', 'surfaces', label, `Listan över verktyg för ${ROLE[actor.role]} har inte protokollets form.`);
        else
          warn(`tools: the listing as ${actor.role} did not answer (${(error as Error).message}); not checked further`);
      }
    }
    if (listed.size)
      item(
        'ok',
        'surfaces',
        label,
        `Listar ${[...listed].map(([a, t]) => `${count(t.length, 'verktyg', 'verktyg')} för ${ROLE[a.role]}`).join(' och ')}.`,
      );
    // Each tool once, described as the first of the check's people who has it listed.
    const tried = new Map<string, Actor>();
    for (const [actor, listing] of listed) for (const t of listing) if (!tried.has(t.ref)) tried.set(t.ref, actor);
    if (!tried.size) {
      warn("tools: no tool is listed for the check's people, so no declaration or run is checked");
      item(
        'warn',
        'surfaces',
        label,
        'Inga verktyg listas för kontrollens personer, så beskrivningar och körningar är inte prövade.',
      );
      return;
    }
    if (tried.size > TOOLS_DESCRIBED_MAX)
      warn(`tools: ${tried.size} tools listed; the declarations of the first ${TOOLS_DESCRIBED_MAX} are read`);
    const accepted: Array<{ declaration: ToolDeclaration; actor: Actor }> = [];
    let refused = 0;
    for (const [ref, actor] of [...tried].slice(0, TOOLS_DESCRIBED_MAX)) {
      const before = toolsRefused;
      try {
        const declaration = await registry.toolDeclaration(actor, manifest.id, ref);
        accepted.push({ declaration, actor });
        ok(
          `tools: the declaration of ${ref} (version ${declaration.version}) is inside the bounds: ${declaration.fields.length} fields, ${declaration.files.length} file slots, answers ${declaration.answer.kind}`,
        );
      } catch (error) {
        refused++;
        // A declaration the registry refused was reported with its reason; anything else is said here.
        if (toolsRefused === before) fail(`tools: describing ${ref} as ${actor.role}: ${(error as Error).message}`);
      }
    }
    const described = accepted.length + refused;
    item(
      refused ? 'fail' : 'ok',
      'surfaces',
      label,
      refused
        ? `${refused} av ${count(described, 'beskrivning', 'beskrivningar')} av verktyg godtas inte av Clew.`
        : `${count(described, 'beskrivning', 'beskrivningar')} av verktyg lästa, alla inom protokollets gränser.`,
    );
    // One tool that takes no file: one that is not kept when there is one, so nothing stays behind, else one that is
    // kept; either way one without a model first.
    const runnable = accepted
      .filter(({ declaration: d }) => !d.files.some(s => s.required))
      .sort(
        (a, b) =>
          Number(a.declaration.kept) - Number(b.declaration.kept) ||
          Number(a.declaration.model) - Number(b.declaration.model),
      )[0];
    if (!runnable) {
      warn('tools: no tool the check can run (one that takes no file); starts, states and releases are not checked');
      item(
        'warn',
        'surfaces',
        label,
        'Inget verktyg kan köras av kontrollen utan att en fil skickas, så körningarna är inte prövade.',
      );
      return;
    }
    const { declaration, actor: runner } = runnable;
    const other = people.find(p => p !== runner)!;
    const ref = declaration.ref;
    const kept = declaration.kept;
    const values = sampleValues(declaration);
    const runRow = newRow();
    /** Every run the check learnt of and has not released, with who started it: released at the end as them. */
    const started = new Map<string, Actor>();
    const learnt = (error: unknown) => {
      if (error instanceof ToolAnswerRefusedError && error.run) started.set(error.run, runner);
    };
    const operationId = 'clew-check-' + crypto.randomUUID();
    ok(
      `tools: the check runs ${ref}, a tool that ${kept ? 'is kept (no tool that is not kept and takes no file is listed)' : 'is not kept'}, takes no file and ${declaration.model ? 'has' : 'has no'} model step`,
    );
    if (kept)
      runRow.note(
        'warn',
        'Kontrollen prövar ett verktyg som sparar sina körningar, eftersom inget verktyg som inte sparar dem listas.',
      );
    /** Whether a probe was answered `not-found`; else what it was answered. */
    const notFound = async (what: string, probe: () => Promise<unknown>) => {
      try {
        await probe();
        return `${what} was answered`;
      } catch (error) {
        return error instanceof CapabilityError && error.code === 'not-found'
          ? undefined
          : `${what} was answered ${error instanceof CapabilityError ? error.code : (error as Error).message}`;
      }
    };
    /** Whether a probe served no bytes: a document must not reach anyone but its starter, nor outlive its release. */
    const noBytes = async (what: string, probe: () => Promise<unknown>) => {
      try {
        await probe();
        return `${what} was served`;
      } catch {
        return undefined;
      }
    };
    const readResult = remote.capabilities.find(c => c.name === tools.result)!;
    try {
      let first;
      try {
        first = await registry.startTool(runner, manifest.id, { declaration, values, operationId });
      } catch (error) {
        learnt(error);
        if (error instanceof ToolRunError && error.code === 'invalid') {
          warn(`tools: ${ref} refused the check's sample values (${error.message}); its runs are not checked`);
          item(
            'warn',
            'surfaces',
            label,
            'Verktyget som kontrollen prövar godtog inte kontrollens svar, så körningarna är inte prövade.',
          );
        } else {
          fail(`tools: starting ${ref} as ${runner.role}: ${(error as Error).message}`);
          item('fail', 'surfaces', label, 'Kontrollen kunde inte starta en körning.');
        }
        return;
      }
      started.set(first.run, runner);
      ok(`tools: ${ref} started as ${runner.role}: ${first.state}`);
      try {
        const again = await registry.startTool(runner, manifest.id, { declaration, values, operationId });
        if (again.run === first.run) {
          ok('tools: a start repeated with the same operation id gave the same run');
          runRow.note('ok', 'En start som upprepas med samma id ger samma körning.');
        } else {
          started.set(again.run, runner);
          fail('tools: a start repeated with the same operation id gave another run');
          runRow.note('fail', 'En start som upprepas med samma id gav en ny körning.');
        }
      } catch (error) {
        learnt(error);
        fail(`tools: a start repeated with the same operation id: ${(error as Error).message}`);
        runRow.note('fail', 'En start som upprepas med samma id gav fel.');
      }
      // The same id from someone else, or with other values, is refused and never answers the run (D179 item 7).
      const repeats: Array<[string, Actor, () => Promise<{ run: string }>]> = [
        [
          "from the check's other person",
          other,
          () => profile.start(other, { tool: ref, version: declaration.version, values }, operationId, direct),
        ],
      ];
      const varied = declaration.fields.find(f => (f.kind === 'text' || f.kind === 'long-text') && f.required);
      if (varied)
        repeats.push([
          'with other values',
          runner,
          () =>
            profile.start(
              runner,
              { tool: ref, version: declaration.version, values: { ...values, [varied.name]: 'Kontroll, ändrad' } },
              operationId,
              direct,
            ),
        ]);
      for (const [how, by, repeat] of repeats)
        try {
          const answered = await repeat();
          if (answered.run !== first.run) started.set(answered.run, by);
          fail(
            `tools: the operation id of a start, repeated ${how}, was answered ${answered.run === first.run ? 'with the first run' : 'with a run'}; refuse it (invalid or not-found)`,
          );
          runRow.note(
            'fail',
            how.startsWith('from')
              ? 'Samma id från en annan person gav en körning.'
              : 'Samma id med andra svar gav en körning.',
          );
        } catch (error) {
          if (error instanceof CapabilityError && (error.code === 'invalid' || error.code === 'not-found')) {
            ok(`tools: the operation id of a start, repeated ${how}, is refused ${error.code}`);
            runRow.note(
              'ok',
              how.startsWith('from') ? 'Samma id från en annan person nekas.' : 'Samma id med andra svar nekas.',
            );
          } else {
            fail(
              `tools: the operation id of a start, repeated ${how}, was answered ${error instanceof CapabilityError ? error.code : (error as Error).message}; refuse it as invalid or not-found`,
            );
            runRow.note('fail', 'Ett upprepat id nekades inte som ogiltigt.');
          }
        }
      try {
        const stale = await registry.startTool(runner, manifest.id, {
          declaration: { ...declaration, version: STALE_TOOL_VERSION },
          values,
          operationId: 'clew-check-' + crypto.randomUUID(),
        });
        started.set(stale.run, runner);
        fail(
          `tools: a start with the version "${STALE_TOOL_VERSION}" ran; answer a version that is not the published one as invalid`,
        );
        runRow.note('fail', 'En start mot en annan version än den publicerade kördes.');
      } catch (error) {
        learnt(error);
        if (error instanceof ToolChangedError) {
          ok('tools: a start with a version that is not the published one is refused invalid, and nothing runs');
          runRow.note('ok', 'En start mot en äldre version av formuläret nekas.');
        } else {
          const code = error instanceof CapabilityError ? error.code : undefined;
          fail(
            `tools: a start with a stale version was answered ${code ?? (error as Error).message}, expected invalid`,
          );
          runRow.note('fail', 'En start mot en äldre version av formuläret nekades inte som ogiltig.');
        }
      }
      // The state is asked for as Clew asks for it, within a bounded time.
      const pollMs = options.toolWait?.pollMs ?? TOOL_POLL_MS;
      const limitMs = options.toolWait?.limitMs ?? TOOL_CHECK_WAIT_MS;
      let state = first.state;
      // How far the run said it had come (D179, amended 2026-12-03), answer by answer while it ran: each in shape and
      // only beside `running` (the transport refuses anything else), `done` never going down and `of` never changing.
      const progress: ToolProgress[] = [];
      let running = first.state === 'running' ? 1 : 0;
      if (first.state === 'running' && first.progress) progress.push(first.progress);
      let refusedState = false;
      for (const until = Date.now() + limitMs; state === 'running' && Date.now() < until;) {
        await new Promise(resolve => setTimeout(resolve, pollMs));
        try {
          const answered = await registry.toolState(runner, manifest.id, first.run);
          state = answered.state;
          if (answered.state === 'running') {
            running++;
            if (answered.progress) progress.push(answered.progress);
          }
        } catch (error) {
          if (!(error instanceof ToolAnswerRefusedError)) throw error;
          // Its reason is reported already (`onRefused`).
          runRow.note('fail', 'Ett svar om hur långt körningen kommit hade inte protokollets form.');
          refusedState = true;
          break;
        }
      }
      const back = progress.findIndex((p, i) => i > 0 && p.done < progress[i - 1]!.done);
      const resized = progress.findIndex((p, i) => i > 0 && p.of !== progress[i - 1]!.of);
      if (back > 0) {
        fail(
          `tools: the progress of the run of ${ref} went back from ${progress[back - 1]!.done} to ${progress[back]!.done} steps done; done never goes down`,
        );
        runRow.note('fail', 'Körningen sa att den kommit kortare än förut.');
      }
      if (resized > 0) {
        fail(
          `tools: the progress of the run of ${ref} changed its number of steps from ${progress[resized - 1]!.of} to ${progress[resized]!.of}; of does not change while the run goes on`,
        );
        runRow.note('fail', 'Körningen bytte antal steg medan den pågick.');
      }
      if (progress.length && back < 0 && resized < 0) {
        ok(
          `tools: the run of ${ref} said how far it had come in ${progress.length} of ${running} running answers, in shape and never going back`,
        );
        runRow.note('ok', 'Körningen säger hur långt den kommit, utan att gå bakåt.');
      } else if (!progress.length && running && !refusedState)
        ok(`tools: the run of ${ref} says nothing of how far it has come, which is allowed`);
      let result: ToolResult | undefined;
      if (refusedState) {
        warn(`tools: an answer about the run of ${ref} was refused; its result is not read`);
      } else if (state === 'running') {
        warn(`tools: the run of ${ref} did not end within ${limitMs / 1000} s; its result is not read`);
        runRow.note('warn', 'Körningen blev inte klar inom kontrollens tid, så resultatet är inte prövat.');
      } else if (state === 'done')
        try {
          result = await registry.toolResult(runner, manifest.id, { run: first.run, declaration });
          ok(
            `tools: the result of ${ref} is ${'text' in result ? 'text' : 'value' in result ? 'a value' : 'documents'}, as declared`,
          );
          runRow.note('ok', 'Resultatet har protokollets form.');
        } catch (error) {
          fail(`tools: the result of ${ref}: ${(error as Error).message}`);
          runRow.note('fail', 'Resultatet har inte protokollets form eller är inte det som utlovas.');
        }
      else warn(`tools: the check's run of ${ref} failed; its result is not read`);
      // The first document of a result of documents, as Clew asks for it: by its starter, through the document route.
      const bundle = result && isToolDocuments(result) ? result : undefined;
      const documentRequest = bundle && {
        capability: tools.result,
        input: { run: first.run },
        ref: first.run,
        revision: bundle.revision,
        document: bundle.documents[0]!.id,
        documentRevision: bundle.documents[0]!.revision,
      };
      if (bundle)
        try {
          await registry.toolDocument(runner, manifest.id, {
            run: first.run,
            revision: bundle.revision,
            document: bundle.documents[0]!.id,
            documentRevision: bundle.documents[0]!.revision,
            declaration,
          });
          ok(`tools: the document of the result of ${ref} is served to its starter, as described`);
          runRow.note('ok', 'Resultatets dokument hämtas av den som startade körningen.');
        } catch (error) {
          fail(`tools: the document of the result of ${ref}: ${(error as Error).message}`);
          runRow.note('fail', 'Resultatets dokument kunde inte hämtas.');
        }
      // The run as the check's other person, whom the source must answer as if it did not exist, and whose release
      // erases nothing.
      const leaks = (
        await Promise.all([
          notFound('its state', () => profile.state(other, first.run, direct)),
          notFound('its result', () => readResult.run(other, { run: first.run }, direct)),
          notFound('its release', () => profile.release(other, first.run, direct)),
          ...(documentRequest && remote.documents
            ? [noBytes('its document', () => remote.documents!(other, documentRequest, direct))]
            : []),
        ])
      ).filter((x): x is string => !!x);
      const survived = await notFound('the run', () => profile.state(runner, first.run, direct));
      if (leaks.length || !survived) {
        if (leaks.length)
          fail(
            `tools: another person asked about the run: ${leaks.join('; ')}; answer anyone but the starter not-found`,
          );
        if (!survived)
          fail(
            "tools: the run was gone after the check's other person released it; a release by anyone but the starter erases nothing",
          );
        runRow.note('fail', 'En annan person fick svar om körningen, eller kunde släppa den.');
      } else {
        ok(
          `tools: the run answers not-found to the check's other person, its state, its result${documentRequest ? ', its document' : ''} and its release alike, and their release erased nothing`,
        );
        runRow.note(
          'ok',
          'En annan persons körning finns inte för den personen, och den personen kan inte släppa den.',
        );
      }
      if (kept) {
        // A kept run stays in the source by design (D179 item 9): the release is sent and must be taken, but nothing
        // says the run is gone afterwards, so that case is not checked, and the check's run is left there.
        try {
          await profile.release(runner, first.run, direct);
          ok(`tools: the release of the kept run of ${ref} was answered 2xx`);
          runRow.note('ok', 'Att släppa en körning som sparas godtas.');
        } catch (error) {
          fail(`tools: releasing the kept run of ${ref}: ${(error as Error).message}; answer a release with 2xx`);
          runRow.note('fail', 'Körningen kunde inte släppas.');
        }
        started.delete(first.run);
        warn(
          `tools: skipped "a released run answers not-found": ${ref} is kept, so its runs stay in the source by design`,
        );
        warn(`tools: the check's run ${first.run} of the kept tool ${ref} stays in the source after the check`);
        runRow.note(
          'warn',
          'Att en släppt körning försvinner är inte prövat, eftersom verktyget sparar sina körningar. Kontrollens körning finns kvar i systemet.',
        );
      } else if (state === 'running' || refusedState) {
        // A run that is not kept is released all the same (below); whether a running run is erased then is not said.
        warn(`tools: skipped "a released run answers not-found": the run of ${ref} had not ended`);
        runRow.note('warn', 'Att en släppt körning försvinner är inte prövat, eftersom körningen inte blev klar.');
      } else
        try {
          await profile.release(runner, first.run, direct);
          started.delete(first.run);
          const after = (
            await Promise.all([
              notFound('its state', () => profile.state(runner, first.run, direct)),
              notFound('its result', () => readResult.run(runner, { run: first.run }, direct)),
              ...(documentRequest && remote.documents
                ? [noBytes('its document', () => remote.documents!(runner, documentRequest, direct))]
                : []),
            ])
          ).filter((x): x is string => !!x);
          if (after.length) {
            fail(
              `tools: after its release ${after.join('; ')}; a run that is not kept answers not-found once released`,
            );
            runRow.note('fail', 'En släppt körning som inte sparas finns kvar.');
          } else {
            ok(
              `tools: a released run that is not kept answers not-found: its state, its result${documentRequest ? ' and its document' : ''}`,
            );
            runRow.note('ok', 'En körning som inte sparas finns inte kvar när den har släppts.');
          }
        } catch (error) {
          fail(`tools: releasing the run of ${ref}: ${(error as Error).message}`);
          runRow.note('fail', 'Körningen kunde inte släppas.');
        }
    } catch (error) {
      fail(`tools: the runs of ${ref}: ${(error as Error).message}`);
      runRow.note('fail', `Körningarna kunde inte prövas.`);
    } finally {
      // Nothing the check learnt of is left behind where it can be released.
      for (const [run, by] of started) await profile.release(by, run, direct).catch(() => undefined);
      if (runRow.notes.length) item(runRow.level, 'surfaces', label, runRow.notes.join(' '));
    }
  }
  /**
   * The workbench profile (D176 item 5), as Clew uses it, through the registry's workbench entry points, as the first
   * of the check's people whose workbench the connector is, in a space of the check's own: a put of a CSV file of three
   * rows and two columns, answered with an item that names the bytes sent and has them; `material` listing it, and
   * listing nothing to the check's other person in the same space; a query that counts its rows; a release of the item;
   * and `material` no longer listing it. The space is released in the end whatever happened. What the answers hold
   * stays out of the administrator's rows.
   */
  async function probeWorkbench() {
    const label = 'Räknebordet';
    const holds = (actor: Actor) => registry.workbenchFor(actor)?.connector === manifest.id;
    const actor = people.find(holds);
    if (!actor) {
      warn("workbench: neither of the check's people has the workbench in their scope, so it is not checked");
      item('warn', 'surfaces', label, 'Ingen av kontrollens personer når räknebordet, så det är inte prövat.');
      return;
    }
    const space = crypto.randomUUID();
    const csv = new TextEncoder().encode('namn,antal\nA,1\nB,2\nC,3\n');
    const row = newRow();
    try {
      const put = await registry.putMaterial(actor, manifest.id, {
        space,
        kind: 'file',
        name: 'kontroll.csv',
        mediaType: 'text/csv',
        bytes: csv,
      });
      if (put.rows === 3 && put.columns === 2) {
        ok(`workbench: a CSV file of three rows put as ${actor.role} was taken: 3 rows, 2 columns, its bytes named`);
        row.note('ok', 'Tar emot en fil och räknar dess rader.');
      } else {
        fail(
          `workbench: a CSV file of three rows and two columns was answered with ${put.rows} rows and ${put.columns} columns`,
        );
        row.note('fail', 'Räknar fel rader eller kolumner i en fil.');
      }
      const listed = await registry.material(actor, manifest.id, space);
      if (listed.items.some(i => i.ref === put.ref)) ok('workbench: material lists the item put');
      else {
        fail('workbench: material does not list the item put');
        row.note('fail', 'Visar inte det som lämnats in.');
      }
      const other = people.find(a => a !== actor && holds(a));
      if (other) {
        const theirs = await registry.material(other, manifest.id, space);
        if (theirs.items.length) {
          fail(`workbench: material lists the ${actor.role}'s item to the ${other.role} in the same space`);
          row.note('fail', 'Visar en persons arbetsmaterial för en annan.');
        } else ok(`workbench: the space holds nothing for the ${other.role}`);
      }
      const counted = await registry.queryMaterial(actor, manifest.id, {
        space,
        item: put.ref,
        sql: 'SELECT count(*) AS n FROM t',
      });
      if ('problem' in counted) {
        fail('workbench: a query counting the rows of the item put answered a problem');
        row.note('fail', 'Kan inte svara på en enkel fråga om en fil.');
      } else if (counted.rows.length === 1 && Number(counted.rows[0]![0]) === 3)
        ok('workbench: a query counting the rows of the item put answered 3');
      else {
        fail('workbench: a query counting the rows of the item put did not answer one row of 3');
        row.note('fail', 'Svarar fel på en enkel fråga om en fil.');
      }
      await registry.releaseMaterial(actor, manifest.id, { space, item: put.ref });
      const after = await registry.material(actor, manifest.id, space);
      if (after.items.some(i => i.ref === put.ref)) {
        fail('workbench: material still lists an item that was released');
        row.note('fail', 'Arbetsmaterial finns kvar när det har tagits bort.');
      } else {
        ok('workbench: a released item is no longer listed');
        row.note('ok', 'Det som tas bort finns inte kvar.');
      }
    } catch (error) {
      fail(`workbench: ${(error as Error).message}`);
      row.note('fail', 'Räknebordet kunde inte prövas.');
    } finally {
      await registry.releaseMaterial(actor, manifest.id, { space }).catch(() => undefined);
      item(row.level, 'surfaces', label, row.notes.join(' '));
    }
  }
  /**
   * The reads the tools profile names: reached only through the registry's tools entry points (D179), checked below;
   * and the workbench's (D176 item 5), reached only through its entry points, checked with the workbench.
   */
  const profileReads = new Set(
    manifest.tools ? [manifest.tools.list, manifest.tools.describe, manifest.tools.result] : [],
  );
  const workbenchReads = new Set(manifest.workbench ? Object.values(manifest.workbench) : []);
  for (const c of manifest.capabilities) {
    if (profileReads.has(c.name)) {
      ok(`${c.name}: a read of the tools profile, reached only through it; checked with the tools`);
      item('ok', 'capabilities', c.title, 'Hör till verktygen och nås bara genom dem. Prövas under Verktyg.', c.name);
      continue;
    }
    if (workbenchReads.has(c.name)) {
      ok(`${c.name}: a read of the workbench, reached only through it; checked with the workbench`);
      item(
        'ok',
        'capabilities',
        c.title,
        'Hör till räknebordet och nås bara genom det. Prövas under Räknebordet.',
        c.name,
      );
      continue;
    }
    if (aboutRecord(c.about)) {
      const row = newRow();
      for (const actor of people.filter(a => !inRoles(c).includes(a)))
        try {
          await registry.run(actor, c.name, {});
          fail(`${c.name}: ${actor.role} is out of scope but the registry let the call through`);
          row.note('fail', `Anropet släpptes igenom för ${ROLE[actor.role]}, som inte ska få det.`);
        } catch {
          ok(`${c.name}: ${actor.role} refused by scope`);
          row.refused.push(actor.role);
        }
      if (c.kind === 'execute') ok(`${c.name}: execute, not a tool, not called by the check`);
      probeRecordAction(c, row);
      if (named.has(c.name)) admitted(c.name, named.get(c.name)!, row);
      item(row.level, 'capabilities', c.title, rowText(row), c.name);
      continue;
    }
    if (c.about) {
      const row = newRow();
      // The role scope still holds: a role outside it is refused before anything is asked.
      for (const actor of people.filter(a => !inRoles(c).includes(a)))
        try {
          await registry.run(actor, c.name, c.kind === 'read' ? { keys: [UNKNOWN_KEY] } : {});
          fail(`${c.name}: ${actor.role} is out of scope but the registry let the call through`);
          row.note('fail', `Anropet släpptes igenom för ${ROLE[actor.role]}, som inte ska få det.`);
        } catch {
          ok(`${c.name}: ${actor.role} refused by scope`);
          row.refused.push(actor.role);
        }
      if (c.kind === 'read') await probeAboutRead(c, row);
      else {
        if (c.kind === 'execute') ok(`${c.name}: execute, not a tool, not called by the check`);
        probeAboutAction(c, row);
      }
      if (named.has(c.name)) admitted(c.name, named.get(c.name)!, row);
      item(row.level, 'capabilities', c.title, rowText(row), c.name);
      continue;
    }
    if (c.kind === 'execute') {
      ok(`${c.name}: execute, not a tool, not called by the check`);
      const row = newRow();
      row.note('ok', 'Åtgärd som bara körs efter ett mänskligt beslut. Kontrollen anropar den inte.');
      if (named.has(c.name)) admitted(c.name, named.get(c.name)!, row);
      item(row.level, 'capabilities', c.title, rowText(row), c.name);
      continue;
    }
    const row = newRow();
    if (named.has(c.name)) admitted(c.name, named.get(c.name)!, row);
    for (const actor of people) {
      const allowed = !c.scope.roles || c.scope.roles.includes(actor.role);
      if (!allowed) {
        try {
          await registry.run(actor, c.name, {});
          fail(`${c.name}: ${actor.role} is out of scope but the registry let the call through`);
          row.note('fail', `Anropet släpptes igenom för ${ROLE[actor.role]}, som inte ska få det.`);
        } catch {
          ok(`${c.name}: ${actor.role} refused by scope`);
          row.refused.push(actor.role);
        }
        continue;
      }
      if (!accepts(c.input as object)) {
        ok(
          `${c.name}: needs input (${JSON.stringify(c.input)}), not called by the check${c.view ? `; view ${c.view.kind} declared, not exercised` : ''}`,
        );
        row.note(
          'ok',
          `Behöver indata, så kontrollen anropar den inte${c.view ? `. Vyn (${VIEW[c.view.kind]}) är inte prövad` : ''}.`,
        );
        break;
      }
      try {
        const output = await registry.run(actor, c.name, {});
        ok(`${c.name} as ${actor.role}: ${JSON.stringify(output).slice(0, 100)}`);
        row.answered.push(actor.role);
        if (actor === manager || c.scope.roles?.length === 1) checkView(c, output, row);
      } catch (error) {
        const m = (error as Error).message;
        // The header's read refusing a person (`denied`, its 403) is how a content system lists nothing for them (D88).
        if (c.name === manifest.header?.capability && error instanceof CapabilityError && error.code === 'denied') {
          ok(`${c.name} as ${actor.role}: denied, the header lists nothing for this person (${m})`);
          row.note('ok', `Listar inget för ${ROLE[actor.role]}, som då får Clews eget sidhuvud.`);
        } else if (manifest.delegation && error instanceof CapabilityError && error.code === 'denied') {
          // The check has no session, so no person's token to send, and a delegating connector refuses the person for
          // it, in whatever words: `denied`, which a remote connector's error keeps only with its 403 (`remote.ts`). A
          // 401 is the connector rejecting Clew's key or assertion, whatever its body says, and fails below.
          ok(`${c.name} as ${actor.role}: refused without the person's token, as a delegating connector should (${m})`);
          row.note('ok', 'Nekas utan personens egen inloggning, som väntat.');
        } else if (UNAVAILABLE.test(m)) {
          warn(
            `${c.name} as ${actor.role}: ${m} (a capability that calls back into Clew needs CLEW_URL and a running Clew)`,
          );
          row.note(
            'warn',
            `Svarar inte för ${ROLE[actor.role]}. En förmåga som anropar Clew behöver att Clew är igång.`,
          );
        } else {
          fail(`${c.name} as ${actor.role}: ${m}`);
          row.note('fail', `Fel för ${ROLE[actor.role]}: ${m}`);
        }
      }
    }
    item(row.level, 'capabilities', c.title, rowText(row), c.name);
  }
  // Where the capabilities about an entity would show (D97 item 2), one row per entity kind; an administrator still
  // chooses the lenses and columns.
  for (const entity of ['person', 'unit'] as const) {
    const about = manifest.capabilities.filter(c => aboutEntity(c.about)?.entity === entity);
    if (!about.length) continue;
    ok(`about ${entity}: ${about.map(c => `${c.name} (${placesOf(c).join(', ')})`).join('; ')}`);
    item(
      'ok',
      'surfaces',
      `Om ${ENTITY[entity].plural}`,
      about
        .map(
          c =>
            `${c.title} kan visas ${placesOf(c)
              .map(p => PLACE[p](entity))
              .join(', ')}.`,
        )
        .join(' '),
    );
  }
  // The actions about a record of a read (D137): on that record's page, one sentence each.
  const onRecords = manifest.capabilities.filter(c => aboutRecord(c.about));
  if (onRecords.length) {
    ok(`about a record: ${onRecords.map(c => `${c.name} (on ${aboutRecord(c.about)!.record})`).join('; ')}`);
    item(
      'ok',
      'surfaces',
      'Om poster',
      onRecords
        .map(c => {
          const read = manifest.capabilities.find(r => r.name === aboutRecord(c.about)!.record);
          return `${c.title} kan visas ${PLACE.record('person')} ur "${read?.title ?? aboutRecord(c.about)!.record}".`;
        })
        .join(' '),
    );
  }
  const tools = manifest.capabilities.map(c => ({ name: c.name, row: menuRowOf(c) })).filter(t => t.row);
  if (tools.length) {
    ok(
      `menu: ${tools.length} ${tools.length === 1 ? 'view' : 'views'} can be a tool in the menu when an administrator chooses it: ${tools.map(t => `"${t.row!.label}" (${t.name})`).join(', ')}`,
    );
    item(
      'ok',
      'surfaces',
      'Verktyg i menyn',
      `${tools.map(t => t.row!.label).join(', ')} kan väljas till menyn av en administratör.`,
    );
  }
  // The reads Clew makes as the installation (D119): the first pages as Clew reads them, and a person's assertion on
  // their route, which the connector itself must refuse. What the pages hold stays out (D23, D44): counts only.
  for (const read of manifest.installation ?? []) {
    const head = `${read.name} as the installation`;
    const row = newRow();
    if (!options.assertInstallation) {
      warn(`${head}: not read; the check was given no installation signer`);
      row.note('warn', 'Kontrollen kunde inte läsa som installationen.');
    } else
      try {
        const started = Date.now();
        const pages = [await registry.readHoldings(manifest.id)];
        if (pages[0]!.next) pages.push(await registry.readHoldings(manifest.id, pages[0]!.next));
        const ms = Date.now() - started;
        const keys = pages.flatMap(p => p.rows.map(r => r.key.toLowerCase()));
        const holdings = pages.reduce((n, p) => n + p.rows.reduce((m, r) => m + r.holdings.length, 0), 0);
        const partial = pages.reduce((n, p) => n + p.rows.filter(r => r.partial).length, 0);
        ok(
          `${head}: ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}, ${keys.length} rows, ${holdings} holdings, ${partial} partial, ${pages.at(-1)!.next ? 'more pages follow' : 'the last page reached'}, withdrawalsReported ${pages[0]!.withdrawalsReported}, ${ms} ms`,
        );
        row.note(
          'ok',
          `Svarar Clew som installationen: ${count(keys.length, 'konto', 'konton')} på ${count(pages.length, 'sida', 'sidor')}.`,
        );
        if (new Set(keys).size !== keys.length) {
          fail(`${head}: a key is answered twice across the pages read`);
          row.note('fail', 'Samma konto besvaras två gånger.');
        }
        if (pages[0]!.withdrawalsReported) {
          ok(`${head}: says a holding missing later was withdrawn`);
          row.note('ok', 'Säger när något har dragits tillbaka.');
        } else row.note('ok', 'Säger inte när något har dragits tillbaka, så Clew återkallar inget som saknas.');
      } catch (error) {
        // The kind and Clew's words for it; never the connector's own message (D91).
        const code: SourceErrorCode = error instanceof InstallationReadError ? error.code : 'unknown';
        fail(`${head}: the read failed (${code})`);
        row.note('fail', `Läsningen som installationen gav fel: ${installationReadText(code, manifest.source)}`);
      }
    // The connector itself must refuse a person on this route: a valid assertion, bound to this very request (its
    // route and body), of the check's manager. Clew never sends one there; a connector that answers it would answer
    // anyone it is handed.
    try {
      const text = JSON.stringify({ input: {} });
      const path = INSTALLATION_ROUTE + encodeURIComponent(read.name);
      const r = await fetchImpl(url + path, {
        method: 'POST',
        // As Clew calls it (CB-4): the registered address only, and the transport's time limit.
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: {
          'content-type': 'application/json',
          // Signed as Clew signs a person: the published actor, with the units they lead.
          authorization: 'Bearer ' + (await options.assert(actorOf(CHECK_MANAGER), [], { path, body: text })),
          ...(options.key ? { 'x-clew-connector-key': options.key } : {}),
          ...revision,
        },
        body: text,
      });
      // Only the status is read: the answer is left unread, whatever its size.
      await r.body?.cancel().catch(() => undefined);
      if (r.status === 401) {
        ok(`${head}: a person's assertion on its route is refused (401)`);
        row.note('ok', 'En persons anrop nekas.');
      } else {
        fail(`${head}: a person's assertion on its route answered ${r.status}, expected 401`);
        row.note('fail', `En persons anrop fick svaret ${r.status}. Tjänsten ska svara 401.`);
      }
    } catch (error) {
      fail(`${head}: the person probe failed: ${(error as Error).message}`);
      row.note('fail', `En persons anrop kunde inte prövas: ${(error as Error).message}`);
    }
    item(row.level, 'capabilities', read.title, rowText(row), read.name);
  }
  // A foreign/invalid signature must be refused by the connector itself, not only by Clew.
  const first = manifest.capabilities[0];
  if (first) {
    try {
      const r = await fetchImpl(url + '/clew/capabilities/' + first.name, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + (await options.assertForeign(actorOf(CHECK_MANAGER))),
          ...(options.key ? { 'x-clew-connector-key': options.key } : {}),
          ...revision,
        },
        body: JSON.stringify({ actor: actorOf(CHECK_MANAGER), input: {} }),
      });
      // Only the status is read: the answer is left unread, whatever its size.
      await r.body?.cancel().catch(() => undefined);
      if (r.status === 401) {
        ok('a call signed with another secret is refused (401)');
        item('ok', 'connection', 'Fel nyckel nekas', 'Ett anrop signerat med en annan nyckel avvisades av tjänsten.');
      } else {
        fail(`a call signed with another secret answered ${r.status}, expected 401`);
        item(
          'fail',
          'connection',
          'Fel nyckel släpps igenom',
          `Ett anrop signerat med en annan nyckel fick svaret ${r.status}. Tjänsten ska svara 401.`,
        );
      }
    } catch (error) {
      fail('wrong-secret probe: ' + (error as Error).message);
      item(
        'fail',
        'connection',
        'Fel nyckel kunde inte prövas',
        'Anropet med en annan nyckel fick inget svar.',
        undefined,
        (error as Error).message,
      );
    }
  }
  if (manifest.scan) {
    /**
     * A connector that acts as the person may check that person's token before it scans, and the check has none to
     * send: its 403 is then the expected answer, as for a capability above, and what it would have proposed is not
     * checked. Any other failure of a scan is one.
     */
    const scanWithoutToken = (error: unknown) => !!manifest.delegation && error instanceof ScanRefused;
    let unasked = false;
    const counts: string[] = [];
    // The topics each of the two got, for the check of a manager who leads another unit below.
    const topics = new Map<Role, Set<string>>();
    let same = true;
    for (const actor of people) {
      try {
        const drafts = await registry.scan(actor),
          twice = await registry.scan(actor);
        topics.set(actor.role, new Set(drafts.map(d => d.topic)));
        ok(
          `scan as ${actor.role}: ${drafts.length} drafts${drafts.length ? ' (' + drafts.map(d => d.topic).join(', ') + ')' : ''}`,
        );
        counts.push(`${drafts.length} för ${ROLE[actor.role]}`);
        if (JSON.stringify(drafts.map(d => d.topic)) !== JSON.stringify(twice.map(d => d.topic))) {
          fail('scan is not idempotent: topics differ between two runs');
          same = false;
        }
        for (const d of drafts)
          if (!manifest.areas.some(a => a.id === d.area)) {
            fail(`draft ${d.topic} names unknown area ${d.area}`);
            item(
              'fail',
              'surfaces',
              'Ärenden',
              `Ärendet ${d.topic} pekar på området ${d.area}, som inte finns i manifestet.`,
            );
          }
      } catch (error) {
        if (scanWithoutToken(error)) {
          ok(`scan as ${actor.role}: refused without the person's token, as a delegating connector should (403)`);
          unasked = true;
          continue;
        }
        fail(`scan as ${actor.role}: ${(error as Error).message}`);
        item(
          'fail',
          'surfaces',
          'Ärenden',
          `Genomgången misslyckades för ${ROLE[actor.role]}.`,
          undefined,
          (error as Error).message,
        );
      }
    }
    if (unasked)
      item(
        'ok',
        'surfaces',
        'Ärenden',
        'Genomgången nekas utan personens egen inloggning, som väntat. Vilka ärenden den föreslår är inte prövat.',
      );
    if (counts.length)
      item(
        same ? 'ok' : 'fail',
        'surfaces',
        'Ärenden',
        `Genomgången föreslår ${counts.join(' och ')}. ${same ? 'Två genomgångar gav samma ärenden.' : 'Två genomgångar gav olika ärenden.'}`,
      );
    // D135: a person with two assignments, for a connector that says it takes them. The source must take the field, and
    // a card that names a unit names one of the person's own; whether it keeps the roles apart, no unit of an
    // installation can show here. A connector that does not say so is never sent the field.
    const assigned = asInProduction(CHECK_ASSIGNED),
      held = new Set(CHECK_ASSIGNED.assignments!.map(a => a.unitId));
    if (manifest.assignments)
      try {
        const drafts = await registry.scan(assigned),
          stray = drafts.filter(d => d.subjects?.some(s => !held.has(s.key)));
        if (stray.length) {
          fail(
            `scan with two assignments: ${stray.map(d => d.topic).join(', ')} names a unit the person does not hold`,
          );
          item(
            'fail',
            'surfaces',
            'Ärenden',
            'Ett ärende för en person med två placeringar pekar på en enhet som personen inte har.',
          );
        } else {
          ok(`scan with two assignments: ${drafts.length} drafts, every unit named is one of the person's`);
          item('ok', 'surfaces', 'Ärenden', 'En person med två placeringar får sina ärenden utan fel.');
        }
      } catch (error) {
        if (scanWithoutToken(error))
          ok("scan with two assignments: refused without the person's token, as a delegating connector should (403)");
        else {
          fail(`scan with two assignments: ${(error as Error).message}`);
          item(
            'fail',
            'surfaces',
            'Ärenden',
            'Genomgången misslyckades för en person med två placeringar.',
            undefined,
            (error as Error).message,
          );
        }
      }
    // D149: a manager who is employed on one unit and leads another, for every connector with a scan: what a person
    // leads is the actor's `leads`, and `role` with `unitId` says nothing of it. A card that names a unit names one of
    // the person's own, and none is a card the manager of the unit they are only employed on gets and an employee of
    // it does not, about that unit: that is the manager's card, given for a unit the person does not lead. A source
    // that names no unit on its cards passes, and no unit of an installation can show more here.
    const elsewhere = asInProduction(CHECK_LEADS_ELSEWHERE),
      own = new Set(CHECK_LEADS_ELSEWHERE.assignments!.map(a => a.unitId)),
      led = new Set(CHECK_LEADS_ELSEWHERE.leads!.map(u => u.unitId)),
      asManager = topics.get('manager'),
      asEmployee = topics.get('employee');
    try {
      const drafts = await registry.scan(elsewhere),
        units = (d: (typeof drafts)[number]) => (d.subjects ?? []).filter(s => s.entity === 'unit').map(s => s.key),
        stray = drafts.filter(d => units(d).some(key => !own.has(key))),
        // Only where both of the two were scanned: without them nothing says whose card a topic is.
        taken =
          asManager && asEmployee
            ? drafts.filter(
                d =>
                  units(d).some(key => own.has(key) && !led.has(key)) &&
                  asManager.has(d.topic) &&
                  !asEmployee.has(d.topic),
              )
            : [];
      if (stray.length || taken.length) {
        if (stray.length)
          fail(
            `scan as a manager who leads another unit: ${stray.map(d => d.topic).join(', ')} names a unit the person does not hold`,
          );
        if (taken.length)
          fail(
            `scan as a manager who leads another unit: ${taken.map(d => d.topic).join(', ')} is the manager's card for the unit the person is only employed on; read the actor's leads, never role with unitId`,
          );
        item(
          'fail',
          'surfaces',
          'Ärenden',
          stray.length
            ? 'Ett ärende för en chef som leder en annan enhet än den där personen är anställd pekar på en enhet som personen inte har.'
            : 'En chef som är anställd på en enhet och leder en annan får chefens ärenden för enheten där personen bara är anställd. Vilka enheter en chef leder står i aktörens leads, inte i role och unitId.',
        );
      } else {
        ok(
          `scan as a manager who leads another unit: ${drafts.length} drafts, none for the unit the person is only employed on`,
        );
        item(
          'ok',
          'surfaces',
          'Ärenden',
          'En chef som är anställd på en enhet och leder en annan får inga chefsärenden för enheten där personen bara är anställd.',
        );
      }
    } catch (error) {
      if (scanWithoutToken(error))
        ok(
          "scan as a manager who leads another unit: refused without the person's token, as a delegating connector should (403)",
        );
      else {
        fail(`scan as a manager who leads another unit: ${(error as Error).message}`);
        item(
          'fail',
          'surfaces',
          'Ärenden',
          'Genomgången misslyckades för en chef som leder en annan enhet än den där personen är anställd.',
          undefined,
          (error as Error).message,
        );
      }
    }
  }
  // The shared header (D88): asked as both roles; the answer must be in the protocol's shape, or the holder's `denied`
  // (its 403), which is how it lists nothing for a person and Clew then draws its own. Its words stay out of the report
  // (D23, D44): the check counts the places and says whether a logo came along, never what they are.
  if (manifest.header) {
    // The check's registry makes the connector the holder for the probe; in an installation an administrator chooses one.
    registry.govern(manifest.id, { ...registry.governance(manifest.id), header: true });
    let denied = 0;
    for (const actor of people) {
      header = {};
      const answer = await registry.header(actor);
      const problem = header.problem;
      header = undefined;
      if (answer.status === 'answered') {
        const n = answer.output.items.length;
        ok(`header as ${actor.role}: ${n} places${answer.output.logo ? ', a logo' : ''}`);
        item(
          'ok',
          'surfaces',
          'Sidhuvud',
          `Kan ge sidhuvudet: för ${ROLE[actor.role]} ${count(n, 'plats', 'platser')}${answer.output.logo ? ' och en logotyp' : ''}.`,
        );
      } else if (answer.status === 'denied') {
        denied++;
        ok(`header as ${actor.role}: denied, so this person gets Clew's own header`);
        item(
          'ok',
          'surfaces',
          'Sidhuvud',
          `Kan ge sidhuvudet: listar inget för ${ROLE[actor.role]}, som då får Clews eget.`,
        );
      } else if (answer.status === 'failed') {
        // An error, a 401 for Clew's key or assertion included, no answer in time or an answer out of shape.
        fail(`header as ${actor.role}: ${problem ?? 'no answer'}`);
        item(
          'fail',
          'surfaces',
          'Sidhuvud',
          `Kan inte ge sidhuvudet: svaret för ${ROLE[actor.role]} kom inte, eller inte i protokollets form.`,
        );
      } else {
        fail(`header as ${actor.role}: outside the header capability's scope`);
        item('fail', 'surfaces', 'Sidhuvud', `Kan inte ge sidhuvudet: förmågan gäller inte ${ROLE[actor.role]}.`);
      }
    }
    if (denied === people.length) {
      warn("header: denied for both of the check's people, so the shape of an answer is not checked");
      item(
        'warn',
        'surfaces',
        'Sidhuvud',
        'Listar inget för vare sig chef eller medarbetare, så svarets form är inte prövad.',
      );
    }
  }
  if (manifest.tools) await probeTools(manifest.tools);
  if (manifest.workbench) await probeWorkbench();
  // One row per area: the roles that see the same thing share a sentence. The figure's value is an answer and stays out
  // (D23, D44): the check says which parts of the richer shape (D54) came back, never what they say.
  const areas = new Map<string, { title: string; byRole: Map<string, Role[]> }>();
  const shapeOf = (f: NonNullable<Area['figure']>) =>
    (['value', 'comparison', 'progress', 'opens'] as const).filter(k => f[k] !== undefined);
  const shapeWords = { value: 'värde', comparison: 'jämförelse', progress: 'mål', opens: 'länk till en vy' } as const;
  for (const actor of people)
    for (const a of await registry.areas(actor)) {
      const shape = a.figure && !a.figure.unavailable ? shapeOf(a.figure) : [];
      ok(
        `area ${a.id} as ${actor.role}: figure ${a.figure ? (a.figure.unavailable ? 'did not answer' : `tone ${a.figure.tone}${shape.length ? ' with ' + shape.join(', ') : ', a sentence'}`) : 'none'}, ${a.standing.length} standing`,
      );
      if (a.figure?.unavailable) {
        fail(`figure ${a.id} as ${actor.role}: no answer in the protocol's shape`);
        item('fail', 'surfaces', 'Nyckeltal', `Nyckeltalet för ${a.title} svarade inte i protokollets form.`);
      }
      const figure = !a.figure
        ? 'inget nyckeltal'
        : a.figure.unavailable
          ? 'nyckeltalet svarade inte'
          : shape.length
            ? `nyckeltal med ${shape.map(k => shapeWords[k]).join(', ')}`
            : 'nyckeltal som en mening';
      const text = `${count(a.standing.length, 'stående handling', 'stående handlingar')}, ${figure}`;
      const area = areas.get(a.id) ?? { title: a.title, byRole: new Map<string, Role[]>() };
      area.byRole.set(text, [...(area.byRole.get(text) ?? []), actor.role]);
      areas.set(a.id, area);
    }
  for (const { title, byRole } of areas.values())
    item(
      'ok',
      'surfaces',
      `Området ${title}`,
      [...byRole].map(([text, roles]) => `${sentence(who(roles))}: ${text}.`).join(' '),
    );
  return { ok: !findings.some(f => f.level === 'fail'), items, findings, manifest };
}
