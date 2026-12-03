import type { Route } from '@playwright/test';
import type { EntranceReadTool } from '@clew/contracts/entrances';
import type { ToolDeclaration, ToolResult } from '@clew/contracts/tools';
import type { ToolPage, ToolRunInput } from '@clew/contracts/tools-api';

/**
 * Tools of connected systems (D166) as a person's browser sees them, answered as the server's routes under
 * `/api/tools` would: a tool's declaration, a run started by a press and asked about until it ends, its result, a
 * document's bytes and the release. The tools are the communication fixture's two (`connectors/communication`), a
 * mailing whose form has a field of every kind and answers a PDF, and a summary that is queued and answers Markdown;
 * here neither is kept, so both are released. Anything else is the one 404, as for a tool the person may not run.
 */
export const COMMUNICATION = 'communication';
export const SOURCE = 'Kommunikation';
export const MAILING_PATH = '/tools/communication/mailing';
export const SUMMARY_PATH = '/tools/communication/summary';
export const UNKNOWN = 'Okänd adress.';

/** "Utskick": a field of each of the seven kinds, required and optional, with help lines and a number's bounds. */
export const mailing = (): ToolDeclaration => ({
  ref: 'mailing',
  version: '1',
  name: 'Utskick',
  description: 'Ett brev till hushållen i de områden du väljer, som en PDF att skriva ut eller skicka digitalt.',
  model: false,
  kept: false,
  fields: [
    { kind: 'text', name: 'title', label: 'Rubrik', required: true },
    { kind: 'long-text', name: 'body', label: 'Brödtext', help: 'Lämna en tom rad mellan styckena.', required: true },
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
});

/** "Sammanfatta en text": a model in it, queued in its source, answering Markdown. */
export const summary = (): ToolDeclaration => ({
  ref: 'summary',
  version: '1',
  name: 'Sammanfatta en text',
  description: 'Gör en kort sammanfattning i punktform av en text du klistrar in.',
  model: true,
  kept: false,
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
  files: [],
  answer: { kind: 'text' },
});

/** "Räkna svaren": a value answer, a table of plain values (D166 item 5), drawn by the one renderer. */
export const tally = (): ToolDeclaration => ({
  ref: 'tally',
  version: '1',
  name: 'Räkna svaren',
  model: false,
  kept: false,
  fields: [{ kind: 'date', name: 'since', label: 'Sedan', required: true }],
  files: [],
  answer: {
    kind: 'value',
    view: 'table',
    schema: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          area: { type: 'string', title: 'Område' },
          answers: { type: 'integer', title: 'Svar' },
          late: { type: 'boolean', title: 'Sena' },
        },
      },
    },
  },
});
export const TALLY_PATH = '/tools/communication/tally';

export const SUMMARY_TEXT = '## Sammanfattning\n\n- Storgatan stängs på lördag.\n- Bussarna stannar vid Köpmangatan.';

/** The mailing on the managers' entrance's Verktyg (`entrances.ts`), as the entrance's tools read answers it. */
export const MAILING_ON_ENTRANCE: EntranceReadTool = {
  kind: 'tool',
  key: 'utskick',
  view: 'chef',
  section: 'verktyg',
  // Last in the section, after the report of a near miss.
  order: 4,
  id: 'communication:mailing',
  connector: COMMUNICATION,
  tool: 'mailing',
  name: 'Utskick',
  description: mailing().description!,
  model: false,
  kept: false,
  source: SOURCE,
  line: 'Ett brev till hushållen i ett område.',
};

/**
 * A one-page PDF written here, with the standard Helvetica and ASCII text only, so the reader has real bytes to draw
 * (the suite's other documents come from the finance fixture; this tool's fixture writes its own the same way).
 */
export function onePagePdf(lines: readonly string[]): Buffer {
  const text = lines.map(l => `(${l.replace(/[\\()]/g, c => `\\${c}`)}) Tj T*`).join(' ');
  const content = `BT /F1 14 Tf 18 TL 56 780 Td ${text} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** A start's answer the test sets for the next press, in place of the run. */
type Next = { status: 400 | 409 | 503; body: unknown };

export class ToolMock {
  /** The tools the person may run, by `<connector>/<ref>`. */
  pages: Record<string, ToolPage> = {
    [`${COMMUNICATION}/mailing`]: { declaration: mailing(), source: SOURCE },
    [`${COMMUNICATION}/summary`]: { declaration: summary(), source: SOURCE },
    [`${COMMUNICATION}/tally`]: { declaration: tally(), source: SOURCE },
  };
  /** How many questions about a queued run answer `running` before it is `done`. */
  runningFor = 1;
  /** A document answers 404, as a run erased since its result was read. */
  erased = false;
  /** The next press answers this, once, in place of a run. */
  next: Next | null = null;
  /** Every press as its body, every question about a run, every read of a result or a document, and every release. */
  starts: ToolRunInput[] = [];
  states: string[] = [];
  results: string[] = [];
  documents: string[] = [];
  released: string[] = [];
  private asked = new Map<string, number>();
  private runs = new Map<string, { tool: string; values: ToolRunInput['values'] }>();

  private resultOf(run: string): ToolResult {
    const { tool, values } = this.runs.get(run)!;
    if (tool === 'summary') return { text: SUMMARY_TEXT };
    if (tool === 'tally')
      return {
        value: [
          { area: 'Skönsmon', answers: 41, late: false },
          { area: 'Haga', answers: 17, late: true },
        ],
      };
    return {
      ref: run,
      revision: '1',
      title: `Utskick: ${String(values.title ?? '')}`,
      documents: [
        {
          id: 'brev',
          revision: '1',
          title: 'Utskick',
          filename: 'utskick.pdf',
          mediaType: 'application/pdf',
          size: 900,
          sha256: '0'.repeat(64),
          required: false,
        },
      ],
    };
  }

  /** Answers a route of `/api/tools`, or null for any other path. */
  async handle(route: Route, path: string): Promise<void | null> {
    if (!path.startsWith('/tools/')) return null;
    const request = route.request();
    const method = request.method();
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    const unknown = () => json({ error: UNKNOWN }, 404);
    const parts = path.split('/').slice(2).map(decodeURIComponent);
    const [connector = '', second = '', third, fourth, fifth, sixth] = parts;
    // `/tools/:connector/runs/:run` and its release: a run asked about by the connector alone.
    if (second === 'runs' && third && parts.length <= 4) {
      if (!this.runs.has(third)) return unknown();
      if (fourth === 'release' && method === 'POST') {
        this.released.push(third);
        return route.fulfill({ status: 204, body: '' });
      }
      if (fourth !== undefined || method !== 'GET') return unknown();
      this.states.push(third);
      const asked = (this.asked.get(third) ?? 0) + 1;
      this.asked.set(third, asked);
      return json(asked > this.runningFor ? { state: 'done' } : { state: 'running' });
    }
    const page = this.pages[`${connector}/${second}`];
    if (!page) return unknown();
    if (third === undefined) return method === 'GET' ? json(page) : unknown();
    if (third !== 'runs') return unknown();
    if (fourth === undefined && method === 'POST') {
      const body = request.postDataJSON() as ToolRunInput;
      this.starts.push(body);
      if (this.next) {
        const next = this.next;
        this.next = null;
        return json(next.body, next.status);
      }
      const run = `run-${this.starts.length}`;
      this.runs.set(run, { tool: second, values: body.values });
      // The mailing and the tally have no model in them and end within the start; the summary is queued.
      return json(
        second === 'summary' ? { run, state: 'running' } : { run, state: 'done', result: this.resultOf(run) },
      );
    }
    if (!fourth || !this.runs.has(fourth) || method !== 'GET') return unknown();
    if (fifth === 'result' && sixth === undefined) {
      this.results.push(fourth);
      return json(this.resultOf(fourth));
    }
    if (fifth === 'documents' && sixth) {
      this.documents.push(fourth);
      if (this.erased) return unknown();
      const values = this.runs.get(fourth)!.values;
      return route.fulfill({
        status: 200,
        contentType: 'application/pdf',
        body: onePagePdf(['Utskick', String(values.title ?? '').replace(/[^\x20-\x7e]/g, '?')]),
      });
    }
    return unknown();
  }
}
