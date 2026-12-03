import { describe, expect, test } from 'bun:test';
import { checkContract } from '../../packages/contracts/src/index';
import { EntranceDocumentSchema } from '../../packages/contracts/src/entrances';
import { canonical, documentProblem, normalizeDocument } from '../../apps/server/src/modules/entrances/domain';
import { compiledChecks } from '../../apps/server/src/modules/entrances/adapters/checks';
import { REHAB_PAGE, managersEntrance, offeredOnly } from '../../scripts/entrance-seed';

/**
 * The development stack's managers' entrance (`scripts/entrance-seed.ts`) as the use cases will take it: in contract,
 * keeping every rule of a draft, its guidance page placed in "Ny som chef", and what is not offered to its editor left
 * out, a card of the page included, while a page and a link stay. Here beside the other tests that import the
 * composition, which the seed does; it reads no database.
 */
describe('the seeded managers entrance', () => {
  test('keeps every rule of a draft, as it is kept', () => {
    const document = managersEntrance();
    const checks = compiledChecks();
    expect(checkContract(EntranceDocumentSchema, document)).toBe(true);
    expect(checks.fits(document)).toBe(true);
    expect(documentProblem(normalizeDocument(document), checks.parse)).toBeUndefined();
    expect(canonical(normalizeDocument(document))).toBe(canonical(document));
    const placed = document.views.find(v => v.key === 'ny-som-chef')!.sections.flatMap(s => s.items);
    expect(placed.filter(item => item.kind === 'page')).toEqual([
      { kind: 'page', key: 'rehab-sidan', page: REHAB_PAGE.key, line: 'Från första sjukdagen till återgång i arbete.' },
    ]);
    // Of the usable kinds only: no files, no assistant.
    expect(new Set(document.pages![0]!.blocks.map(b => b.kind))).toEqual(
      new Set([
        'text',
        'part',
        'cards',
        'notice',
        'chooser',
        'checklist',
        'comparison',
        'questions',
        'copy',
        'contact',
      ]),
    );
  });
  test('leaves out what is not offered to its editor, a card of the page included, and keeps pages and links', () => {
    const { document, left } = offeredOnly(managersEntrance(), new Set(['view:hr.absenceOverview']));
    expect(left).toContain('view:hr.rehabRoutine');
    const cards = document.pages![0]!.blocks.find(b => b.id === 'i-systemen')!;
    expect(cards.kind === 'cards' && cards.cards.map(c => c.id)).toEqual(['franvaron']);
    expect(document.views[1]!.sections[0]!.items.map(item => item.kind)).toContain('page');
    // Nothing offered: the group of cards that led on goes, the page's own blocks stay.
    const none = offeredOnly(managersEntrance(), new Set()).document;
    expect(none.pages![0]!.blocks.some(b => b.id === 'i-systemen')).toBe(false);
    expect(none.pages![0]!.blocks.some(b => b.id === 'steg')).toBe(true);
  });
});
