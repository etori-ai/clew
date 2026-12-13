import { describe, expect, test } from 'bun:test';
import type { MessageMeta } from '@clew/contracts';
import { answerCard, systemSaidBy } from '../src/answer-card';

const view = {
  capability: 'competence.attention',
  title: 'Krav som inte uppfylls',
  source: 'Kompetens',
  input: {},
  declared: true,
} as NonNullable<MessageMeta['view']>;
const meta = (over: Partial<MessageMeta> = {}): MessageMeta => ({ view, ...over }) as MessageMeta;

describe('the read whose system an answer’s card already says', () => {
  test('an open card says the system in its head, so the call of that read names no system', () => {
    expect(systemSaidBy(answerCard(meta(), true))).toBe('competence.attention');
  });
  test('an open card whose read came back with nothing to draw says no system, so the call keeps it', () => {
    expect(systemSaidBy(answerCard(meta(), true), true)).toBeUndefined();
  });
  test('a folded card says the system in its line; one that has no system to say leaves it to the call', () => {
    expect(systemSaidBy(answerCard(meta(), false))).toBe('competence.attention');
    expect(systemSaidBy(answerCard(meta({ view: { ...view, source: '' } }), false))).toBeUndefined();
  });
  test('a button says no system, and an answer without a view has no card', () => {
    expect(systemSaidBy(answerCard(meta({ view: { ...view, declared: false } }), true))).toBeUndefined();
    expect(systemSaidBy(answerCard(undefined, true))).toBeUndefined();
  });
});
