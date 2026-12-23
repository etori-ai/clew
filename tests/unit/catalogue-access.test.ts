import { describe, expect, test } from 'bun:test';
import { setImmediate } from 'node:timers/promises';
import { findTool } from '../../apps/server/src/assistant/catalogue';
import { assistantFunctions } from '../../apps/server/src/assistant/functions';
import { registryEntranceTools } from '../../apps/server/src/connectors/tools';
import { audiencedActorOf, openGovernance, type Capability, type Connector } from '../../packages/connectors/src/index';
import { ToolDescribeInputSchema, ToolResultInputSchema } from '../../packages/contracts/src/tools';
import { Registry } from '../registry';
import { fromGrant } from '../session-desk';

const person = fromGrant();
const actor = audiencedActorOf(person);
const key = { connector: 'flows', ref: 'mailing' };
const tool = { ref: key.ref, name: 'Utskick', kept: false, model: false };

function source(id: string, list: Capability['run'], describe?: () => void | Promise<void>): Connector {
  const never = async (): Promise<never> => {
    throw new Error('unexpected tool run');
  };
  const object = { type: 'object' } as Capability['input'];
  const read = (name: string, input: Capability['input'], run: Capability['run']): Capability => ({
    name,
    input,
    run,
    title: 'Verktyg',
    description: 'Verktyg',
    kind: 'read',
    output: object,
    scope: {},
    model: false,
  });
  const names = { list: id + '.tools', describe: id + '.tool', result: id + '.result' };
  return {
    id,
    kind: 'passthrough',
    source: id,
    protocol: 1,
    areas: [],
    capabilities: [
      read(names.list, object, list),
      read(names.describe, ToolDescribeInputSchema, async () => {
        await describe?.();
        return { ...tool, version: '1', fields: [], files: [], answer: { kind: 'text' } };
      }),
      read(names.result, ToolResultInputSchema, never),
    ],
    tools: { ...names, start: never, state: never, release: never, file: never },
  };
}

function catalogue(
  list: Capability['run'] = async () => ({ tools: [{ ...tool, personal: false }] }),
  describe?: () => void,
) {
  const registry = new Registry().register(source(key.connector, list, describe));
  return { registry, entrance: registryEntranceTools(registry), model: assistantFunctions({ registry }).catalogue! };
}

describe('one tool through an entrance and through the assistant', () => {
  for (const [label, capabilities, visible, listed, form] of [
    ['open', {}, true, true, true],
    ['model may know only the name', { 'flows.tool': { model: false } }, true, true, false],
    ['model may not know of the tool', { 'flows.tools': { model: false } }, true, false, false],
    ['person may not list', { 'flows.tools': { enabled: false } }, false, false, false],
  ] as const) {
    test(label, async () => {
      const { registry, entrance, model } = catalogue();
      registry.govern('flows', { ...openGovernance(), capabilities });
      const ids = visible ? ['flows:mailing'] : [];
      expect((await entrance.tools(person)).tools.map(t => t.id)).toEqual(ids);
      expect((await entrance.placedTools(person, ['flows:mailing'])).tools.map(t => t.id)).toEqual(ids);
      expect(model.sources(person)).toEqual(listed ? ['flows'] : []);
      expect((await model.tools(person)).tools.map(t => t.ref)).toEqual(listed ? [key.ref] : []);
      if (form) expect(await model.form(person, key)).toMatchObject({ ...key, name: tool.name });
      else await expect(model.form(person, key)).rejects.toMatchObject({ code: 'not-found' });
    });
  }

  test('closing the listing to the model while describing a tool withholds the form, but leaves the card', async () => {
    const { registry, entrance, model } = catalogue(undefined, () => {
      registry.govern('flows', { ...openGovernance(), capabilities: { 'flows.tools': { model: false } } });
    });
    await expect(model.form(person, key)).rejects.toMatchObject({ code: 'not-found' });
    expect((await entrance.placedTools(person, ['flows:mailing'])).tools).toHaveLength(1);
  });

  test('a failed source and a successful empty listing differ for both readers', async () => {
    for (const complete of [true, false]) {
      const { model, entrance } = catalogue(async () => {
        if (!complete) throw new Error('unavailable');
        return { tools: [] };
      });
      expect(await entrance.tools(person)).toEqual({ complete, tools: [] });
      expect(await model.tools(person)).toEqual({ complete, tools: [] });
      const find = findTool({ reads: [], tools: () => model.tools(person) });
      const answer = await find.execute({ query: 'utskick' });
      if (complete) expect(answer).toMatchObject({ hittade: 0, note: expect.stringContaining('Inget passade') });
      else
        expect(answer).toMatchObject({ hittade: 0, ofullständig: true, note: expect.stringContaining('ofullständig') });
    }
  });

  test('a partial listing keeps matches from the responding source and tells the model about the gap', async () => {
    const { registry, model } = catalogue();
    registry.register(
      source('other', async () => {
        throw new Error('unavailable');
      }),
    );
    const find = findTool({ reads: [], tools: () => model.tools(person) });
    expect(await find.execute({ query: 'utskick' })).toMatchObject({
      verktyg: [{ id: 'flows:mailing', namn: 'Utskick' }],
      ofullständig: true,
      note: expect.stringContaining('ofullständig'),
    });
  });

  test('a lost session while the last source fails aborts the whole listing', async () => {
    const { registry, model } = catalogue();
    let active = true;
    registry.register(
      source('other', async () => {
        await setImmediate();
        active = false;
        throw new Error('unavailable');
      }),
    );
    const ended = new Error('session ended');
    await expect(
      model.tools({
        ...person,
        authorize: async () => {
          if (!active) throw ended;
          return person.authorize();
        },
      }),
    ).rejects.toBe(ended);
  });

  for (const reader of ['entrance', 'assistant'] as const) {
    test(reader + ' drops an already answered listing revoked while a second source is still answering', async () => {
      const { registry, entrance } = catalogue();
      registry.register(
        source('other', async () => {
          // The first source answers immediately. Let its post-read checks finish before changing the rule.
          await setImmediate();
          registry.govern('flows', {
            ...openGovernance(),
            ...(reader === 'assistant' ? { toolsEnabled: false } : { state: 'disabled' }),
          });
          return { tools: [{ ...tool, personal: false }] };
        }),
      );
      const result = reader === 'assistant' ? await registry.toolsForModel(actor) : await entrance.tools(person);
      expect(result.tools.map(t => t.connector)).toEqual(['other']);
      expect(result.complete).toBe(false);
    });
  }

  for (const change of ['disable', 'deny declaration', 'replace'] as const) {
    test(`a placed tool disappears when its source changes during another declaration (${change})`, async () => {
      const { registry, entrance } = catalogue();
      const empty = async () => ({ tools: [] });
      registry.register(
        source('other', empty, async () => {
          await setImmediate();
          if (change === 'replace') {
            registry.unregister('flows');
            registry.register(source('flows', empty));
          } else {
            registry.govern('flows', {
              ...openGovernance(),
              ...(change === 'disable'
                ? { state: 'disabled' as const }
                : { capabilities: { 'flows.tool': { enabled: false } } }),
            });
          }
        }),
      );
      const answer = await entrance.placedTools(person, ['flows:mailing', 'other:mailing']);
      expect(answer.tools.map(t => t.connector)).toEqual(['other']);
      expect(answer.complete).toBe(false);
    });
  }
});
