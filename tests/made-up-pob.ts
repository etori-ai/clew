// A made-up POB for the unit suites: the case port of connectors/servicedesk/cases.mjs over synthetic people and
// cases. Nothing here is from a real installation. It stood in connectors/pob as that connector's development fixture
// until D151 folded the connector into servicedesk, whose own fixture is the development stack's desk.
import { holds, toSourceCase, type CaseSource, type Match, type StatusKind } from '../connectors/servicedesk/cases.mjs';

/** What the fixture's statuses mean (`POB_STATUS_KINDS` for a real POB, where every status must be given a meaning). */
export const fixtureStatusKinds: Record<string, StatusKind> = {
  Registered: 'new',
  InProgress: 'open',
  WaitingCustomer: 'waiting-reporter',
  WaitingSupplier: 'waiting-other',
  Solved: 'closed',
};
/** The case types the fixture's installation lets Clew read. Its HR errands are in the same POB and stay out. */
export const fixtureCaseTypes = ['Incident', 'ServiceRequest'];
export const FIXTURE_PROBLEM_MEMO = 'Problem';
/** What a fault report becomes in the fixture's installation (`POB_CREATE` for a real POB). */
export const fixtureCreate = { caseType: 'Incident', category: 'Dator', groupId: 'g-servicedesk' };

const statusLabels: Record<string, string> = {
  Registered: 'Registrerat',
  InProgress: 'Pågår',
  WaitingCustomer: 'Väntar på användaren',
  WaitingSupplier: 'Väntar på leverantör',
  Solved: 'Löst',
};
const typeLabels: Record<string, string> = { Incident: 'Incident', ServiceRequest: 'Beställning', HRCase: 'HR-ärende' };
const groupLabels: Record<string, string> = {
  'g-servicedesk': 'Servicedesk',
  'g-natverk': 'Nätverk',
  'g-hr': 'HR-support',
};

/** Handlers and the people who report, each with the directory account POB knows them by. `karin` has two customer records. */
export const fixturePeople = {
  users: [
    { id: 'u-mikael', account: 'mikael', groups: ['g-servicedesk'] },
    { id: 'u-lena', account: 'lena', groups: ['g-servicedesk', 'g-natverk'] },
    { id: 'u-eva', account: 'eva', groups: ['g-hr'] },
  ],
  customers: [
    { id: 'c-hillevi', account: 'hillevi' },
    { id: 'c-hassan', account: 'hassan' },
    { id: 'c-mikael', account: 'mikael' },
    { id: 'c-karin-1', account: 'karin' },
    { id: 'c-karin-2', account: 'Karin' },
  ],
};

const day = 86_400_000;

function fixtureCases(now: number): any[] {
  const ago = (days: number) => new Date(now - days * day).toISOString();
  const ahead = (days: number) => new Date(now + days * day).toISOString();
  return [
    {
      id: '48211',
      number: 'IT-48211',
      caseType: 'Incident',
      category: 'Dator',
      status: 'InProgress',
      customerId: 'c-hillevi',
      handlerId: 'u-mikael',
      groupId: 'g-servicedesk',
      title: 'Datorn startar inte efter uppdateringen',
      since: ago(1),
      created: ago(4),
      memos: {
        Problem: {
          extension: '.html',
          text: '<p>Skärmen är svart sedan gårdagens uppdatering.</p><p>Laddaren lyser &amp; fläkten går.</p>',
        },
        CaseInternalNotesCustom: { extension: '.txt', text: 'Trolig diskkrasch. Användaren har ringt tre gånger.' },
      },
    },
    {
      id: '48190',
      number: 'IT-48190',
      caseType: 'ServiceRequest',
      category: 'Behörighet',
      status: 'WaitingCustomer',
      customerId: 'c-hillevi',
      handlerId: 'u-lena',
      groupId: 'g-servicedesk',
      title: 'Behörighet till ekonomisystemet för en ny kollega',
      since: ago(2),
      created: ago(6),
      memos: {
        Problem: { extension: '.txt', text: 'Vikarien börjar på måndag och behöver läsbehörighet.' },
        CaseInternalNotesCustom: { extension: '.txt', text: 'Saknar attest från ekonomichefen.' },
      },
    },
    {
      id: '48230',
      number: 'IT-48230',
      caseType: 'Incident',
      category: 'Skrivare',
      status: 'Registered',
      customerId: 'c-hassan',
      groupId: 'g-servicedesk',
      title: 'Skrivaren på plan 2 drar in flera papper',
      since: ago(0.2),
      created: ago(0.2),
      memos: { Problem: { extension: '.txt', text: 'Gäller alla utskrifter sedan i morse.' } },
    },
    {
      id: '48102',
      number: 'IT-48102',
      caseType: 'ServiceRequest',
      category: 'Mobiltelefon',
      status: 'WaitingSupplier',
      customerId: 'c-hassan',
      handlerId: 'u-mikael',
      groupId: 'g-servicedesk',
      title: 'Ny tjänstetelefon',
      since: ago(5),
      created: ago(9),
      suspendedTo: ahead(3),
      memos: { Problem: { extension: '.txt', text: 'Den gamla telefonen laddar inte längre.' } },
    },
    {
      id: '48007',
      number: 'IT-48007',
      caseType: 'Incident',
      category: 'Nätverk',
      status: 'Solved',
      closed: true,
      customerId: 'c-hillevi',
      handlerId: 'u-lena',
      groupId: 'g-natverk',
      title: 'Trådlöst nät saknas i sal 12',
      since: ago(12),
      created: ago(20),
      memos: { Problem: { extension: '.txt', text: 'Ingen täckning i den bortre delen av salen.' } },
    },
    {
      id: '00317',
      number: 'HR-00317',
      caseType: 'HRCase',
      category: 'Rehabilitering',
      status: 'InProgress',
      customerId: 'c-hillevi',
      handlerId: 'u-eva',
      groupId: 'g-hr',
      title: 'Rehabiliteringsärende',
      since: ago(3),
      created: ago(15),
      memos: { Problem: { extension: '.txt', text: 'Ärendet rör en medarbetares rehabilitering.' } },
    },
    {
      id: '48244',
      number: 'IT-48244',
      caseType: 'Incident',
      category: 'Programvara',
      status: 'InProgress',
      customerId: 'c-mikael',
      handlerId: 'u-lena',
      groupId: 'g-servicedesk',
      title: 'Fjärrhjälpen kraschar vid start',
      since: ago(1.5),
      created: ago(2),
      memos: { Problem: { extension: '.txt', text: 'Felkod 0x12 varje gång.' } },
    },
    {
      id: '48251',
      number: 'IT-48251',
      caseType: 'Incident',
      category: 'Nätverk',
      status: 'Registered',
      customerId: 'c-karin-1',
      groupId: 'g-natverk',
      title: 'Uttaget i rum 4 är dött',
      since: ago(0.5),
      created: ago(0.5),
      memos: { Problem: { extension: '.txt', text: 'Varken dator eller telefon får kontakt.' } },
    },
  ];
}

/**
 * The made-up POB. It answers the case port as the API adapter does: it matches an account without regard to case,
 * reports two records as ambiguous, narrows a list by the relation and the case types asked for, closed cases
 * included, and returns any case by its id, since POB's one account can read them all. Who may see what, and whether a
 * closed case is listed, is the connector's to decide.
 */
export function createFixtureCases({
  people = fixturePeople,
  now = () => Date.now(),
}: { people?: typeof fixturePeople; now?: () => number } = {}): CaseSource {
  const match = (records: Array<{ id: string; account: string; groups?: string[] }>, account: string): Match => {
    const [found, ...more] = records.filter(r => r.account.toLowerCase() === String(account).toLowerCase());
    if (!found) return { status: 'none' };
    if (more.length) return { status: 'ambiguous' };
    return { status: 'one', id: found.id, ...(found.groups ? { groups: [...found.groups] } : {}) };
  };
  const present = (raw: any) =>
    toSourceCase({
      ...raw,
      type: typeLabels[raw.caseType],
      statusLabel: statusLabels[raw.status],
      group: groupLabels[raw.groupId],
    });
  // What has been created through this connector since it started: the made-up POB keeps it in memory, with the
  // operation each came from, so the same operation sent twice is one errand.
  const created: any[] = [];
  const byOperation = new Map<string, any>();
  const all = () => [...fixtureCases(now()), ...created];

  return {
    async person(account) {
      return { handler: match(people.users, account), customer: match(people.customers, account) };
    },
    async list(person, relation, caseTypes) {
      const cases = all()
        .map(present)
        .filter(c => c && caseTypes.includes(c.caseType) && holds(c, person, relation));
      return { cases, complete: true };
    },
    async one(id) {
      const raw = all().find(c => c.id === id);
      return raw ? present(raw) : null;
    },
    async memo(id, type) {
      const memo = all().find(c => c.id === id)?.memos?.[type];
      return memo ? { ...memo } : null;
    },
    async create(fault, operationId) {
      const before = operationId ? byOperation.get(operationId) : undefined;
      if (before) return present(before);
      const id = String(48300 + created.length);
      const raw = {
        id,
        number: 'IT-' + id,
        caseType: fault.caseType,
        category: fault.category,
        status: 'Registered',
        customerId: fault.customerId,
        groupId: fault.groupId,
        title: fault.title,
        since: new Date(now()).toISOString(),
        created: new Date(now()).toISOString(),
        memos: { Problem: { extension: '.txt', text: fault.description } },
      };
      created.push(raw);
      if (operationId) byOperation.set(operationId, raw);
      return present(raw);
    },
  };
}
