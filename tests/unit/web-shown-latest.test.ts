import { describe, expect, test } from 'bun:test';
import type { Thread } from '@clew/contracts';
import { shownLatest } from '../../apps/web/src/conversation-about';

/**
 * D150 on the page: what a turn's response drew, a week, a draft and Clew's own actions to confirm, belongs to the
 * answer it came with. The page keeps the response after the conversation has been read again, so it is drawn only
 * while that answer is still sent.
 */
describe('the latest response is drawn while its answer is shown (D150)', () => {
  const said = (id: string, role: 'user' | 'assistant', withheld = false): Thread['messages'][number] => ({
    id,
    role,
    body: withheld ? '' : 'Text.',
    createdAt: '2026-11-12T08:00:00.000Z',
    ...(withheld ? { meta: { withheld: 'about' as const } } : {}),
  });
  const response = { thread: { messages: [said('q1', 'user'), said('a1', 'assistant')] }, draft: 'the week' };

  test('the response stands while the conversation sends its answer, and with no conversation read', () => {
    expect(shownLatest(response, { messages: [said('q1', 'user'), said('a1', 'assistant')] })).toBe(response);
    expect(shownLatest(response, null)).toBe(response);
    expect(shownLatest(null, { messages: [] })).toBeNull();
  });
  test('it goes when the conversation holds a line in its answer’s place', () => {
    expect(shownLatest(response, { messages: [said('q1', 'user'), said('a1', 'assistant', true)] })).toBeNull();
  });
  test('a later message that is shown does not bring it back: the response is the earlier answer’s', () => {
    const later = [said('q1', 'user'), said('a1', 'assistant', true), said('q2', 'user'), said('a2', 'assistant')];
    expect(shownLatest(response, { messages: later })).toBeNull();
  });
  test('a later answer that is withheld does not take a shown answer’s response with it', () => {
    const later = [said('q1', 'user'), said('a1', 'assistant'), said('q2', 'user'), said('a2', 'assistant', true)];
    expect(shownLatest(response, { messages: later })).toBe(response);
  });
});
