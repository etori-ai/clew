import { describe, expect, test } from 'bun:test';
import { contractProblems, ToolStartRefSchema, ToolStartSchema } from '../../packages/contracts/src/index';
import {
  TOOL_FIELDS_MAX,
  TOOL_KEY_MAX,
  TOOL_LIST_ENTRIES_MAX,
  TOOL_LIST_ENTRY_MAX,
  TOOL_LONG_TEXT_MAX,
  ToolRefSchema,
  ToolValuesSchema,
} from '../../packages/contracts/src/tools';

/**
 * A prepared tool start as a turn's answer hands it to the browser (D176 item 3): `ToolStartSchema` in the contracts'
 * index repeats the bounds of the tools profile's values (`ToolValuesSchema`) and of a tool's key (`ToolRefSchema`),
 * since `tools.ts` imports the index and the index cannot import it. This holds the copies to the originals, so a bound
 * changed in one place fails here until it is changed in the other.
 */
/** A schema as JSON with its descriptions taken out: what it bounds, and nothing it says. */
function bounds(schema: unknown): unknown {
  return JSON.parse(JSON.stringify(schema), (key, value) => (key === 'description' ? undefined : value));
}
/** Whether a value passes a contract, as Clew's own check says. */
const passes = (schema: Parameters<typeof contractProblems>[0], value: unknown) =>
  contractProblems(schema, value, 1).length === 0;
const valuesOf = (values: Record<string, unknown>) => ({
  connector: 'flows',
  tool: 'mailing',
  name: 'Utskick',
  source: 'Flödena',
  values,
});

describe('a prepared tool start is held to the tools profile’s bounds (D176 item 3)', () => {
  test('its values are bounded as the profile’s values are, and its tool as the profile’s key for a tool', () => {
    expect(bounds(ToolStartSchema.properties.values)).toEqual(bounds(ToolValuesSchema));
    expect(bounds(ToolStartRefSchema.properties.tool)).toEqual(bounds(ToolRefSchema));
    expect(bounds(ToolStartSchema.properties.tool)).toEqual(bounds(ToolRefSchema));
  });

  test('a value is taken or refused alike by both, at each bound', () => {
    const key = (n: number) => 'k'.repeat(n);
    const fields = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`f${i}`, 'x']));
    const cases: Array<Record<string, unknown>> = [
      {},
      { amount: 1.5, title: 'Brev', recipients: ['a', 'b'] },
      fields(TOOL_FIELDS_MAX),
      fields(TOOL_FIELDS_MAX + 1),
      { [key(TOOL_KEY_MAX)]: 'x' },
      { [key(TOOL_KEY_MAX + 1)]: 'x' },
      { _underscore: 'x' },
      { 'har mellanslag': 'x' },
      { text: 'x'.repeat(TOOL_LONG_TEXT_MAX) },
      { text: 'x'.repeat(TOOL_LONG_TEXT_MAX + 1) },
      { list: Array.from({ length: TOOL_LIST_ENTRIES_MAX }, () => 'x') },
      { list: Array.from({ length: TOOL_LIST_ENTRIES_MAX + 1 }, () => 'x') },
      { list: ['x'.repeat(TOOL_LIST_ENTRY_MAX)] },
      { list: ['x'.repeat(TOOL_LIST_ENTRY_MAX + 1)] },
      { list: [1] },
      { flag: true },
      { nothing: null },
      { nested: { a: 'b' } },
    ];
    for (const values of cases)
      expect([values, passes(ToolStartSchema, valuesOf(values))]).toEqual([values, passes(ToolValuesSchema, values)]);
    // And the tool's key at its bounds and its pattern.
    for (const tool of ['a', 'a'.repeat(120), 'a'.repeat(121), 'flow:mailing.v2-a', '-leading', 'with space', ''])
      expect([tool, passes(ToolStartSchema, { ...valuesOf({}), tool })]).toEqual([tool, passes(ToolRefSchema, tool)]);
  });

  test('what is kept with the answer is the tool alone: the ref has no values and takes none', () => {
    expect(Object.keys(ToolStartRefSchema.properties).sort()).toEqual(['connector', 'name', 'source', 'tool']);
    expect(passes(ToolStartRefSchema, valuesOf({ amount: 1 }))).toBe(false);
    const { values: _values, ...ref } = valuesOf({});
    expect(passes(ToolStartRefSchema, ref)).toBe(true);
  });
});
