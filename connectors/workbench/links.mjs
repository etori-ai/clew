// The one route the engine calls: `GET /api/v1/files/<id>/original/download/?token=…`, the shape of an attachment link
// that the tool runtime takes (it matches the path exactly and refuses any other). The runtime does not check the token;
// this file does. A token is minted for one item, for two minutes, by this process with a key of its own that no one
// else has and that dies with it, as the items do. The route carries no assertion and is never a route of Clew's: it
// answers the item's stored bytes to whoever holds a valid token, and the same 404 for every other request.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** The path of an item's link. The id is the item's ref, a lower-case UUID, as the runtime's pattern requires. */
export const DOWNLOAD =
  /^\/api\/v1\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/original\/download\/?$/;
/** How long a link holds, in milliseconds: one engine call downloads at once, and one call lasts at most 55 seconds. */
export const LINK_MS = 120_000;

const mac = (key, id, expires) => createHmac('sha256', key).update(`${id}\n${expires}`).digest('base64url');

/**
 * Links for the engine: `link(id, now)` is the address the engine downloads an item from, `valid(id, token, now)`
 * whether a token was minted here for that item and still holds. `key` is for tests; a process makes its own.
 */
export function createLinks({ origin, key = randomBytes(32) }) {
  return {
    link(id, now) {
      const expires = Math.floor((now + LINK_MS) / 1000);
      return `${origin}/api/v1/files/${id}/original/download/?token=${expires}.${mac(key, id, expires)}`;
    },
    valid(id, token, now) {
      const match = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(token ?? '');
      if (!match) return false;
      const expires = Number(match[1]);
      // Expired, or further ahead than one is ever minted: refused either way.
      if (expires * 1000 <= now || expires * 1000 > now + LINK_MS + 1000) return false;
      const expected = Buffer.from(mac(key, id, expires));
      const given = Buffer.from(match[2]);
      return expected.length === given.length && timingSafeEqual(expected, given);
    },
  };
}

/** Whether an `If-None-Match` names this entity tag: one of a list, weak or strong, or `*`. */
function matches(header, etag) {
  if (!header) return false;
  return header.split(',').some(tag => {
    const t = tag.trim().replace(/^W\//, '');
    return t === '*' || t === etag;
  });
}

/**
 * The answer to a request on an item's link. `item` is what the store holds under the id, with its stored bytes'
 * digest (`stored.sha256`) and media type, or undefined; `read()` the bytes. The whole body at once with its length and
 * no encoding, as the runtime takes it; 304 to a matching `If-None-Match`; no ranges. Every refusal is the same 404, so
 * a request learns nothing of which items exist.
 */
export function serveLink(request, { id, item, links, now, read }) {
  const gone = () => new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET' } });
  const token = new URL(request.url).searchParams.get('token');
  if (!item || !links.valid(id, token, now)) return gone();
  const etag = `"${item.stored.sha256}"`;
  const headers = { etag, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
  if (matches(request.headers.get('if-none-match'), etag)) return new Response(null, { status: 304, headers });
  const bytes = read();
  if (!bytes) return gone();
  return new Response(bytes, {
    status: 200,
    headers: { ...headers, 'content-type': item.stored.mediaType, 'content-length': String(bytes.length) },
  });
}
