import { describe, expect, test } from 'bun:test';
import {
  contractProblems,
  MessageMetaSchema,
  TOOL_START_SHOWN_MAX,
  ToolStartRefSchema,
  ToolStartSchema,
} from '../../packages/contracts/src/index';
import {
  TOOL_FIELDS_MAX,
  TOOL_KEY_MAX,
  TOOL_LABEL_MAX,
  TOOL_LIST_ENTRIES_MAX,
  TOOL_LIST_ENTRY_MAX,
  TOOL_LONG_TEXT_MAX,
  TOOL_SLOTS_MAX,
  ToolKeySchema,
  ToolRefSchema,
  ToolValuesSchema,
} from '../../packages/contracts/src/tools';

/**
 * A prepared tool start as the answer that prepared it keeps it (D176 item 3, as the product owner changed it on
 * 2026-12-11): `ToolStartSchema` in the contracts' index repeats the bounds of the tools profile's values
 * (`ToolValuesSchema`), of a tool's key (`ToolRefSchema`) and of a field's key and label, since `tools.ts` imports the
 * index and the index cannot import it. This holds the copies to the originals, so a bound changed in one place fails
 * here until it is changed in the other.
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
  filled: [],
  values,
});
/** A start with what was filled in as the card words it, and what is still empty and the file slots, as given. */
const shownOf = (shown: Record<string, unknown>) => ({ ...valuesOf({}), ...shown });
const field = (n: number) => ({ key: `f${n}`, label: `Fält ${n}`, value: 'x' });

describe('a prepared tool start is held to the tools profile’s bounds (D176 item 3)', () => {
  test('its values are bounded as the profile’s values are, and its tool as the profile’s key for a tool', () => {
    expect(bounds(ToolStartSchema.properties.values)).toEqual(bounds(ToolValuesSchema));
    expect(bounds(ToolStartRefSchema.properties.tool)).toEqual(bounds(ToolRefSchema));
    expect(bounds(ToolStartSchema.properties.tool)).toEqual(bounds(ToolRefSchema));
  });

  test('a filled-in field is named by the profile’s key for a field and its label bounded as the profile’s labels are', () => {
    const shown = ToolStartSchema.properties.filled;
    expect(bounds(shown.items.properties.key)).toEqual(bounds(ToolKeySchema));
    expect(bounds(shown.items.properties.label)).toMatchObject({ minLength: 1, maxLength: TOOL_LABEL_MAX });
    expect(bounds(shown)).toMatchObject({ maxItems: TOOL_FIELDS_MAX });
    expect(bounds(ToolStartSchema.properties.remaining)).toMatchObject({ maxItems: TOOL_FIELDS_MAX });
    const files = bounds(ToolStartSchema.properties.files) as { maxItems: number };
    expect(files.maxItems).toBeGreaterThanOrEqual(TOOL_SLOTS_MAX);
  });

  test('what was filled in, what is still empty and the file slots are taken or refused at each bound', () => {
    const cases: Array<[Record<string, unknown>, boolean]> = [
      [{}, true],
      [{ filled: Array.from({ length: TOOL_FIELDS_MAX }, (_, i) => field(i)) }, true],
      [{ filled: Array.from({ length: TOOL_FIELDS_MAX + 1 }, (_, i) => field(i)) }, false],
      [{ filled: [{ ...field(1), value: '' }] }, true],
      [{ filled: [{ ...field(1), value: 'x'.repeat(TOOL_START_SHOWN_MAX) }] }, true],
      [{ filled: [{ ...field(1), value: 'x'.repeat(TOOL_START_SHOWN_MAX + 1) }] }, false],
      [{ filled: [{ ...field(1), value: 'x'.repeat(TOOL_START_SHOWN_MAX - 1) + '…', cut: true }] }, true],
      [{ filled: [{ ...field(1), cut: false }] }, false],
      [{ filled: [{ ...field(1), label: '' }] }, false],
      [{ filled: [{ ...field(1), label: 'x'.repeat(TOOL_LABEL_MAX + 1) }] }, false],
      [{ filled: [{ ...field(1), key: '_underscore' }] }, false],
      [{ filled: [{ ...field(1), values: 'x' }] }, false],
      [{ filled: [{ key: 'f1', label: 'Fält' }] }, false],
      [{ remaining: ['Mottagare'] }, true],
      [{ remaining: [] }, false],
      [{ remaining: [''] }, false],
      [{ remaining: Array.from({ length: TOOL_FIELDS_MAX }, (_, i) => `Fält ${i}`) }, true],
      [{ remaining: Array.from({ length: TOOL_FIELDS_MAX + 1 }, (_, i) => `Fält ${i}`) }, false],
      [{ files: ['Bilaga'] }, true],
      [{ files: [] }, false],
      [{ files: Array.from({ length: 10 }, (_, i) => `Bilaga ${i}`) }, true],
      [{ files: Array.from({ length: 11 }, (_, i) => `Bilaga ${i}`) }, false],
      [{ files: ['x'.repeat(TOOL_LABEL_MAX + 1)] }, false],
    ];
    for (const [shown, taken] of cases)
      expect([shown, passes(ToolStartSchema, shownOf(shown))]).toEqual([shown, taken]);
    // A start without what was filled in is no start: only the ref, for a message written before, has none.
    const { filled: _filled, ...unshown } = valuesOf({});
    expect(passes(ToolStartSchema, unshown)).toBe(false);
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

  test('the part an audit row may name is the tool alone: the ref has no values and takes none', () => {
    expect(Object.keys(ToolStartRefSchema.properties).sort()).toEqual(['connector', 'name', 'source', 'tool']);
    expect(passes(ToolStartRefSchema, valuesOf({ amount: 1 }))).toBe(false);
    const { values: _values, filled: _filled, ...ref } = valuesOf({});
    expect(passes(ToolStartRefSchema, ref)).toBe(true);
  });

  test('a message keeps the whole start, and still reads one written before the values were kept, the tool alone', () => {
    const whole = shownOf({
      filled: [{ key: 'antal', label: 'Antal', value: '3' }],
      remaining: ['Mottagare'],
      files: ['Bilaga'],
      values: { antal: 3 },
    });
    const { values: _values, filled: _filled, ...ref } = valuesOf({});
    expect(passes(MessageMetaSchema, { toolStart: whole })).toBe(true);
    expect(passes(MessageMetaSchema, { toolStart: ref })).toBe(true);
    // Neither form half: values without what was filled in, nor what was filled in without the values.
    expect(passes(MessageMetaSchema, { toolStart: { ...ref, values: { antal: 3 } } })).toBe(false);
    expect(passes(MessageMetaSchema, { toolStart: { ...ref, filled: [] } })).toBe(false);
  });
});
