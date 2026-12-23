/** A file as the engine downloads it: a link of the attachment shape, and a name whose ending says how to read it. */
export interface EngineFile {
  url: string;
  filename: string;
  sheet?: string;
}
/** One column as the engine profiles it. */
export interface EngineColumn {
  name: string;
  type: string;
  profile?: {
    distinctCount?: number;
    values?: string[];
    min?: unknown;
    max?: unknown;
    examples?: string[];
    hint?: string;
  };
}
/** One sheet of a file as the engine reads it; a CSV has one. */
export interface EngineSheet {
  name: string;
  columns: EngineColumn[];
  parsed_rows: number;
  rejected_rows: number;
  sample_rows: Array<Record<string, unknown>>;
  queryable?: boolean;
}
export interface EngineInspection {
  files: Array<{ filename?: string; sheets: EngineSheet[] }>;
}
export interface EngineAnswer {
  columns: string[];
  rows: unknown[][];
  truncated: boolean;
}
/** The engine's port: what the workbench asks of its engine. `user` is the person as a UUID of the workbench's making. */
export interface WorkbenchEngine {
  inspect(call: { user: string; files: EngineFile[] }): Promise<EngineInspection>;
  query(call: {
    user: string;
    file: EngineFile;
    files: Array<EngineFile & { alias: string }>;
    sql: string;
  }): Promise<EngineAnswer>;
}
/** The engine refused the file or the query; its message may quote the material and is never logged. */
export declare class EngineRefused extends Error {
  constructor(code: string, message: string);
  code: string;
}
/** The engine could not answer; `reason` is safe to log. */
export declare class EngineUnavailable extends Error {
  constructor(reason: string);
  reason: string;
}
export declare const ENGINE_MS: number;
export declare function toolError(text: string): { code: string; message: string };
/** The adapter for the tool runtime's file-analysis endpoint. */
export declare function runtimeEngine(options: {
  url: string;
  token: string;
  tenant: string;
  fileOrigin: string;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  timeoutMs?: number;
}): WorkbenchEngine;
