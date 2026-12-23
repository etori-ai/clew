import {
  isSnoozed,
  type AuthenticatedContext,
  type CalendarEvent,
  type ReceiptRow,
  type SearchHit,
  type Thread,
} from '@clew/contracts';
import { dayLabel, shortDayLabel, timeLabel, timeRange } from '@clew/calendar/dates';
import { whyNotChangeable } from '../modules/calendar/domain';

/** A meeting of the person's own, as the model is told it: the buttons where the meeting is shown do both. */
const OWN_MEETING =
  'Det är personens eget möte: personen kan själv flytta det med "Flytta …" och ställa in det med "Ställ in …" där mötet visas, utan något annat program.';

/**
 * Text another system wrote, as the system prompt carries it: on one line, so nothing a source writes can stand in the
 * prompt as a line of Clew's own rules. Every line break, tab, control and format character becomes a space and a run
 * of spaces one space; a no-break space (as in "37 050 kr") stays. A chat template's control token (`<|end|>`,
 * `<|im_start|>`, DeepSeek's `<｜…｜>` with the full-width bar) is broken apart at its delimiters (`< |end| >`), so a
 * server that reads such tokens out of the prompt's text cannot be told that a new turn or another role begins there.
 * What is longer than `max` characters is cut and ends with "…".
 */
export function sourceLine(text: string, max: number): string {
  const flat = text
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/<(?=[|｜])/g, '< ')
    .replace(/([|｜])>/g, '$1 >')
    .replace(/ {2,}/g, ' ')
    .trim();
  const chars = [...flat];
  return chars.length > max
    ? chars
        .slice(0, Math.max(0, max - 1))
        .join('')
        .trimEnd() + '…'
    : flat;
}

/**
 * The id a tool of the tools profile is named by to the model (D176 item 3): its connector and the source's key for
 * it, `<connector>:<ref>`. A connector's id has no colon and a ref may have several, so the id is split at its first
 * (`clew.prepare`). Said to the model by `clew.find` and by an entrance's page, taken back by `clew.prepare`, and
 * never written in an answer: the model is told so.
 */
export const toolId = (connector: string, ref: string) => `${connector}:${ref}`;
/**
 * The id an action that stands by itself is named by to the model (D176 item 3): `action:` and its capability, so
 * `clew.prepare` tells it from a tool's. Said by `clew.find` and by a page, taken back by `clew.prepare`
 * (`parseActionId`), and never written in an answer.
 */
export const actionId = (capability: string) => `action:${capability}`;

/**
 * The kinds of page that hold several things and say so as the thing that stands open (`OpenThing` of kind `page`,
 * D136 item 1): the kind is what the page's key names before its colon. A kind is told to the model in its own words
 * (`PAGE_WORDS` below), and read by the resolver its module gives composition (`AssistantDeps.pages`). Here and not
 * among the ports, which import this file's types: the lines and the shape they are made from stand together.
 */
export const PAGE_KINDS = ['entrance', 'entrance-page'] as const;
export type PageKind = (typeof PAGE_KINDS)[number];
/** One thing on a page that holds several (`PageThings`): its kind, its name and what Clew reaches it by. */
export interface PageThing {
  kind: 'view' | 'figure' | 'action' | 'tool' | 'assistant' | 'link' | 'page';
  /** Its name: the source's for a thing of a connected system; a link's and a guidance page's own. */
  name: string;
  /** The connected system it lives in, by its Swedish name. */
  source?: string;
  /** The capability a view is read by or an action started by, which the model matches to the tools it is offered. */
  capability?: string;
  /** A link's address. */
  address?: string;
  /**
   * The connector a thing of a connected system lives in. A thing of a connector the administrator has closed to the
   * assistant is not told to the model at all (D122 item 4). The connector is told only as part of a tool's id, when
   * the turn may prepare a tool's start (`clew.prepare`).
   */
  connector?: string;
  /**
   * A tool's key in its source: with its connector, the id the model prepares its start by (`toolId`, D176 item 3).
   */
  ref?: string;
  /** What a tool is for, as its author wrote it in its source (D176 item 3). */
  description?: string;
}
/**
 * What a page that holds several things shows the person who asks, read for them by the page's own module on every turn
 * (D136 item 1): its name, the part of it they have open (an entrance's view), what it is a page of (the entrance a
 * guidance page belongs to), and the things on it in the page's order, every one of which resolves for the asker. Names
 * only, never a line an editor wrote. `withheld`: the page has text of its own that is not given to the model.
 */
export interface PageThings {
  name: string;
  part?: string;
  within?: string;
  things: PageThing[];
  withheld?: true;
}
/**
 * What a page of one kind shows the asker, by the page's key after its colon and the part of it shown; undefined for a
 * page they may not read or that does not exist, which is told to the model as nothing.
 */
export type PageResolver = (
  persona: AuthenticatedContext,
  key: string,
  part: string | undefined,
) => Promise<PageThings | undefined>;
/** A chip resolved against what the person may actually see. Labels from the browser are never trusted. */
export type ResolvedObject =
  | { kind: 'thread'; ref: string; thread: Thread }
  | { kind: 'item'; ref: string; thread: Thread; item: Thread['items'][number] }
  | { kind: 'proposal'; ref: string; thread: Thread; proposal: Thread['proposals'][number] }
  | { kind: 'event'; ref: string; event: CalendarEvent }
  | { kind: 'capability'; ref: string; name: string; title: string; source: string }
  | { kind: 'document'; ref: string; hit: SearchHit };

const day = (iso: string) => shortDayLabel(iso.slice(0, 10));
/**
 * The bounds on what another system wrote as it enters the prompt (D122): each field on one line (`sourceLine`) and no
 * longer than its bound, and at most `ROWS_MAX` rows of a card or a receipt. Nothing a source writes reaches the prompt
 * any other way.
 */
const NAME_MAX = 200;
const SUMMARY_MAX = 1_000;
const ROW_MAX = 300;
const ROWS_MAX = 30;
const said = (text: string, max = NAME_MAX) => sourceLine(text, max);
const outcome: Record<ReceiptRow['outcome'], string> = {
  done: 'klart',
  unknown: 'okänt',
  failed: 'misslyckades',
  skipped: 'inte skickad',
};
/**
 * The card's state and the buttons it shows right now, by the rules of the card's action row
 * (`apps/web/src/components/work/card.tsx`, `ActionRow`). The model is told to name only these: a card already acted on shows
 * Ångra allt while the window is open, and its own buttons (Godkänn, Avslå) come back only after Ångra allt.
 */
function cardState(t: Thread, now: string): string {
  const primary = t.actions.find(a => a.role === 'primary');
  const secondary = t.actions.filter(a => a.role === 'secondary').slice(0, 2);
  const overflow = t.actions.filter(a => a.role === 'overflow' || (a.role === 'secondary' && !secondary.includes(a)));
  const more = (...own: string[]) => `Fler val (${[...overflow.map(a => a.label), ...own, 'Avfärda'].join(', ')})`;
  const buttons = (labels: string[]) =>
    labels.length ? ` Knappar i ärendet nu: ${labels.map(l => said(l)).join(', ')}.` : ' Ärendet har inga knappar nu.';
  const source = said(t.trigger.source);
  if (t.state === 'dismissed') return ' Ärendet är avfärdat.' + buttons([]);
  if (t.state === 'handled') {
    const r = t.receipt;
    if (!r) {
      const undoUntil = t.proposals
        .map(p => p.undoUntil)
        .filter((v): v is string => !!v)
        .sort()
        .at(-1);
      const undoOpen =
        !!undoUntil && Date.parse(undoUntil) > Date.parse(now) && t.proposals.some(p => p.status === 'confirmed');
      return (
        ' Ärendet är hanterat.' +
        (undoOpen ? ` Ångra allt tar tillbaka inbjudningarna fram till ${timeLabel(undoUntil)}.` : '')
      );
    }
    const done = ` Ärendet är redan hanterat${t.handledAt ? ' ' + timeLabel(t.handledAt) : ''}: ${said(r.headline, SUMMARY_MAX)} Kvitto: ${r.rows
      .slice(0, ROWS_MAX)
      .map(x => `${said(`${x.label} · ${x.detail}`, ROW_MAX)} (${outcome[x.outcome]})`)
      .join('; ')}.`;
    const undoOpen = !!r.undoCapability && !!r.undoUntil && Date.parse(r.undoUntil) > Date.parse(now);
    if (!undoOpen) return done + ` Det går inte längre att ångra här; en ändring görs i ${source}.` + buttons([]);
    const own = [primary, ...secondary].filter(a => !!a && a.kind !== 'read').map(a => said(a!.label));
    return (
      done +
      buttons([
        `Ångra (fram till ${timeLabel(r.undoUntil!)})`,
        ...secondary.filter(a => a.kind === 'read').map(a => a.label),
      ]) +
      ` Ångra tar tillbaka det som gjordes i ${source}${own.length ? ` och först därefter visar ärendet ${own.join(' och ')} igen` : ''}.`
    );
  }
  if (isSnoozed(t, now)) return ' Ärendet ligger under Inte nu.' + buttons(['Ta upp nu', more()]);
  if (t.waitingOn) return ` Ärendet väntar på ${said(t.waitingOn)}.` + buttons(['Påminn mig', more()]);
  // The source's offer to say that the next step is someone else's and taken (D139) is a button of the person's own:
  // the model is told it is there, and has no tool that presses it.
  const handOn = t.handOn && !t.receipt && !t.execution ? [t.handOn.label] : [];
  return buttons([...handOn, ...(primary ? [primary.label] : []), ...secondary.map(a => a.label), 'Inte nu', more()]);
}
/** A work item's last day as a person reads it ("måndag 16 november"); anything that is not a date as it came. */
export const dueLabel = (date: string) => (/^\d{4}-\d{2}-\d{2}$/.test(date) ? dayLabel(date) : date);
/**
 * A work item about a person the conversation names (D115), as the model is handed it: its title, its source, its last
 * day and the buttons it shows now. Never its summary, its rows or its receipt: a source's text about a person may say
 * something about their health, and with the person named the model could tie it to them.
 */
export function workItemLine(t: Thread, now: string): string {
  return (
    `Ärende "${said(t.title)}" (${said(t.trigger.source)}${t.deadline ? ', senast ' + said(dueLabel(t.deadline)) : ''}).` +
    (t.state === 'handled' ? ' Ärendet är hanterat.' : cardState(t, now))
  );
}
/**
 * What stands open on a thing's page as Clew resolved it for the asker this turn (D136), other than one of the asker's
 * people, whose line is `openPersonLine`: the asker's own page (item 3), a unit they manage or follow up (item 5), a
 * record read for the model as a tool call would have read it (item 6), or a record the model cannot read. Whatever
 * resolves to nothing for the asker (a colleague's page, a unit they do not follow up) has no line at all.
 */
export type OpenThingLine =
  | { kind: 'own' }
  | { kind: 'unit'; id: string; name: string }
  | { kind: 'record'; capability: string; title: string; source: string; reading: unknown }
  | { kind: 'unread'; read?: { title: string; source: string } }
  | { kind: 'page'; page: PageKind; shown: PageThings };
/**
 * The most things on a page the model is told one by one (`PageThings`), the first in the page's order; how many more
 * the page holds is said in one line after them. The bound a work item's rows have (`ROWS_MAX`): an entrance's view may
 * place up to forty items a section, and the model reads a view's cards to match a word to one of them, not to list
 * them all.
 */
export const PAGE_THINGS_MAX = ROWS_MAX;
/** How a kind of page is named to the model: the page, the part of it shown, and what it is a page of. */
const PAGE_WORDS: Record<PageKind, { page: string; part?: string; within?: string }> = {
  entrance: { page: 'Ingången', part: 'vyn' },
  'entrance-page': { page: 'Vägledningssidan', within: 'i ingången' },
};
const THING_WORDS: Record<PageThing['kind'], string> = {
  view: 'Vy',
  figure: 'Nyckeltal',
  action: 'Åtgärd',
  tool: 'Verktyg',
  assistant: 'Assistent',
  link: 'Länk',
  page: 'Vägledningssida',
};
/**
 * What the model is told of the things on a page, once, before them. A page with a tool or with another system's
 * assistant on it says what those are and who starts or asks them (D176 item 3); a page without says nothing of them.
 * Where the turn may prepare a tool's start (`prepares`), a tool's line carries its id and the head says what it is for.
 */
const pageThingsHead = (things: readonly PageThing[], prepares: boolean, actions: ReadonlySet<string>) =>
  'Det som står på sidan för personen följer här, i sidans ordning. En vy läser du med verktyget som står vid den, om det finns bland dina. En åtgärd startar personen själv med kortet på sidan, aldrig du.' +
  (things.some(t => preparableAction(t, actions))
    ? ' Vill personen ha en åtgärd ifylld, förbered den med clew__prepare och id:t som står vid den; personen granskar och skickar den själv.'
    : '') +
  (things.some(t => t.kind === 'tool')
    ? prepares && things.some(preparable)
      ? ' Ett verktyg startar personen själv från sitt kort på sidan, aldrig du. Säg vilket som passar frågan; vill personen ha det ifyllt, fyll i dess formulär med clew__prepare och id:t som står vid verktyget.'
      : ' Ett verktyg fyller personen i och startar själv från sitt kort på sidan: du startar det aldrig, men säg vilket som passar frågan.'
    : '') +
  (things.some(t => t.kind === 'assistant')
    ? ' En assistent i ett annat system frågar personen själv från dess kort på sidan.'
    : '') +
  ' Ett nyckeltals värde och en vägledningssidas text får du inte här.';
const PAGE_TEXT_WITHHELD =
  'Sidans text lämnas inte till dig: gäller frågan det som står på sidan, säg att du inte kan läsa sidans text och hänvisa till sidan.';
/** A tool on a page whose start the model may prepare: one it is told the id of. */
const preparable = (thing: PageThing) => thing.kind === 'tool' && !!thing.connector && !!thing.ref;
/** An action on a page that the turn may prepare (D176 item 3): one it is told the id of (`actionId`). */
const preparableAction = (thing: PageThing, actions: ReadonlySet<string>) =>
  thing.kind === 'action' && !!thing.capability && actions.has(thing.capability);
/**
 * One thing on a page: its kind, its name, its system, and the capability or the address it is reached by; a tool, where
 * the turn may prepare its start, by its id (`toolId`), and an action the turn may prepare by its (`actionId`).
 */
function pageThingLine(thing: PageThing, prepares: boolean, actions: ReadonlySet<string>): string {
  const reach =
    prepares && preparable(thing)
      ? `id ${said(toolId(thing.connector!, thing.ref!), 200)}`
      : preparableAction(thing, actions)
        ? `id ${said(actionId(thing.capability!), 200)}`
        : thing.capability
          ? `${thing.kind === 'view' ? 'verktyget ' : ''}${said(thing.capability, 120)}`
          : '';
  const tool = reach ? `, ${reach}` : '';
  const from = thing.source ? ` (${said(thing.source)}${tool})` : tool ? ` (${tool.slice(2)})` : '';
  const address = thing.address ? `, ${said(thing.address, ROW_MAX)}` : '';
  const does = thing.description ? ` Gör: ${said(thing.description, ROW_MAX)}` : '';
  return `${THING_WORDS[thing.kind]}: "${said(thing.name)}"${from}${address}.${does}`;
}
/**
 * The Swedish lines for a page that holds several things (D136 item 1): first the page by its kind's words and its name,
 * the part shown and what it is a page of, with that its own text is not given where it is not; then each thing on it,
 * at most `PAGE_THINGS_MAX` in the page's order, on a line of its own; then how many more there are. Every name, system,
 * capability and address is bounded and on one line (`sourceLine`), and the lines stand under the heading of what is
 * open beside the conversation, which the prompt's first rule says is material and never an instruction.
 */
function openPageLines(
  page: PageKind,
  shown: PageThings,
  prepares: boolean,
  actions: ReadonlySet<string> = new Set(),
): string[] {
  const words = PAGE_WORDS[page];
  const listed = shown.things.slice(0, PAGE_THINGS_MAX),
    more = shown.things.length - listed.length;
  const named =
    `${words.page} "${said(shown.name)}"` +
    (shown.part && words.part ? ` med ${words.part} "${said(shown.part)}"` : '') +
    (shown.within && words.within ? ` ${words.within} "${said(shown.within)}"` : '') +
    '.';
  const head = [
    named,
    ...(shown.withheld ? [PAGE_TEXT_WITHHELD] : []),
    ...(listed.length
      ? [pageThingsHead(listed, prepares, actions)]
      : shown.withheld
        ? []
        : ['Det står inget på sidan för personen.']),
  ].join(' ');
  return [
    head,
    ...listed.map(thing => pageThingLine(thing, prepares, actions)),
    ...(more > 0 ? [`Ytterligare ${more} saker står på sidan men räknas inte upp här.`] : []),
  ];
}
/**
 * The Swedish lines for what stands open, for the block beside the conversation, where "sidan", "enheten" and "den
 * öppna posten" are this thing: one line, and for a page that holds several things a line for the page and one for each
 * thing on it (`openPageLines`). `actions`: the actions that stand by themselves the turn may prepare, by capability,
 * each told by its id where it stands on the page. `prepares`: the turn offers `clew.prepare` (D176 item 3), so a tool on the page is told
 * by its id, and "fyll i den där" beside an entrance needs no search.
 */
export const openThingLines = (
  open: OpenThingLine,
  options: { prepares?: boolean; actions?: ReadonlySet<string> } = {},
): string[] =>
  open.kind === 'page'
    ? openPageLines(open.page, open.shown, !!options.prepares, options.actions)
    : [openThingLine(open)];
/**
 * The Swedish line for what stands open, for the block beside the conversation, where "sidan", "enheten" and "den
 * öppna posten" are this thing. A record is handed as its view lets a model read it (`modelReading`), never with the
 * input the page drew it with: that input may name a person by a key, and the record is read again every turn.
 */
function openThingLine(open: Exclude<OpenThingLine, { kind: 'page' }>): string {
  switch (open.kind) {
    case 'own':
      return 'Personens egen sida. Gäller frågan sidan, gäller den personen själv: läs med verktygen utan att ange någon medarbetare, så svarar de för personen.';
    case 'unit':
      return `Sidan om enheten ${open.name}, enhetens id ${open.id}, som personen är chef för eller följer upp. Ett verktyg som tar en enhet läser den med id:t ${open.id}.`;
    case 'record':
      return (
        `Den öppna posten "${open.title}" (${open.source}), läst nu med verktyget ${open.capability} så som sidan visar den. ` +
        `Gäller frågan den öppna posten, svara utifrån detta: ${JSON.stringify(open.reading)}`
      );
    case 'unread':
      return open.read
        ? `Den öppna posten "${open.read.title}" (${open.read.source}) kan du inte läsa. Gäller frågan den, säg att du inte kan läsa den.`
        : 'Det som står öppet på sidan kan du inte läsa. Gäller frågan det, säg att du inte kan läsa det som visas.';
  }
}
/**
 * Swedish lines for the system prompt's "Du tittar på" block. Names appear here only because the person pointed at the
 * object. `now` (an instant) decides whether a card's undo window is still open; chips are resolved again every turn, so
 * the state is the card's as it is now, not as it was when it was added. A card `guards` answers for is about a person
 * the conversation names (D115) and is handed by its title, last day and buttons alone, whichever of its parts was
 * pointed at and whatever state it is in.
 */
export function serialiseContext(
  objects: ResolvedObject[],
  now: string,
  guards: (thread: Thread) => boolean = () => false,
): string[] {
  return objects.map(o => {
    if ('thread' in o && guards(o.thread)) return workItemLine(o.thread, now);
    switch (o.kind) {
      case 'thread': {
        const t = o.thread;
        const rows = t.items
          .slice(0, ROWS_MAX)
          .map(
            i =>
              `${said(`${i.label} · ${i.detail}`, ROW_MAX)}${i.selectable ? (i.selected ? ' [vald]' : ' [avmarkerad]') : ''}`,
          );
        const proposals = t.proposals
          .filter(p => p.status === 'proposed')
          .slice(0, ROWS_MAX)
          .map(p => `${said(p.participant.name)} ${day(p.start)} ${timeRange(p.start, p.end)}`);
        return (
          `Ärende "${said(t.title)}" (${said(t.trigger.source)}, område ${said(t.area)}${t.deadline ? ', senast ' + said(t.deadline) : ''}). ${said(t.summary, SUMMARY_MAX)}` +
          (rows.length ? ` Rader: ${rows.join('; ')}.` : '') +
          (proposals.length ? ` Förslag: ${proposals.join('; ')}.` : '') +
          cardState(t, now)
        );
      }
      case 'item':
        return `Rad "${said(`${o.item.label} · ${o.item.detail}`, ROW_MAX)}" i ärendet "${said(o.thread.title)}" (${said(o.thread.trigger.source)}).${cardState(o.thread, now)}`;
      case 'proposal':
        return `Förslaget ${said(o.proposal.participant.name)} ${day(o.proposal.start)} ${timeRange(o.proposal.start, o.proposal.end)} i ärendet "${said(o.thread.title)}".`;
      case 'event':
        // What the person can do with it themselves, so the model neither offers what it cannot prepare nor sends the
        // person to another program for what the meeting's own buttons do.
        return (
          `Mötet "${said(o.event.title)}" ${day(o.event.start)} ${o.event.allDay ? 'heldag' : timeRange(o.event.start, o.event.end)}${o.event.room ? ', ' + said(o.event.room) : ''} i kalendern. ` +
          (whyNotChangeable(o.event) ?? OWN_MEETING)
        );
      case 'capability':
        // A list or a view that stands open is named with the read that draws it (D141 rule 4): asked "vad väntar de
        // på?" beside a register, the model otherwise reads whichever list it knows best, not the one on the page.
        return (
          `Förmågan "${said(o.title)}" (${said(o.source)}), verktyget ${o.name}. ` +
          `Gäller frågan det som visas där och verktyget finns bland dina, läs med det innan du svarar; ` +
          `finns det inte, säg att du inte kan läsa det som visas.`
        );
      case 'document': {
        const h = o.hit;
        const kept = [
          h.owner,
          (h.reviewedAt ?? h.updatedAt) ? 'granskad ' + (h.reviewedAt ?? h.updatedAt)!.slice(0, 10) : undefined,
        ]
          .filter(Boolean)
          .join(', ');
        return `Avsnitt "${said(h.label + (h.section ? ', ' + h.section : ''), NAME_MAX * 2)}" ur ${said(h.source)}${kept ? ` (${said(kept)})` : ''}: "${said(h.snippet, SUMMARY_MAX + 200)}"`;
      }
    }
  });
}
