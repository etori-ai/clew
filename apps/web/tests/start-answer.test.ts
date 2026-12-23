import { describe, expect, test } from 'bun:test';
import { rowsSummary } from '../src/answer-card';
import { rowMark, type ThreadMessage, type View } from '@clew/contracts';
import {
  answerEyebrow,
  answeredRows,
  alsoNamed,
  changedSince,
  connectedRead,
  drawsUnderlag,
  groundsOf,
  leadsToFollowUp,
  namedItems,
  newestExchange,
  otherReads,
  pageHoldsMore,
  previousExchange,
  refreshable,
  sameInput,
  type Ground,
  type NamedRead,
  type ReadsKnown,
} from '../src/start-answer';

const AT = '2026-11-19T08:00:00.000Z';
type Meta = ThreadMessage['meta'];
const asked = (id: string, body: string, meta?: Meta): ThreadMessage =>
  ({ id, role: 'user', body, createdAt: AT, ...(meta ? { meta } : {}) }) as ThreadMessage;
const answered = (id: string, body: string, meta?: Meta): ThreadMessage =>
  ({ id, role: 'assistant', body, createdAt: AT, ...(meta ? { meta } : {}) }) as ThreadMessage;
const TITLES: Record<string, string> = { 'clew.threads': 'Att göra', 'calendar.today': 'Kalender' };
const titleOf = (capability: string) => TITLES[capability];
const eneo = { assistant: 'eneo:hr', name: 'HR-assistenten', source: 'Eneo', session: 's1' };

describe('the newest exchange under Hem’s line (D138 item 9)', () => {
  test('is the last question and the answer written to it; the earlier ones stay in the conversation', () => {
    const messages = [asked('q1', 'Första'), answered('a1', 'Ett'), asked('q2', 'Andra'), answered('a2', 'Två')];
    expect(newestExchange(messages)).toEqual({ question: messages[2]!, answer: messages[3]! });
  });
  test('a question not answered yet stands alone', () => {
    const messages = [asked('q1', 'Första'), answered('a1', 'Ett'), asked('q2', 'Andra')];
    expect(newestExchange(messages)).toEqual({ question: messages[2]!, answer: null });
  });
  test('what was said in the panel of another system’s assistant is never the newest exchange', () => {
    const messages = [
      asked('q1', 'Första'),
      answered('a1', 'Ett'),
      asked('q2', 'I sidofältet', { handed: { ...eneo, side: true } }),
      answered('a2', 'Från Eneo', { handover: { ...eneo, side: true } }),
    ];
    expect(newestExchange(messages)).toEqual({ question: messages[0]!, answer: messages[1]! });
  });
  test('a conversation with no question has no exchange', () => {
    expect(newestExchange([])).toBeNull();
  });
});

describe('the line over the question', () => {
  test('says that it is an answer, and lists nothing the answer read: that is under Underlag', () => {
    const meta = { reads: [{ capability: 'clew.threads' }, { capability: 'calendar.today' }] };
    expect(answerEyebrow(answered('a', 'Svar', meta))).toBe('Svar');
  });
  test('while the answer is on its way the line says only that it is an answer', () => {
    expect(answerEyebrow(null)).toBe('Svar');
  });
  test('an answer another system’s assistant wrote names that assistant; one that failed is Clew’s', () => {
    expect(answerEyebrow(answered('a', 'Svar', { handover: eneo }))).toBe('Svar från HR-assistenten i Eneo');
    expect(answerEyebrow(answered('a', 'Svar', { handover: { ...eneo, failed: true } }))).toBe('Svar');
  });
});

describe('the reads under Underlag besides the view drawn (the product owner, 2026-12-18)', () => {
  const view = {
    capability: 'phonebook.search',
    title: 'Sök i telefonboken',
    input: {},
    source: 'Telefonboken',
    declared: true,
  };
  test('one row per capability, in the order first read, by the transcript’s titles, with the count the turn kept', () => {
    const meta = {
      reads: [
        { capability: 'calendar.today', rows: 3 },
        { capability: 'clew.threads', rows: 12 },
        { capability: 'calendar.today', rows: 4 },
      ],
    };
    expect(otherReads(meta, titleOf)).toEqual([
      { capability: 'calendar.today', title: 'Kalender', rows: 4, failed: false },
      { capability: 'clew.threads', title: 'Att göra', rows: 12, failed: false },
    ]);
  });
  test('the view the card draws is no row of its own', () => {
    const meta = {
      view,
      reads: [
        { capability: 'phonebook.search', rows: 2 },
        { capability: 'clew.threads', rows: 1 },
      ],
    };
    expect(otherReads(meta, titleOf, 'phonebook.search')).toEqual([
      { capability: 'clew.threads', title: 'Att göra', rows: 1, failed: false },
    ]);
  });
  test('a capability failed only when none of its reads answered, and a failed read has no count', () => {
    const meta = {
      reads: [
        { capability: 'calendar.today', failed: true as const },
        { capability: 'calendar.today', rows: 2 },
        { capability: 'clew.threads', failed: true as const },
        { capability: 'clew.threads', failed: true as const },
      ],
    };
    expect(otherReads(meta, titleOf)).toEqual([
      { capability: 'calendar.today', title: 'Kalender', rows: 2, failed: false },
      { capability: 'clew.threads', title: 'Att göra', failed: true },
    ]);
  });
  test('the count is the last answered read’s, none where that read kept none', () => {
    const meta = { reads: [{ capability: 'clew.threads', rows: 5 }, { capability: 'clew.threads' }] };
    expect(otherReads(meta, titleOf)).toEqual([{ capability: 'clew.threads', title: 'Att göra', failed: false }]);
  });
  test('a read with no title is left out; the view’s own title names its capability when the catalogue does not', () => {
    const meta = { view, reads: [{ capability: 'hr.unknown' }, { capability: 'phonebook.search', rows: 2 }] };
    expect(otherReads(meta, titleOf)).toEqual([
      { capability: 'phonebook.search', title: 'Sök i telefonboken', rows: 2, failed: false },
    ]);
  });
  test('a turn from before the reads were kept has its view, unless it kept material steps', () => {
    expect(otherReads({ view } as Meta, titleOf)).toEqual([
      { capability: 'phonebook.search', title: 'Sök i telefonboken', failed: false },
    ]);
    expect(otherReads({ view } as Meta, titleOf, 'phonebook.search')).toEqual([]);
    const charted = { view, materialSteps: [{ kind: 'chart' as const, items: ['tabell-0'] }] } as Meta;
    expect(otherReads(charted, titleOf)).toEqual([]);
  });
  test('an answer that read nothing has no rows', () => {
    expect(otherReads(undefined, titleOf)).toEqual([]);
    expect(otherReads({ reads: [] }, titleOf)).toEqual([]);
  });
});

describe('Underlag: every read an answer rests on, opened again where it can be (the product owner, 2026-12-21)', () => {
  /** The reads the person may open (`/api/areas`, `views`): a kind where the read declares its view (D38). */
  const CATALOGUE: Record<string, { title: string; kind?: string }> = {
    'hr.whoIsOn': { title: 'Vem är på plats i dag?', kind: 'table' },
    'hr.absentToday': { title: 'Frånvarande i dag', kind: 'table' },
    'phonebook.directory': { title: 'Sök i telefonboken', kind: 'list' },
    'calendar.today': { title: 'Dagens möten' },
  };
  const SYSTEMS: Record<string, string> = { hr: 'Personalsystemet', phonebook: 'Telefonboken', calendar: 'Kalendern' };
  const known: ReadsKnown = {
    titleOf: capability => CATALOGUE[capability]?.title,
    declares: capability => !!CATALOGUE[capability]?.kind,
    systemOf: capability => SYSTEMS[capability.slice(0, capability.indexOf('.'))],
  };
  const phonebook = {
    capability: 'phonebook.directory',
    title: 'Sök i telefonboken',
    input: { query: 'lärare', limit: 5 },
    source: 'Telefonboken',
    declared: true,
  };
  const whoIsOn = { capability: 'hr.whoIsOn', input: {}, rows: 10 };
  const folds = (grounds: Ground[]) => grounds.filter(g => g.kind === 'fold');
  const lines = (grounds: Ground[]) =>
    grounds.map(g =>
      g.kind === 'fold'
        ? `fold ${g.view.title}${g.days ? ` (${g.days})` : ''}${g.open ? ' open' : ''}`
        : `row ${g.read.title}${g.days ? ` (${g.days})` : ''}${g.read.failed ? ' failed' : ''}${g.button ? ' button' : ''}`,
    );

  test('a read that answered, was kept with its input and declares its view is a fold, folded, with the system and the count the turn recorded, in the order read', () => {
    const meta = {
      evidence: [
        { capability: 'hr.absentToday', input: {}, rows: 2 },
        { capability: 'hr.whoIsOn', input: {}, rows: 10 },
      ],
    };
    expect(groundsOf(meta, true, known)).toEqual([
      {
        kind: 'fold',
        key: 'read:0:hr.absentToday',
        view: {
          capability: 'hr.absentToday',
          input: {},
          title: 'Frånvarande i dag',
          source: 'Personalsystemet',
          declared: true,
        },
        rows: { count: 2, show: 'all' },
        open: false,
        recorded: false,
      },
      {
        kind: 'fold',
        key: 'read:1:hr.whoIsOn',
        view: {
          capability: 'hr.whoIsOn',
          input: {},
          title: 'Vem är på plats i dag?',
          source: 'Personalsystemet',
          declared: true,
        },
        rows: { count: 10, show: 'all' },
        open: false,
        recorded: false,
      },
    ]);
  });

  test('the read equal to the view the turn recorded, whatever the order of its keys, is that view’s fold and leads the others: open for the newest answer with the rows the turn chose, folded for an older one', () => {
    const viewRows = { count: 4, show: 'named' as const, marks: ['r:1', 'r:2'] };
    const meta = {
      view: phonebook,
      viewRows,
      evidence: [whoIsOn, { capability: 'phonebook.directory', input: { limit: 5, query: 'lärare' }, rows: 4 }],
    };
    const latest = groundsOf(meta, true, known);
    // The turn read the roster first; the view it recorded stands first all the same.
    expect(lines(latest)).toEqual(['fold Sök i telefonboken open', 'fold Vem är på plats i dag?']);
    expect(latest[0]).toEqual({
      kind: 'fold',
      key: 'read:1:phonebook.directory',
      view: phonebook,
      rows: viewRows,
      open: true,
      recorded: true,
    });
    expect(groundsOf(meta, false, known)[0]).toMatchObject({
      kind: 'fold',
      open: false,
      recorded: true,
      rows: viewRows,
    });
  });

  test('an input that differs in a value is another read, not the view', () => {
    const meta = {
      view: phonebook,
      evidence: [{ capability: 'phonebook.directory', input: { query: 'rektor', limit: 5 }, rows: 1 }],
    };
    // The view is drawn first as before, the other search after it; neither prints what was searched for.
    expect(lines(groundsOf(meta, true, known))).toEqual(['fold Sök i telefonboken open', 'fold Sök i telefonboken']);
    expect(groundsOf(meta, true, known).map(g => g.key)).toEqual([
      'view:phonebook.directory',
      'read:0:phonebook.directory',
    ]);
  });

  test('where the answer is about rows the view would not name, its read is a folded fold of the whole read, and no row carries the way to it', () => {
    const meta = {
      view: phonebook,
      viewRows: { count: 4, show: 'none' as const },
      evidence: [{ capability: 'phonebook.directory', input: phonebook.input, rows: 4 }, whoIsOn],
    };
    const grounds = groundsOf(meta, true, known);
    expect(grounds[0]).toEqual({
      kind: 'fold',
      key: 'read:0:phonebook.directory',
      view: phonebook,
      rows: { count: 4, show: 'all' },
      open: false,
      recorded: true,
    });
    expect(grounds.some(g => g.kind === 'row' && g.button)).toBe(false);
  });

  test('a view that is not declared stays a row with the way to the whole read at its end', () => {
    const undeclared = { ...phonebook, capability: 'calendar.today', title: 'Dagens möten', declared: false };
    // As the server keeps it: no input for a read that does not declare its view.
    const meta = {
      view: undeclared,
      evidence: [whoIsOn, { capability: 'calendar.today', rows: 3 }, { capability: 'calendar.today', rows: 1 }],
    };
    expect(lines(groundsOf(meta, true, known))).toEqual([
      'fold Vem är på plats i dag?',
      'row Dagens möten button',
      'row Dagens möten',
    ]);
    // Kept with an input equal to the view's all the same: that read's own row carries it.
    const kept = {
      view: undeclared,
      evidence: [
        { capability: 'calendar.today', rows: 3 },
        { capability: 'calendar.today', input: undeclared.input },
      ],
    };
    expect(lines(groundsOf(kept, true, known))).toEqual(['row Dagens möten', 'row Dagens möten button']);
  });

  test('a read that failed stays a row that says so, with no count, and can be tried again where its input was kept', () => {
    const meta = {
      evidence: [{ capability: 'hr.absentToday', input: {}, failed: true as const }, whoIsOn],
    };
    const grounds = groundsOf(meta, true, known);
    expect(grounds[0]).toEqual({
      kind: 'row',
      key: 'read:0:hr.absentToday',
      read: { capability: 'hr.absentToday', title: 'Frånvarande i dag', failed: true },
      system: 'Personalsystemet',
      button: false,
      again: {
        capability: 'hr.absentToday',
        input: {},
        title: 'Frånvarande i dag',
        source: 'Personalsystemet',
        declared: true,
      },
    });
    expect(lines(grounds)).toEqual(['row Frånvarande i dag failed', 'fold Vem är på plats i dag?']);
  });

  test('a read kept without its input, and a read whose view is not declared, are rows with their counts', () => {
    const meta = {
      evidence: [
        { capability: 'hr.whoIsOn', rows: 10 },
        { capability: 'calendar.today', input: { day: '2026-11-04' }, rows: 3 },
      ],
    };
    expect(groundsOf(meta, true, known)).toEqual([
      {
        kind: 'row',
        key: 'read:0:hr.whoIsOn',
        read: { capability: 'hr.whoIsOn', title: 'Vem är på plats i dag?', rows: 10, failed: false },
        system: 'Personalsystemet',
        button: false,
      },
      {
        kind: 'row',
        key: 'read:1:calendar.today',
        read: { capability: 'calendar.today', title: 'Dagens möten', rows: 3, failed: false },
        system: 'Kalendern',
        button: false,
      },
    ]);
  });

  test('a read the catalogue does not name is left out; the view’s own title names its capability when the catalogue does not', () => {
    const own = { ...phonebook, capability: 'hr.unlisted', title: 'Egen vy', source: 'Personalsystemet' };
    const meta = {
      view: own,
      evidence: [
        { capability: 'hr.unknown', input: {}, rows: 1 },
        { capability: 'hr.unlisted', input: { limit: 5, query: 'lärare' }, rows: 2 },
      ],
    };
    expect(lines(groundsOf(meta, true, known))).toEqual(['fold Egen vy open']);
  });

  test('a view that equals no read is drawn first, as before; a read of its capability kept without its input is taken as the view’s, once', () => {
    const chart = {
      capability: 'workbench.chart',
      title: 'Diagram',
      input: { table: 'tabell-0' },
      source: '',
      declared: true,
    };
    expect(lines(groundsOf({ view: chart, evidence: [whoIsOn] }, true, known))).toEqual([
      'fold Diagram open',
      'fold Vem är på plats i dag?',
    ]);
    const long = {
      view: phonebook,
      evidence: [
        { capability: 'phonebook.directory', rows: 2 },
        { capability: 'phonebook.directory', rows: 7 },
      ],
    };
    expect(lines(groundsOf(long, true, known))).toEqual(['fold Sök i telefonboken open', 'row Sök i telefonboken']);
  });

  test('two reads of one capability are two folds, each line saying the days its input names; an id or a search is never printed', () => {
    const meta = {
      evidence: [
        { capability: 'hr.absentToday', input: { unit: 'enhet-12', date: '2026-11-03' }, rows: 1 },
        { capability: 'hr.absentToday', input: { date: '2026-11-04', unit: 'enhet-12' }, rows: 2 },
        { capability: 'phonebook.directory', input: { query: 'lärare' }, rows: 3 },
      ],
    };
    const grounds = groundsOf(meta, true, known);
    expect(lines(grounds)).toEqual([
      'fold Frånvarande i dag (3 nov. 2026)',
      'fold Frånvarande i dag (4 nov. 2026)',
      'fold Sök i telefonboken',
    ]);
    expect(new Set(grounds.map(g => g.key)).size).toBe(3);
    // Only where another read of the capability stands beside it: one read alone says no day.
    expect(lines(groundsOf({ evidence: [meta.evidence[0]!] }, true, known))).toEqual(['fold Frånvarande i dag']);
  });

  test('every day of an input is said in the order of its keys, and what only looks like a day is not', () => {
    const meta = {
      evidence: [
        { capability: 'hr.absentToday', input: { to: '2026-11-06', from: '2026-11-02' }, rows: 4 },
        { capability: 'hr.absentToday', input: { date: '2026-13-45', note: 'sjuk' }, rows: 0 },
        { capability: 'hr.absentToday', input: { date: '2026-11-04' }, failed: true as const },
      ],
    };
    expect(lines(groundsOf(meta, true, known))).toEqual([
      'fold Frånvarande i dag (2 nov. 2026, 6 nov. 2026)',
      'fold Frånvarande i dag',
      'row Frånvarande i dag (4 nov. 2026) failed',
    ]);
  });

  test('the keys are the same each time an answer is drawn, and the catalogue arriving later keeps the view’s', () => {
    const meta = {
      view: phonebook,
      evidence: [whoIsOn, { capability: 'phonebook.directory', input: phonebook.input }],
    };
    const nothingKnown: ReadsKnown = { titleOf: () => undefined, declares: () => false, systemOf: () => undefined };
    expect(groundsOf(meta, true, nothingKnown).map(g => g.key)).toEqual(['read:1:phonebook.directory']);
    expect(groundsOf(meta, true, known).map(g => g.key)).toEqual(['read:1:phonebook.directory', 'read:0:hr.whoIsOn']);
  });

  test('an answer without its reads’ inputs draws as before: the view the turn recorded a fold, every other read a row', () => {
    const meta = {
      view: phonebook,
      reads: [
        { capability: 'phonebook.directory', rows: 2 },
        { capability: 'hr.whoIsOn', rows: 10 },
        { capability: 'calendar.today', failed: true as const },
      ],
    };
    expect(groundsOf(meta, true, known)).toEqual([
      { kind: 'fold', key: 'view:phonebook.directory', view: phonebook, open: true, recorded: true },
      {
        kind: 'row',
        key: 'read:hr.whoIsOn',
        read: { capability: 'hr.whoIsOn', title: 'Vem är på plats i dag?', rows: 10, failed: false },
        system: 'Personalsystemet',
        button: false,
      },
      {
        kind: 'row',
        key: 'read:calendar.today',
        read: { capability: 'calendar.today', title: 'Dagens möten', failed: true },
        system: 'Kalendern',
        button: false,
      },
    ]);
    // A view that is not declared is no fold; the way to its whole read ends its row.
    const undeclared = { view: { ...phonebook, declared: false }, reads: meta.reads };
    expect(lines(groundsOf(undeclared, true, known))).toEqual([
      'row Sök i telefonboken button',
      'row Vem är på plats i dag?',
      'row Dagens möten failed',
    ]);
    expect(groundsOf(undefined, true, known)).toEqual([]);
  });
});

describe('two reads’ inputs', () => {
  test('are the same whatever the order of their keys, at any depth', () => {
    expect(sameInput({ a: 1, b: { c: 2, d: [1, 2] } }, { b: { d: [1, 2], c: 2 }, a: 1 })).toBe(true);
    expect(sameInput({}, {})).toBe(true);
  });
  test('differ in a value, a key, or the order of a list', () => {
    expect(sameInput({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameInput({ a: 1 }, { a: 1, b: 1 })).toBe(false);
    expect(sameInput({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
  });
});

describe('Ändrat sedan svaret (the product owner, 2026-12-21)', () => {
  const read = { capability: 'hr.whoIsOn', input: { unit: 'avd-4', day: '2026-11-04' } };
  /** The read made again as the person: a table of schedules, its rows where the view says. */
  const table: View = {
    kind: 'table',
    title: 'name',
    noun: { one: 'schemalagd', other: 'schemalagda' },
    fields: [{ key: 'name', label: 'Namn' }],
  };
  const answeredNow = (n: number, view: View = table) => ({
    view,
    output: { rows: Array.from({ length: n }, (_, i) => ({ name: `Person ${i + 1}` })) },
  });
  const WRITTEN = '2026-11-04T08:00:00.000Z';
  const READ_AT = Date.parse('2026-11-04T13:05:00.000Z');

  test('a read that counts differently now than the answer’s own entry for it says both counts, the now in the view’s word', () => {
    const meta = { evidence: [{ ...read, rows: 3 }] };
    expect(answeredRows(meta, read)).toBe(3);
    expect(changedSince(answeredRows(meta, read), answeredNow(2), READ_AT, WRITTEN)).toEqual({
      now: '2 schemalagda',
      then: '3',
    });
    // The other way too, and a count of one in the word for one.
    expect(changedSince(0, answeredNow(1), READ_AT, WRITTEN)).toEqual({ now: '1 schemalagd', then: '0' });
  });

  test('an equal count says nothing: it does not prove that nothing changed', () => {
    expect(changedSince(2, answeredNow(2), READ_AT, WRITTEN)).toBeNull();
  });

  test('an answer without evidence, or without an entry for this read, claims nothing', () => {
    expect(answeredRows(undefined, read)).toBeUndefined();
    expect(answeredRows({ reads: [{ capability: 'hr.whoIsOn', rows: 3 }] }, read)).toBeUndefined();
    expect(answeredRows({ evidence: [{ capability: 'hr.absenceOverview', input: read.input, rows: 3 }] }, read)).toBe(
      undefined,
    );
    expect(changedSince(undefined, answeredNow(2), READ_AT, WRITTEN)).toBeNull();
  });

  test('an entry without a count, without its input, that failed, or whose count is the assistant’s and not the person’s, claims nothing', () => {
    expect(answeredRows({ evidence: [read] }, read)).toBeUndefined();
    expect(answeredRows({ evidence: [{ capability: read.capability, rows: 3 }] }, read)).toBeUndefined();
    expect(answeredRows({ evidence: [{ ...read, rows: 3, failed: true }] }, read)).toBeUndefined();
    expect(answeredRows({ evidence: [{ ...read, rows: 3, modelScope: true }] }, read)).toBeUndefined();
  });

  test('an entry asked with another value is another read; one whose keys stand in another order is this one', () => {
    const other = { capability: read.capability, input: { unit: 'avd-4', day: '2026-11-03' }, rows: 3 };
    expect(answeredRows({ evidence: [other] }, read)).toBeUndefined();
    const reordered = { capability: read.capability, input: { day: '2026-11-04', unit: 'avd-4' }, rows: 3 };
    expect(answeredRows({ evidence: [other, reordered] }, read)).toBe(3);
  });

  test('a read still on its way, one that failed, and a view that is not a list or a table say nothing', () => {
    expect(changedSince(3, undefined, READ_AT, WRITTEN)).toBeNull();
    expect(changedSince(3, { output: { rows: [] } }, READ_AT, WRITTEN)).toBeNull();
    const detail: View = { kind: 'detail', title: 'name', fields: [{ key: 'name', label: 'Namn' }] };
    expect(changedSince(3, answeredNow(2, detail), READ_AT, WRITTEN)).toBeNull();
    // A list whose output does not hold its rows where the view says is not counted either.
    expect(changedSince(3, { view: table, output: { items: [] } }, READ_AT, WRITTEN)).toBeNull();
  });

  test('each time says its day where the read was made on another day than the answer was written, in Swedish time', () => {
    expect(changedSince(3, answeredNow(2), Date.parse('2026-11-05T07:30:00.000Z'), WRITTEN)).toEqual({
      now: '2 schemalagda',
      then: '3',
      days: { now: '5 nov. 2026', then: '4 nov. 2026' },
    });
    // Ten past midnight in Stockholm is the next day there, though it is still the day before in UTC.
    expect(changedSince(3, answeredNow(2), Date.parse('2026-11-04T23:10:00.000Z'), WRITTEN)?.days).toEqual({
      now: '5 nov. 2026',
      then: '4 nov. 2026',
    });
  });
});

describe('the work items an answer names', () => {
  test('the items it is about, the work items among the rows it names, the item its action is filled in on, and the item a proposal made, each once', () => {
    const meta = {
      cards: ['t1', 't2'],
      viewItems: ['t4', 't1'],
      draft: { kind: 'action' as const, threadId: 't2', actionId: 'approve' },
    };
    expect(namedItems(meta, 'forslag')).toEqual(['t1', 't2', 't4', 'forslag']);
    expect(namedItems({ draft: { kind: 'select', threadId: 't3' } })).toEqual(['t3']);
  });
  test('an item the assistant carried an action out on is the receipt’s, not a row', () => {
    const acts = [
      { kind: 'action' as const, thread: 't1', capability: 'hr.approveLeave', connector: 'hr' },
      { kind: 'note' as const, id: 't2', text: 'Sitter i hus B' },
    ];
    expect(namedItems({ cards: ['t1', 't2'], acts })).toEqual(['t2']);
    expect(namedItems({ cards: ['t1'], acts }, 't1')).toEqual([]);
  });
  test('an answer that names none draws no rows', () => {
    expect(namedItems(undefined)).toEqual([]);
    expect(namedItems({ cards: [] }, null)).toEqual([]);
  });
});

describe('the exchange folded over the newest question', () => {
  const [q1, a1, q2, a2, q3] = [
    asked('q1', 'Första'),
    answered('a1', 'Ett'),
    asked('q2', 'Andra'),
    answered('a2', 'Två'),
    asked('q3', 'Tredje'),
  ];
  test('is the one right before the newest, and while a follow-up is on its way the newest itself', () => {
    expect(previousExchange([q1, a1, q2, a2], false)).toEqual({ question: q1, answer: a1 });
    expect(previousExchange([q1, a1, q2, a2], true)).toEqual({ question: q2, answer: a2 });
    expect(previousExchange([q1, a1, q2, a2, q3], false)).toEqual({ question: q2, answer: a2 });
  });
  test('a first question has none, nor has one after a question that got no answer', () => {
    expect(previousExchange([], true)).toBeNull();
    expect(previousExchange([q1, a1], false)).toBeNull();
    expect(previousExchange([q1, a1, q2, q3], false)).toBeNull();
  });
  test('what was said in another assistant’s panel is not it', () => {
    const side = [
      asked('s1', 'I sidofältet', { handed: { ...eneo, side: true } }),
      answered('s2', 'Från Eneo', { handover: { ...eneo, side: true } }),
    ];
    expect(previousExchange([q1, a1, ...side, q2, a2], false)).toEqual({ question: q1, answer: a1 });
  });
});

describe('which rooms draw Underlag, and what stands with it', () => {
  const evidence = [{ capability: 'clew.threads', input: {}, rows: 1 }];
  test('the card always; the page where the answer kept its reads with their inputs; the panes never', () => {
    expect(drawsUnderlag(undefined, 'card')).toBe(true);
    expect(drawsUnderlag({ evidence }, 'page')).toBe(true);
    expect(drawsUnderlag({ reads: [{ capability: 'clew.threads' }] }, 'page')).toBe(false);
    expect(drawsUnderlag({ evidence }, 'pane')).toBe(false);
    expect(drawsUnderlag({ evidence }, 'aside')).toBe(false);
  });
  test('the way to the follow-up is offered by what the answer holds', () => {
    expect(leadsToFollowUp(null)).toBe(false);
    expect(leadsToFollowUp(answered('a', 'Kort'))).toBe(false);
    expect(leadsToFollowUp(answered('a', 'Kort', { evidence }))).toBe(true);
    expect(leadsToFollowUp(answered('a', 'Kort'), 1)).toBe(true);
    expect(leadsToFollowUp(answered('a', 'Lång '.repeat(300)))).toBe(true);
  });
  test('a list’s page holds more where rows are left out or it can be searched; a whole short list’s does not', () => {
    const list = {
      kind: 'table',
      capability: 'hr.x',
      connector: 'hr',
      source: 'Personalsystemet',
      title: 'name',
      ref: 'ref',
      fields: [{ key: 'name', label: 'Namn' }],
    } as unknown as View;
    const rows = (n: number) => ({ rows: Array.from({ length: n }, (_, i) => ({ ref: `r${i}`, name: `N${i}` })) });
    expect(pageHoldsMore(list, rows(5), undefined, 5)).toBe(false);
    expect(pageHoldsMore(list, rows(6), undefined, 5)).toBe(true);
    expect(
      pageHoldsMore({ ...list, input: { query: { key: 'q', label: 'Sök' } } } as View, rows(1), undefined, 5),
    ).toBe(true);
    const of = (n: number) => ({ count: n, show: 'named' as const, marks: rows(1).rows.map(r => rowMark(list, r)) });
    expect(pageHoldsMore(list, rows(1), of(1), 5)).toBe(false);
    expect(pageHoldsMore(list, rows(2), of(2), 5)).toBe(true);
  });
  test('a record has a page of its own; key figures are drawn whole', () => {
    expect(pageHoldsMore({ kind: 'record' } as View, {}, undefined, 5)).toBe(true);
    expect(pageHoldsMore({ kind: 'metrics' } as View, {}, undefined, 5)).toBe(false);
  });
});

describe('the people two reads under one answer both name', () => {
  const read = (key: string, rows: Record<string, unknown>[], over: Partial<NamedRead> = {}): NamedRead => ({
    key,
    capability: `system.${key}`,
    title: `Lista ${key}`,
    input: {},
    view: {
      kind: 'table',
      title: 'name',
      subject: { entity: 'person', key: 'who' },
      fields: [{ key: 'name', label: 'Namn' }],
    } as unknown as View,
    output: { rows },
    ...over,
  });
  const said = (reads: NamedRead[]) =>
    Object.fromEntries([...alsoNamed(reads)].map(([key, people]) => [key, Object.fromEntries(people)]));

  test('equal keys are said on both sides, by the other read’s title, whatever the names', () => {
    expect(said([read('a', [{ who: 'sara', name: 'S. N.' }, { who: 'anna' }]), read('b', [{ who: 'sara' }])])).toEqual({
      a: { sara: ['Lista b'] },
      b: { sara: ['Lista a'] },
    });
  });
  test('the same name under different keys, and a row without a key, are nobody', () => {
    const [a, b] = [
      { who: 'maria.k', name: 'Maria' },
      { who: 'maria.l', name: 'Maria' },
    ];
    expect(said([read('a', [a, { name: 'En kollega' }]), read('b', [b, { name: 'En kollega' }])])).toEqual({});
    expect(said([read('a', [{ who: '' }]), read('b', [{ who: '' }])])).toEqual({});
  });
  test('reads made with different inputs are not laid beside each other; the same input in another order is', () => {
    const rows = [{ who: 'sara' }];
    const on = (key: string, input: Record<string, unknown>) => read(key, rows, { input });
    expect(said([on('a', { date: '2026-11-03' }), on('b', { date: '2026-11-04' })])).toEqual({});
    expect(said([on('a', {}), on('b', { date: '2026-11-04' })])).toEqual({});
    expect(Object.keys(said([on('a', { date: 'x', unit: 'u' }), on('b', { unit: 'u', date: 'x' })]))).toHaveLength(2);
  });
  test('three reads: a row names every other read its person is in', () => {
    const both = read('a', [{ who: 'sara' }, { who: 'omar' }]);
    expect(said([both, read('b', [{ who: 'sara' }]), read('c', [{ who: 'sara' }, { who: 'omar' }])])).toEqual({
      a: { sara: ['Lista b', 'Lista c'], omar: ['Lista c'] },
      b: { sara: ['Lista a', 'Lista c'] },
      c: { sara: ['Lista a', 'Lista b'], omar: ['Lista a'] },
    });
  });
  test('a view that names no person, one that names a unit, and the same read twice are left out', () => {
    const rows = [{ who: 'x' }];
    const plain = { kind: 'table', title: 'name', fields: [] } as unknown as View;
    const unit = { ...plain, subject: { entity: 'unit', key: 'who' } } as unknown as View;
    expect(said([read('a', rows), read('b', rows, { view: plain }), read('c', rows, { view: unit })])).toEqual({});
    expect(said([read('a', rows), read('b', rows, { capability: 'system.a' })])).toEqual({});
  });
  test('only a read a connected system answered is laid beside another', () => {
    const view = { capability: 'hr.x', input: {} };
    expect(connectedRead({ evidence: [{ capability: 'hr.x', input: {}, rows: 1 }] }, view)).toBe(true);
    expect(connectedRead({ evidence: [{ capability: 'hr.x', input: {}, modelScope: true }] }, view)).toBe(false);
    expect(connectedRead({ evidence: [{ capability: 'hr.x', input: {}, failed: true }] }, view)).toBe(false);
    expect(connectedRead(undefined, view)).toBe(false);
  });
});

describe('a read that found nothing, and one that did not answer', () => {
  const known: ReadsKnown = { titleOf: () => 'Lista', declares: () => true, systemOf: () => 'Systemet' };
  test('an empty read says so in words, and one that only the assistant found empty claims nothing', () => {
    expect(rowsSummary({ count: 0, show: 'all' })).toBe('Inga rader');
    expect(rowsSummary({ count: 1, show: 'all' })).toBe('1 rad');
    const at = (over: object) =>
      groundsOf({ evidence: [{ capability: 'a.b', input: {}, rows: 0, ...over }] }, true, known)[0];
    expect(at({})).toMatchObject({ kind: 'fold', rows: { count: 0 } });
    expect(at({ modelScope: true })).not.toHaveProperty('rows');
  });
  test('one that failed can be tried again only where its input was kept', () => {
    const at = (over: object) =>
      groundsOf({ evidence: [{ capability: 'a.b', failed: true, ...over }] }, true, known)[0];
    expect(at({ input: { unit: 'u' } })).toMatchObject({
      kind: 'row',
      again: { capability: 'a.b', input: { unit: 'u' } },
    });
    expect(at({})).not.toHaveProperty('again');
  });
});

describe('which answer offers a refresh', () => {
  const rests: Meta = { evidence: [{ capability: 'hr.x', input: {}, rows: 1 }] };
  const talk = (...messages: ThreadMessage[]) => ({ kind: 'question' as const, messages });
  const first = [asked('q1', 'Vem är borta?'), answered('a1', 'En.', rests)];
  const again = (n: number, of: string) => [
    asked(`q${n}`, 'Vem är borta?', { refreshOf: of }),
    answered(`a${n}`, 'Två.', { ...rests, refreshOf: of }),
  ];
  const offered = (thread: ReturnType<typeof talk>) =>
    thread.messages.filter(m => refreshable(thread, m.id)).map(m => m.id);
  test('one a later message refreshed offers none; the newest of the chain does', () => {
    expect(offered(talk(...first))).toEqual(['a1']);
    expect(offered(talk(...first, ...again(2, 'a1')))).toEqual(['a2']);
    expect(offered(talk(...first, ...again(2, 'a1'), ...again(3, 'a2')))).toEqual(['a3']);
  });
  test('an ordinary question after it takes nothing from it, and what the server refuses is not offered', () => {
    expect(offered(talk(...first, asked('q2', 'Tack'), answered('a2', 'Varsågod.')))).toEqual(['a1']);
  });
});
