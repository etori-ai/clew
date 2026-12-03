import { Type, type Static, type TSchema } from 'typebox';
import {
  ListedToolSchema,
  ToolDeclarationSchema,
  ToolFieldProblemSchema,
  ToolResultSchema,
  ToolRunAnswerSchema,
  ToolRunRefSchema,
  ToolRunStateSchema,
  ToolValuesSchema,
  ToolVersionSchema,
  TOOL_REFUSAL_FIELDS_MAX,
} from './tools';

/**
 * What the browser reads and sends about tools (D166, D164): Clew's own routes under `/api/tools`, as the signed-in
 * person, over the registry's tools entry points. A tool, a run or a connector the person may not reach answers 404
 * exactly as an address nobody made. Only a person's press starts a run: none of these is a tool of Clew's model.
 * Nothing of a run is kept in Clew (D166 item 9): every answer that holds a declaration, values or a result carries
 * `Cache-Control: no-store`.
 *
 * - `GET /api/tools` → `ToolsListing`
 * - `GET /api/tools/:connector/:tool` → `ToolPage`
 * - `POST /api/tools/:connector/:tool/runs` with `ToolRunInput` → 200 `ToolRunStarted`, 400 `ToolRunRefused`,
 *   409 `ToolRunChanged`
 * - `GET /api/tools/:connector/runs/:run` → `ToolRunStateAnswer`
 * - `GET /api/tools/:connector/:tool/runs/:run/result?version=…` → `ToolResult` (from `@clew/contracts/tools`), 409
 *   `ToolRunChanged` when the result does not fit the tool published again since `version` (`ToolResultQuery`)
 * - `GET /api/tools/:connector/:tool/runs/:run/documents/:document?revision=…&documentRevision=…` → the bytes
 *   (`ToolDocumentQuery` is the query)
 * - `POST /api/tools/:connector/runs/:run/release` → 204, idempotent
 *
 * Its own path in the package (`@clew/contracts/tools-api`), as `tools.ts` is.
 */
const object = <T extends Record<string, TSchema>>(properties: T, description?: string) =>
  Type.Object(properties, { additionalProperties: false, ...(description ? { description } : {}) });
const swedish = (description: string) => Type.String({ minLength: 1, maxLength: 200, description });

/**
 * The largest body of a start Clew reads, in bytes: a protocol body's bound (4 MiB), which a start's values, at most
 * 30 fields of at most 20 000 characters each, fit inside however they are written.
 */
export const TOOL_RUN_BODY_MAX = 4 * 1024 * 1024;

/** `GET /api/tools`: every tool the person may run now, across connectors (D166 items 1 and 2). */
export const ToolsListingSchema = object(
  {
    tools: Type.Array(ListedToolSchema),
    complete: Type.Boolean({
      description: 'False when a source did not answer in time or failed: the list may lack its tools.',
    }),
  },
  'Every tool the person may run now, across connectors.',
);
export type ToolsListing = Static<typeof ToolsListingSchema>;

/** `GET /api/tools/:connector/:tool`: the tool's declaration as the person may run it, read now, and its system's name. */
export const ToolPageSchema = object({
  declaration: ToolDeclarationSchema,
  source: Type.String({
    minLength: 1,
    maxLength: 200,
    description: "Swedish. The connector's source name, as on cards.",
  }),
});
export type ToolPage = Static<typeof ToolPageSchema>;

/**
 * `POST /api/tools/:connector/:tool/runs`: the version the form was drawn from, the person's answers, and the id of
 * this press, a UUID the browser makes and keeps for a retry, so a retried press is the same run (D166 item 7).
 */
export const ToolRunInputSchema = object({
  version: ToolVersionSchema,
  values: ToolValuesSchema,
  operationId: Type.String({
    minLength: 36,
    maxLength: 36,
    pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
    description: 'A UUID the browser makes for the press and sends again with a retry of it.',
  }),
});
export type ToolRunInput = Static<typeof ToolRunInputSchema>;

/**
 * The 200 of a start: the run and its state, `running`, `done` with the `result` (checked against the declaration),
 * or `failed` with its `code` (D166 item 8).
 */
export const ToolRunStartedSchema = ToolRunAnswerSchema;
export type ToolRunStarted = Static<typeof ToolRunStartedSchema>;

/**
 * The 400 of a start: the values were refused, by Clew's check against the declaration or by the source, with a Swedish
 * message, and the fields the refusal is about when it names any, each with a Swedish line drawn at the field.
 */
export const ToolRunRefusedSchema = object({
  error: swedish('Swedish. Shown to the person.'),
  fields: Type.Optional(Type.Array(ToolFieldProblemSchema, { minItems: 1, maxItems: TOOL_REFUSAL_FIELDS_MAX })),
});
export type ToolRunRefused = Static<typeof ToolRunRefusedSchema>;

/**
 * The 409 of a start: the tool was published again since the form was drawn (D166 item 7). The source ran nothing;
 * `declaration` is the new one, to draw the form anew from.
 */
export const ToolRunChangedSchema = object({
  error: swedish('Swedish. That the tool has changed.'),
  changed: Type.Literal(true),
  declaration: ToolDeclarationSchema,
});
export type ToolRunChanged = Static<typeof ToolRunChangedSchema>;

/** `GET /api/tools/:connector/runs/:run`: the run's state, asked as the person who started it (D166 item 8). */
export const ToolRunStateAnswerSchema = ToolRunStateSchema;
export type ToolRunStateAnswer = Static<typeof ToolRunStateAnswerSchema>;

/** `GET /api/tools/:connector/:tool/runs/:run/result`: the run's result, checked against the tool's declaration. */
export const ToolRunResultSchema = ToolResultSchema;
export type ToolRunResult = Static<typeof ToolRunResultSchema>;
/**
 * The query of the result route: `version`, the version of the declaration the run was started from, which the browser
 * knows. When the result does not fit the declaration as it is now and that names another version, the tool was
 * published again since: the answer is the 409 of a start, `ToolRunChanged`, with the new declaration. Without it such a
 * result is the source failing (503).
 */
export const ToolResultQuerySchema = object({ version: Type.Optional(ToolVersionSchema) });
export type ToolResultQuery = Static<typeof ToolResultQuerySchema>;

/**
 * The query of `GET /api/tools/:connector/:tool/runs/:run/documents/:document`: the revisions of the result's
 * DocumentBundle and of the document, as the result named them. A changed result answers 400; an erased run 404.
 */
export const ToolDocumentQuerySchema = object({
  revision: Type.String({ minLength: 1, maxLength: 200 }),
  documentRevision: Type.String({ minLength: 1, maxLength: 200 }),
});
export type ToolDocumentQuery = Static<typeof ToolDocumentQuerySchema>;

/** A run's reference as it stands in an address: the source's own, opaque. */
export const ToolRunParamSchema = ToolRunRefSchema;

/**
 * Any other error of the tools routes: a Swedish message. 404 for a tool, a run or a connector the person may not
 * reach, exactly as for an address nobody made (a run erased is one too); 503 when the source did not answer or its
 * answer was not taken.
 */
export const ToolErrorSchema = object({ error: swedish('Swedish. Shown to the person.') });
export type ToolError = Static<typeof ToolErrorSchema>;
