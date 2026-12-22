import { Hono, type MiddlewareHandler } from 'hono';
import { streamSSE } from 'hono/streaming';
import { checkContract, RefreshAnswerInput, type ConversationEvent } from '@clew/contracts';
import { failure, InputError, protectedRoute, type Env } from '../context';
import { textOfAtMost } from '../bounded-body';
import { logger } from '../logging';
import { TurnStopped, type AssistantUsecases } from '../assistant';

/**
 * "Uppdatera svaret" (D181), mounted under `/api` behind the session guard and its CSRF check:
 * `POST /conversation/refresh` with `RefreshAnswerInput`, answered as `POST /conversation/stream` is (D36), with the
 * turn's steps and text and then `done` with the turn or `error` with the Swedish message. It never sends `offer` or
 * `hold`. A request out of shape is a plain 400, and a closed connection stops the turn.
 */
export interface RefreshRouteDeps {
  refresh: AssistantUsecases['refresh'];
  /** The session guard; a test passes its own. */
  guard?: MiddlewareHandler<Env>;
}
export function conversationRefreshRoutes({ refresh, guard = protectedRoute() }: RefreshRouteDeps) {
  const routes = new Hono<Env>();
  routes.use('/conversation/refresh', guard);
  routes.onError((error, c) => failure(c, error));
  routes.post('/conversation/refresh', async c => {
    const persona = c.get('session').context;
    const text = await textOfAtMost(c.req.raw, 1000);
    let input: unknown;
    try {
      input = JSON.parse(text ?? '');
    } catch {
      throw new InputError('Ogiltig förfrågan.');
    }
    if (!checkContract(RefreshAnswerInput, input)) throw new InputError('Ogiltig förfrågan.');
    const request = input;
    return streamSSE(c, async stream => {
      const stop = new AbortController();
      stream.onAbort(() => stop.abort());
      const send = (event: ConversationEvent) =>
        stream.writeSSE({ data: JSON.stringify(event) }).catch(() => undefined);
      try {
        const response = await refresh(persona, request, { emit: event => void send(event), signal: stop.signal });
        await send({ type: 'done', response });
      } catch (error) {
        if (error instanceof TurnStopped || stop.signal.aborted) return;
        if (!(error instanceof InputError)) logger.error({ scope: 'assistant', error }, 'answer refresh failed');
        await send({
          type: 'error',
          message:
            error instanceof InputError
              ? error.message
              : 'Svaret kunde inte uppdateras. Det tidigare svaret står kvar. Försök igen.',
        });
      }
    });
  });
  return routes;
}
