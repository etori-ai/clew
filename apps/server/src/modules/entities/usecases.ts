import { audiencedActorOf, type AboutRead } from '@clew/connectors';
import {
  ENTITY_NAMES_MAX,
  type AuthenticatedContext,
  type EntityDetail,
  type EntityKind,
  type EntityList,
  type EntityMatch,
  type EntityName,
  type EntityRows,
  type EntitySection,
  type EntitySelect,
  type EntitySummary,
  type Subject,
} from '@clew/contracts';
import { InputError } from '../../context';
import {
  actionOf,
  attentionOf,
  byNeed,
  needRank,
  checkRows,
  chunk,
  columnsOf,
  combine,
  distinctOf,
  groupsOf,
  isKey,
  lensOf,
  lensesOf,
  listedKeys,
  matchedRow,
  nameHolds,
  noSummary,
  pageSizeOf,
  pagesOf,
  rowsByEntity,
  searchTerms,
  shownGroups,
  summaryOf,
  belowUnit,
  memberUnit,
  unitsBelow,
  pageLine,
  pageProfile,
  personKey,
  personRef,
  managedPerson,
  personRelation,
  placed,
  unitRelation,
  sectionsOf,
  unitRef,
  reportRows,
  type Checked,
  type ReportRow,
} from './domain';
import { DEFAULT_BUDGET, type EntityDeps, type Reach, type ReportDirectory } from './model';

type Answer = ({ status: 'ok' } & Checked) | { status: 'unavailable' | 'timeout' };
type Found = Pick<EntityDetail, 'entity' | 'relation' | 'profile' | 'below' | 'above'>;

/**
 * Entities (D97): a person or a unit, and what the sources that declare `about` say of it, placed by Clew. Who may be
 * asked about is the core rule here (`personRelation`), checked before any source is called, and the registry checks it
 * again on every call against what the source admits (D117, `relations.ts`); a source is then sent only those keys, at
 * most what one of its calls takes, and may narrow further as the person. A read runs as the figure batch does (D75): one
 * budget per source, a cap on calls at once, what still runs cancelled when the budget ends, the person's authority
 * checked again afterwards. Person lenses can retain a short-lived order and summary. A source that fails or times out
 * gives its status and no rows. Every read answers undefined for what the reader may not reach (a key outside the
 * rule, a source not theirs or, for the list, not placed), which the route answers 404 without telling which.
 */
export function entityUsecases(deps: EntityDeps) {
  const budget = { ...DEFAULT_BUDGET, ...deps.budget };

  /**
   * One source over these keys: in calls of at most `read.batch` keys, `concurrency` at a time, all within `totalMs`.
   * The first call that fails stops the rest; when the budget ends what still runs is cancelled. Rows are kept only
   * when every call answered, so an absent row always means "nothing about this one", never "not asked".
   */
  async function ask(
    persona: AuthenticatedContext,
    kind: EntityKind,
    read: AboutRead,
    keys: string[],
  ): Promise<Answer> {
    const calls = chunk(keys, read.batch);
    if (!calls.length) return { status: 'ok', rows: [] };
    const controller = new AbortController();
    const answers: Array<Checked | undefined> = calls.map(() => undefined);
    let failed = false,
      timedOut = false,
      next = 0,
      timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<typeof TIMEOUT>(resolve => {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
        resolve(TIMEOUT);
      }, budget.totalMs);
    });
    const worker = async () => {
      while (!controller.signal.aborted && next < calls.length) {
        const i = next++;
        const asked = calls[i]!;
        const answer = await Promise.race([
          deps
            .read(persona, read.name, { keys: asked }, controller.signal)
            .then<Checked | typeof FAILED, typeof FAILED>(
              output => checkRows(kind, asked, read.view, output) ?? FAILED,
              () => FAILED,
            ),
          expired,
        ]);
        if (timedOut) return;
        if (answer === FAILED) {
          failed = true;
          controller.abort();
          return;
        }
        if (answer !== TIMEOUT) answers[i] = answer;
      }
    };
    try {
      const concurrency = Math.max(1, Math.floor(budget.concurrency));
      await Promise.all(Array.from({ length: Math.min(concurrency, calls.length) }, worker));
    } finally {
      clearTimeout(timer);
    }
    if (failed || timedOut) {
      const status = failed ? 'unavailable' : 'timeout';
      deps.log?.('a source about an entity gave no rows', { capability: read.name, status });
      return { status };
    }
    return { status: 'ok', ...combine(answers as Checked[]) };
  }

  /** The person's authority again after a batch (D75): a changed grant throws, and a source no longer theirs is gone. */
  async function stillAllowed(
    persona: AuthenticatedContext,
    kind: EntityKind,
    accept: (reads: AboutRead[]) => AboutRead | undefined,
  ): Promise<boolean> {
    await persona.authorize();
    return !!accept(await deps.sources.reads(audiencedActorOf(persona), kind));
  }

  /**
   * The entity behind Clew's key (D122: a person's id, a unit's id), and how the reader stands to it; undefined outside
   * the rule. A person: the reader (`self`), someone whose employment names the reader as manager (`managed`, D147,
   * `reportsTo`), or another active person of the directory (`colleague`). A unit: one the reader
   * manages (`manages`), is placed on otherwise (`member`), or one whose manager reports to the reader (`below`, D117);
   * with the units under it that the reader follows up, and for a unit below the way up. A key that cannot name an
   * entity of the kind (a NUL in it, or too long) names nobody, before anything is read.
   */
  async function resolve(
    persona: AuthenticatedContext,
    kind: EntityKind,
    key: string,
    includeProfile = false,
    reachOf: () => Promise<Reach> = () => deps.directory.reach(persona),
  ): Promise<Found | undefined> {
    if (!isKey(kind, key)) return undefined;
    if (kind === 'unit') {
      const reach = await reachOf();
      const member = memberUnit(reach, key),
        below = member ? undefined : belowUnit(reach, key),
        unit = member ?? below,
        relation = unitRelation(reach, key);
      if (!unit || !relation) return undefined;
      const under = unitsBelow(reach)
        .filter(u => u.under === unit.unitId)
        .map(u => ({ key: u.unitId, name: u.unitLabel }));
      // The way up from a unit below: the reader's own unit its manager reports to.
      const up = below?.under === undefined ? undefined : memberUnit(reach, below.under);
      return {
        entity: { ...unitRef(unit) },
        relation,
        ...(under.length ? { below: under } : {}),
        ...(up ? { above: { key: up.unitId, name: up.unitLabel } } : {}),
      };
    }
    const person = await deps.directory.person(persona, key, includeProfile);
    if (!person || person.id !== key || !personKey(person) || !person.userName) return undefined;
    const self = person.id === persona.id;
    const reach = self ? undefined : await reachOf();
    // The rule the registry applies to every call (D117): this page and a source's answer never disagree on it.
    const relation = personRelation(persona, reach ?? NOBODY, person);
    const managed = reach && managedPerson(reach, person.id);
    // Where the person is: the reader's own unit for the reader, the unit of the employment that names the reader for
    // someone who reports to them (D147), else the unit the person acts in.
    const unit =
      self && persona.unitId
        ? { unitId: persona.unitId, unitLabel: persona.unitLabel }
        : (managed?.unit ?? person.unit);
    // Its page opens, as `/units/<id>` answers, only for a unit the reader manages, belongs to or follows up from above
    // (D117): the reader's own always.
    const opens = !!unit && (!reach || !!memberUnit(reach, unit.unitId) || !!belowUnit(reach, unit.unitId));
    return {
      entity: {
        ...personRef({ ...person, userName: person.userName }, unit),
        ...(unit
          ? { unit: { id: unit.unitId, label: unit.unitLabel, ...(opens ? { opens: true as const } : {}) } }
          : {}),
      },
      relation,
      ...(person.profile ? { profile: pageProfile(person.profile) } : {}),
    };
  }

  /**
   * The reader's people or units, a page of each group as the selection narrows them (D161), with the administrator's
   * columns and lenses, the actions, and "Just nu" for the entities drawn: the reader's cards about each, from one read
   * of the index (D97 item 5). The search and a lens's order are over everybody of the groups drawn, and the pages are
   * cut from what they leave. A cold lens reads everybody of those groups to build its order. Its rows reach the browser
   * for the entities drawn alone, with its summary. A lens the reader may not
   * use, or one taken back while its source answered, orders nothing and releases nothing: the list is the directory's.
   */
  async function list(persona: AuthenticatedContext, kind: EntityKind, select: EntitySelect = {}): Promise<EntityList> {
    const actor = audiencedActorOf(persona);
    const [reads, actions] = await Promise.all([deps.sources.reads(actor, kind), deps.sources.actions(actor, kind)]);
    const read = select.lens && lensOf(reads, select.lens);
    const result =
      kind === 'person' ? await personList(persona, select, read || undefined) : await unitList(persona, select, reads);
    const keys = distinctOf(result.groups).map(e => e.key);
    const cards =
      deps.cardsNaming && keys.length
        ? await deps.cardsNaming(
            persona,
            keys.map(key => ({ entity: kind, key })),
          )
        : [];
    return {
      kind,
      ...result,
      columns: columnsOf(reads),
      lenses: lensesOf(reads),
      actions: actions.filter(a => kind === 'unit' || a.admits.includes('managed')).map(actionOf),
      attention: attentionOf(keys, cards),
    };
  }

  async function unitList(persona: AuthenticatedContext, select: EntitySelect, reads: AboutRead[]) {
    const kind = 'unit';
    const reach = await deps.directory.reach(persona, { leadersOnly: true });
    const roster = groupsOf(kind, reach);
    const shown = shownGroups(roster, select.group);
    const everyone = distinctOf(shown);
    const lensRead = select.lens === undefined ? undefined : lensOf(reads, select.lens);
    const asked = lensRead ? await about(persona, kind, lensRead, everyone) : undefined;
    const lensAnswer =
      lensRead && asked && (await stillAllowed(persona, kind, now => lensOf(now, lensRead.name))) ? asked : undefined;
    const rowOf = lensAnswer?.status === 'ok' ? rowsByEntity(kind, lensAnswer.rows) : undefined;
    const groups = pagesOf(
      shown,
      select,
      pageSizeOf(kind, select),
      lensRead && rowOf ? entities => byNeed(entities, lensRead.view, rowOf) : undefined,
    );
    const drawn = distinctOf(groups);
    const terms = searchTerms(select.words);
    return {
      people: everyone.length,
      // Someone under two units is one hit, as they are one person.
      found: terms.length ? everyone.filter(e => nameHolds(e.name, terms)).length : everyone.length,
      allGroups: roster.map(g => ({ id: g.id, label: g.label, count: g.entities.length })),
      groups,
      ...(lensRead && lensAnswer
        ? {
            lens: {
              ...rowsAnswer(
                lensRead.name,
                lensAnswer,
                drawn.flatMap(e => {
                  const row = rowOf?.(e);
                  return row ? [row] : [];
                }),
              ),
              summary: {
                capability: lensRead.name,
                status: lensAnswer.status,
                ...(rowOf ? summaryOf(lensRead.view, everyone, rowOf) : noSummary(everyone.length)),
              },
            },
          }
        : {}),
    };
  }

  // Keep only priorities and counts. Source rows are released after the request and a later
  // page reads its own rows under the current grant. A server restart simply rebuilds the order.
  interface LensOrder {
    membership: string;
    ranks: ReadonlyMap<string, number>;
    summary: EntitySummary;
    expires: ReturnType<typeof setTimeout>;
  }
  const orders = new Map<string, LensOrder>();
  /** How many priorities the kept orders hold together (`lensOrderPeopleInAll`). */
  let kept = 0;
  function forgetOrder(key: string) {
    const entry = orders.get(key);
    if (!entry) return;
    clearTimeout(entry.expires);
    kept -= entry.ranks.size;
    orders.delete(key);
  }
  /**
   * Keeps an order for `lensOrderMs`, within what the budget lets one process keep. Room is made by letting go of the
   * order built first: every order ends after the same time, so that is the one nearest its end.
   */
  function keepOrder(key: string, order: Omit<LensOrder, 'expires'>) {
    forgetOrder(key);
    if (budget.lensOrders < 1 || order.ranks.size > budget.lensOrderPeopleInAll) return;
    while (orders.size >= budget.lensOrders || kept + order.ranks.size > budget.lensOrderPeopleInAll)
      forgetOrder(orders.keys().next().value!);
    const expires = setTimeout(() => forgetOrder(key), budget.lensOrderMs);
    expires.unref();
    orders.set(key, { ...order, expires });
    kept += order.ranks.size;
  }
  type PageResult = Pick<EntityList, 'people' | 'found' | 'allGroups' | 'groups' | 'lens'>;
  /** One read of a lens found that the reader's people changed while its source answered. */
  const MOVED = Symbol('the people of the list changed');
  /** How many times a lens is read before it is said not to have answered: once more when the people changed. */
  const LENS_READS = 2;
  async function personList(
    persona: AuthenticatedContext,
    select: EntitySelect,
    read?: AboutRead,
    countsOnly = false,
  ): Promise<PageResult> {
    const page = (options: Parameters<typeof deps.directory.peoplePage>[2] = {}) =>
      deps.directory.peoplePage(persona, select, { countsOnly, ...options });
    const plain = async () => (await page()).list;
    if (!read) return plain();
    /** The directory's list with a lens that gave nothing: why, no rows, and no numbers. */
    const silent = async (status: Exclude<Answer['status'], 'ok'>): Promise<PageResult> => {
      const current = await plain();
      return {
        ...current,
        lens: {
          capability: read.name,
          status,
          rows: [],
          summary: { capability: read.name, status, ...noSummary(current.people) },
        },
      };
    };
    // Someone can join or leave the reader's people while the source answers. The numbers and the order would then
    // be about a list that is no more, so the lens is read again from the start; if they change again it is said not
    // to have answered, and the page offers to ask again.
    for (let reads = 1; ; reads++) {
      const result = await lensPage(persona, select, read, countsOnly, page, plain, silent);
      if (result !== MOVED) return result;
      if (reads >= LENS_READS) return silent('unavailable');
    }
  }
  /** One read of the list under a lens (`personList`): its page, rows and numbers, or that the people changed meanwhile. */
  async function lensPage(
    persona: AuthenticatedContext,
    select: EntitySelect,
    read: AboutRead,
    countsOnly: boolean,
    page: (options?: Parameters<typeof deps.directory.peoplePage>[2]) => ReturnType<typeof deps.directory.peoplePage>,
    plain: () => Promise<PageResult>,
    silent: (status: Exclude<Answer['status'], 'ok'>) => Promise<PageResult>,
  ): Promise<PageResult | typeof MOVED> {
    const revision = await deps.lensRevision?.(persona);
    const keyOf = (group: string | null) =>
      JSON.stringify([
        persona.organisationId,
        persona.id,
        persona.sessionBinding,
        persona.authorizationVersion,
        audiencedActorOf(persona),
        persona.relationGrants,
        read,
        group,
        revision,
      ]);
    const first = (order: LensOrder | undefined) =>
      page({ ranks: order?.ranks, fingerprint: true, countsOnly: !order || countsOnly, includeLensMembers: !order });
    // An order is kept by the unit the selection is narrowed to. A unit it names that is not the reader's narrows
    // nothing (the answer's `group` is then null), so the order is the whole list's and takes no place of its own.
    const asked = select.group ?? null;
    let key = keyOf(asked);
    let cached = orders.get(key);
    let initial = await first(cached);
    if (initial.group !== asked) {
      const before = cached;
      key = keyOf(initial.group);
      cached = orders.get(key);
      // Read again only where the order differs: with one, for its page; without, for everybody the source is asked about.
      if (cached !== before) initial = await first(cached);
    }
    let snapshot = initial;
    let orderMembership = initial.membership;
    let summary: EntitySummary;
    let answer: Answer;
    let newRanks: Map<string, number> | undefined;
    const held = cached;
    const visible = held && initial.membership === held.membership ? distinctOf(initial.list.groups) : undefined;
    const visibleAnswer = visible ? await about(persona, 'person', read, visible) : undefined;
    const ranksMatch = () => {
      if (!held || !visible || visibleAnswer?.status !== 'ok') return true;
      const rowOf = rowsByEntity('person', visibleAnswer.rows);
      const rank = needRank(read.view);
      return visible.every(e => rank(rowOf(e)) === (held.ranks.get(e.key) ?? 4));
    };
    const warm = held && visibleAnswer && ranksMatch();
    if (warm) {
      summary = held.summary;
      answer = visibleAnswer;
    } else {
      const sourceScope = held
        ? await page({ fingerprint: true, countsOnly: true, includeLensMembers: true })
        : initial;
      const everyone = sourceScope.members;
      orderMembership = sourceScope.membership;
      answer = await about(persona, 'person', read, everyone);
      const rowOf = answer.status === 'ok' ? rowsByEntity('person', answer.rows) : undefined;
      newRanks = new Map();
      if (rowOf) {
        const rank = needRank(read.view);
        for (const entity of everyone) {
          const priority = rank(rowOf(entity));
          if (priority < 4) newRanks.set(entity.key, priority);
        }
      }
      summary = {
        capability: read.name,
        status: answer.status,
        ...(rowOf ? summaryOf(read.view, everyone, rowOf) : noSummary(everyone.length)),
      };
      snapshot = await page({ ranks: newRanks, fingerprint: true });
    }
    // The reader's authority again after the source answered (D75): a lens taken back meanwhile releases nothing.
    const allowed = await stillAllowed(persona, 'person', now =>
      now.find(r => r.lens && JSON.stringify(r) === JSON.stringify(read)),
    );
    if (!allowed) {
      forgetOrder(key);
      return plain();
    }
    if (answer.status !== 'ok') {
      forgetOrder(key);
      return silent(answer.status);
    }
    // A report can leave while the connector answers: neither rows nor a count made before leave the server for a list
    // that has changed since.
    const membership =
      warm && !countsOnly ? (await page({ fingerprint: true, countsOnly: true })).membership : snapshot.membership;
    if (membership !== orderMembership) {
      forgetOrder(key);
      return MOVED;
    }
    const list = snapshot.list;
    // An order is kept for the revision it was built under. A counter that moved while the source answered (the
    // reader's own content, the directory's or a connector's) does not withhold the answer, which is as new as any read
    // of a source is; the order is then not kept, and the next read builds one under the revision it finds.
    if (newRanks && list.people <= budget.lensOrderPeople) {
      if (revision === (await deps.lensRevision?.(persona)))
        keepOrder(key, { membership: snapshot.membership, ranks: newRanks, summary });
      else forgetOrder(key);
    }
    const rowOf = rowsByEntity('person', answer.rows);
    const visibleRows = distinctOf(list.groups).flatMap(e => {
      const row = rowOf(e);
      return row ? [row] : [];
    });
    return { ...list, lens: { ...rowsAnswer(read.name, answer, visibleRows), summary } };
  }

  /**
   * One source about these entities of the reader's list. The people on the list are the reader's, so a source that
   * admits no report is not asked; the registry leaves out anyone on it who is not a report (a co-manager) and any unit
   * the source does not admit (D117). A source is asked with its own key (a person's user name, D96 talks item 8), and
   * its rows answer with it.
   */
  const about = (
    persona: AuthenticatedContext,
    kind: EntityKind,
    read: AboutRead,
    entities: ReadonlyArray<{ sourceKey: string }>,
  ): Promise<Answer> =>
    kind === 'person' && !read.admits.includes('managed')
      ? Promise.resolve({ status: 'ok', rows: [] })
      : ask(
          persona,
          kind,
          read,
          entities.map(e => e.sourceKey),
        );
  /** A source's answer as the browser gets it: these rows of it and its two lines, or why there are none. */
  const rowsAnswer = (capability: string, answer: Answer, rows: Record<string, unknown>[]): EntityRows =>
    answer.status === 'ok'
      ? {
          capability,
          status: 'ok',
          rows,
          ...(answer.heading !== undefined ? { heading: answer.heading } : {}),
          ...(answer.note !== undefined ? { note: answer.note } : {}),
        }
      : { capability, status: answer.status, rows: [] };

  /**
   * One source about the entities a page draws (a column, the marks), named by Clew's key; only a source an
   * administrator placed. A key that is not on the reader's list is left out, and the source is asked about the rest
   * alone, each once (D161): a page of twenty is one call of twenty keys, whatever the size of the list.
   */
  async function rows(
    persona: AuthenticatedContext,
    kind: EntityKind,
    capability: string,
    keys: readonly string[],
  ): Promise<EntityRows | undefined> {
    const read = placed(await deps.sources.reads(audiencedActorOf(persona), kind), capability);
    if (!read) return undefined;
    const wanted = new Set(keys);
    const reach = await deps.directory.reach(
      persona,
      kind === 'person' ? { ids: keys.filter(key => isKey('person', key)) } : { leadersOnly: true },
    );
    const listed = listedKeys(kind, reach).filter(e => wanted.has(e.key));
    const answer = await about(persona, kind, read, listed);
    if (!(await stillAllowed(persona, kind, reads => placed(reads, capability)))) return undefined;
    return rowsAnswer(capability, answer, answer.status === 'ok' ? answer.rows : []);
  }

  /**
   * A lens over everybody of the list, or of one group of it, as numbers (D161): what a key figure and a tab's count
   * say. The source is asked about every one of them, since the numbers are about them all; none of its rows leaves
   * the server. A source that did not answer gives its status and no numbers.
   */
  async function summary(
    persona: AuthenticatedContext,
    kind: EntityKind,
    capability: string,
    group?: string,
  ): Promise<EntitySummary | undefined> {
    const read = lensOf(await deps.sources.reads(audiencedActorOf(persona), kind), capability);
    if (!read) return undefined;
    if (kind === 'person')
      return (await personList(persona, group === undefined ? {} : { group }, read, true)).lens?.summary;
    const everyone = distinctOf(
      shownGroups(groupsOf(kind, await deps.directory.reach(persona, { leadersOnly: true })), group),
    );
    const answer = await about(persona, kind, read, everyone);
    if (!(await stillAllowed(persona, kind, reads => lensOf(reads, capability)))) return undefined;
    return {
      capability,
      status: answer.status,
      ...(answer.status === 'ok'
        ? summaryOf(read.view, everyone, rowsByEntity(kind, answer.rows))
        : noSummary(everyone.length)),
    };
  }

  /**
   * The entity of the reader's list whose row in a lens holds these values (D161): which person a read opened from
   * such a row is about. The lens's source is asked about everybody on the list, and only the key of the one entity
   * leaves the server; no row that holds the values, or a source that did not answer, is an answer without a key.
   */
  async function match(
    persona: AuthenticatedContext,
    kind: EntityKind,
    capability: string,
    fields: Readonly<Record<string, string>>,
  ): Promise<EntityMatch | undefined> {
    const read = lensOf(await deps.sources.reads(audiencedActorOf(persona), kind), capability);
    if (!read) return undefined;
    const listed = listedKeys(kind, await deps.directory.reach(persona));
    const answer = await about(persona, kind, read, listed);
    if (!(await stillAllowed(persona, kind, reads => lensOf(reads, capability)))) return undefined;
    const row = answer.status === 'ok' ? matchedRow(answer.rows, fields) : undefined;
    const entity = row && listed.find(rowsByEntity(kind, [row]));
    return entity ? { key: entity.key } : {};
  }

  /** The opened entity: how the reader stands to it, its actions, a section per source and the cards about it. */
  async function detail(
    persona: AuthenticatedContext,
    kind: EntityKind,
    key: string,
  ): Promise<EntityDetail | undefined> {
    let reach: Promise<Reach> | undefined;
    const reachOnce = () => (reach ??= deps.directory.reach(persona));
    const found = await resolve(persona, kind, key, true, reachOnce);
    if (!found) return undefined;
    const actor = audiencedActorOf(persona);
    const [reads, actions, cards, line] = await Promise.all([
      deps.sources.reads(actor, kind),
      deps.sources.actions(actor, kind),
      deps.cards(persona, { entity: kind, key: found.entity.key }),
      kind === 'person' ? lineOf(persona, found.entity.key, reachOnce) : undefined,
    ]);
    // An action is offered only where the reader stands to the entity as it admits (D117); the registry refuses the rest.
    const offered = actions.filter(a => a.admits.includes(found.relation));
    return { ...found, ...(line ? { line } : {}), actions: offered.map(actionOf), sections: sectionsOf(reads), cards };
  }

  /**
   * What a person's page says of their reporting beside the employments, which carry whom they report to (D155): why
   * they report to nobody where that is so, what they lead and how many report to them, for whoever may open the page.
   * A unit they lead opens for the reader as a person's own unit does (D117): the reader's own always, else one the
   * reader manages, belongs to or follows up from above. Undefined when the directory no longer holds the person as
   * active.
   */
  async function lineOf(persona: AuthenticatedContext, key: string, reachOf: () => Promise<Reach>) {
    const line = await deps.directory.line(persona, key);
    if (!line) return undefined;
    const reach = key === persona.id || !line.leads.length ? undefined : await reachOf();
    return pageLine(
      line,
      unitId => key === persona.id || (!!reach && (!!memberUnit(reach, unitId) || !!belowUnit(reach, unitId))),
    );
  }

  /** One source's answer for one entity: any read about the kind the reader may call. */
  async function section(
    persona: AuthenticatedContext,
    kind: EntityKind,
    key: string,
    capability: string,
  ): Promise<EntitySection | undefined> {
    const byName = (reads: AboutRead[]) => reads.find(r => r.name === capability);
    const read = byName(await deps.sources.reads(audiencedActorOf(persona), kind));
    if (!read) return undefined;
    const found = await resolve(persona, kind, key);
    if (!found) return undefined;
    // A source that does not admit how the reader stands to the entity (D117) is not asked: it has no row for them.
    if (!read.admits.includes(found.relation)) return { capability, status: 'ok' };
    const answer = await ask(persona, kind, read, [found.entity.sourceKey]);
    if (!(await stillAllowed(persona, kind, byName))) return undefined;
    if (answer.status !== 'ok') return { capability, status: answer.status };
    const row = answer.rows[0];
    return { capability, status: 'ok', ...(row ? { row } : {}) };
  }

  /**
   * The names of the people and units a list's rows are about (Att göra, a work item's "Berör"), as the directory holds
   * them now (D62, D122). Each by the rule of the opened entity (`resolve`), so a key the reader may not open, or that
   * names nobody now, is absent and never told apart. One request reads where the reader stands once and the directory
   * for at most `concurrency` keys at a time; it takes at most `ENTITY_NAMES_MAX` subjects and refuses more.
   */
  async function names(persona: AuthenticatedContext, subjects: readonly Subject[]): Promise<EntityName[]> {
    if (subjects.length > ENTITY_NAMES_MAX) throw new InputError('Ogiltig förfrågan.');
    const distinct = [...new Map(subjects.map(s => [`${s.entity}\u0000${s.key}`, s])).values()];
    let reach: Promise<Reach> | undefined;
    const reachOnce = () => (reach ??= deps.directory.reach(persona));
    const named: Array<EntityName | undefined> = [];
    let next = 0;
    const worker = async () => {
      while (next < distinct.length) {
        const i = next++;
        const { entity, key } = distinct[i]!;
        const found = await resolve(persona, entity, key, false, reachOnce);
        if (found) named[i] = { entity, key, name: found.entity.name };
      }
    };
    const concurrency = Math.max(1, Math.floor(budget.concurrency));
    await Promise.all(Array.from({ length: Math.min(concurrency, distinct.length) }, worker));
    return named.filter(n => n !== undefined);
  }

  return { list, rows, summary, match, detail, section, names };
}
/**
 * `people.reports` (D141 rule 4): the people Personal lists for the reader, the list `GET /api/entities/person` draws
 * (`groupsOf`), each once with the units that list them and their title. For whoever people report to (D147); someone
 * nobody reports to has nobody on the list. Nothing else of a person is read: no HR data, no source is asked. Reads, so no
 * audit row.
 */
export function reportUsecases(deps: { directory: ReportDirectory }) {
  return {
    async reports(persona: AuthenticatedContext): Promise<ReportRow[]> {
      const reach = await deps.directory.reach(persona);
      const ids = groupsOf('person', reach).flatMap(group => group.entities.map(person => person.key));
      const titles = ids.length ? await deps.directory.titles(persona, ids) : new Map<string, string>();
      return reportRows(reach, titles);
    },
  };
}
export type ReportUsecases = ReturnType<typeof reportUsecases>;
const TIMEOUT = Symbol('timeout');
const FAILED = Symbol('failed');
/** Where a reader stands who is asked about themself: their own record is enough, nobody else is read. */
const NOBODY = { units: [], managed: [], above: [] };
export type EntityUsecases = ReturnType<typeof entityUsecases>;
