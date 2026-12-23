import type { PanelViewSpec, View, ViewEntry } from '@clew/contracts';
import { manifest as hr } from '../../connectors/hr/connector.mjs';
import { manifest as communication } from '../../connectors/communication/connector.mjs';
import { manifest as incidents } from '../../connectors/incidents/connector.mjs';
import { manifest as finance } from '../../connectors/finance/connector.mjs';
import { manifest as timesheet } from '../../connectors/timesheet/connector.mjs';
import { manifest as phonebook } from '../../connectors/phonebook/connector.mjs';
import { manifest as qlik } from '../../connectors/qlik/connector.mjs';
import { createManifest as supportmanagement } from '../../connectors/supportmanagement/connector.mjs';

type Manifest = {
  id: string;
  source: string;
  capabilities: Array<{ name: string; kind: string; title: string; model?: boolean; view?: { kind: View['kind'] } }>;
};
/** A manifest's reads as the registry lists them: one the manifest offers the model is the assistant's (`Registry.views`). */
const reads = (m: Manifest): ViewEntry[] =>
  m.capabilities
    .filter(c => c.kind === 'read')
    .map(c => ({
      capability: c.name,
      title: c.title,
      ...(c.view ? { kind: c.view.kind } : {}),
      ...(c.model === true ? { assistant: true as const } : {}),
    }));

/**
 * Every read the signed-in person may open (D116), as `/api/areas` lists them under `views`: the development stack's
 * fixture connectors from their own manifests, and Clew's own reads with the kinds they declare. It decides whether a
 * view opened on a page leads to the view's own page (a table, a list) or lies beside the page; a test that takes a
 * read away from the person removes it here. `assistant` marks the reads of Clew's own that the assistant may make for
 * the person (D141 rule 4): the pane beside a page that shows any other read says so; a test offers one with it.
 */
export const fixtureViews = (): ViewEntry[] => [
  ...[hr, communication, incidents, finance, timesheet, phonebook, qlik, supportmanagement()].flatMap(m =>
    reads(m as unknown as Manifest),
  ),
  { capability: 'clew.search', title: 'Källor' },
  { capability: 'clew.errands', title: 'Mina ärenden', kind: 'list', assistant: true },
  { capability: 'clew.requests', title: 'Beställningar och felanmälningar', kind: 'list', assistant: true },
  { capability: 'servicedesk.request', title: 'Beställning', kind: 'detail' },
  { capability: 'clew.news', title: 'Nyheter', kind: 'list', assistant: true },
  { capability: 'calendar.today', title: 'Dagens möten' },
  { capability: 'calendar.week', title: 'Hela veckan' },
  { capability: 'calendar.day', title: 'Dagen' },
  { capability: 'calendar.rooms', title: 'Mötesrum', kind: 'table' },
  { capability: 'talks.talks', title: 'Utvecklingssamtal', kind: 'table' },
  { capability: 'talks.commitments', title: 'Åtgärdspunkter', kind: 'list' },
  { capability: 'clew.talks', title: 'Utvecklingssamtal', kind: 'table' },
  { capability: 'clew.commitments', title: 'Åtgärdspunkter', kind: 'list' },
  // Clew's own page for its rows (`page`): the figure on Hem, a card and an answer's list lead to the matrix narrowed.
  {
    capability: 'competence.attention',
    title: 'Krav som inte uppfylls',
    kind: 'table',
    page: '/competence/matrix?only=attention',
    assistant: true,
  },
  { capability: 'competence.holdings', title: 'Mina kompetenser', kind: 'list', assistant: true },
];

/**
 * The view a fixture connector's manifest declares for a read, as the registry's `viewFor` passes it (D38): the
 * manifest's own view with the capability, the connector and the system named, `external` since the data lives in that
 * system (D3), and no chip, since none of these systems is a search source. A read without a declared view has none.
 */
export function manifestView(capability: string): PanelViewSpec | undefined {
  for (const m of [hr, communication, incidents, finance, timesheet] as unknown as Manifest[]) {
    const read = m.capabilities.find(c => c.name === capability && c.kind === 'read');
    if (read?.view)
      return {
        ...(read.view as View),
        capability,
        connector: m.id,
        source: m.source,
        chip: false,
        external: true,
      } as PanelViewSpec;
  }
  return undefined;
}
