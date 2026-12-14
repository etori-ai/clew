import type { Page } from '@playwright/test';
import {
  ASSISTANT_CONNECTOR,
  STANDING_TOPIC,
  type AssistantActivity,
  type AssistantActivityPage,
  type AssistantNote,
  type AssistantOwn,
  type AssistantTask,
  type StandingTask,
  type Thread,
} from '@clew/contracts';
import { NOW, thread } from './data';
import type { MockApi } from './support';

/**
 * Min AI's pages (D176 items 9 and 10) as the server answers them: the person's own data (`GET /api/assistant/own`),
 * its three removals, the switch for new notes (`PUT /api/assistant/memory`) and what the assistant did, a page at a
 * time (`GET /api/assistant/activity?after=`). Mocked in the browser over the suite's API, as the receipt's spec does.
 */

/** A standing task set off by its time, every Monday at 08:00, last carried out on Monday with the work item it left. */
export const WEEKLY: StandingTask = {
  id: 'uppdrag-1',
  kind: 'task',
  text: 'Sammanfatta veckans fakturor',
  dueAt: '2026-11-09T07:00:00.000Z',
  every: 'week',
  state: 'active',
  last: { at: '2026-11-02T07:00:00.000Z', outcome: 'answered', thread: 'fakturor-veckan', conversation: 'fraga' },
  createdAt: '2026-10-26T09:00:00.000Z',
  conversation: 'fraga',
};
/** What the assistant answered when WEEKLY last ran, as the model wrote it: a heading, emphasis and a list. */
export const WEEKLY_ANSWER =
  '## Att attestera\n\n**Två** fakturor väntar på din attest:\n\n- Energibolaget AB, 21 400 kr\n- Skolmaterial Norrland AB, 18 300 kr';
/**
 * The work item WEEKLY left when it last ran (D176 item 9), as the server sends it: the assistant's own, under the
 * task's topic, its title what the person asked for and its summary the answer.
 */
export const WEEKLY_ITEM: Thread = thread({
  id: 'fakturor-veckan',
  title: WEEKLY.text,
  topic: STANDING_TOPIC + WEEKLY.id,
  connector: ASSISTANT_CONNECTOR,
  area: 'uppdrag',
  trigger: {
    reason: 'Du bad Fråga AI göra det här mån 26 okt 10:00 · varje vecka',
    source: 'Fråga AI',
    at: '2026-11-02T07:00:00.000Z',
  },
  createdAt: '2026-11-02T07:00:00.000Z',
  updatedAt: '2026-11-02T07:00:00.000Z',
  summary: WEEKLY_ANSWER,
  messages: [{ id: 'svar-1', role: 'assistant', body: WEEKLY_ANSWER, createdAt: '2026-11-02T07:00:00.000Z' }],
});
/**
 * The conversation a run of WEEKLY was carried out in (D176 item 9), as Alla samtal reads it: one of the person's
 * conversations, the task's text as its question, whose trigger says that a standing task left it (`standing`), so the
 * register says "Uppdrag" where a question the person asked says what it was about.
 */
export const TASK_CONVERSATION: Thread = thread({
  id: 'uppdrag-samtal',
  title: WEEKLY.text,
  topic: 'question',
  kind: 'question',
  connector: 'clew',
  area: 'fragor',
  trigger: { reason: 'Du bad Fråga AI göra det här', source: 'Assistenten', at: WEEKLY.last!.at, standing: true },
  createdAt: WEEKLY.last!.at,
  updatedAt: WEEKLY.last!.at,
  summary: WEEKLY_ANSWER,
  messages: [
    { id: 'uppdrag-fraga', role: 'user', body: WEEKLY.text, createdAt: WEEKLY.last!.at },
    { id: 'uppdrag-svar', role: 'assistant', body: WEEKLY_ANSWER, createdAt: WEEKLY.last!.at },
  ],
});
/**
 * The person's work items with the one a standing task left, and the assistant's own connector as `/api/areas` lists
 * it: Clew's core (no ordinal), so the item names its area alone.
 */
export function withTaskItem(api: MockApi, item: Thread = WEEKLY_ITEM) {
  api.systems = [...api.systems, { connector: ASSISTANT_CONNECTOR, source: 'Fråga AI', ordinal: null }];
  api.areas = [
    ...api.areas,
    {
      id: 'uppdrag',
      title: 'Uppdrag',
      connector: ASSISTANT_CONNECTOR,
      source: 'Fråga AI',
      icon: 'clock',
      figure: null,
      needsYou: 1,
      waiting: 0,
      urgency: null,
      standing: [],
      schedules: [],
    },
  ];
  api.threads = [...api.threads, item];
}
/** A standing task a connected system sets off, set off while the person was away, whose last run failed. */
export const FROM_SYSTEM: StandingTask = {
  id: 'uppdrag-2',
  kind: 'task',
  text: 'Berätta vad som är nytt i ekonomin',
  on: { connector: 'finance', system: 'Ekonomisystemet' },
  state: 'active',
  pendingSince: '2026-11-04T06:00:00.000Z',
  waiting: true,
  last: { at: '2026-11-03T15:00:00.000Z', outcome: 'failed' },
  createdAt: '2026-10-20T09:00:00.000Z',
};
export const REMINDER: AssistantTask = {
  id: 'paminnelse-1',
  kind: 'reminder',
  text: 'Ring Anna om schemat',
  dueAt: '2026-11-06T08:00:00.000Z',
  every: 'week',
  state: 'active',
  createdAt: NOW,
  conversation: 'fraga',
};
export const NOTES: AssistantNote[] = [
  { id: 'anteckning-1', text: 'Föredrar möten på förmiddagen', createdAt: NOW, conversation: 'fraga' },
  { id: 'anteckning-2', text: 'Arbetar deltid på fredagar', createdAt: '2026-10-30T09:00:00.000Z' },
];

/** What the assistant did, the newest first, in three pages of the server's. */
export const ACTIVITY: AssistantActivity[][] = [
  [
    {
      id: 'audit-6',
      at: '2026-11-04T07:30:00.000Z',
      kind: 'action',
      thread: { id: 'ledighet-anna', title: 'Ledighet för Anna Ek 10–12 november' },
      rule: { system: 'Personalsystemet', action: 'Bevilja ledighet' },
      conversation: 'fraga',
    },
    {
      id: 'audit-5',
      at: '2026-11-04T06:00:00.000Z',
      kind: 'task-ran',
      text: 'Sammanfatta veckans fakturor',
      thread: { id: 'fakturor-veckan', title: 'Veckans fakturor' },
    },
  ],
  [
    { id: 'audit-4', at: '2026-11-03T15:00:00.000Z', kind: 'task-failed', text: 'Berätta vad som är nytt i ekonomin' },
    {
      id: 'audit-3',
      at: '2026-11-03T09:00:00.000Z',
      kind: 'reminder-set',
      text: 'Ring Anna om schemat',
      conversation: 'fraga',
    },
  ],
  [{ id: 'audit-2', at: '2026-11-02T09:00:00.000Z', kind: 'note-added', text: 'Föredrar möten på förmiddagen' }],
];

/** The person's own data as the server keeps it, what was asked of it, and the next write it refuses. */
export class MinAi {
  reminders: AssistantTask[] = [];
  tasks: StandingTask[] = [];
  notes: AssistantNote[] = [];
  memory = true;
  activity: AssistantActivity[][] = [[]];
  removed: string[] = [];
  saved: boolean[] = [];
  /** The pages of the activity asked for, by `after` ('' for the first). */
  pages: string[] = [];
  refuse: { status: number; error: string } | null = null;
  /** A page of the activity after the first that fails, and how many times in a row. */
  failPage: { after: string; times: number } | null = null;

  static full(): MinAi {
    const own = new MinAi();
    own.tasks = [WEEKLY, FROM_SYSTEM];
    own.reminders = [REMINDER];
    own.notes = [...NOTES];
    own.activity = ACTIVITY;
    return own;
  }

  read(): AssistantOwn {
    return { reminders: this.reminders, tasks: this.tasks, notes: this.notes, memory: { on: this.memory } };
  }

  private refused() {
    const refusal = this.refuse;
    this.refuse = null;
    return refusal;
  }

  async mock(page: Page) {
    await page.route('**/api/assistant/mandates', route => route.fulfill({ json: { grants: [], offers: [] } }));
    await page.route('**/api/assistant/own', route => route.fulfill({ json: this.read() }));
    await page.route(/\/api\/assistant\/(reminders|tasks|notes)\/[^/?]+$/, route => {
      const request = route.request();
      if (request.method() !== 'DELETE') return route.fallback();
      const [, kind, raw] = /\/api\/assistant\/(reminders|tasks|notes)\/([^/?]+)$/.exec(request.url())!;
      const id = decodeURIComponent(raw!);
      const refusal = this.refused();
      if (refusal) return route.fulfill({ status: refusal.status, json: { error: refusal.error } });
      const list = kind === 'reminders' ? this.reminders : kind === 'tasks' ? this.tasks : this.notes;
      if (!list.some(r => r.id === id))
        return route.fulfill({
          status: 404,
          json: {
            error:
              kind === 'reminders'
                ? 'Påminnelsen finns inte.'
                : kind === 'tasks'
                  ? 'Uppdraget finns inte.'
                  : 'Anteckningen finns inte.',
          },
        });
      if (kind === 'reminders') this.reminders = this.reminders.filter(r => r.id !== id);
      else if (kind === 'tasks') this.tasks = this.tasks.filter(t => t.id !== id);
      else this.notes = this.notes.filter(n => n.id !== id);
      this.removed.push(`${kind}/${id}`);
      return route.fulfill({ status: 204, body: '' });
    });
    await page.route('**/api/assistant/memory', route => {
      const request = route.request();
      if (request.method() !== 'PUT') return route.fallback();
      const { on } = request.postDataJSON() as { on: boolean };
      const refusal = this.refused();
      if (refusal) return route.fulfill({ status: refusal.status, json: { error: refusal.error } });
      this.memory = on;
      this.saved.push(on);
      return route.fulfill({ json: { on } });
    });
    await page.route(/\/api\/assistant\/activity(\?.*)?$/, route => {
      const after = new URL(route.request().url()).searchParams.get('after') ?? '';
      this.pages.push(after);
      if (after && this.failPage?.after === after && this.failPage.times > 0) {
        this.failPage.times--;
        return route.fulfill({ status: 503, json: { error: 'Tjänsten svarar inte just nu. Försök igen.' } });
      }
      const at = after ? Number(after.replace('sida-', '')) - 1 : 0;
      const items = this.activity[at] ?? [];
      const answer: AssistantActivityPage = {
        items,
        ...(at + 1 < this.activity.length ? { next: `sida-${at + 2}` } : {}),
      };
      return route.fulfill({ json: answer });
    });
  }
}
