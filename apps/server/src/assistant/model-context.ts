/**
 * One bound for the complete, serialized input of each step, including the system message, attachments in context,
 * history, schemas of active tools, arguments and all tool results so far. Bytes on the wire are provider-independent
 * and measurable before sending. A provider's own token window and generation limits still apply.
 */
// Keep room for streamed text, reasoning and tool arguments independently of the prompt. Providers
// disagree on the token-limit parameter. Use a single application bound across all steps of a generation.
export const MODEL_OUTPUT_BYTES = 16 * 1024;
export const MODEL_REQUEST_BYTES = 128 * 1024;
export type ContextUsage = { peakRequestBytes: number; requestByteLimit: number };

/** A meter belongs to one generation, even when two turns share a generator. It never keeps the body. */
export function contextBudget(requestByteLimit = MODEL_REQUEST_BYTES) {
  if (!Number.isSafeInteger(requestByteLimit) || requestByteLimit <= 0)
    throw new RangeError('Invalid model request limit');
  let peakRequestBytes = 0;
  let generatedBytes = 0;
  const encoder = new TextEncoder();
  return {
    accepts(body: RequestInit['body']) {
      // The OpenAI-compatible provider serializes each chat request to JSON before invoking fetch.
      if (typeof body !== 'string') throw new TypeError('Expected a serialized model request');
      peakRequestBytes = Math.max(peakRequestBytes, encoder.encode(body).byteLength);
      return peakRequestBytes <= requestByteLimit;
    },
    acceptsOutput(delta: string) {
      generatedBytes += encoder.encode(delta).byteLength;
      return generatedBytes <= MODEL_OUTPUT_BYTES;
    },
    usage: (): ContextUsage => ({ peakRequestBytes, requestByteLimit }),
  };
}
