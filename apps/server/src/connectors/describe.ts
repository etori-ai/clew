import type { Connector } from '@clew/connectors';
import { aboutEntity, aboutRecord } from '@clew/contracts';
import { PROTOCOL_VERSION, type ConnectorManifest } from '@clew/connectors/protocol';

/**
 * A bundled connector (people, the calendar, search) described in the manifest's shape, so the administration page
 * shows it the way it shows a remote one (D23). Schemas and function scopes do not serialise; the manifest form carries
 * `{}` and an empty scope for them, and the page says "varierar" where a scope is code.
 */
export function describeBundled(connector: Connector): ConnectorManifest {
  return {
    protocol: PROTOCOL_VERSION,
    id: connector.id,
    kind: connector.kind === 'core' ? 'passthrough' : connector.kind,
    source: connector.source,
    areas: connector.areas.map(a => ({
      id: a.id,
      title: a.title,
      roles: [...a.roles],
      standing: [...a.standing],
      schedules: a.schedules.map(s => ({ ...s })),
      ...(a.figure ? { figure: true } : {}),
      ...(a.icon ? { icon: a.icon } : {}),
    })),
    capabilities: connector.capabilities.map(c => ({
      name: c.name,
      kind: c.kind,
      title: c.title,
      description: c.description,
      input: {},
      output: {},
      model: c.model,
      scope: typeof c.scope === 'function' ? {} : c.scope.roles ? { roles: [...c.scope.roles] } : {},
      ...(c.view ? { view: c.view } : {}),
      ...(c.menu ? { menu: c.menu } : {}),
      // The manifest form has no `page`: that is Clew's own and stays in process (D97).
      ...(about =>
        about ? { about: { entity: about.entity, ...(about.param !== undefined ? { param: about.param } : {}) } } : {})(
        aboutEntity(c.about),
      ),
      // An action about a record (D137), as declared.
      ...(record => (record ? { about: { record: record.record, params: { ...record.params } } } : {}))(
        aboutRecord(c.about),
      ),
      ...(c.follows ? { follows: [...c.follows] } : {}),
      ...(c.creates ? { creates: c.creates } : {}),
      // An execute whose write can always be undone (D176 item 8), as declared.
      ...(c.undo ? { undo: { capability: c.undo.capability, minutes: c.undo.minutes } } : {}),
    })),
    ...(connector.facts ? { facts: connector.facts.map(f => ({ kind: f.kind, title: f.title, attributes: {} })) } : {}),
    scan: !!connector.scan,
    ...(connector.header ? { header: { capability: connector.header } } : {}),
  };
}
