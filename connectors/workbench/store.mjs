// What the workbench holds: its items in memory and their bytes in one directory of its own, nothing else. A space is
// bound to the person of its first put; an item belongs to one person and one space, and expires a fixed time after it
// was put, when its bytes are erased. Nothing survives the process: a restart erases what an earlier one left.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { BYTES_MAX, ITEMS_MAX } from './manifest.mjs';
import { Refusal, invalid } from './material.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MIB = 1024 * 1024;

/** An item or a space the caller may not see: it does not exist to them. */
export const notFound = () => new Refusal('not-found', 404, 'Arbetsmaterialet finns inte.');

/**
 * The store. `directory` holds the bytes, one file per item named by its id; `clock()` is the time in milliseconds;
 * `lifetimeMs` how long an item lives from its put; `personItems`, `personBytes` and `totalBytes` what one person and
 * everyone together may hold, counted in the bytes stored; `log` takes a line with ids and sizes, never material.
 */
export function createStore({
  directory,
  clock,
  lifetimeMs,
  personItems,
  personBytes,
  totalBytes,
  log,
  ids = randomUUID,
}) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  // What an earlier process left is erased: its items died with it.
  for (const entry of readdirSync(directory)) if (UUID.test(entry)) rmSync(join(directory, entry), { force: true });

  /** id -> item; an item is `pending` from its bytes being written until the engine has read it. */
  const items = new Map();
  /** space -> { owner, touched }: the person a space is bound to, and when it last took an item. */
  const spaces = new Map();
  const live = (item, now) => item.expires > now;
  const pathOf = id => join(directory, id);

  function erase(item, why) {
    if (!items.delete(item.id)) return;
    rmSync(pathOf(item.id), { force: true });
    if (!item.pending) log(`${why} ${item.id}: ${item.stored.length} bytes`);
  }
  /** Erases every item whose time is up, and forgets a space that has held nothing for a whole lifetime. */
  function sweep() {
    const now = clock();
    for (const item of [...items.values()]) if (!live(item, now)) erase(item, 'expired');
    for (const [space, held] of spaces)
      if (held.touched + lifetimeMs <= now && ![...items.values()].some(i => i.space === space)) spaces.delete(space);
  }
  const held = owner => [...items.values()].filter(i => i.owner === owner);
  const bytes = list => list.reduce((n, i) => n + i.stored.length, 0);

  return {
    /** Whether `space` is the person's (`mine`), another person's (`other`) or nobody's yet (`none`). */
    spaceOf(space, owner) {
      sweep();
      const bound = spaces.get(space);
      return !bound ? 'none' : bound.owner === owner ? 'mine' : 'other';
    },
    /**
     * Takes an item's stored bytes within every bound, binds the space to the person if it is nobody's, and holds the
     * item as pending: the engine may download it, nobody may see it. Refused in Swedish past a bound.
     */
    reserve({ owner, space, kind, name, size, sha256, stored }) {
      sweep();
      const bound = spaces.get(space);
      if (bound && bound.owner !== owner) throw notFound();
      if (stored.bytes.length > BYTES_MAX * 3) throw invalid('Filen är för stor. Högst 20 MB.');
      const inSpace = [...items.values()].filter(i => i.space === space);
      if (inSpace.length >= ITEMS_MAX)
        throw invalid(`Ett samtal får ha högst ${ITEMS_MAX} filer och tabeller. Ta bort något först.`);
      const mine = held(owner);
      if (mine.length >= personItems)
        throw invalid('Du har för många filer och tabeller just nu. Ta bort något först.');
      if (bytes(mine) + stored.bytes.length > personBytes)
        throw invalid('Du har för mycket arbetsmaterial just nu. Ta bort något först.');
      if (bytes([...items.values()]) + stored.bytes.length > totalBytes)
        throw new Refusal('unavailable', 503, 'Räknebordet är fullt just nu. Försök igen senare.');
      const now = clock();
      const id = ids();
      writeFileSync(pathOf(id), stored.bytes, { mode: 0o600, flag: 'wx' });
      const item = {
        id,
        owner,
        space,
        kind,
        name,
        size,
        sha256,
        rows: 0,
        columns: 0,
        sheets: undefined,
        putAt: now,
        expires: now + lifetimeMs,
        pending: true,
        stored: {
          length: stored.bytes.length,
          sha256: stored.sha256,
          mediaType: stored.mediaType,
          filename: stored.filename,
        },
      };
      items.set(id, item);
      spaces.set(space, { owner, touched: now });
      return item;
    },
    /** The engine has read a pending item: it is the person's now, with what the engine found. */
    commit(item, { rows, columns, sheets, typed }) {
      Object.assign(item, { rows, columns, sheets, typed, pending: false });
    },
    /** Erases an item at once, pending or not: its bytes and all. */
    erase: item => erase(item, 'erased'),
    /** The person's items in a space that still exist, oldest first. Another person's space holds none. */
    list(space, owner) {
      sweep();
      return [...items.values()].filter(i => i.space === space && i.owner === owner && !i.pending);
    },
    /** One of the person's items in their space, or `not-found`: another person's item does not exist. */
    item(space, owner, ref) {
      sweep();
      const item = items.get(ref);
      if (!item || item.pending || item.owner !== owner || item.space !== space) throw notFound();
      return item;
    },
    /** An item by its id for its link, pending or not, while it lives. */
    byId(id) {
      const item = items.get(id);
      return item && live(item, clock()) ? item : undefined;
    },
    /** The item's stored bytes, or undefined when they are gone. */
    read(item) {
      try {
        return readFileSync(pathOf(item.id));
      } catch {
        return undefined;
      }
    },
    /** Erases one of the person's items, or all of a space's; what is not theirs, or gone, is left as it is. */
    release(space, owner, ref) {
      sweep();
      for (const item of [...items.values()])
        if (item.space === space && item.owner === owner && (ref === undefined || item.id === ref))
          erase(item, 'released');
    },
    sweep,
    /** Erases everything: the process is ending, and what it held ends with it. */
    close() {
      for (const item of [...items.values()]) erase(item, 'erased');
    },
    /** What is held, by count and bytes, for a log line. */
    get size() {
      return { items: items.size, bytes: bytes([...items.values()]), spaces: spaces.size };
    },
  };
}

/** The bounds and the lifetime the workbench runs with when nothing is configured. */
export const DEFAULTS = {
  lifetimeMinutes: 8 * 60,
  personItems: 3 * ITEMS_MAX,
  personBytes: 200 * MIB,
  totalBytes: 2048 * MIB,
};
