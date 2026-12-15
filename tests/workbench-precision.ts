import { randomUUID } from 'node:crypto';
import { typedWorkbenchTable, CapabilityError, type Actor, type Registry } from '@clew/connectors';

const id = 'workbench';
const actor: Actor = {
  id: 'check-' + randomUUID(),
  role: 'manager',
  name: 'Kontroll',
  unitId: 'check',
  unitLabel: 'Kontroll',
};
const rows = [
  {
    n: 1,
    code: '0012',
    ocr: '1234567890123456789012345',
    amount: 0.1,
    day: '2024-02-29',
    group_id: 'A',
    note: 'manual',
  },
  { n: 2, code: '0013', ocr: '1234567890123456789012346', amount: 0.2, day: '2024-03-01', group_id: 'A', note: null },
];

function data(kind: 'file' | 'table', prefix: string) {
  const values = rows.map(r => ({ ...r, ocr: prefix + r.ocr }));
  const text =
    kind === 'file'
      ? [
          'n,code,ocr,amount,day,group_id,note',
          ...values.map(row => [row.n, row.code, row.ocr, row.amount, row.day, row.group_id, row.note].join(',')),
        ].join('\n')
      : values.map(row => JSON.stringify(row)).join('\n');
  return new TextEncoder().encode(text + '\n');
}

export async function verifyWorkbench(registry: Registry) {
  if (!registry.workbenchFor(actor)) throw new Error('The synthetic manager has no workbench.');
  const space = randomUUID();
  // A read before writing separates an unavailable local signing authority from a failure during cleanup.
  if ((await registry.material(actor, id, space)).items.length) throw new Error('Expected an empty test space.');
  try {
    for (const [kind, name, mediaType] of [
      ['file', 'check.csv', 'text/csv'],
      ['table', 'check', 'application/x-ndjson'],
    ] as const) {
      const put = (prefix: string) =>
        registry.putMaterial(actor, id, {
          space,
          kind,
          name,
          mediaType,
          bytes: data(kind, prefix),
        });
      const check = (label: string, pass: boolean) => {
        console.log((pass ? 'ok' : 'FAIL') + ' ' + kind + ': ' + label);
        if (!pass) process.exitCode = 1;
      };
      const item = await put('ID');
      check('two rows and seven columns', item.rows === 2 && item.columns === 7);
      const query = async (sql: string) => {
        const answer = await registry.queryMaterial(actor, id, { space, item: item.ref, sql });
        if ('problem' in answer || answer.truncated) {
          check('query returned a complete result', false);
          return [];
        }
        return answer.rows;
      };
      const keys = await query('SELECT code, ocr FROM t ORDER BY n');
      check('leading zeros', keys.length === rows.length && rows.every((r, i) => keys[i]?.[0] === r.code));
      check('prefixed identifiers', keys.length === rows.length && rows.every((r, i) => keys[i]?.[1] === 'ID' + r.ocr));
      const dates = await query('SELECT CAST(day AS VARCHAR), note FROM t ORDER BY day');
      check(
        'leap day and missing value',
        dates.length === 2 && rows.every((r, i) => dates[i]?.[0] === r.day && dates[i]?.[1] === r.note),
      );
      const grouped = await query(
        'SELECT group_id, COUNT(*), COUNT(note), SUM(CAST(amount AS DECIMAL(18,2))) FROM t GROUP BY group_id',
      );
      check(
        'group and count non-null values',
        grouped.length === 1 &&
          grouped[0]?.[0] === 'A' &&
          String(grouped[0]?.[1]) === '2' &&
          String(grouped[0]?.[2]) === '1' &&
          /^0\.30*$/.test(String(grouped[0]?.[3])),
      );
      // The profile exposes rows. Round-trip a JSON Lines export of the returned values through the table path.
      const exported = await registry.putMaterial(actor, id, {
        space,
        kind: 'table',
        name: 'export',
        mediaType: 'application/x-ndjson',
        bytes: new TextEncoder().encode(
          keys
            .map(([code, ocr], i) => JSON.stringify({ code, ocr, day: dates[i]?.[0], note: dates[i]?.[1] }))
            .join('\n') + '\n',
        ),
      });
      const back = await registry.queryMaterial(actor, id, {
        space,
        item: exported.ref,
        sql: 'SELECT code, ocr, CAST(day AS VARCHAR), note FROM t ORDER BY code',
      });
      check(
        'export and reimport rows',
        !('problem' in back) &&
          !back.truncated &&
          back.rows.length === 2 &&
          rows.every((r, i) => JSON.stringify(back.rows[i]) === JSON.stringify([r.code, 'ID' + r.ocr, r.day, r.note])),
      );
      // Compare the aggregate as reported by the engine before any client-side rounding.
      const total = await query('SELECT SUM(amount) AS total FROM t');
      const exact = total.length === 1 && /^0\.30*$/.test(String(total[0]?.[0]));
      if (!exact) console.log('known upstream limitation: plain floating-point sum is approximate');
      const profile = await registry.inspectMaterial(actor, id, { space, item: item.ref });
      const hint = profile.columns.find(c => c.name === 'amount')?.hint;
      check('plain sum exact or decimal guidance present', exact || Boolean(hint?.includes('DECIMAL')));
      const decimal = await query('SELECT SUM(CAST(amount AS DECIMAL(18,2))) AS total FROM t');
      check('explicit decimal sum equals 0.30', decimal.length === 1 && /^0\.30*$/.test(String(decimal[0]?.[0])));
      try {
        const bare = await put('');
        const answer = await registry.queryMaterial(actor, id, {
          space,
          item: bare.ref,
          sql: 'SELECT ocr FROM t ORDER BY n',
        });
        check(
          'distinct long identifiers',
          !('problem' in answer) &&
            !answer.truncated &&
            answer.rows.length === rows.length &&
            rows.every((r, i) => answer.rows[i]?.[0] === r.ocr),
        );
      } catch (error) {
        if (!(
          error instanceof CapabilityError &&
          error.code === 'invalid' &&
          error.message.startsWith('Stora tal kan ha avrundats.')
        ))
          throw error;
        check('unsafe identifiers explicitly refused at upload', true);
      }
    }

    const columns = [
      { name: 'ocr', type: 'identifier' },
      { name: 'amount', type: 'decimal', scale: 2 },
      { name: 'day', type: 'date' },
      { name: 'note', type: 'text' },
    ] as const;
    const source = [
      [rows[0]!.ocr, '1234567890123456.10', '2024-02-29', 'yes'],
      [rows[0]!.ocr, '0.20', '2024-03-01', null],
      [rows[1]!.ocr, '-0.01', '2024-03-02', ''],
    ];
    const putTyped = (values: (string | null)[][]) =>
      registry.putMaterial(actor, id, { space, name: 'typed', ...typedWorkbenchTable(columns, values) });
    const typed = await putTyped(source);
    const inspected = await registry.inspectMaterial(actor, id, { space, item: typed.ref });
    if (JSON.stringify(inspected.sample) !== JSON.stringify(source) || inspected.columns[1]?.type !== 'DECIMAL(38,2)')
      throw new Error('Typed inspection changed the values or types.');
    const queryTyped = async (item: string, sql: string) => {
      const result = await registry.queryMaterial(actor, id, { space, item, sql });
      if ('problem' in result || result.truncated) throw new Error('Typed query failed');
      return result.rows;
    };
    const exportSql = 'SELECT ocr,amount,CAST(day AS VARCHAR),note FROM t ORDER BY day';
    const exactRows = await queryTyped(typed.ref, exportSql);
    if (JSON.stringify(exactRows) !== JSON.stringify(source)) throw new Error('Typed query changed the source values.');
    const exactExport = await putTyped(
      exactRows.map(row =>
        row.map(cell => {
          if (cell !== null && typeof cell !== 'string') throw new Error('Unexpected non-string cell.');
          return cell;
        }),
      ),
    );
    if (JSON.stringify(await queryTyped(exactExport.ref, exportSql)) !== JSON.stringify(source))
      throw new Error('Typed export changed the source values.');
    const totals = await queryTyped(typed.ref, 'SELECT ocr,SUM(amount) FROM t GROUP BY ocr ORDER BY ocr');
    if (
      JSON.stringify(totals) !==
      JSON.stringify([
        [rows[0]!.ocr, '1234567890123456.30'],
        [rows[1]!.ocr, '-0.01'],
      ])
    )
      throw new Error('Typed groups or amounts differ.');
    console.log(
      'ok typed: distinct identifiers, exact grouped money, dates, text, null and empty, export and reimport',
    );
  } finally {
    await registry.releaseMaterial(actor, id, { space });
    if ((await registry.material(actor, id, space)).items.length)
      throw new Error('Release did not clear the test space.');
    console.log('ok released test space');
  }
}
