import { Hono, type Context, type MiddlewareHandler } from 'hono';
import Ajv from 'ajv';
import {
  TOOL_RUN_BODY_MAX,
  ToolDocumentQuerySchema,
  ToolResultQuerySchema,
  ToolRunInputSchema,
  type ToolDocumentQuery,
  type ToolResultQuery,
  type ToolRunInput,
} from '@clew/contracts/tools-api';
import { InputError, failure, privateHeaders, protectedRoute, type Env } from '../context';
import { boundedText } from '../bounded-body';
import { attachment } from './download-name';
import { TOOL_REFUSAL_FIELDS_MAX } from '@clew/contracts/tools';
import {
  ToolChangedAnswer,
  ToolRefusedError,
  ToolSourceError,
  UnknownToolError,
  type ToolUsecases,
} from '../modules/tools/usecases';

/**
 * Tools of connected systems (D166), mounted at `/api/tools` behind the session guard, as the signed-in person: every
 * tool they may run now, one tool's form, a start, a run's state, its result, a document of it, and its release. The
 * shapes are `@clew/contracts/tools-api`. Thin: parse, validate, call one use case, and map its refusals: a tool, a run or
 * a connector the person may not reach is the 404 of an address nobody made, refused values are 400 with the fields
 * they are about, a tool published again since its form was drawn is 409 with the new declaration, and a source that
 * did not answer is 503. Only a person's press starts a run: none of these is a tool of Clew's model.
 *
 * Nothing of a run is kept or told (D166 item 9): every answer carries `Cache-Control: no-store`, a document's bytes are
 * served as the document route serves them (D79), and neither the body of a start nor a document's query reaches a log
 * line or a span: a failure is logged by its route's template, and a request's span records the path alone.
 */
export interface ToolRouteDeps {
  tools: ToolUsecases;
  /** The session guard; a test passes its own. */
  guard?: MiddlewareHandler<Env>;
}
const ajv = new Ajv({ allErrors: false });
const validators = {
  start: ajv.compile<ToolRunInput>(ToolRunInputSchema),
  document: ajv.compile<ToolDocumentQuery>(ToolDocumentQuerySchema),
  result: ajv.compile<ToolResultQuery>(ToolResultQuerySchema),
};
const noStore = privateHeaders;
const unknown = (c: Context) => c.json({ error: 'Okänd adress.' }, 404, noStore);
/** A start's body, read no further than its bound, and parsed once. */
async function startInput(request: Request): Promise<ToolRunInput> {
  const text = await boundedText(request, TOOL_RUN_BODY_MAX);
  if (text === undefined) throw new InputError('För stor förfrågan.');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new InputError('Ogiltig förfrågan.');
  }
  if (!validators.start(value)) throw new InputError('Ogiltig förfrågan.');
  return value;
}
export function toolRoutes({ tools, guard = protectedRoute() }: ToolRouteDeps) {
  const routes = new Hono<Env>();
  routes.use('*', guard);
  routes.onError((error, c) => {
    if (error instanceof UnknownToolError) return unknown(c);
    if (error instanceof ToolRefusedError)
      return c.json(
        {
          error: error.message,
          // The bound `ToolRunRefusedSchema` publishes, whatever the use case was given.
          ...(error.fields.length ? { fields: error.fields.slice(0, TOOL_REFUSAL_FIELDS_MAX) } : {}),
        },
        400,
        noStore,
      );
    if (error instanceof ToolChangedAnswer)
      return c.json({ error: error.message, changed: true, declaration: error.declaration }, 409, noStore);
    if (error instanceof ToolSourceError) return c.json({ error: error.message }, 503, noStore);
    return failure(c, error);
  });
  const persona = (c: Context<Env>) => c.get('session').context;
  routes.get('/', async c => c.json(await tools.listed(persona(c)), 200, noStore));
  routes.get('/:connector/runs/:run', async c =>
    c.json(await tools.state(persona(c), c.req.param('connector'), c.req.param('run')), 200, noStore),
  );
  routes.post('/:connector/runs/:run/release', async c => {
    await tools.release(persona(c), c.req.param('connector'), c.req.param('run'));
    return c.body(null, 204, noStore);
  });
  routes.get('/:connector/:tool', async c =>
    c.json(await tools.page(persona(c), c.req.param('connector'), c.req.param('tool')), 200, noStore),
  );
  routes.post('/:connector/:tool/runs', async c => {
    const input = await startInput(c.req.raw);
    return c.json(await tools.start(persona(c), c.req.param('connector'), c.req.param('tool'), input), 200, noStore);
  });
  routes.get('/:connector/:tool/runs/:run/result', async c => {
    const version = c.req.query('version');
    const query = version === undefined ? {} : { version };
    if (!validators.result(query)) throw new InputError('Ogiltig förfrågan.');
    return c.json(
      await tools.result(persona(c), c.req.param('connector'), c.req.param('tool'), c.req.param('run'), query.version),
      200,
      noStore,
    );
  });
  routes.get('/:connector/:tool/runs/:run/documents/:document', async c => {
    const query = { revision: c.req.query('revision'), documentRevision: c.req.query('documentRevision') };
    if (!validators.document(query)) throw new InputError('Ogiltig förfrågan.');
    const content = await tools.document(
      persona(c),
      c.req.param('connector'),
      c.req.param('tool'),
      { run: c.req.param('run'), document: c.req.param('document'), ...query },
      c.req.raw.signal,
    );
    return c.body(new Uint8Array(content.bytes).buffer, 200, {
      'Content-Type': content.mediaType,
      'Content-Disposition': attachment(content.filename),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Content-Length': String(content.bytes.length),
    });
  });
  return routes;
}
