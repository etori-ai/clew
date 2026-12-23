import { describe, expect, test } from 'bun:test';
import { Registry } from '../registry';
import { openGovernance, undoableExecutes, type Actor, type Governance } from '../../packages/connectors/src/index';
import { manifestProblems, parseManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import { previewManifest } from '../../packages/connectors/src/preview';
import { manifest as hello } from '../../connectors/hello/connector.mjs';
import { manifest as incidents } from '../../connectors/incidents/connector.mjs';
import { manifest as hr } from '../../connectors/hr/connector.mjs';
import { manifest as finance } from '../../connectors/finance/connector.mjs';
import { manifest as timesheet } from '../../connectors/timesheet/connector.mjs';
import { manifest as communication } from '../../connectors/communication/connector.mjs';
import { manifest as servicedesk } from '../../connectors/servicedesk/connector.mjs';

/**
 * An execute that declares its undo (D176 item 8): the loader holds the declaration to an execute that names another
 * execute of the same manifest, the dry run lists and places it, and the registry answers the administrator's rule that
 * lets Clew's assistant carry the action out alone, without running anything and without ever making it a tool.
 */
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const edited = (change: (m: any) => void) => {
  const m = copy(hello) as any;
  change(m);
  return m;
};
const cap = (m: any, name: string) => m.capabilities.find((c: any) => c.name === name);
const hillevi: Actor = {
  id: 'hillevi',
  name: 'Hillevi Berg',
  unitId: 'unit-skola',
  unitLabel: 'Skönsmons skola',
  role: 'manager',
};

describe('the loader holds undo to an execute that names another execute of its manifest', () => {
  test('a breach is one problem in English, and the same sentence refuses the registration', () => {
    const problems = (change: (m: any) => void) => manifestProblems(edited(change), 'hello');
    expect(problems(m => (cap(m, 'hello.greeting').undo = { capability: 'hello.undo', minutes: 10 }))).toEqual([
      'Capability hello.greeting: undo belongs to an execute (D176).',
    ]);
    expect(problems(m => (cap(m, 'hello.markDone').undo.capability = 'hello.markDone'))).toEqual([
      'Capability hello.markDone: undo names the execute itself; it names the execute of this connector that takes the write back (D176).',
    ]);
    expect(problems(m => (cap(m, 'hello.markDone').undo.capability = 'hello.greeting'))).toEqual([
      'Capability hello.markDone: undo names hello.greeting, which is not an execute of this connector (D176).',
    ]);
    // Another connector's execute is not this manifest's, whatever it is called.
    expect(problems(m => (cap(m, 'hello.markDone').undo.capability = 'finance.unapprove'))).toEqual([
      'Capability hello.markDone: undo names finance.unapprove, which is not an execute of this connector (D176).',
    ]);
    // The shape is the protocol's: whole minutes from 1 to 1440, and nothing else in the object.
    expect(problems(m => (cap(m, 'hello.markDone').undo.minutes = 0)).join('\n')).toContain('undo/minutes');
    expect(problems(m => (cap(m, 'hello.markDone').undo.minutes = 1441)).join('\n')).toContain('undo/minutes');
    expect(problems(m => (cap(m, 'hello.markDone').undo.input = {})).length).toBeGreaterThan(0);
    // A registration of the same breach is refused with the loader's sentence.
    const transport = { url: 'http://hello', assert: async () => '' };
    const live = remoteConnector(parseManifest(hello, 'hello'), transport);
    const onRead = {
      ...live,
      capabilities: live.capabilities.map(c =>
        c.name === 'hello.greeting' ? { ...c, undo: { capability: 'hello.undo', minutes: 10 } } : c,
      ),
    };
    expect(() => new Registry().register(onRead)).toThrow(
      'Capability hello.greeting: undo belongs to an execute (D176).',
    );
    // In process the minutes are not checked by a schema, so the rule checks them.
    const long = {
      ...live,
      capabilities: live.capabilities.map(c =>
        c.name === 'hello.markDone' ? { ...c, undo: { capability: 'hello.undo', minutes: 1441 } } : c,
      ),
    };
    expect(() => new Registry().register(long)).toThrow(
      'Capability hello.markDone: undo gives 1441 minutes; it gives a whole number from 1 to 1440 (D176).',
    );
  });
  test('the fixtures declare it only where their write can always be taken back', () => {
    const declared = (manifest: unknown, id: string) => undoableExecutes(parseManifest(manifest, id));
    expect(declared(hello, 'hello')).toEqual([
      { name: 'hello.markDone', undo: { capability: 'hello.undo', minutes: 10 } },
    ]);
    expect(declared(incidents, 'incidents')).toEqual([
      { name: 'incidents.report', undo: { capability: 'incidents.withdraw', minutes: 10 } },
    ]);
    // A sick report, a decision the employee is told of, an attest that may be left unknown, an absence marked by a job's
    // step, a receipt, an order: none declares it, so none can be switched on.
    for (const [manifest, id] of [
      [hr, 'hr'],
      [finance, 'finance'],
      [timesheet, 'timesheet'],
      [communication, 'communication'],
      [servicedesk, 'servicedesk'],
    ] as const)
      expect({ id, declared: declared(manifest, id) }).toEqual({ id, declared: [] });
    expect(manifestProblems(hello, 'hello')).toEqual([]);
    expect(manifestProblems(incidents, 'incidents')).toEqual([]);
  });
  test('the dry run lists the declaration and places a breach at the field, under its rule', () => {
    const preview = previewManifest(hello);
    expect(preview.ok).toBe(true);
    expect(preview.manifest!.capabilities.find(c => c.name === 'hello.markDone')!.undo).toEqual({
      capability: 'hello.undo',
      minutes: 10,
    });
    expect(preview.manifest!.capabilities.find(c => c.name === 'hello.undo')).not.toHaveProperty('undo');
    const itself = previewManifest(edited(m => (cap(m, 'hello.markDone').undo.capability = 'hello.markDone')));
    const at = edited(() => {}).capabilities.findIndex((c: any) => c.name === 'hello.markDone');
    expect(itself.issues).toEqual([
      expect.objectContaining({
        path: `capabilities[${at}].undo.capability`,
        field: 'capabilities[].undo.capability',
        rule: expect.objectContaining({ id: 'undo-is-an-execute' }),
      }),
    ]);
  });
});

describe("the registry answers the administrator's rule, and runs nothing", () => {
  function world(governance: (g: Governance) => Governance = g => g, manifest: unknown = hello) {
    const calls: string[] = [];
    const fetch: FetchLike = async input => {
      calls.push(String(input));
      return new Response(JSON.stringify({ output: {} }), { headers: { 'content-type': 'application/json' } });
    };
    const registry = new Registry();
    registry.register(
      remoteConnector(parseManifest(manifest, 'hello'), { url: 'http://hello', assert: async () => '', fetch }),
    );
    registry.govern('hello', governance(openGovernance()));
    return { registry, calls };
  }
  const alone = (g: Governance, extra: Governance['capabilities'] = {}): Governance => ({
    ...g,
    capabilities: { 'hello.markDone': { alone: true }, ...extra },
  });
  test('an execute that declares its undo and that an administrator switched on, with the minutes it declares', () => {
    expect(world().registry.aloneRule('hello', 'hello.markDone')).toBeUndefined();
    const { registry, calls } = world(g => alone(g));
    expect(registry.aloneRule('hello', 'hello.markDone')).toEqual({ minutes: 10 });
    // Only that action, of that connector.
    expect(registry.aloneRule('other', 'hello.markDone')).toBeUndefined();
    expect(registry.aloneRule('hello', 'hello.nothing')).toBeUndefined();
    // Asking runs nothing, and the execute is never a tool of the model.
    expect(calls).toEqual([]);
    expect(registry.tools(hillevi).map(t => t.name)).not.toContain('hello.markDone');
  });
  test('a switch on anything that declares no undo is not a rule', () => {
    const { registry } = world(g =>
      alone(g, { 'hello.undo': { alone: true }, 'hello.greeting': { alone: true } } as Governance['capabilities']),
    );
    expect(registry.aloneRule('hello', 'hello.undo')).toBeUndefined();
    expect(registry.aloneRule('hello', 'hello.greeting')).toBeUndefined();
  });
  test('the connector switched off, the action or its undo switched off, or the assistant closed: no rule', () => {
    const none = (governance: (g: Governance) => Governance) =>
      expect(world(governance).registry.aloneRule('hello', 'hello.markDone')).toBeUndefined();
    none(g => ({ ...alone(g), state: 'disabled' }));
    none(g => alone(g, { 'hello.markDone': { alone: true, enabled: false } }));
    // The person could not take it back.
    none(g => alone(g, { 'hello.undo': { enabled: false } }));
    none(g => ({ ...alone(g), toolsEnabled: false }));
    none(g => alone(g, { 'hello.markDone': { alone: true, model: false } }));
  });
  test('a manifest that drops the declaration ends the rule, whatever is stored', () => {
    const { registry } = world(g => alone(g));
    const dropped = copy(hello) as any;
    delete cap(dropped, 'hello.markDone').undo;
    registry.replace(remoteConnector(parseManifest(dropped, 'hello'), { url: 'http://hello', assert: async () => '' }));
    registry.govern('hello', alone(openGovernance()));
    expect(registry.governance('hello').capabilities['hello.markDone']).toEqual({ alone: true });
    expect(registry.aloneRule('hello', 'hello.markDone')).toBeUndefined();
  });
});
