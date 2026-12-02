/**
 * Seed the development stack's audience entrance for managers (D165; boards 18 and 19 of the canvas "Clew · audience
 * entrances and their tools"): "Chef", read by managers, kept by HR-avdelningen, with a view that opens first for
 * managers and one for everyone, made only of what the fixture connectors declare (the figures of the statistics, time
 * reporting and deviations, views of the HR, finance, time, communication and statistics fixtures, and the standalone
 * action `incidents.report`) and two links to the intranet stand-in's places (`connectors/intranet/menu.json`). What
 * the board draws that no fixture declares (tools and a Flow of Eneo's, its assistant, guidance pages, the contact
 * person) is left out: nothing points nowhere.
 *
 * Through the entrances' own use cases, so every step writes its audit row: the operator (`operator:cli`, holding
 * `admin.entrances`) makes the entrance and sets its editors; then one of its editors, the first manager among them by
 * id, who may use every thing placed, fills the draft and publishes it, as an editor would (the use cases offer an
 * editor only what they may use themselves). Anything that does not resolve for that editor here, a fixture not
 * registered, say, is left out and said. Idempotent: an entrance at the address that an editor has changed or published
 * is kept as it is; one only made, by an earlier run that stopped, is finished.
 *
 * Runs inside the app container with the server's local settings (DATABASE_URL, MASTER_KEY, PUBLIC_URL), after the
 * provisioner has pushed the directory and `bun run dev:connectors` has registered the fixtures; that command runs it
 * last.
 *
 *   bun scripts/entrance-seed.ts
 *
 * Synthetic data only.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { closeDatabase } from '@clew/db';
import type { AuthenticatedContext, ConnectorAudience } from '@clew/contracts';
import { entranceItemRef, type EntranceDocument, type EntranceItem } from '@clew/contracts/entrances';
import { inAudience } from '@clew/connectors';
import { postgresConnectorStore } from '../apps/server/src/connectors/adapters/postgres';
import { applyAllRows } from '../apps/server/src/connectors/reconcile';
import {
  CONNECTOR_CALL_MS,
  bundledIds,
  internalIds,
  offAtFirstBoot,
  registry,
} from '../apps/server/src/connectors/registry';
import { registerConnector, secretPurpose, unregisterConnector } from '../apps/server/src/connectors/remote';
import { openSecret, sealSecret } from '../apps/server/src/auth-crypto';
import { entrances } from '../apps/server/src/composition/entrances';
import { directoryPeople } from '../apps/server/src/composition/entrance-reach';
import { systemContext } from '../apps/server/src/system-context';
import { requireFixtureDevelopment } from './fixture-development';
import { DEVELOPMENT_ROUND } from './talk-round';

export const SLUG = 'chef';
/** HR-avdelningen of the synthetic directory (`scripts/provisioner/directory.ts`) keeps the managers' entrance. */
export const EDITORS: ConnectorAudience = { mode: 'selected', units: ['unit-hr'] };
const managers: ConnectorAudience = { mode: 'selected', roles: ['manager'] };
const view = (key: string, capability: string, line: string): EntranceItem => ({ kind: 'view', key, capability, line });
const figure = (key: string, connector: string, area: string, line: string): EntranceItem => ({
  kind: 'figure',
  key,
  connector,
  area,
  line,
});
const action = (key: string, capability: string, line: string): EntranceItem => ({
  kind: 'action',
  key,
  capability,
  line,
});
/** A place of the intranet stand-in by its id in the fixture's menu, on Clew's own address; none without one. */
function intranetLink(key: string, place: string, line: string): EntranceItem[] {
  const origin = process.env.PUBLIC_URL?.replace(/\/+$/, '');
  const menu = JSON.parse(readFileSync(resolve(import.meta.dir, '../connectors/intranet/menu.json'), 'utf8')) as {
    items: Array<{ id: string; label: string; href: string }>;
  };
  const found = menu.items.find(item => item.id === place);
  return origin && /^https?:\/\//.test(origin) && found
    ? [{ kind: 'link', key, address: origin + found.href, name: found.label, line }]
    : [];
}
/** The managers' entrance as boards 18 and 19 draw it, of what the fixtures declare. */
export function managersEntrance(): EntranceDocument {
  return {
    name: 'Chef',
    line: 'Läget på din enhet, verktyg och vägledning i ditt uppdrag som chef.',
    audience: managers,
    views: [
      {
        key: 'chef',
        name: 'Chef',
        opensFirstFor: managers,
        sections: [
          {
            key: 'din-enhet',
            heading: 'Din enhet',
            line: 'Nyckeltalen för det du leder.',
            items: [
              figure('sjukfranvaro', 'qlik', 'sick-leave', 'Sjukfrånvaron, månad för månad.'),
              figure('ekonomi', 'qlik', 'economy', 'Utfall mot budget.'),
              figure('bemanning', 'timesheet', 'staffing', 'Dagens pass och vem som saknas.'),
              figure('arbetsmiljo', 'incidents', 'work-environment', 'Avvikelser och tillbud som är öppna.'),
            ],
          },
          {
            key: 'verktyg',
            heading: 'Verktyg',
            line: 'Det du gör som chef, samlat från flera system.',
            items: [
              action('rapportera', 'incidents.report', 'Anmäl en händelse eller en risk i arbetsmiljön.'),
              view('ledighet', 'hr.leaveRequests', 'Ansökningar som väntar på ditt beslut.'),
              view('fakturor', 'finance.invoices', 'Fakturor som väntar på din attest.'),
              view('franvaro', 'hr.absenceOverview', 'Vem som är frånvarande och hur länge.'),
              view('pass', 'timesheet.today', 'Dagens pass på din enhet.'),
            ],
          },
          {
            key: 'vagledning',
            heading: 'Vägledning',
            line: 'Så gör du, steg för steg.',
            items: [
              view('rehab', 'hr.rehabRoutine', 'Från första sjukdagen till avslut, med vad du ska göra när.'),
              ...intranetLink(
                'arbetsmiljoansvar',
                'anstallning-arbetsmiljo',
                'Det som gäller för anställning och ditt arbetsmiljöansvar.',
              ),
            ],
          },
        ],
      },
      {
        key: 'ny-som-chef',
        name: 'Ny som chef',
        opensFirstFor: { mode: 'all' },
        sections: [
          {
            key: 'kom-igang',
            heading: 'Kom igång',
            line: 'Det du behöver de första veckorna som chef.',
            items: [
              view('rehabrutinen', 'hr.rehabRoutine', 'Vad du gör när någon i ditt team blir sjuk.'),
              view('budget', 'finance.budget', 'Budget mot prognos för din enhet.'),
              view('sjuk-per-enhet', 'qlik.sickLeaveByUnit', 'Sjukfrånvaron på dina enheter.'),
              view('viktigt', 'communication.notices', 'Det som är viktigt att läsa nu.'),
              ...intranetLink('kompetens', 'kompetensforsorjning', 'Intranätets sidor om kompetensförsörjning.'),
            ],
          },
        ],
      },
    ],
  };
}

/** The operator of the development stack, who holds `admin.entrances` and is no person. */
const operator = (): AuthenticatedContext => ({
  id: 'operator',
  name: 'Utvecklingsmiljön',
  unitId: '',
  unitLabel: '',
  role: 'employee',
  organisationId: DEVELOPMENT_ROUND.organisationId,
  principal: { id: 'operator:cli', kind: 'person' },
  capabilities: ['admin.entrances'],
  authorizationVersion: 'operator',
  sessionBinding: 'operator:cli',
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  authorize: async () => ({ version: 'operator' }),
});
/** The registry as the server has it: the stored rows applied, remote fixtures included. */
async function liveRegistry() {
  await applyAllRows({
    registry,
    store: postgresConnectorStore(),
    secrets: {
      seal: (value, id) => sealSecret(value, secretPurpose(id)),
      open: (sealed, id) => openSecret(sealed, secretPurpose(id)),
    },
    live: {
      register: (source, manifest) =>
        registerConnector(registry, source, manifest, undefined, undefined, CONNECTOR_CALL_MS),
      unregister: id => unregisterConnector(registry, id),
    },
    bundled: bundledIds,
    internal: internalIds,
    offAtFirstBoot,
    clock: () => new Date(),
    log: () => undefined,
  });
}

export type SeededEntrance =
  | { state: 'kept' }
  | { state: 'skipped'; reason: string }
  | { state: 'published'; views: number; items: number; left: string[] };
/** Seed the managers' entrance; see the file's header. */
export async function seedEntrances(): Promise<SeededEntrance> {
  const admin = operator();
  const existing = (await entrances.list(admin)).entrances.find(row => row.slug === SLUG);
  if (existing?.published) return { state: 'kept' };
  if (!existing) await entrances.create(admin, { slug: SLUG, name: 'Chef' });
  let current = await entrances.draft(admin, SLUG);
  // A draft saved since it was made is an editor's: it is theirs to finish.
  if (current.revision > 1) return { state: 'kept' };
  if (current.editors.mode === 'selected' && !current.editors.units?.length && !current.editors.groups?.length)
    current = await entrances.setEditors(admin, SLUG, { editors: EDITORS, publishKept: false });
  await liveRegistry();
  // One of its editors who may use what is placed: the first manager among them, by id.
  const keeper = (await directoryPeople()).find(
    person => person.role === 'manager' && inAudience(current.editors, person),
  );
  const editor = keeper && (await systemContext(keeper.id, 'operator:seed'));
  if (!editor) return { state: 'skipped', reason: 'nobody who keeps it is a manager yet; push the directory first' };
  const offered = new Set((await entrances.offers(editor, SLUG)).offers.map(offer => offer.ref));
  const planned = managersEntrance();
  const left: string[] = [];
  const document: EntranceDocument = {
    ...planned,
    views: planned.views.map(v => ({
      ...v,
      sections: v.sections.map(section => ({
        ...section,
        items: section.items.filter(item => {
          if (item.kind === 'link' || offered.has(entranceItemRef(item))) return true;
          left.push(entranceItemRef(item));
          return false;
        }),
      })),
    })),
  };
  const changed = await entrances.change(editor, SLUG, { revision: current.revision, document });
  await entrances.publish(editor, SLUG, { revision: changed.revision });
  const items = Object.keys(changed.items).length;
  return { state: 'published', views: document.views.length, items, left: [...new Set(left)] };
}

/** What the seed did, on one line, as `bun run dev:connectors` prints each of its steps. */
export function describeSeededEntrance(seeded: SeededEntrance): string {
  switch (seeded.state) {
    case 'kept':
      return `entrances      kept the entrance "${SLUG}" as its editors have it`;
    case 'skipped':
      return `entrances      not seeded: ${seeded.reason}`;
    case 'published':
      return `entrances      seeded and published "${SLUG}" for managers: ${seeded.views} views, ${seeded.items} items${seeded.left.length ? `; left out, not offered to its editor here: ${seeded.left.join(', ')}` : ''}`;
  }
}

if (import.meta.main) {
  try {
    process.loadEnvFile(resolve(import.meta.dir, '../apps/server/.env.local'));
  } catch {
    /* settings may come from the environment */
  }
  requireFixtureDevelopment();
  try {
    console.log(describeSeededEntrance(await seedEntrances()));
  } finally {
    await closeDatabase();
  }
}
