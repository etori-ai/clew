// The communication fixture's tools (D166): what the tools profile lists, declares and runs, so that Clew's tool page
// has something real to list, run and read. Two tools: "Utskick", a letter to households answered at once as a PDF,
// not kept; and "Sammanfatta en text", which stands for a tool with a model in it: it goes to a queue, answers Markdown
// about eight seconds later, saying meanwhile which of its three steps it is at, and is kept, and takes a file besides its text. Runs and the files handed in live in this
// process's memory and nowhere else. connector.mjs routes to these handlers; pdf.mjs writes the document.
import { createHash, randomUUID } from 'node:crypto';
import { TOOL_READS } from './manifest.mjs';
import { pdf } from './pdf.mjs';

/**
 * The version each declaration here describes; bump a tool's when its form changes, so a start with the old form is
 * refused. The summary is at 2 since it took a file.
 */
export const TOOL_VERSIONS = { mailing: '1', summary: '2' };
/** How long a run that is not kept stays readable after it ended, at the latest (D166 item 9). */
export const ERASE_AFTER_MS = 15 * 60 * 1000;
/** How long a start of a tool without a model is waited for before it answers `running` (D166 item 8). */
export const START_WAIT_MS = 8000;
/** How long an operation id is remembered, as a pointer to its run and nothing of what the run holds. */
const OPERATION_MS = 24 * 60 * 60 * 1000;
/**
 * The steps the summary says it is at while it runs (D166, amended 2026-12-03: how far a running run has come): the
 * author's own names of them, never anything of the text. Before the first, the run is waiting to start.
 */
export const SUMMARY_STEPS = ['Läser texten', 'Väljer det viktigaste', 'Skriver sammanfattningen'];
/** How long a file handed in waits for a start to take it, at the latest (D166 item 11). */
export const FILE_WAIT_MS = 15 * 60 * 1000;

// The profile's own bounds (D166 item 3): a source never lists a form that goes over them, and checks every value.
const TEXT_MAX = { text: 4000, 'long-text': 20000 };
const LIST_MAX = 50;
const LIST_ENTRY_MAX = 400;

const mailing = {
  ref: 'mailing',
  version: TOOL_VERSIONS.mailing,
  name: 'Utskick',
  description: 'Ett brev till hushållen i de områden du väljer, som en PDF att skriva ut eller skicka digitalt.',
  model: false,
  kept: false,
  fields: [
    { kind: 'text', name: 'title', label: 'Rubrik', required: true },
    {
      kind: 'long-text',
      name: 'body',
      label: 'Brödtext',
      help: 'Lämna en tom rad mellan styckena.',
      required: true,
    },
    {
      kind: 'date',
      name: 'replyBy',
      label: 'Sista svarsdag',
      help: 'Lämna tomt om hushållen inte ska svara.',
      required: false,
    },
    {
      kind: 'choice',
      name: 'template',
      label: 'Mall',
      required: true,
      options: [
        { value: 'information', label: 'Information' },
        { value: 'invitation', label: 'Inbjudan' },
        { value: 'disruption', label: 'Störningsinformation' },
      ],
    },
    {
      kind: 'choices',
      name: 'channels',
      label: 'Kanaler',
      required: true,
      options: [
        { value: 'letter', label: 'Brev' },
        { value: 'digital-mailbox', label: 'Digital brevlåda' },
        { value: 'notice-board', label: 'Anslagstavla i trapphuset' },
      ],
    },
    {
      kind: 'number',
      name: 'copies',
      label: 'Antal exemplar',
      required: true,
      integer: true,
      minimum: 1,
      maximum: 100000,
    },
    {
      kind: 'list',
      name: 'areas',
      label: 'Mottagarområden',
      help: 'Ett område per rad, till exempel Skönsmon.',
      required: true,
    },
  ],
  files: [],
  answer: { kind: 'document', mediaTypes: ['application/pdf'] },
};

const summary = {
  ref: 'summary',
  version: TOOL_VERSIONS.summary,
  name: 'Sammanfatta en text',
  description:
    'Gör en kort sammanfattning i punktform av en text du klistrar in, och av en textfil om du lägger till en.',
  model: true,
  kept: true,
  fields: [
    { kind: 'long-text', name: 'text', label: 'Text', required: true },
    {
      kind: 'choice',
      name: 'length',
      label: 'Längd',
      required: true,
      options: [
        { value: 'short', label: 'Kort, tre punkter' },
        { value: 'medium', label: 'Mellan, fem punkter' },
        { value: 'long', label: 'Lång, åtta punkter' },
      ],
    },
  ],
  files: [
    {
      name: 'source',
      label: 'Fil att sammanfatta',
      required: false,
      maxFiles: 1,
      maxBytes: 5 * 1024 * 1024,
      mediaTypes: ['text/plain', 'application/pdf'],
    },
  ],
  answer: { kind: 'text' },
};

/** Every tool, with whether it is the person's own (`personal`, D166 item 2), which the listing says and a declaration does not. */
const TOOLS = [
  { declaration: mailing, personal: false },
  { declaration: summary, personal: true },
];

/** A refusal with the protocol's error code, its HTTP status and, for values, the fields it is about (D166 item 7). */
export class ToolError extends Error {
  constructor(code, status, message, fields) {
    super(message);
    this.code = code;
    this.status = status;
    this.fields = fields;
  }
}
const invalid = (message, fields) => new ToolError('invalid', 400, message, fields);
const conflict = message => new ToolError('invalid', 409, message);
const notFound = message => new ToolError('not-found', 404, message);
const gone = () => notFound('Körningen finns inte.');

const sha256 = value => createHash('sha256').update(value).digest('hex');
const grouped = number => String(number).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const MONTHS = 'januari februari mars april maj juni juli augusti september oktober november december'.split(' ');
const longDate = day => `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
/** Whether a string is a day of the calendar written `YYYY-MM-DD`: 2026-02-30 is not. */
const validDay = day => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
};
/** At most `max` UTF-16 units, cut at a character with an ellipsis, so a label stays inside the protocol's bounds. */
const clip = (text, max) => {
  if (text.length <= max) return text;
  let out = '';
  for (const char of text) {
    if (out.length + char.length > max - 1) break;
    out += char;
  }
  return out + '…';
};

// The lines a person reads at a field, the same Clew draws when its own check refuses an answer, so the form reads
// alike whichever of the two finds the problem.
const MISSING = {
  text: 'Fyll i fältet.',
  'long-text': 'Fyll i fältet.',
  date: 'Ange ett datum.',
  number: 'Ange ett tal.',
  choice: 'Välj ett av alternativen.',
  choices: 'Välj minst ett alternativ.',
  list: 'Fyll i minst en rad.',
};
const UNKNOWN_FIELD = 'Fältet finns inte i formuläret.';
const WRONG_FORM = 'Svaret har fel form.';
const strings = value => Array.isArray(value) && value.every(v => typeof v === 'string');
const decimal = number => String(number).replace('.', ',');

/** Why one answer that was given does not fit its field, in Swedish; undefined when it does. */
function fieldProblem(field, value) {
  const options = field.options?.map(o => o.value) ?? [];
  switch (field.kind) {
    case 'text':
    case 'long-text':
      if (typeof value !== 'string') return WRONG_FORM;
      if (value.length > TEXT_MAX[field.kind]) return `Högst ${TEXT_MAX[field.kind]} tecken.`;
      return field.required && !value.trim() ? MISSING[field.kind] : undefined;
    case 'date':
      return typeof value === 'string' && validDay(value) ? undefined : 'Ange ett datum som ÅÅÅÅ-MM-DD.';
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'Ange ett tal.';
      if (field.integer && !Number.isInteger(value)) return 'Ange ett heltal.';
      if (field.minimum !== undefined && value < field.minimum) return `Minst ${decimal(field.minimum)}.`;
      if (field.maximum !== undefined && value > field.maximum) return `Högst ${decimal(field.maximum)}.`;
      return;
    case 'choice':
      return options.includes(value) ? undefined : 'Välj ett av alternativen.';
    case 'choices':
      if (!strings(value)) return WRONG_FORM;
      if (!value.every(v => options.includes(v))) return 'Välj bland alternativen.';
      if (new Set(value).size !== value.length) return 'Samma alternativ är valt två gånger.';
      return field.required && !value.length ? MISSING.choices : undefined;
    case 'list':
      if (!strings(value)) return WRONG_FORM;
      if (value.length > LIST_MAX) return `Högst ${LIST_MAX} rader.`;
      if (value.some(v => v.length > LIST_ENTRY_MAX)) return `En rad får ha högst ${LIST_ENTRY_MAX} tecken.`;
      return field.required && !value.some(v => v.trim()) ? MISSING.list : undefined;
  }
}

/**
 * Every field a start's answers do not fit, each with a Swedish line, in the form's order, then the first name the
 * form does not have among the values, as one line however many there are; then each slot the files do not fit, and
 * the first slot the form does not have. An optional field or slot left out is no problem. Clew has checked the
 * answers before it sent them; the source checks them again (D166 items 3 and 4). `known(slot, ref)` says whether a
 * reference is to a file this person handed in for this tool and slot and no start has taken.
 */
export function valueProblems(declaration, values, files = {}, known = () => false) {
  const problems = [];
  for (const field of declaration.fields) {
    const value = values[field.name];
    const message = value === undefined ? field.required && MISSING[field.kind] : fieldProblem(field, value);
    if (message) problems.push({ name: field.name, message });
  }
  const unknown = Object.keys(values).find(name => !declaration.fields.some(f => f.name === name));
  if (unknown) problems.push({ name: unknown, message: UNKNOWN_FIELD });
  for (const slot of declaration.files) {
    const refs = files[slot.name];
    if (refs === undefined) {
      if (slot.required) problems.push({ name: slot.name, message: 'Lägg till en fil.' });
      continue;
    }
    if (!strings(refs) || !refs.length) problems.push({ name: slot.name, message: WRONG_FORM });
    else if (refs.length > slot.maxFiles)
      problems.push({
        name: slot.name,
        message: slot.maxFiles === 1 ? 'Högst en fil.' : `Högst ${slot.maxFiles} filer.`,
      });
    else if (refs.some(ref => !known(slot.name, ref)))
      problems.push({ name: slot.name, message: 'Filen finns inte längre. Lägg till den igen.' });
  }
  const strange = Object.keys(files).find(name => !declaration.files.some(s => s.name === name));
  if (strange) problems.push({ name: strange, message: UNKNOWN_FIELD });
  return problems;
}

/** The mailing as a PDF: the template's word, the heading, the letter, the day to answer by and what the mailing is. */
function mailingPdf(values) {
  const label = (name, value) => mailing.fields.find(f => f.name === name).options.find(o => o.value === value).label;
  const title = values.title.replace(/\s+/g, ' ').trim();
  return pdf({
    title,
    blocks: [
      { text: label('template', values.template), size: 10, bold: true, gray: true },
      { text: title, size: 20, bold: true, before: 6 },
      { text: values.body, size: 11, before: 12 },
      ...(values.replyBy
        ? [{ text: `Svara senast ${longDate(values.replyBy)}.`, size: 11, bold: true, before: 10 }]
        : []),
      { rule: true, before: 18 },
      { text: 'Om utskicket', size: 9, bold: true, gray: true, before: 4 },
      {
        text: [
          `Kanaler: ${values.channels.map(c => label('channels', c)).join(', ')}`,
          `Antal exemplar: ${grouped(values.copies)}`,
          `Mottagarområden: ${values.areas
            .map(a => a.trim())
            .filter(Boolean)
            .join(', ')}`,
        ].join('\n'),
        size: 9,
        gray: true,
      },
    ],
  });
}

/** Markdown escaped for a list item: the characters that would mark up, and a start that would begin another list. */
const markdown = text =>
  text
    .replace(/[\\`*_[\]<>#|~]/g, '\\$&')
    .replace(/^(\d+)([.)])/, '$1\\$2')
    .replace(/^([-+])/, '\\$1');

/** A text's first sentences, as many as the length asks for, as list items. */
const points = (text, length) =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?…])\s+/)
    .filter(Boolean)
    .slice(0, { short: 3, medium: 5, long: 8 }[length])
    .map(s => `- ${markdown(s)}`);
/**
 * The summary's answer: the text's first sentences, as many as the length asks for, as a list under a heading; and with
 * a file, a section of its own: a text file's first sentences the same way, a PDF acknowledged by its name and size,
 * since nothing here reads one.
 */
export function summarise({ text, length }, file) {
  const lines = ['## Sammanfattning', '', ...points(text, length)];
  if (!file) return lines.join('\n');
  const name = markdown(file.name);
  const size =
    file.bytes.length >= 1024 ? `${Math.round(file.bytes.length / 102.4) / 10} kB` : `${file.bytes.length} byte`;
  lines.push('', `## Filen ${name}`, '');
  if (file.mediaType === 'application/pdf')
    lines.push(`Filen ${name} (${size.replace('.', ',')}) togs emot. En PDF sammanfattas inte här.`);
  else lines.push(...points(new TextDecoder().decode(file.bytes), length));
  return lines.join('\n');
}

/**
 * The tools of one connector process. `now` is the clock the 15 minutes are measured by (milliseconds), `summaryMs`
 * how long the summary takes. Every handler takes the person, the key the connector knows the verified actor by: a run
 * is that person's, and anyone else is told it does not exist.
 */
export function createTools({ now = () => Date.now(), summaryMs = 8000 } = {}) {
  /** run id -> { id, person, tool, kept, state, digest, endedAt?, values?, result?, document?, finished } */
  const runs = new Map();
  /** operation id -> { person, run, at } */
  const operations = new Map();
  /** file ref -> { person, tool, slot, name, mediaType, bytes, at }: a file handed in, until a start takes it. */
  const files = new Map();
  const timers = new Set();

  /** Erases every run that is not kept and ended 15 minutes ago or more, with everything it holds (D166 item 9). */
  function sweep() {
    const at = now();
    for (const [id, run] of runs)
      if (!run.kept && run.endedAt !== undefined && at - run.endedAt >= ERASE_AFTER_MS) runs.delete(id);
    for (const [id, operation] of operations) if (at - operation.at >= OPERATION_MS) operations.delete(id);
    for (const [ref, file] of files) if (at - file.at >= FILE_WAIT_MS) files.delete(ref);
  }
  const own = (person, id) => {
    sweep();
    const run = typeof id === 'string' ? runs.get(id) : undefined;
    if (!run || run.person !== person) throw gone();
    return run;
  };
  const end = (run, result, document) => {
    run.result = result;
    if (document) run.document = document;
    run.state = 'done';
    run.endedAt = now();
    run.done();
  };
  /**
   * How far a running summary has come, from the clock alone: its time split in four, waiting first and then one step
   * after another. A run that is not the summary's, or not running, says nothing.
   */
  const progressOf = run => {
    if (run.state !== 'running' || run.startedAt === undefined) return undefined;
    const quarter = Math.min(3, Math.max(0, Math.floor(((now() - run.startedAt) / summaryMs) * 4)));
    const of = SUMMARY_STEPS.length;
    return quarter === 0 ? { done: 0, of } : { done: quarter - 1, of, label: SUMMARY_STEPS[quarter - 1] };
  };
  /** A queued run whose time has run out by the clock is done, whether or not its timer fired yet. */
  const due = run => {
    if (run.state === 'running' && run.startedAt !== undefined && now() - run.startedAt >= summaryMs) run.finish();
  };
  const answer = run => {
    const progress = progressOf(run);
    return {
      run: run.id,
      state: run.state,
      ...(run.state === 'done' ? { result: run.result } : {}),
      ...(progress ? { progress } : {}),
    };
  };

  function work(tool, run, values, taken = []) {
    if (tool === mailing) {
      // Nothing of the values is kept on a run that is not kept: only the document made from them, until it is erased.
      const bytes = mailingPdf(values);
      const digest = sha256(bytes);
      const descriptor = {
        id: 'mailing',
        revision: digest,
        title: 'Utskick',
        filename: 'Utskick.pdf',
        mediaType: 'application/pdf',
        size: bytes.length,
        sha256: digest,
        required: true,
      };
      const bundle = {
        ref: run.id,
        revision: digest,
        title: clip(`Utskick: ${values.title.replace(/\s+/g, ' ').trim()}`, 200),
        documents: [descriptor],
      };
      end(run, bundle, { bundle, bytes });
      return;
    }
    // A tool with a model in it is queued: it is `running` until the model would have answered. Kept, so its values
    // stay with the run in the source, as a kept run's do.
    run.values = values;
    run.startedAt = now();
    run.finish = () => {
      if (run.state === 'running') end(run, { text: summarise(values, taken[0]) });
    };
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (runs.get(run.id) === run) run.finish();
    }, summaryMs);
    timer.unref?.();
    timers.add(timer);
  }

  /** Waits for a run to end, at most `ms`; a run that is still going answers `running`. */
  async function settle(run, ms) {
    if (run.state !== 'running' || ms <= 0) return;
    let timer;
    await Promise.race([run.finished, new Promise(resolve => (timer = setTimeout(resolve, ms)))]);
    clearTimeout(timer);
  }

  return {
    sweep,
    close() {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    },
    /** `communication.tools`: the tools the person may use. Everyone the connector serves has both. */
    list: () => ({
      tools: TOOLS.map(({ declaration: d, personal }) => ({
        ref: d.ref,
        name: d.name,
        description: d.description,
        personal,
        model: d.model,
        kept: d.kept,
      })),
    }),
    /** `communication.tool`: one tool's declaration, the form Clew draws and sends back with its version. */
    describe(input) {
      const tool = TOOLS.find(t => t.declaration.ref === input.tool);
      if (!tool) throw notFound('Verktyget finns inte.');
      return structuredClone(tool.declaration);
    },
    /** `communication.toolResult`: a run's result, once it is done; a text, or the bundle of its documents. */
    result(person, input) {
      const run = own(person, input.run);
      due(run);
      if (run.state !== 'done') throw conflict('Körningen är inte klar än.');
      return run.result;
    },
    /**
     * `POST /clew/tools/run`: checks the values against the declaration itself, refuses a form of another version,
     * gives the same operation id the same run, and waits for a tool without a model to end.
     */
    async start(person, body, operationId) {
      sweep();
      if (!operationId || operationId.length > 200) throw invalid('Förfrågan saknar operations-id.');
      const request = body?.run;
      const record = value => !!value && typeof value === 'object' && !Array.isArray(value);
      if (
        !record(request) ||
        typeof request.tool !== 'string' ||
        typeof request.version !== 'string' ||
        !record(request.values) ||
        (request.files !== undefined && !record(request.files))
      )
        throw invalid('Ogiltig förfrågan.');
      const digest = sha256(JSON.stringify([request.tool, request.version, request.values, request.files ?? {}]));
      const seen = operations.get(operationId);
      if (seen) {
        if (seen.person !== person) throw invalid('Förfrågan gäller en annan körning.');
        const run = runs.get(seen.run);
        if (!run) throw gone();
        if (run.digest !== digest) throw invalid('Förfrågan gäller en annan körning.');
        const tool = TOOLS.find(t => t.declaration.ref === run.tool).declaration;
        await settle(run, tool.model ? 0 : START_WAIT_MS);
        return answer(run);
      }
      const tool = TOOLS.find(t => t.declaration.ref === request.tool)?.declaration;
      if (!tool) throw notFound('Verktyget finns inte.');
      // A form drawn from another version runs nothing (D166 item 7): `invalid` without fields, and Clew reads the
      // declaration again.
      if (request.version !== tool.version)
        throw invalid('Verktyget har ändrats sedan formuläret lästes in. Läs in det igen.');
      const fresh = (slot, ref) => {
        const file = files.get(ref);
        return !!file && file.person === person && file.tool === tool.ref && file.slot === slot;
      };
      const problems = valueProblems(tool, request.values, request.files, fresh);
      if (problems.length) throw invalid('Några fält behöver rättas.', problems);
      // The start takes the files it names: from now on they are the run's, and no other start can take them.
      const taken = Object.values(request.files ?? {})
        .flat()
        .map(ref => {
          const file = files.get(ref);
          files.delete(ref);
          return file;
        });
      let done;
      const run = {
        id: randomUUID(),
        person,
        tool: tool.ref,
        kept: tool.kept,
        state: 'running',
        digest,
        finished: new Promise(resolve => (done = resolve)),
      };
      run.done = done;
      runs.set(run.id, run);
      operations.set(operationId, { person, run: run.id, at: now() });
      work(tool, run, request.values, taken);
      await settle(run, tool.model ? 0 : START_WAIT_MS);
      return answer(run);
    },
    /**
     * `POST /clew/tools/files` (D166 item 11): one file, its bytes the body, named by the assertion's `file` claim alone
     * (`claim`: tool, slot, name, media type). Checked against the slot, held in memory for this person and tool until a
     * start takes its reference or 15 minutes pass, and answered with its reference, size and SHA-256.
     */
    file(person, claim, bytes) {
      sweep();
      const tool = TOOLS.find(t => t.declaration.ref === claim?.tool)?.declaration;
      const slot = tool?.files.find(s => s.name === claim.slot);
      if (!slot) throw notFound('Verktyget tar inte emot filer här.');
      const refuse = message => invalid(message, [{ name: slot.name, message }]);
      if (!bytes.length) throw refuse('Filen är tom.');
      if (bytes.length > slot.maxBytes) throw refuse('Filen är för stor.');
      if (!slot.mediaTypes.includes(claim.mediaType)) throw refuse('Filtypen tas inte emot här.');
      const ref = randomUUID();
      files.set(ref, {
        person,
        tool: tool.ref,
        slot: slot.name,
        name: claim.name,
        mediaType: claim.mediaType,
        bytes,
        at: now(),
      });
      return { file: { ref, size: bytes.length, sha256: sha256(bytes) } };
    },
    /** `POST /clew/tools/run/state`. */
    state(person, body) {
      const run = own(person, body?.run);
      due(run);
      const progress = progressOf(run);
      return { state: run.state, ...(progress ? { progress } : {}) };
    },
    /** `POST /clew/tools/run/release`: a run that is not kept is erased now; a kept one stays, and nothing is said. */
    release(person, body) {
      const run = own(person, body?.run);
      if (!run.kept) runs.delete(run.id);
    },
    /**
     * `POST /clew/documents` for a run's result: the bytes of one document of its bundle at the revisions Clew read,
     * for the person who started it, until the run is erased.
     */
    document(person, request) {
      if (!request || request.capability !== TOOL_READS.result || request.input?.run !== request.ref)
        throw invalid('Dokumentförfrågan gäller inte en körning.');
      const run = own(person, request.ref);
      if (!run.document) throw notFound('Körningen har inget dokument.');
      const { bundle, bytes } = run.document;
      const descriptor = bundle.documents.find(d => d.id === request.document);
      if (bundle.revision !== request.revision || !descriptor || descriptor.revision !== request.documentRevision)
        throw conflict('Underlaget har ändrats. Läs in resultatet igen.');
      return { descriptor, bytes };
    },
  };
}
