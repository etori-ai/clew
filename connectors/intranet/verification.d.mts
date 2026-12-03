/**
 * What a request binds an assertion to (D117, D119): the path it was posted to, the digest of its exact body's bytes,
 * its `X-Clew-Operation-Id` when it carries one, and, on a capability's route or an installation read's, its name and
 * which route it is; `route` is `files` on the route a file is handed in on (D166). `capability` is undefined on a route
 * that names none, and null when the name cannot be decoded.
 */
export interface AssertionBinding {
  path: string;
  body: string;
  operationId?: string;
  capability?: string | null;
  route?: 'capabilities' | 'installation' | 'files';
}
/** The `file` claim on `/clew/tools/files` (D166 item 11): the only place the file handed in is named. */
export interface FileClaim {
  tool: string;
  slot: string;
  name: string;
  mediaType: string;
}
/** The subject and the `caller` claim of the installation's own assertion (D119). */
export declare const INSTALLATION_SUBJECT: 'clew:installation';
export declare const INSTALLATION_CALLER: 'installation';
/** SHA-256 of the body's bytes, base64url; a string is taken as its UTF-8 bytes. */
export declare function bodyDigest(body: string | Uint8Array): string;
/** Where Clew's public keys are fetched from the configured Clew URL, or null when no key may be fetched there. */
export declare function keysAddress(clewUrl: string | undefined): string | null;
export declare function bindingOf(request: Request): Promise<AssertionBinding>;
/** The verified actor for exactly this request, or null; `binding` is required and nothing verifies without it. */
export declare function verifyAssertion(
  token: string,
  jwks: object,
  audience: string,
  now: number,
  binding: AssertionBinding,
): {
  id: string;
  name: string;
  /** The unit the person is employed on; it need not be one they lead. */
  unitId: string;
  unitLabel: string;
  /** Whether the person is a manager: they lead a unit, or people report to them. */
  role: 'manager' | 'employee';
  /** The units the person leads, on every manager's assertion and empty for one who leads none; absent for anyone else. */
  leads?: Array<{ unitId: string; unitLabel: string }>;
  /** On `/clew/tools/files` only, and always there: the file the bytes are (D166 item 11). */
  file?: FileClaim;
} | null;
/** Whether the assertion is the installation's own for exactly this request (D119); `binding` is required. */
export declare function verifyInstallationAssertion(
  token: string,
  jwks: object,
  audience: string,
  now: number,
  binding: AssertionBinding,
): boolean;
export declare function b64(value: string): Buffer;
export declare function callbackFor(token: string): string;
/**
 * The person behind a request, or null; `.installation` says whether the installation itself sent it (D119). The
 * request is required: the assertion is bound to it, and each `jti` is taken once.
 */
export interface Verifier {
  (
    token: string,
    suppliedKey: string | null | undefined,
    request: Request,
  ): Promise<ReturnType<typeof verifyAssertion>>;
  installation(token: string, suppliedKey: string | null | undefined, request: Request): Promise<boolean>;
}
export declare function createVerifier(
  options: { secret?: string; jwks?: object | (() => Promise<object>); clewUrl?: string; fetch?: typeof fetch },
  audience: string,
): Verifier;
