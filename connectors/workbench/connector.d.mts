import type { WorkbenchEngine } from './engine.mjs';

export declare const manifest: unknown;
export declare const PUT_ROUTE: '/clew/workbench/put';
export declare const RELEASE_ROUTE: '/clew/workbench/release';
export declare function createConnector(options: {
  jwks?: object | (() => Promise<object>);
  secret?: string;
  clewUrl?: string;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  /** The engine: the tool runtime's adapter in production, a fake in a test. */
  engine: WorkbenchEngine;
  /** Where the engine reaches this connector: links to an item are made under it. */
  fileOrigin: string;
  /** Where the bytes are kept; a directory of the workbench's own. */
  directory?: string;
  lifetimeMinutes?: number;
  personItems?: number;
  personBytes?: number;
  totalBytes?: number;
  /** The time in milliseconds. */
  clock?: () => number;
  /** This process's own secret for links and for the person's key at the engine. */
  key?: Uint8Array;
  /** Takes each log line; a line holds ids of the workbench's own, sizes, counts and durations, never material. */
  log?: (line: string) => void;
  /** Makes an item's id, a lower-case UUID. */
  ids?: () => string;
}): {
  manifest: unknown;
  handle(request: Request): Promise<Response>;
  sweep(): void;
  close(): void;
};
