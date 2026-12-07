// A desk whose cases are reached with one account (D151 item 3): the case port such a desk answers, the rule for which
// cases are a person's, and the desk-port functions built on the two (`caseDesk`), which `pobDesk` (desk.mjs) answers
// errands, requests and the fault report with.
//
// The desk is asked with one account that can read every case, so the rule here is what stands between a person and
// someone else's case. It is deliberately smaller than the desk's own permissions: a case is a person's when they are
// its handler, when it waits unassigned in a group they belong to, or when they reported it. Nothing wider. Who the
// person is, is not decided here: the connector has checked their own token before any of this is asked (identity.mjs),
// and the account it passes is the one the identity provider vouched for.
//
// The case port, which POB's API adapter answers (pob.mjs, `cases`) and a made-up POB answers in the tests:
//   person(account)                 -> { handler: Match, customer: Match }, the person's records at the desk
//   list(person, relation, types)   -> { cases: SourceCase[], complete: boolean }, open and closed alike: what of it
//                                      is listed is decided here
//   one(id)                         -> SourceCase | null, whoever it belongs to: the rule decides
//   memo(id, type)                  -> { text, extension } | null, one memo type of one case
//   create(fault, operationId)      -> SourceCase, the case the desk made. Only with writes switched on. `fault` is
//                                      { customerId, title, description, caseType, category?, groupId?, memoType,
//                                      placeId?, computerId? },
//                                      `memoType` the memo the person's own text is read from again
//   faultLinks                      { place, computer }, whether `create` writes `placeId` and `computerId`
// A Match is { status: 'none' }, { status: 'one', id, groups? } or { status: 'ambiguous' }.
import { createHash } from 'node:crypto';
import { Ambiguous, SourceUnavailable } from './pob.mjs';

export const RELATIONS = ['assigned', 'group', 'reported'];
/**
 * What a status of the desk can mean. Statuses are an installation's own, so the meaning of each is configuration
 * (`POB_STATUS_KINDS`).
 *   new: nobody has started. open: being handled. waiting-reporter: the reporter has to answer.
 *   waiting-other: someone other than the handler or the reporter has to act. closed: finished.
 */
export const STATUS_KINDS = ['new', 'open', 'waiting-reporter', 'waiting-other', 'closed'];

const idPattern = /^[A-Za-z0-9-]{1,80}$/;
const text = value => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
// An instant leaves here as UTC with a zone, whatever the source wrote: a row's `since` is checked as one.
const instant = value =>
  typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? new Date(Date.parse(value)).toISOString()
    : undefined;

/**
 * One case as the rule works with it. Anything without an id, a number, a case type, a status or a time is dropped
 * rather than guessed at. `closed` is the source's own word for finished, where it has one. `since` is when the case
 * last changed; `created`, where the source says it, is when it was reported.
 */
export function toSourceCase(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = text(raw.id);
  const number = text(raw.number);
  const caseType = text(raw.caseType);
  const status = text(raw.status);
  const since = instant(raw.since);
  if (!id || !idPattern.test(id) || !number || !caseType || !status || !since) return null;
  const shown = {
    id,
    number,
    caseType,
    type: text(raw.type) ?? caseType,
    status,
    statusLabel: text(raw.statusLabel) ?? status,
    closed: raw.closed === true,
    since,
  };
  for (const key of ['category', 'handlerId', 'groupId', 'group', 'customerId', 'title']) {
    const value = text(raw[key]);
    if (value) shown[key] = value;
  }
  for (const key of ['suspendedTo', 'created']) {
    const at = instant(raw[key]);
    if (at) shown[key] = at;
  }
  return shown;
}

/**
 * The person as the rule reads them: only a record that matched exactly once counts. Two records for one account are
 * treated as none, so a field that is not unique at the desk can never hand one person another's cases.
 */
export function resolved(found) {
  const person = {};
  if (found?.handler?.status === 'one' && text(found.handler.id))
    person.handler = {
      id: found.handler.id,
      groups: Array.isArray(found.handler.groups) ? found.handler.groups.filter(g => typeof g === 'string') : [],
    };
  if (found?.customer?.status === 'one' && text(found.customer.id)) person.customer = { id: found.customer.id };
  return person;
}

/** Whether a case is the person's in this relation. The whole access rule. */
export function holds(errand, person, relation) {
  if (relation === 'assigned') return !!person.handler && errand.handlerId === person.handler.id;
  if (relation === 'group')
    return !!person.handler && !errand.handlerId && !!errand.groupId && person.handler.groups.includes(errand.groupId);
  if (relation === 'reported') return !!person.customer && errand.customerId === person.customer.id;
  return false;
}

/** The person's relation to a case, or undefined when they have none. Their own before their group's. */
export function relationOf(errand, person) {
  return ['assigned', 'reported', 'group'].find(relation => holds(errand, person, relation));
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/**
 * A memo as plain text. POB stores text as `.txt` or `.html`; markup is taken out here and never drawn. A `<br>` and
 * the end of a paragraph or a block end a line. POB's HTML holds two kinds of line break in its source (seen
 * 2026-12-04): a text sent as `.txt` through the API keeps its own `\n` between words, which is the writer's line
 * break and is kept, while a mail taken into POB is HTML with `\r\n` in its source and beside its tags, which is
 * only how the source was laid out and is read as a space, as a browser reads it.
 */
export function plainText(memo) {
  const raw = text(memo?.text);
  if (!raw) return undefined;
  if (memo.extension !== '.html') return raw;
  const stripped = raw
    .replace(/<(script|style|head|title)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\r\n?/g, ' ')
    .replace(/[ \t]*\n[ \t]*(?=<)/g, ' ')
    .replace(/(?<=>)[ \t]*\n[ \t]*/g, ' ')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d{1,7});/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&([a-z]+);/gi, (whole, name) => entities[name.toLowerCase()] ?? whole)
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n');
  return text(stripped);
}

/**
 * A memo as its entries, newest first. POB keeps a memo as HTML with one block per entry (`<div id='memo…'>`), and a
 * text added to a case later is a new entry at the top (seen 2026-12-04). A memo without such blocks is one entry. An
 * entry POB wrote starts with a line that says when and by whom (`pobg6_delimiter` in POB's own interface, a plain
 * `<div>` above an imported mail), which is kept as a paragraph of its own. One written in POB's interface ends with a
 * line of underscores (`pobg6_separator`), which is left out: the page draws the break between entries itself.
 */
export function memoEntries(memo) {
  const raw = text(memo?.text);
  if (!raw) return [];
  if (memo.extension !== '.html') return [raw];
  const blocks = raw.split(/<div\s+id=['"]memo\d+['"]\s*>/i).slice(1);
  const entries = (blocks.length ? blocks : [raw]).map(block =>
    plainText({ text: block.replace(/<p\b[^>]*\bpobg6_separator\b[^>]*>[\s\S]*?<\/p>/gi, ''), extension: '.html' }),
  );
  return entries.filter(Boolean).map(entry => entry.replace(ENTRY_HEAD, '$1\n'));
}

/** POB's first line of an entry, date, time and who, when the body follows it with no empty line between. */
const ENTRY_HEAD = /^(\d{4}-\d{2}-\d{2} \d{1,2}:\d{2} [^\n]*\n)(?=[^\n])/;

/** The first line of a comment Clew writes into a case's memo: who wrote it and when, which POB does not record. */
const COMMENT_HEAD = /^Kommentar från .+ via Clew, .+:$/;
/** The last line: Clew's mark for the operation, so a comment sent again after a lost answer is found, not written twice. */
const COMMENT_MARK = /^Clew-referens: ([0-9a-f]{12})$/;
/** The mark of an operation: a short hash of its id, so the id itself is not written into the case. */
export const commentMark = reference => createHash('sha256').update(String(reference)).digest('hex').slice(0, 12);
const dayWords = (at, timeZone) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone, day: 'numeric', month: 'long', year: 'numeric' }).format(at);
const timeWords = (at, timeZone) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone, hour: '2-digit', minute: '2-digit' }).format(at);

/** A comment as Clew writes it into a case: who and when first, the person's own text, and the operation's mark last. */
export function commentText({ name, at, text: said, mark, timeZone = 'Europe/Stockholm' }) {
  const when = `${dayWords(at, timeZone)} kl. ${timeWords(at, timeZone)}`;
  return [`Kommentar från ${name} via Clew, ${when}:`, said, ...(mark ? ['', `Clew-referens: ${mark}`] : [])].join(
    '\n',
  );
}

/**
 * A memo read as a request shows it. The history is every entry, oldest first, each apart from the next by a line of
 * `---`, where the page draws a divider (a `long-text` value, D164): what the case was reported with, anything added
 * later outside Clew (in POB's own portal, or by the desk), and the comments Clew wrote (`commentText`), each with its
 * first line, who and when, and without its mark. The comments are those entries again, oldest first, the person's
 * own text alone and its mark, so a comment sent again is found. The oldest entry is never a comment.
 */
export function readMemo(memo) {
  const entries = memoEntries(memo).reverse();
  const history = [];
  const comments = [];
  entries.forEach((entry, i) => {
    const lines = entry.split('\n');
    const first = lines[0]?.trim() ?? '';
    const head = i > 0 && COMMENT_HEAD.test(first);
    const mark = head ? COMMENT_MARK.exec(lines.at(-1)?.trim() ?? '')?.[1] : undefined;
    const body = head ? (mark ? lines.slice(1, -1) : lines.slice(1)).join('\n').trim() : '';
    if (head && body) {
      comments.push({ text: body, ...(mark ? { mark } : {}) });
      history.push(`${first}\n\n${body}`);
    } else history.push(entry);
  });
  return { description: history.join('\n\n---\n\n'), comments };
}

/** The most closed cases in the list of the person who reported them: those closed last, so a list never grows past what a protocol answer holds. */
const CLOSED_MAX = 100;
/** How long a person's records at the desk are kept: their ids and their groups' ids, nothing of a case. */
const PERSON_TTL = 300_000;
const PERSON_LIMIT = 2000;

/**
 * The desk port's errands, requests and fault report (desk.mjs), over a case port. Every function takes the account
 * the identity provider vouched for, finds that person's records at the desk, asks the desk narrowed to them, and
 * checks every case that comes back against the person once more before any of it is answered: the filter sent to the
 * desk is a first narrowing, and this is the check.
 *
 * cases: the case port. statusKinds: what each status of the desk means (`STATUS_KINDS`). caseTypes: the case types
 * this installation lets Clew read; a case of another type is not listed and not found. problemMemo: the one memo type
 * that is the reporter's own text; no other is ever asked for, so an internal note stays at the desk. caseLink: an
 * address with `{id}` or `{number}` in it, for the link out. fault: the case type, the category and the group a
 * reported fault gets (and `typeLabel`, the installation's own word for the type), only where the installation has
 * switched the fault report on and the port can create.
 *
 * What it answers are the desk's records as the port speaks them (`{ Type, Data, Memo }`): `Data.Requester` and
 * `Data.Contact` are set to the account asked for only on a case the rule found to be that person's, so the
 * connector's own comparison holds for this desk as for any other.
 */
export function caseDesk({
  cases,
  statusKinds = {},
  caseTypes = [],
  problemMemo,
  caseLink,
  fault,
  comments = false,
  now = () => Date.now(),
}) {
  const types = new Set(caseTypes);
  // Without it every list is three more calls to the desk. A person taken out of a group sees its queue for at most
  // that long.
  const people = new Map();
  async function personFor(account) {
    const key = account.toLowerCase();
    const kept = people.get(key);
    if (kept && kept.until > now()) return kept.found;
    const found = await cases.person(account);
    people.delete(key);
    people.set(key, { found, until: now() + PERSON_TTL });
    if (people.size > PERSON_LIMIT) people.delete(people.keys().next().value);
    return found;
  }

  const kindOf = errand => (Object.hasOwn(statusKinds, errand.status) ? statusKinds[errand.status] : 'open');
  const closed = errand => errand.closed || kindOf(errand) === 'closed';
  const suspended = errand => !!errand.suspendedTo && Date.parse(errand.suspendedTo) > now();

  function linkOf(errand) {
    if (typeof caseLink !== 'string' || !/\{(id|number)\}/.test(caseLink)) return undefined;
    try {
      const url = new URL(
        caseLink.replace('{id}', encodeURIComponent(errand.id)).replace('{number}', encodeURIComponent(errand.number)),
      );
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * A case as the desk port speaks it. `account` is set only for the person the rule found to have reported it.
   * `comments` are the person's comments read from the memo, oldest first (`readMemo`); the one under `reference`
   * carries it, with the account and the digest, as the desk port answers a comment it has.
   */
  function record(errand, { account, memo, comments, reference, digest } = {}) {
    const link = linkOf(errand);
    return {
      Type: errand.caseType,
      Data: {
        Id: errand.id,
        Number: errand.number,
        Status: errand.status,
        StatusKind: closed(errand) ? 'closed' : kindOf(errand),
        StatusWord: errand.statusLabel,
        TypeName: errand.type,
        ...(errand.category ? { Category: errand.category } : {}),
        ...(errand.group ? { ResponsibleGroup: errand.group } : {}),
        ...(errand.title ? { Subject: errand.title } : {}),
        ...(account ? { Requester: account, Contact: account } : {}),
        // When it was reported; a desk that does not say gives when it last changed.
        OpenedAt: errand.created ?? errand.since,
        ChangedAt: errand.since,
        ...(suspended(errand) ? { SuspendedTo: errand.suspendedTo } : {}),
        ...(link ? { Link: link } : {}),
        // The history in `Memo` holds the comments already (`readMemo`).
        ...(comments ? { CommentsInMemo: true } : {}),
        ...(comments?.length
          ? {
              Comments: comments.map(comment =>
                reference && comment.mark === commentMark(reference)
                  ? { Text: comment.text, Author: account, Reference: reference, ReferenceDigest: digest ?? null }
                  : { Text: comment.text },
              ),
            }
          : {}),
      },
      Memo: memo ?? '',
    };
  }

  /**
   * The person's cases in these relations, open and closed: asked of the desk, then checked one by one. Whatever came
   * back, only what is the person's in that relation and of a case type Clew may read is kept.
   */
  async function casesFor(person, relations) {
    const answers = await Promise.all(relations.map(relation => cases.list(person, relation, [...types])));
    // A list that was cut would look whole. Then this desk has no answer, and Clew says so.
    if (answers.some(answer => answer?.complete !== true)) throw new SourceUnavailable('The answer was cut.');
    const found = new Map();
    relations.forEach((relation, i) => {
      for (const raw of answers[i].cases ?? []) {
        const errand = toSourceCase(raw);
        if (!errand || !types.has(errand.caseType) || !holds(errand, person, relation)) continue;
        if (!found.has(errand.id)) found.set(errand.id, { errand, relation });
      }
    });
    return [...found.values()];
  }

  /** Only the reporter's own text. No other memo type is ever asked for. */
  const ownText = async id => plainText(await cases.memo(id, problemMemo)) ?? '';
  /** The reporter's text read apart: the description and what was added to it, and the comments they added from Clew. */
  const ownMemo = async id => readMemo(await cases.memo(id, problemMemo));

  /** One case by its id for the person, in one of these relations; null for a case that is not theirs or not there. */
  async function oneFor(id, account, relations, role) {
    if (typeof id !== 'string' || !idPattern.test(id)) return null;
    const found = await personFor(account);
    const person = resolved(found);
    // Without exactly one record in that role nothing can be the person's, so the desk is not asked for the case.
    if (!person[role]) {
      if (found[role]?.status === 'ambiguous') throw new Ambiguous();
      return null;
    }
    const errand = toSourceCase(await cases.one(id));
    const relation =
      errand && types.has(errand.caseType) ? relations.find(candidate => holds(errand, person, candidate)) : undefined;
    // A case that is not theirs answers exactly as one that does not exist.
    return errand && relation ? { errand, relation } : null;
  }

  const desk = {
    /** The desk cannot say whom a case is for besides who reported it, so nothing is counted as ordered for a person. */
    contacts: false,

    /** The open cases the person handles: assigned to them, or waiting unassigned in a group they belong to. */
    async listErrands(account) {
      const found = await personFor(account);
      if (found.handler?.status === 'ambiguous') throw new Ambiguous();
      const person = resolved(found);
      // Without a handler record there is nothing of the person's to ask the desk for.
      if (!person.handler) return [];
      return (await casesFor(person, ['assigned', 'group']))
        .filter(({ errand }) => !closed(errand))
        .map(({ errand, relation }) => ({ serviceCase: record(errand), relation }));
    },

    /** One case the person handles, their own before their group's, with the reporter's own text. */
    async getErrand(id, account) {
      const found = await oneFor(id, account, ['assigned', 'group'], 'handler');
      if (!found) return null;
      return { serviceCase: record(found.errand, { memo: await ownText(id) }), relation: found.relation };
    },

    /** What the person reported: everything open, and the cases the desk closed last, at most CLOSED_MAX. */
    async listRequests({ requester }) {
      if (typeof requester !== 'string') return [];
      const found = await personFor(requester);
      if (found.customer?.status === 'ambiguous') throw new Ambiguous();
      const person = resolved(found);
      if (!person.customer) return [];
      const mine = (await casesFor(person, ['reported'])).map(({ errand }) => errand);
      const closedLast = mine
        .filter(closed)
        .sort((a, b) => Date.parse(b.since) - Date.parse(a.since))
        .slice(0, CLOSED_MAX);
      return [...mine.filter(errand => !closed(errand)), ...closedLast].map(errand =>
        record(errand, { account: requester }),
      );
    },

    /** One case the person reported, with their own description and comments; null for anyone else's. */
    async getRequest(id, account) {
      if (typeof account !== 'string') return null;
      const found = await oneFor(id, account, ['reported'], 'customer');
      if (!found) return null;
      const { description, comments } = await ownMemo(id);
      return record(found.errand, { account, memo: description, comments });
    },
  };

  if (comments && typeof cases.addToMemo === 'function') {
    /**
     * The operations a comment was added under, to the case and the person: what `findCommentByReference` reads the
     * comment back by. Kept in memory only. After a restart the lookup finds nothing, so Clew sends the comment again
     * under the same operation id (D45), and the mark in the memo keeps it from being written twice.
     */
    const sent = new Map();
    /** A desk that records no author: the name and the time are written into the comment (`commentText`). */
    desk.signsComments = true;
    /**
     * A comment by the person on a case they reported (D137): one entry in the memo that holds their own text, with
     * who and when first and the operation's mark last. The memo is read first, and a comment whose mark is already
     * there is not written again: an answer lost on the way is then the same comment, never two.
     */
    desk.addComment = async ({ number, author, authorName, text: said, reference, digest }) => {
      if (typeof author !== 'string' || !text(said)) return null;
      const found = await oneFor(number, author, ['reported'], 'customer');
      if (!found) return null;
      const mark = reference ? commentMark(reference) : undefined;
      const before = await ownMemo(number);
      const there = mark && before.comments.some(comment => comment.mark === mark);
      if (!there) {
        // Noted before it is written, so a comment POB took is found again even when its answer was lost.
        if (reference) {
          sent.set(reference, { id: number, account: author });
          if (sent.size > PERSON_LIMIT) sent.delete(sent.keys().next().value);
        }
        await cases.addToMemo(
          number,
          problemMemo,
          commentText({ name: text(authorName) ?? author, at: new Date(now()), text: said.trim(), mark }),
        );
      }
      const after = there ? before : await ownMemo(number);
      return record(found.errand, {
        account: author,
        memo: after.description,
        comments: after.comments,
        reference,
        digest,
      });
    };
    /** The case and the comment added under an operation, for the person who added it; null when it is not known. */
    desk.findCommentByReference = async reference => {
      const known = reference ? sent.get(reference) : undefined;
      if (!known) return null;
      const found = await oneFor(known.id, known.account, ['reported'], 'customer');
      if (!found) return null;
      const memo = await ownMemo(known.id);
      const serviceCase = record(found.errand, {
        account: known.account,
        memo: memo.description,
        comments: memo.comments,
        reference,
      });
      const comment = serviceCase.Data.Comments?.find(c => c.Reference === reference);
      return comment ? { serviceCase, comment } : null;
    };
  }

  if (fault && typeof cases.create === 'function') {
    /** Whether the person can stand as the reporter of a fault: only with exactly one customer record. */
    desk.reporterOf = async account => {
      const found = await personFor(account);
      if (found.customer?.status === 'ambiguous') return 'ambiguous';
      return resolved(found).customer ? 'one' : 'none';
    };
    /** Whether the case port writes a reference to the place and to the computer, beside the text. */
    if (cases.faultLinks) desk.faultLinks = cases.faultLinks;
    /** What a reported fault becomes at this desk, in its own words: the case type and the category. */
    const { typeLabel, ...filedAs } = fault;
    desk.faultKind = [typeLabel ?? fault.caseType, fault.category].filter(Boolean).join(', ');
    /**
     * A fault reported by the person: a case at the desk with their one customer record as the reporter. Nothing in
     * the fault can make the reporter someone else.
     */
    desk.reportFault = async ({ reporter, title, description, placeId, computerId, reference }) => {
      const person = resolved(await personFor(reporter));
      if (!person.customer) throw new SourceUnavailable('The reporter has no customer record.');
      const made = toSourceCase(
        await cases.create(
          {
            customerId: person.customer.id,
            title,
            description,
            memoType: problemMemo,
            ...(placeId ? { placeId } : {}),
            ...(computerId ? { computerId } : {}),
            ...filedAs,
          },
          reference,
        ),
      );
      if (!made) throw new SourceUnavailable('The created case could not be read.');
      // What the desk answers a create with is compared like any other case: one that is not this person's is no
      // receipt, and nothing of it is said.
      if (!holds(made, person, 'reported')) throw new SourceUnavailable('The created case is not the reporter’s.');
      return record(made, { account: reporter, memo: description });
    };
  }
  return desk;
}
