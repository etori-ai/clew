/**
 * A document's file name in a download's `Content-Disposition`, for every route that serves a document's bytes to the
 * browser: `/api/documents/content` (D79) and a tool's document (D166 item 10). The name is the source's, read from a
 * descriptor, so it is held to what a header can carry before it is encoded: `encodeURIComponent` throws on a lone
 * surrogate, which would turn a download into a failure.
 */
/** The longest file name a download carries, in characters as a person counts them (code points), as a descriptor does. */
const FILE_NAME_MAX = 200;
/** A UTF-16 surrogate that is not one half of a pair: what `encodeURIComponent` cannot encode. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
/**
 * A file name as a `Content-Disposition` may carry it: well formed (a lone surrogate becomes U+FFFD), no control
 * character, quote or slash, and cut at 200 code points, never inside a character's pair of surrogates.
 */
export const safeName = (name: string | undefined) =>
  [
    ...(name ?? '')
      .replace(LONE_SURROGATE, '\uFFFD')
      .replace(/[\u0000-\u001f\u007f"\\/]/g, '_')
      .trim(),
  ]
    .slice(0, FILE_NAME_MAX)
    .join('')
    .trim() || 'dokument';

/** The `Content-Disposition` of a download named `name`: `attachment` with the name, cleaned, as RFC 5987 encodes it. */
export const attachment = (name: string | undefined) =>
  "attachment; filename*=UTF-8''" + encodeURIComponent(safeName(name));
