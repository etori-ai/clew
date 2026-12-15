import type {
  Capability,
  ConnectorAudience,
  ConnectorSummary,
  ModelSummary,
  ProviderHealth,
  ProviderSummary,
  RelationGrant,
  Role,
  StaffPerson,
} from '@clew/contracts';

/** Swedish words for what the administration page shows (D23). Colour never stands alone: every variant has its word. */
export const roleLabel: Record<Role, string> = { manager: 'Chefer', employee: 'Medarbetare' };
export const peopleCountLabel = (count: number) =>
  `${count.toLocaleString('sv-SE')} ${count === 1 ? 'person' : 'personer'}`;
/** A person's role in one unit, singular. */
export const roleOfOne: Record<Role, string> = { manager: 'Chef', employee: 'Medarbetare' };
const instant = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm',
  dateStyle: 'long',
  timeStyle: 'short',
});
/**
 * An instant as the administration writes it inside a sentence: "10 november 2026 kl. 06:02", in Swedish time whatever
 * zone the browser is in. One wording for the page: Astryx's Timestamp writes the same instant "10 nov. 2026 6:02".
 */
export const instantText = (iso: string) => instant.format(new Date(iso));
const unitNames = new Intl.ListFormat('sv', { type: 'conjunction' });
/**
 * The role as a list of people says it. A person assigned to the unit has their role on it; one listed with `below`,
 * who reports to the unit's manager from elsewhere (D147), is named by the units they lead, or where they lead none by
 * the units of the employments that name the manager: "Chef för Utveckling".
 */
export const roleText = (p: StaffPerson) => {
  const below = p.below ?? [];
  if (!below.length) return roleOfOne[p.role];
  const led = below.filter(b => b.role === 'manager');
  return `${led.length ? 'Chef för' : 'Medarbetare på'} ${unitNames.format((led.length ? led : below).map(b => b.unitLabel))}`;
};
/** The closed list of capabilities (D85) in the administrator's words. */
export const capabilityLabel: Record<Capability, string> = {
  'admin.connectors': 'Administrera anslutna system',
  'admin.users': 'Administrera användare',
  'admin.appearance': 'Administrera utseende',
  'admin.competence': 'Administrera kompetenskatalogen',
  'admin.boarding': 'Administrera introduktion och avslut',
  'admin.yearplan': 'Administrera årshjulet',
  'admin.entrances': 'Administrera ingångar',
};
/**
 * The relations to people a group may give by grant (D121), in the administrator's words: what the grant lets a person
 * do, never named as a role. Kept apart from the capabilities, since a capability is no relation to a person (D118).
 */
export const relationLabel: Record<RelationGrant, string> = {
  registrar: 'Kompetenssökning',
};
/** What each relation lets the people of the group do, as the editor says it beside the choice. */
export const relationDescription: Record<RelationGrant, string> = {
  registrar:
    'Söka vem i hela organisationen som har en kompetens, och läsa en persons kompetenser. Varje läsning loggas.',
};
/** What kind of source a connector is; one of the installation's own is said with its name (`site`). */
export const kindLabel = (kind: 'core' | 'passthrough' | 'derived', site: string): string =>
  kind === 'core' ? `Egen i ${site}` : kind === 'passthrough' ? 'Direkt från källan' : 'Räknas fram';
/**
 * Words that start a label, said after a "·" on a line: the first letter in lower case and nothing else, so a name
 * inside them keeps its capitals ("egen i Medarbetarwebben", never "egen i medarbetarwebben").
 */
export const inLine = (words: string): string => {
  const [first = '', ...rest] = [...words];
  return first.toLocaleLowerCase('sv-SE') + rest.join('');
};
export type Tone = 'success' | 'neutral' | 'warning' | 'error';
/** The status word and its colour: the state first (off is off whatever the health says), then the health of a live connector. */
export function statusOf(c: Pick<ConnectorSummary, 'state' | 'health' | 'bundled'>): { label: string; tone: Tone } {
  if (c.state === 'draft') return { label: 'Utkast', tone: 'neutral' };
  if (c.state === 'disabled') return { label: 'Avstängd', tone: 'neutral' };
  if (c.bundled || c.health.status === 'ok' || c.health.status === 'untested')
    return { label: 'Ansluten', tone: 'success' };
  if (c.health.status === 'unreachable') return { label: 'Svarar inte', tone: 'warning' };
  // D167: the system is there and waits for an administrator to fill its settings in.
  if (c.health.status === 'settings-missing') return { label: 'Inställningar saknas', tone: 'warning' };
  return { label: 'Fel', tone: 'error' };
}
export const healthLabel: Record<ConnectorSummary['health']['status'], string> = {
  ok: 'Svarar',
  unreachable: 'Svarar inte',
  'manifest-invalid': 'Fel i systemets beskrivning',
  'secret-rejected': 'Nyckeln avvisas',
  'settings-missing': 'Inställningar saknas',
  'settings-refused': 'Inställningarna godtas inte',
  untested: 'Inte kontrollerad',
};
/** A changed manifest field as the review names it (D144); a field not named here is shown by its protocol name. */
export const manifestFieldLabel: Record<string, string> = {
  protocol: 'protokollversion',
  kind: 'typ av anslutning',
  source: 'systemets namn',
  scan: 'skickar ärenden',
  installation: 'läsningar utan någon person bakom',
  settings: 'inställningar som en administratör fyller i',
  facts: 'uppgifter som anslutningen skapar',
  assignments: 'uppdrag',
  documents: 'dokument',
  assistants: 'assistenter',
  header: 'sidhuvudet',
  capabilities: 'funktionernas ordning',
  areas: 'områdenas ordning',
};
/** A capability's fields as the review of a changed manifest names them (D144); a field not listed is named by its key. */
export const capabilityFieldLabel: Record<string, string> = {
  kind: 'typ',
  title: 'namn',
  description: 'beskrivning',
  input: 'indata',
  output: 'svar',
  model: 'erbjuds assistenten',
  scope: 'vem som får använda den',
  execution: 'upprepning efter ett förlorat svar',
  kinds: 'vad sökningen hittar',
  view: 'visning',
  review: 'underlag vid beslut',
  menu: 'menyraden',
  about: 'vad den gäller',
  person: 'vilka personer den gäller',
  unit: 'vilka enheter den gäller',
  follows: 'uppgifter den följer',
  creates: 'uppgift den skapar',
  asks: 'frågor till personen',
  effect: 'förhandsvisning av ändringen',
  undo: 'om och hur länge den kan ångras',
};
/** An area's fields as the review names them. */
export const areaFieldLabel: Record<string, string> = {
  title: 'namn',
  roles: 'vem som ser området',
  standing: 'funktioner i området',
  schedules: 'schema',
  figure: 'nyckeltal',
  icon: 'ikon',
};
/**
 * A word from one of these tables, or undefined: only the table's own keys, so a value such as "constructor" or
 * "toString" reads nothing from the object's prototype.
 */
const wordFor = (table: Record<string, string>, key: string): string | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined;
/** "vem som får använda den och svar": the changed fields of one capability or area, in words. */
export function fieldList(fields: readonly string[], labels: Record<string, string>): string {
  const words = fields.map(f => wordFor(labels, f) ?? f);
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} och ${words.at(-1)}` : (words[0] ?? '');
}
/** One line for the audience: "Alla", "Chefer", "Chefer · 2 enheter", "Ingen". */
export function audienceLabel(a: ConnectorAudience): string {
  if (a.mode === 'all') return 'Alla';
  const parts = [
    ...(a.roles ?? []).map(r => roleLabel[r]),
    ...(a.units?.length ? [`${a.units.length} ${a.units.length === 1 ? 'enhet' : 'enheter'}`] : []),
    ...(a.groups?.length ? [`${a.groups.length} ${a.groups.length === 1 ? 'grupp' : 'grupper'}`] : []),
  ];
  return parts.length ? parts.join('\u00a0· ') : 'Ingen';
}
export const capabilityKindLabel = { read: 'Läs', propose: 'Föreslå', execute: 'Utför' } as const;
export const actionLabel: Record<string, string> = {
  'connector.added': 'Tillagd',
  'connector.enabled': 'Påslagen',
  'connector.disabled': 'Avstängd',
  'connector.draft': 'Satt som utkast',
  'connector.audience': 'Vem ser det ändrat',
  'connector.scan': 'Kortutskick ändrat',
  'connector.tools': 'Assistentens verktyg ändrade',
  'connector.consult': 'Rådfrågan utan att fråga först ändrad',
  'connector.compute': 'Svar får räknas på ändrat',
  'connector.mandates-invalidated': 'Tidigare mandat har slutat gälla',
  'connector.mandate-kinds': 'Tillåtna mandattyper ändrade',
  'connector.alone': 'Får utföras av assistenten ändrat',
  'connector.header': 'Sidhuvudet ändrat',
  'connector.menu': 'Verktyg i menyn ändrat',
  'connector.row': 'Flik under sidhuvudet ändrad',
  'connector.capability': 'Funktioner ändrade',
  'connector.url': 'Adress ändrad',
  'connector.secret': 'Nyckel bytt',
  'connector.manifest': 'Uppdaterat från systemet',
  'connector.lens': 'Visas på listan ändrat',
  'connector.column': 'Kolumn på Alla ändrad',
  'connector.figure': 'Nyckeltal ändrat',
  'connector.removed': 'Borttagen',
  'provider.added': 'Tillagd',
  'provider.title': 'Namn ändrat',
  'provider.url': 'Adress ändrad',
  'provider.key': 'Nyckel bytt',
  'provider.removed': 'Borttagen',
  'model.added': 'Tillagd',
  'model.enabled': 'Påslagen',
  'model.disabled': 'Avstängd',
  'model.default': 'Standard ändrad',
  'model.audience': 'Vem kan välja den ändrat',
  'model.tools': 'Verktyg ändrade',
  'model.reasoning': 'Resonemang ändrat',
  'model.title': 'Namn ändrat',
  'model.description': 'Beskrivning ändrad',
  'model.model': 'Modellens id ändrat',
  'model.removed': 'Borttagen',
};
/** Modeller (D24): the provider's health in words, a model's status from its state and its endpoint, and the audit actions. */
export const providerHealthLabel: Record<ProviderHealth['status'], string> = {
  ok: 'Svarar',
  unreachable: 'Svarar inte',
  'key-rejected': 'Nyckeln avvisas',
  untested: 'Inte kontrollerad',
};
export function modelStatusOf(m: Pick<ModelSummary, 'state' | 'health'>): { label: string; tone: Tone } {
  if (m.state === 'disabled') return { label: 'Avstängd', tone: 'neutral' };
  if (m.health.status === 'ok' || m.health.status === 'untested') return { label: 'På', tone: 'success' };
  return m.health.status === 'unreachable'
    ? { label: 'Svarar inte', tone: 'warning' }
    : { label: 'Nyckeln avvisas', tone: 'error' };
}
export const providerStatusOf = (p: Pick<ProviderSummary, 'health'>): { label: string; tone: Tone } => ({
  label: providerHealthLabel[p.health.status],
  tone:
    p.health.status === 'ok'
      ? 'success'
      : p.health.status === 'untested'
        ? 'neutral'
        : p.health.status === 'unreachable'
          ? 'warning'
          : 'error',
});
export const actorLabel = (actor: string) =>
  actor.startsWith('person:')
    ? actor.slice(7)
    : actor === 'system:boot'
      ? 'Systemet vid start'
      : actor === 'system:migration'
        ? 'Uppgraderingen av Clew'
        : actor.startsWith('bootstrap:')
          ? 'Kommandoraden'
          : actor.startsWith('system:')
            ? 'Systemet'
            : actor;
/** An audit row's action in words; one this page has no word for is still said in Swedish, never as its id (WA-L12). */
export const historyLabel = (action: string) => wordFor(actionLabel, action) ?? 'Ändrad';
/** A connector's or a model's state, as a row switched on, off or to a draft names the state it left. */
const stateWord: Record<string, string> = { enabled: 'påslagen', disabled: 'avstängd', draft: 'utkast' };
/** What a model's calls say about reasoning (D84, `ModelReasoning`), as "Testa" changed it. */
const reasoningWord: Record<string, string> = {
  'provider-default': 'leverantörens standard',
  none: 'utan resonemang',
};
/**
 * The words for the values an action's `from` and `to` hold where they are one of a closed list: a state change names
 * a state, a reasoning change a setting. Any other action's text is a name or an address, said as it was written, so a
 * model renamed "none" is not read as a setting.
 */
const valueWords = (action: string): Record<string, string> | undefined =>
  action === 'model.reasoning'
    ? reasoningWord
    : /^(connector|model)\.(enabled|disabled|draft)$/.test(action)
      ? stateWord
      : undefined;
/** One value of an audit row as a word: a state, a setting, a switch, a number, a name or an address; a list or an object is not. */
function valueWord(value: unknown, words: Record<string, string> | undefined): string | null {
  if (value === null) return 'ingen';
  if (typeof value === 'boolean') return value ? 'på' : 'av';
  if (typeof value === 'number') return value.toLocaleString('sv-SE');
  if (typeof value === 'string') return (words && wordFor(words, value)) ?? (value.trim() || null);
  return null;
}
/**
 * What an audit row's details say, in Swedish words (WA-L12): the name of what changed, from what and to what where
 * those are a state, a setting, a switch, a number, a name or an address, a key taken away with a moved address, and
 * how many cards a removal closed. A list or an object (an audience, a set of tools, a manifest's differences) is left
 * to the action's own words: the audit log keeps every detail, and the page never shows its JSON.
 */
export function historyWords(action: string, details: Record<string, unknown>): string {
  const words = valueWords(action);
  const name = [details.title, details.label].find((v): v is string => typeof v === 'string' && v.trim() !== '');
  const from = 'from' in details ? valueWord(details.from, words) : null;
  const to = 'to' in details ? valueWord(details.to, words) : null;
  return [
    name ?? null,
    from && to ? `från ${from} till ${to}` : from ? `var ${from}` : to ? `nu ${to}` : null,
    details.keyRemoved === true ? 'nyckeln togs bort' : null,
    typeof details.takenBy === 'string' ? `övertaget av ${details.takenBy}` : null,
    typeof details.closedCards === 'number' ? `${details.closedCards.toLocaleString('sv-SE')} kort stängda` : null,
  ]
    .filter(Boolean)
    .join(', ');
}
