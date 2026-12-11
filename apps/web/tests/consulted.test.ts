import { describe, expect, test } from 'bun:test';
import type { ConsultedAnswer, Thread } from '@clew/contracts';
import { consultedWords, sideMessages, talkingTo } from '../src/conversation-about';
import { namedInConversation } from '../src/conversation-named';
import { consulting, onTurnEvent, type PendingTurn } from '../src/components/conversation/turns';

/**
 * Clew's assistant consulting another system's assistant in the middle of its turn (D177 item 9, D176 item 3): the turn
 * on its way as the stream says it, the line over a consulted answer, and what the panel beside the conversation, the
 * menu over what the conversation named and Alla samtal make of a conversation in which an assistant was consulted.
 */
const AT = '2026-12-11T10:00:00.000Z';
const KB = { id: 'kunskap:hr', name: 'Kunskapsassistenten', source: 'Kunskapsbanken' };
const ECON = { id: 'kunskap:ekonomi', name: 'Ekonomiassistenten', source: 'Kunskapsbanken' };
const kept: ConsultedAnswer = {
  assistant: KB.id,
  name: KB.name,
  source: KB.source,
  body: 'Du har **25 semesterdagar** per år.',
  link: 'https://kunskap.example/samtal/1',
  cites: [{ label: 'Semesterregler', link: 'https://intra.example/semester' }],
};
const asking = (): PendingTurn => ({
  text: 'Hur många semesterdagar har jag?',
  chips: [],
  at: AT,
  steps: [],
  answer: '',
});

describe('the turn on its way as its stream says it (D36, D177 item 9)', () => {
  test('a consulted answer grows in its place, starts over on a reset, and is replaced by what is kept', () => {
    let p = onTurnEvent(asking(), { type: 'consult', assistant: KB, delta: '' });
    expect(p.consulted).toEqual([{ assistant: KB.id, name: KB.name, source: KB.source, body: '', writing: true }]);
    expect(consulting(p)).toBe(true);
    p = onTurnEvent(p, { type: 'consult', assistant: KB, delta: 'Du har ' });
    p = onTurnEvent(p, { type: 'consult', assistant: KB, delta: '25 dagar.' });
    expect(p.consulted![0]!.body).toBe('Du har 25 dagar.');
    p = onTurnEvent(p, { type: 'consult', assistant: KB, delta: 'Du har', reset: true });
    expect(p.consulted![0]!.body).toBe('Du har');
    p = onTurnEvent(p, { type: 'consulted', answer: kept });
    expect(p.consulted).toEqual([kept]);
    expect(consulting(p)).toBe(false);
    // Clew's own words come after, and are its own: nothing of the consulted answer is in them.
    p = onTurnEvent(p, { type: 'text', delta: 'Jag kan lägga in ledigheten.' });
    expect(p.answer).toBe('Jag kan lägga in ledigheten.');
    expect(p.consulted).toEqual([kept]);
  });
  test('two assistants stand in the order asked, and one asked twice in a turn stands twice', () => {
    let p = onTurnEvent(asking(), { type: 'consult', assistant: KB, delta: 'Ett.' });
    p = onTurnEvent(p, { type: 'consulted', answer: { ...kept, body: 'Ett.' } });
    p = onTurnEvent(p, { type: 'consult', assistant: ECON, delta: 'Två.' });
    expect(p.consulted!.map(c => [c.assistant, c.body, !!c.writing])).toEqual([
      [KB.id, 'Ett.', false],
      [ECON.id, 'Två.', true],
    ]);
    p = onTurnEvent(p, { type: 'consulted', answer: { ...kept, assistant: ECON.id, name: ECON.name, body: 'Två.' } });
    p = onTurnEvent(p, { type: 'consult', assistant: KB, delta: 'Tre.' });
    expect(p.consulted!.map(c => c.body)).toEqual(['Ett.', 'Två.', 'Tre.']);
  });
  test('an answer kept with no words streamed before it, and one that failed, stand as they are kept', () => {
    const failed: ConsultedAnswer = {
      ...KB,
      assistant: KB.id,
      body: 'Kunskapsbanken svarar inte just nu.',
      failed: true,
    };
    const p = onTurnEvent(asking(), { type: 'consulted', answer: failed });
    expect(p.consulted).toEqual([failed]);
    expect(consulting(p)).toBe(false);
  });
  test('a read, Clew’s text and a turn handed on are folded as before', () => {
    const step = { id: 's1', capability: 'clew.handover', title: 'Frågar Kunskapsassistenten', source: KB.source };
    let p = onTurnEvent(asking(), { type: 'step', step: { ...step, status: 'running' } });
    p = onTurnEvent(p, { type: 'step', step: { ...step, status: 'complete', ms: 800 } });
    expect(p.steps).toEqual([{ ...step, status: 'complete', ms: 800 }]);
    p = onTurnEvent(p, { type: 'text', delta: 'Hej' });
    p = onTurnEvent(p, { type: 'text', delta: ' där' });
    expect(p.answer).toBe('Hej där');
    p = onTurnEvent(p, { type: 'handed', assistant: KB });
    expect(p).toMatchObject({ handed: KB, answer: '' });
  });
});

describe('the line over a consulted answer says Clew’s assistant sent the person’s question there', () => {
  test('in Clew’s words, with the assistant and its system named', () => {
    expect(consultedWords(KB)).toBe('Assistenten ställde din fråga till Kunskapsassistenten i Kunskapsbanken');
  });
});

type Said = Thread['messages'][number];
const question: Said = { id: 'u0', role: 'user', body: 'Hur många semesterdagar har jag?', createdAt: AT };
const consultedTurn: Said = {
  id: 'a0',
  role: 'assistant',
  body: 'Jag kan lägga in ledigheten om du vill.',
  createdAt: AT,
  meta: { assistant: 'model', consulted: [kept] },
};
const handover = { assistant: KB.id, name: KB.name, source: KB.source, session: 's-1' };

describe('a conversation in which Clew’s assistant consulted another system’s assistant', () => {
  test('the assistant’s panel holds the question Clew sent and the answer as that assistant’s own', () => {
    const exchange = sideMessages([question, consultedTurn], KB.id);
    expect(exchange.map(m => [m.role, m.body])).toEqual([
      ['user', question.body],
      ['assistant', kept.body],
    ]);
    // The question is the person's as it stands in the transcript: nothing says the person sent it there.
    expect(exchange[0]).toBe(question);
    expect(exchange[1]!.meta?.handover).toEqual({
      assistant: KB.id,
      name: KB.name,
      source: KB.source,
      link: kept.link,
      cites: kept.cites,
    });
    // Clew's own words are not that assistant's, and another assistant's panel holds none of it.
    expect(exchange.some(m => m.body === consultedTurn.body)).toBe(false);
    expect(sideMessages([question, consultedTurn], ECON.id)).toEqual([]);
  });
  test('one that did not answer is kept in its panel as not answered, in Clew’s words', () => {
    const failed = {
      ...consultedTurn,
      meta: { consulted: [{ ...kept, body: 'Svarar inte.', failed: true as const }] },
    };
    const [, said] = sideMessages([question, failed], KB.id);
    expect(said!.meta?.handover).toMatchObject({ assistant: KB.id, failed: true });
    expect(said!.body).toBe('Svarar inte.');
  });
  test('Alla samtal says the conversation is with Clew’s assistant: no question of the person’s went to the other', () => {
    expect(talkingTo({ handover, messages: [question, consultedTurn] })).toBeNull();
    // Once the person asks it themself, it is with that assistant as before.
    const asked: Said = {
      ...question,
      id: 'u1',
      meta: { handed: { assistant: KB.id, name: KB.name, source: KB.source } },
    };
    expect(talkingTo({ handover, messages: [question, consultedTurn, asked] })).toMatchObject({ id: KB.id });
  });
  test('the menu over what the conversation named leads to the consulted assistant’s panel', () => {
    const sections = namedInConversation(
      [question, consultedTurn],
      { pathname: '/conversations/c1', search: '' },
      {
        item: () => undefined,
        views: [],
      },
    );
    expect(sections).toEqual([
      {
        id: 'assistants',
        title: 'Assistenter · 1',
        things: [
          {
            key: `assistant:${KB.id}`,
            label: KB.name,
            detail: `Assistent · ${KB.source}`,
            href: '/conversations/c1?assistant=kunskap%3Ahr',
            current: false,
          },
        ],
      },
    ]);
  });
});
