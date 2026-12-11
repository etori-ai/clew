import { describe, expect, test } from 'bun:test';
import type { EntranceDocument, EntranceItem } from '@clew/contracts/entrances';
import { cardOf } from '../../apps/web/src/pages/admin/entrance-draft';
import { cardMark, reachWords } from '../../apps/web/src/pages/admin/entrance-words';

/**
 * What an entrance's workspace says of an assistant or a tool whose system did not answer when it was asked for the
 * editor: that the system is silent, named by its label, and never "Visas inte för dig", which would claim the editor
 * may not use it; and the card is called by its kind and system, never by its reference.
 */
const tool: EntranceItem = { kind: 'tool', key: 't', id: 'eneo:4b3d5b5d-2582-4d7b-b86f-f82e5b61bf31' };
const assistant: EntranceItem = { kind: 'assistant', key: 'a', id: 'eneo:hr' };
const doc: EntranceDocument = {
  name: 'Chef',
  audience: { mode: 'all' },
  views: [
    {
      key: 'v',
      name: 'V',
      opensFirstFor: { mode: 'all' },
      sections: [{ key: 's', heading: 'S', items: [tool, assistant] }],
    },
  ],
};
const place = { view: 'v', section: 's', order: 0 };
const silent = { resolves: false, silent: true, source: 'Eneo' } as const;

describe('a card whose system did not answer', () => {
  test('is marked with the system that is silent, on the canvas and in Egenskaper', () => {
    expect(cardMark(tool, silent, null)).toBe('Eneo svarar inte');
    expect(cardMark(assistant, silent, null)).toBe('Eneo svarar inte');
    const words = reachWords(tool, silent, null, 'Eneo');
    expect(words?.title).toBe('Eneo svarar inte');
    expect(words?.tone).toBe('warning');
    expect(words?.about).toContain('inget svar från Eneo');
    expect(reachWords(assistant, silent, null, 'Eneo')?.about).toContain('fråga assistenten');
  });

  test('is called by its kind and its system, never by its reference', () => {
    const context = { entrance: 'chef' };
    expect(cardOf(doc, tool, silent, place, context)).toMatchObject({ name: 'Verktyg från Eneo', source: 'Eneo' });
    expect(cardOf(doc, assistant, silent, place, context)).toMatchObject({
      name: 'Assistent från Eneo',
      source: 'Eneo',
    });
  });

  test('one the editor may not use is still only not shown for them, with nothing named', () => {
    expect(cardMark(tool, { resolves: false }, null)).toBe('Visas inte för dig');
    expect(reachWords(tool, { resolves: false }, null, 'eneo')?.title).toBe('Visas inte för dig');
    expect(cardOf(doc, tool, { resolves: false }, place, { entrance: 'chef' }).name).toBe(tool.id);
  });
});
