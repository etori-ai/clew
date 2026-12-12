import { describe, expect, test } from 'bun:test';
import type { ThreadMessage } from '@clew/contracts';
import { ApiError } from '../src/api-error';
import { DOT } from '../src/dot';
import {
  CHART_GONE,
  FULL,
  MATERIAL_STEPS,
  chartTableGone,
  expiryWords,
  goneWords,
  itemWords,
  keptWords,
  materialNames,
  materialStepWords,
  offerWords,
  rowsWords,
} from '../src/working-material';

// The words the box's drawer and the transcript say of the working material (D176 item 5).
describe('working material in words', () => {
  test('an item says its rows, a workbook its sheets, a kept table that the assistant kept it', () => {
    expect(rowsWords({ rows: 1840 })).toBe('1 840 rader');
    expect(rowsWords({ rows: 1 })).toBe('1 rad');
    expect(rowsWords({ rows: 12, sheets: ['Blad1'] })).toBe('12 rader');
    expect(rowsWords({ rows: 1840, sheets: ['Jan', 'Feb', 'Mar'] })).toBe(`3 blad${DOT}1\u00a0840 rader i det första`);
    expect(itemWords({ kind: 'file', rows: 3 })).toBe('3 rader');
    expect(itemWords({ kind: 'table', rows: 220 })).toBe(`Sparad av assistenten${DOT}220 rader`);
  });

  test('the line under the list says when the material goes, in Swedish time', () => {
    // 21:15 UTC is 22:15 in Stockholm in December: this evening.
    expect(expiryWords(['2026-12-12T21:15:00Z'], '2026-12-12')).toBe('Tas bort automatiskt i kväll kl. 22:15');
    expect(expiryWords(['2026-12-12T13:00:00Z'], '2026-12-12')).toBe('Tas bort automatiskt i dag kl. 14:00');
    expect(expiryWords(['2026-12-13T08:30:00Z'], '2026-12-12')).toBe('Tas bort automatiskt i morgon kl. 09:30');
    expect(expiryWords(['2026-12-15T08:30:00Z'], '2026-12-12')).toBe(
      'Tas bort automatiskt tisdag 15 december kl. 09:30',
    );
    // Handed in at different times, the first to go is said.
    expect(expiryWords(['2026-12-13T08:30:00Z', '2026-12-12T21:15:00Z'], '2026-12-12')).toBe(
      'Det första tas bort automatiskt i kväll kl. 22:15',
    );
    expect(expiryWords([], '2026-12-12')).toBeNull();
  });

  test('what is gone is said plainly, with what the person can do', () => {
    expect(goneWords({ kind: 'file', name: 'budget.xlsx' })).toBe(
      'budget.xlsx finns inte kvar. Lägg till filen igen om du vill fortsätta räkna på den.',
    );
    expect(goneWords({ kind: 'table', name: 'Sjukfrånvaro per enhet' })).toBe(
      'Sjukfrånvaro per enhet finns inte kvar. Fråga igen så hämtas den på nytt.',
    );
  });

  test('an answer that kept a table says what it kept', () => {
    expect(keptWords({ name: 'Sjukfrånvaro per enhet', rows: 1840 })).toBe(
      'Sparat som arbetsmaterial: Sjukfrånvaro per enhet, 1 840 rader',
    );
    expect(keptWords({ name: 'Ärenden' })).toBe('Sparat som arbetsmaterial: Ärenden');
  });

  test('the file field says what it takes, and when it is full', () => {
    expect(offerWords({ endings: ['.csv', '.tsv', '.xlsx'], maxBytes: 20 * 1024 * 1024 })).toBe(
      'En tabell som .csv, .tsv eller .xlsx, högst 20 MB.',
    );
    expect(FULL).toBe('Arbetsmaterialet rymmer högst 20 filer och tabeller. Ta bort något för att lägga till en fil.');
  });

  test('the four steps of the working material say themselves: their streamed title is the whole sentence', () => {
    expect([...MATERIAL_STEPS]).toEqual(['clew.inspect', 'clew.query', 'clew.chart', 'clew.keep']);
    expect(MATERIAL_STEPS.has('clew.handover')).toBe(false);
  });

  // An answer read again keeps only each step's kind and refs: the conversation names the items.
  const SPACE = '00000000-0000-4000-8000-000000000001';
  const messages: Pick<ThreadMessage, 'meta'>[] = [
    { meta: { material: { space: SPACE, items: [{ ref: 'fil-1', kind: 'file', name: 'budget.csv', rows: 120 }] } } },
    { meta: {} },
    {
      meta: {
        material: {
          space: SPACE,
          items: [{ ref: 'tabell-1', kind: 'table', name: 'Fakturor · Ekonomisystemet', rows: 1840 }],
        },
      },
    },
  ];
  const nameOf = materialNames(messages, {
    items: [
      {
        ref: 'fil-2',
        kind: 'file',
        name: 'personal.xlsx',
        size: 10,
        rows: 1,
        columns: 2,
        expires: '2026-12-12T21:15:00Z',
      },
      // A message's name stands: the list is read after.
      {
        ref: 'fil-1',
        kind: 'file',
        name: 'annat.csv',
        size: 10,
        rows: 1,
        columns: 2,
        expires: '2026-12-12T21:15:00Z',
      },
    ],
    gone: [{ ref: 'fil-0', kind: 'file', name: 'gammal.csv' }],
  });

  test('the conversation names an item by what its messages brought or kept, then by what its material holds or lost', () => {
    expect(nameOf('fil-1')).toEqual({ name: 'budget.csv', rows: 120 });
    expect(nameOf('tabell-1')).toEqual({ name: 'Fakturor · Ekonomisystemet', rows: 1840 });
    expect(nameOf('fil-2')).toEqual({ name: 'personal.xlsx', rows: 1 });
    expect(nameOf('fil-0')).toEqual({ name: 'gammal.csv' });
    expect(nameOf('okand')).toBeUndefined();
    expect(materialNames([])('fil-1')).toBeUndefined();
  });

  test('a step read again says what was done, in the past tense or as what could not be done', () => {
    expect(materialStepWords({ kind: 'inspect', items: ['fil-1'] }, nameOf)).toBe('Tittade på budget.csv');
    expect(materialStepWords({ kind: 'inspect', items: ['fil-1'], failed: true }, nameOf)).toBe(
      'Kunde inte titta på budget.csv',
    );
    expect(materialStepWords({ kind: 'query', items: ['fil-1'] }, nameOf)).toBe('Räknade på budget.csv');
    expect(materialStepWords({ kind: 'query', items: ['fil-1', 'fil-2'] }, nameOf)).toBe(
      'Räknade på budget.csv och personal.xlsx',
    );
    expect(materialStepWords({ kind: 'query', items: ['fil-1', 'fil-2', 'tabell-1'], failed: true }, nameOf)).toBe(
      'Kunde inte räkna på budget.csv, personal.xlsx och Fakturor · Ekonomisystemet',
    );
    expect(materialStepWords({ kind: 'chart', items: ['fil-1'] }, nameOf)).toBe('Ritade ett diagram');
    expect(materialStepWords({ kind: 'chart', items: ['fil-1'], failed: true }, nameOf)).toBe(
      'Kunde inte rita diagrammet',
    );
  });

  test('a ref the conversation does not name is the working material, said once', () => {
    expect(materialStepWords({ kind: 'query', items: ['okand'] }, nameOf)).toBe('Räknade på arbetsmaterialet');
    expect(materialStepWords({ kind: 'query', items: ['okand', 'annan'] }, nameOf)).toBe('Räknade på arbetsmaterialet');
    expect(materialStepWords({ kind: 'inspect', items: ['okand'], failed: true }, nameOf)).toBe(
      'Kunde inte titta på arbetsmaterialet',
    );
    expect(materialStepWords({ kind: 'query', items: ['fil-1', 'okand'] }, nameOf)).toBe(
      'Räknade på budget.csv och arbetsmaterialet',
    );
    expect(materialStepWords({ kind: 'query', items: [] }, nameOf)).toBe('Räknade på arbetsmaterialet');
  });

  test('a table kept says its name with its system, and its rows when the answer kept them', () => {
    expect(materialStepWords({ kind: 'keep', items: ['tabell-1'] }, nameOf)).toBe(
      'Sparade Fakturor · Ekonomisystemet som arbetsmaterial (1 840 rader)',
    );
    expect(materialStepWords({ kind: 'keep', items: ['fil-0'] }, nameOf)).toBe('Sparade gammal.csv som arbetsmaterial');
    expect(materialStepWords({ kind: 'keep', items: ['fil-2'] }, nameOf)).toBe(
      'Sparade personal.xlsx som arbetsmaterial (1 rad)',
    );
    expect(materialStepWords({ kind: 'keep', items: ['okand'] }, nameOf)).toBe('Sparade en tabell som arbetsmaterial');
  });

  test('a chart whose table is gone is told by its read’s refusal, and only for a chart', () => {
    const gone = new ApiError(400, 'Arbetsmaterialet finns inte.');
    expect(chartTableGone('workbench.bars', gone)).toBe(true);
    expect(chartTableGone('raknebord.lines', gone)).toBe(true);
    expect(chartTableGone('workbench.query', gone)).toBe(false);
    expect(chartTableGone('workbench.barsx', gone)).toBe(false);
    // Any other failure leaves the card as it was: the button to the whole read.
    expect(chartTableGone('workbench.bars', new ApiError(400, 'Frågan gick inte att köra.'))).toBe(false);
    expect(chartTableGone('workbench.bars', new ApiError(503, 'Arbetsmaterialet finns inte.'))).toBe(false);
    expect(chartTableGone('workbench.bars', new ApiError(404, 'Okänd förmåga.'))).toBe(false);
    expect(chartTableGone('workbench.bars', new Error('Arbetsmaterialet finns inte.'))).toBe(false);
    expect(chartTableGone('workbench.bars', null)).toBe(false);
    expect(CHART_GONE).toBe('Diagrammet går inte att rita igen: tabellen det räknades på finns inte kvar.');
  });
});
