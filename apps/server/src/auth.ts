import * as oidc from 'openid-client';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { AuthenticatedContext } from '@clew/contracts';
import { database } from '@clew/db';
import { logger } from './logging';
import { personFields } from './person-context';
import {
  ABSOLUTE_MS,
  IDLE_MS,
  LOGIN_TRANSACTION_MS,
  auditAuth,
  backchannelRevoke,
  claimSessionRefresh,
  consumeLogin,
  frontchannelRevoke,
  loginTransactions,
  readSession,
  releaseSessionRefresh,
  resolveSubject,
  signIn,
  readGroups,
  groupsStillMatch,
  revokeSession,
  sessions,
  storeRefreshedTokens,
  authenticationAudit,
  accessGrants,
  people,
  type SessionRecord,
} from '@clew/db/auth';
import { and, eq, inArray } from 'drizzle-orm';
import {
  authorizationVersion,
  decryptTokens,
  encryptTokens,
  equalToken,
  localReturnTo,
  randomToken,
  tokenDigest,
} from './auth-crypto';
import { delegationFor } from './auth-exchange';
import { authorizationUrl, redeemCode } from './auth-login';
import { failureOf, grantEnded, refreshGrant, sessionRefresher } from './auth-refresh';
import { frontendOrigins } from './auth-origin';

/** Ported from startsidan `packages/platform/src/auth.ts`: Authorization Code + PKCE, opaque server session cookie, sealed tokens. */
export class AuthError extends Error {
  status: 401 | 403 | 503;
  code: 'expired' | 'denied' | 'unavailable' | 'invalid';
  constructor(status: 401 | 403 | 503, code: 'expired' | 'denied' | 'unavailable' | 'invalid') {
    super(code);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
  }
}
/**
 * The session's and the sign-in's cookies. Outside the local stack each carries the `__Host-` prefix (D145): a browser
 * keeps such a cookie only when this host set it, Secure, for every path and with no Domain, so a page on a sibling host
 * of the same domain cannot put a session or a sign-in of its own in their place. The local stack runs on plain http,
 * where a prefixed cookie is not kept, so its names are bare. Read with `cookiePrefix()`, written with `cookieOptions()`.
 */
export const SESSION_COOKIE = 'clew-session';
export const LOGIN_COOKIE = 'clew-login';
export function authSettings() {
  const issuer = process.env.OIDC_ISSUER,
    clientId = process.env.OIDC_CLIENT_ID,
    secret = process.env.OIDC_CLIENT_SECRET;
  const publicUrl = process.env.PUBLIC_URL;
  if (!issuer || !clientId || !secret || !publicUrl) throw new AuthError(503, 'unavailable');
  const base = new URL(publicUrl),
    provider = new URL(issuer);
  const local =
    process.env.AUTH_LOCAL_HTTP === 'true' &&
    ['localhost', '127.0.0.1'].includes(base.hostname) &&
    provider.hostname === 'keycloak.orb.local';
  if (
    (!local && (base.protocol !== 'https:' || provider.protocol !== 'https:')) ||
    base.pathname !== '/' ||
    base.search ||
    base.hash ||
    base.username ||
    base.password ||
    provider.username ||
    provider.password
  )
    throw new AuthError(503, 'unavailable');
  return {
    issuer,
    clientId,
    secret,
    origin: base.origin,
    // The front ends an operator listed besides the public one (D67 item 6), each checked at start.
    origins: frontendOrigins(base.origin, process.env.FRONTEND_ORIGINS),
    local,
    callback: base.origin + '/api/auth/callback',
    // The ID token claim a first login is matched on (D68 item 6): the account name the provisioner sets as userName.
    bindingClaim: process.env.OIDC_BINDING_CLAIM ?? 'preferred_username',
    scope:
      process.env.OIDC_REQUEST_OFFLINE_ACCESS === 'true'
        ? 'openid profile email offline_access'
        : 'openid profile email',
  };
}
/** The prefix the cookies are read with: `__Host-` except on the local stack, and also when sign-in is not configured. */
export function cookiePrefix(): 'host' | undefined {
  try {
    return authSettings().local ? undefined : 'host';
  } catch {
    return 'host';
  }
}
/** How a cookie is cleared: under the name it was read by, so also when sign-in is not configured. */
export function clearedCookie() {
  return cookiePrefix() === 'host' ? { path: '/', secure: true, prefix: 'host' as const } : { path: '/' };
}
export function cookieOptions() {
  const local = authSettings().local;
  return {
    httpOnly: true,
    secure: !local,
    sameSite: 'Lax' as const,
    path: '/',
    ...(local ? {} : { prefix: 'host' as const }),
  };
}
let discovered: { key: string; value: Promise<oidc.Configuration> } | undefined;
export async function oidcConfiguration() {
  const settings = authSettings();
  const key = settings.issuer + settings.clientId + tokenDigest(settings.secret);
  if (!discovered || discovered.key !== key) {
    const value = oidc
      .discovery(new URL(settings.issuer), settings.clientId, settings.secret, undefined, {
        execute: settings.local ? [oidc.allowInsecureRequests] : undefined,
        timeout: 5,
      })
      .then(config => {
        oidc.enableNonRepudiationChecks(config);
        return config;
      });
    discovered = { key, value };
    void value.catch(() => {
      if (discovered?.key === key) discovered = undefined;
    });
  }
  return discovered.value;
}
export async function beginLogin(returnTo: string | null) {
  const config = await oidcConfiguration(),
    settings = authSettings();
  const cookie = randomToken(),
    state = randomToken(),
    nonce = randomToken(),
    verifier = oidc.randomPKCECodeVerifier();
  await database()
    .insert(loginTransactions)
    .values({
      digest: tokenDigest(cookie),
      state,
      nonce,
      verifier,
      returnTo: localReturnTo(returnTo),
      expiresAt: new Date(Date.now() + LOGIN_TRANSACTION_MS),
    });
  // No `prompt` and no `max_age` (auth-login.ts): a sign-in follows the identity provider's own session (Q9).
  const url = await authorizationUrl(config, {
    callback: settings.callback,
    scope: settings.scope,
    state,
    nonce,
    verifier,
  });
  return { cookie, url };
}
export async function completeLogin(currentUrl: URL, cookie: string | undefined) {
  if (!cookie) throw new AuthError(401, 'invalid');
  const transaction = await consumeLogin(tokenDigest(cookie));
  if (!transaction) throw new AuthError(401, 'invalid');
  const config = await oidcConfiguration(),
    settings = authSettings();
  // The request reaches the BFF through the Vite proxy on another port. The callback is always the configured public URL.
  const callback = new URL(settings.callback);
  callback.search = currentUrl.search;
  // The ID token's `auth_time` is not required (auth-login.ts, Q9).
  const tokens = await redeemCode(config, callback, transaction);
  return { ...(await openSession(tokens, 'login')), returnTo: localReturnTo(transaction.returnTo) };
}
/**
 * The session for tokens the provider has just issued: the subject resolves or binds to its person, and the session row
 * and its audit row are written together. The audit action says how the person signed in.
 */
async function openSession(tokens: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers, action: string) {
  const settings = authSettings();
  const claims = tokens.claims();
  if (!claims || !tokens.refresh_token || !tokens.id_token || typeof claims.sub !== 'string')
    throw new AuthError(401, 'invalid');
  // A subject seen before is its person, unless the configured claim names another person; a first login binds to the
  // provisioned person whose userName equals the claim (D68 item 6). No match, two matches, a changed subject or a
  // claim that names someone else is a denied login, never a new user, and `login-denied` names the person when one is
  // known.
  const claim = settings.bindingClaim,
    value = claims[claim];
  const { access, personId } = await signIn(
    settings.issuer,
    claims.sub,
    claim,
    typeof value === 'string' && value ? value : undefined,
  );
  if (!access) {
    await auditAuth('login-denied', personId ? 'person:' + personId : undefined);
    throw new AuthError(403, 'denied');
  }
  const raw = randomToken(),
    digest = tokenDigest(raw),
    now = Date.now();
  await database().transaction(async tx => {
    await tx.insert(sessions).values({
      digest,
      personId: access.person.id,
      issuer: settings.issuer,
      subject: claims.sub,
      sid: typeof claims.sid === 'string' ? claims.sid : null,
      clientId: settings.clientId,
      csrf: randomToken(),
      tokens: encryptTokens(
        { access_token: tokens.access_token, refresh_token: tokens.refresh_token, id_token: tokens.id_token },
        digest,
      ),
      tokenExpiresAt: new Date(now + Math.min(tokens.expires_in ?? 60, 300) * 1000),
      idleExpiresAt: new Date(now + IDLE_MS),
      expiresAt: new Date(now + ABSOLUTE_MS),
    });
    await tx.insert(authenticationAudit).values({ action, actor: 'person:' + access.person.id });
  });
  return { cookie: raw };
}
/**
 * Development sign-in (D6): `AUTH_DEV_LOGIN=true` and the personas' Keycloak accounts in `AUTH_DEV_ACCOUNTS`
 * (`userName:password,…`, written by `bun run auth:setup`). Only on the local stack: the server refuses to start with the
 * flag set anywhere else.
 */
function devAccounts(): Map<string, string> | undefined {
  if (process.env.AUTH_DEV_LOGIN !== 'true') return undefined;
  let local = false;
  try {
    local = authSettings().local;
  } catch {
    /* not configured */
  }
  if (!local) throw new Error('AUTH_DEV_LOGIN=true is allowed only on the local development stack (D6)');
  return new Map(
    (process.env.AUTH_DEV_ACCOUNTS ?? '').split(',').flatMap(entry => {
      const at = entry.indexOf(':');
      return at > 0 ? [[entry.slice(0, at).trim(), entry.slice(at + 1).trim()] as const] : [];
    }),
  );
}
/** Throws at startup when the development sign-in is switched on outside the local stack (D6). */
export function checkDevLogin() {
  devAccounts();
}
/**
 * The personas the sign-in page lists, by name, and whether each administers something in Clew (a capability of the
 * `admin.` family in their grant today), so a developer picks the account a page needs without signing in to find out;
 * undefined when the development sign-in is off.
 */
export async function listDevAccounts() {
  const accounts = devAccounts();
  if (!accounts) return undefined;
  const names = [...accounts.keys()];
  if (!names.length) return [];
  const rows = await database()
    .select({ userName: people.userName, name: people.name, capabilities: accessGrants.capabilities })
    .from(people)
    .leftJoin(accessGrants, eq(accessGrants.personId, people.id))
    .where(and(inArray(people.userName, names), eq(people.enabled, true)));
  return names.flatMap(userName =>
    rows
      .filter(row => row.userName === userName)
      .map(row => ({
        userName,
        name: row.name,
        administrator: (row.capabilities ?? []).some(capability => capability.startsWith('admin.')),
      })),
  );
}
/**
 * Signs in as a persona without the provider's form: the BFF asks the local Keycloak for the persona's tokens with its test
 * password (a direct grant, enabled on `clew-web` in the development realm only). The tokens are real, so binding,
 * refresh, delegation and logout are those of any session; the audit row says `login-dev`.
 */
export async function devLogin(userName: string, returnTo: string | null) {
  const password = devAccounts()?.get(userName);
  if (!password) throw new AuthError(401, 'invalid');
  const config = await oidcConfiguration();
  let tokens;
  try {
    tokens = await oidc.genericGrantRequest(config, 'password', {
      username: userName,
      password,
      scope: 'openid profile email',
    });
  } catch {
    throw new AuthError(401, 'invalid');
  }
  return { ...(await openSession(tokens, 'login-dev')), returnTo: localReturnTo(returnTo) };
}
/**
 * The session's IdP tokens, refreshed in their last seconds (`auth-refresh.ts`): only an ending answer from the
 * provider (`grantEnded`), a changed subject, a row that is gone, an abandoned claim or unreadable tokens end the
 * session; a provider that cannot answer keeps it, and is logged at most once a minute with its code (`failureOf`).
 */
let refreshFailedAt = 0;
const refresher = sessionRefresher<SessionRecord>({
  clock: Date.now,
  read: readSession,
  claim: claimSessionRefresh,
  release: releaseSessionRefresh,
  ids: randomToken,
  grant: refreshGrant(oidcConfiguration),
  ended: grantEnded,
  store: storeRefreshedTokens,
  async end(digest, action, expected) {
    const ended = await revokeSession(digest, action, expected);
    if (ended) delegation.forget(digest);
    return ended;
  },
  open: decryptTokens,
  seal: encryptTokens,
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
  failed(error) {
    if (Date.now() - refreshFailedAt < 60_000) return;
    refreshFailedAt = Date.now();
    logger.warn({ scope: 'auth', ...failureOf(error) }, 'token refresh failed; sessions are kept and delegation waits');
  },
});
/**
 * Delegation (D26): a connector that acts as the person gets a token bound to its own audience, by RFC 8693 token
 * exchange at the IdP from the session's access token. The subject token is read fresh (and refreshed by the same
 * refresher as every request, so it answers 503 while the IdP cannot refresh it); the IdP's answer is never logged,
 * only its error code, at most once a minute per audience.
 */
const TOKEN_EXCHANGE = 'urn:ietf:params:oauth:grant-type:token-exchange';
const ACCESS_TOKEN_TYPE = 'urn:ietf:params:oauth:token-type:access_token';
const exchangeFailures = new Map<string, number>();
const delegation = delegationFor({
  clock: Date.now,
  async subjectToken(digest) {
    const row = await readSession(digest);
    if (!row) throw new AuthError(401, 'expired');
    if (!row.tokens) return undefined;
    const refreshed = await refresher.refresh(row);
    if (refreshed.state === 'ended') throw new AuthError(401, 'expired');
    // The provider could not refresh the token: the session stands, but no connector gets a token until it can.
    if (refreshed.state === 'unavailable') throw new AuthError(503, 'unavailable');
    return decryptTokens(refreshed.row.tokens, refreshed.row.digest).access_token;
  },
  async exchange(subject, audience) {
    const config = await oidcConfiguration();
    try {
      const r = await oidc.genericGrantRequest(config, TOKEN_EXCHANGE, {
        subject_token: subject,
        subject_token_type: ACCESS_TOKEN_TYPE,
        requested_token_type: ACCESS_TOKEN_TYPE,
        audience,
        scope: audience + '-audience',
      });
      return {
        access_token: r.access_token,
        ...(typeof r.expires_in === 'number' ? { expires_in: r.expires_in } : {}),
      };
    } catch (e) {
      const last = exchangeFailures.get(audience) ?? 0;
      if (Date.now() - last > 60_000) {
        exchangeFailures.set(audience, Date.now());
        logger.error({ scope: 'auth', audience, ...failureOf(e) }, 'token exchange failed');
      }
      throw new AuthError(503, 'unavailable');
    }
  },
});
/** The exchanged token for a session and an audience, for `scripts/auth-exchange-check.ts`; the routes reach it through `context.delegate`. */
export const delegatedToken = (digest: string, audience: string) => delegation.token(digest, audience);
/**
 * The signed-in session a binding names, for work the person's own session stands behind outside a request (D26): an
 * approved write while the session that approved it is active, a scan the session asked for. Undefined when the session
 * has ended or was revoked, belongs to another installation's issuer or client, or its subject no longer resolves to its
 * person. The delegate reads the session again before every token, so a session revoked after this answer (logout,
 * back-channel logout, a failed refresh, expiry) yields no further token even while one is cached; refreshing the IdP
 * token is the same as for a request, and nothing here extends the session's idle or absolute expiry. Whether this
 * session may stand behind the work (whose it is, which binding the work kept, whether the person was active in it
 * recently enough) is the caller's use case to decide.
 */
export async function standingSession(binding: string) {
  const settings = authSettings();
  const row = await readSession(binding);
  if (!row || row.issuer !== settings.issuer || row.clientId !== settings.clientId) return undefined;
  const access = await resolveSubject(row.issuer, row.subject);
  if (!access || access.person.id !== row.personId) return undefined;
  const personId = row.personId;
  return {
    personId,
    // When the person was last active in this session: sign-in, or the last `POST /api/auth/activity` (`touchSession`
    // sets the idle expiry to that moment plus IDLE_MS). A use case decides what recent enough means.
    lastActiveAt: new Date(row.idleExpiresAt.getTime() - IDLE_MS).toISOString(),
    async delegate(audience: string) {
      const current = await readSession(binding);
      if (!current || current.personId !== personId) throw new AuthError(401, 'expired');
      return delegation.token(binding, audience);
    },
  };
}
export type Session = Awaited<ReturnType<typeof authenticate>>;
export async function authenticate(raw: string | undefined) {
  if (!raw) throw new AuthError(401, 'expired');
  const digest = tokenDigest(raw),
    settings = authSettings();
  let row = await readSession(digest);
  if (!row) {
    await revokeSession(digest, 'expired');
    throw new AuthError(401, 'expired');
  }
  if (row.issuer !== settings.issuer || row.clientId !== settings.clientId) throw new AuthError(401, 'expired');
  // Clew's own authorization reads the session and the person, never the IdP's tokens: a refresh the provider cannot
  // answer leaves the session as it is, and only delegation waits for the provider.
  const refreshed = await refresher.refresh(row);
  if (refreshed.state === 'ended') throw new AuthError(401, 'expired');
  row = refreshed.row;
  const access = await resolveSubject(row.issuer, row.subject);
  if (!access || access.person.id !== row.personId) {
    await revokeSession(digest, 'access-revoked');
    throw new AuthError(403, 'denied');
  }
  const version = authorizationVersion(access),
    groups = await readGroups(access.person.id);
  const context: AuthenticatedContext = {
    ...personFields(access, groups, version),
    sessionBinding: digest,
    expiresAt: new Date(Math.min(row.idleExpiresAt.getTime(), row.expiresAt.getTime())).toISOString(),
    async authorize() {
      const current = await readSession(digest),
        latest = await resolveSubject(row.issuer, row.subject);
      if (!current) throw new AuthError(401, 'expired');
      if (
        !latest ||
        latest.person.id !== row.personId ||
        authorizationVersion(latest) !== version ||
        !(await groupsStillMatch(row.personId, groups))
      )
        throw new AuthError(403, 'denied');
      return { version };
    },
    delegate: audience => delegation.token(digest, audience),
  };
  // The browser tells the session itself from the access it holds: `sessionKey` names the session and stays while it
  // stands, `policyVersion` changes with the person's access (a unit, a role or a capability the provisioner moved). A
  // tab that sees a new version reads the session again; only a new key, or an explicit denial, ends it.
  return { context, csrfToken: row.csrf, sessionKey: digest.slice(0, 24), policyVersion: version.slice(0, 16), row };
}
/** A mutation must come from the public origin or a listed front end (auth-origin.ts) and carry the session's CSRF token. */
export function verifyMutation(request: Request, csrf: string) {
  if (
    !authSettings().origins.includes(request.headers.get('origin') ?? '') ||
    !equalToken(request.headers.get('x-csrf-token') ?? '', csrf)
  )
    throw new AuthError(403, 'invalid');
}
export async function logout(raw: string | undefined) {
  if (!raw) return authSettings().origin + '/login';
  const digest = tokenDigest(raw);
  delegation.forget(digest);
  await revokeSession(digest);
  try {
    // Keycloak can ask for logout confirmation. Never send retained tokens through a browser URL.
    return oidc.buildEndSessionUrl(await oidcConfiguration(), {
      client_id: authSettings().clientId,
      post_logout_redirect_uri: authSettings().origin + '/login',
      ui_locales: 'sv',
    }).href;
  } catch {
    return authSettings().origin + '/login';
  }
}
let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;
async function keySet() {
  const config = await oidcConfiguration(),
    uri = config.serverMetadata().jwks_uri;
  if (!uri) throw new AuthError(401, 'invalid');
  // jose's own cooldown, 30 seconds, stands (ID-8): a token that names a key the set does not hold fetches the provider's
  // keys again at most that often, so a stream of forged logout tokens cannot make Clew call the provider for each one.
  // A key the provider has rotated in is still found, at the latest on the first logout after the cooldown.
  return (jwks ??= createRemoteJWKSet(new URL(uri), { timeoutDuration: 5000 }));
}
export async function receiveLogout(token: string) {
  const settings = authSettings();
  const { payload } = await jwtVerify(token, await keySet(), {
    issuer: settings.issuer,
    audience: settings.clientId,
    algorithms: ['RS256'],
    maxTokenAge: '5m',
    clockTolerance: 5,
  });
  const event = 'http://schemas.openid.net/event/backchannel-logout';
  if (
    typeof payload.jti !== 'string' ||
    !payload.events ||
    typeof payload.events !== 'object' ||
    !(event in payload.events) ||
    !((payload.events as Record<string, unknown>)[event] instanceof Object) ||
    Array.isArray((payload.events as Record<string, unknown>)[event]) ||
    'nonce' in payload ||
    (!payload.sid && !payload.sub) ||
    (payload.sid !== undefined && typeof payload.sid !== 'string') ||
    (payload.sub !== undefined && typeof payload.sub !== 'string')
  )
    throw new AuthError(401, 'invalid');
  await backchannelRevoke({
    issuer: settings.issuer,
    clientId: settings.clientId,
    sid: payload.sid as string | undefined,
    subject: payload.sub,
    jti: payload.jti,
  });
}
/**
 * OpenID Connect Front-Channel Logout 1.0 (D121): when the person signs out at the identity provider, the provider
 * loads Clew's front-channel logout address in a frame with the `sid` of its session and, by the specification, its
 * `iss`; Microsoft Entra ID has no back-channel logout, so this is how a sign-out there reaches Clew. Every session of
 * that `sid` under the configured issuer ends as a back-channel logout ends it. An `iss` that is given must be the
 * configured issuer, or nothing ends and the request is refused. A `sid` without an `iss` is the configured issuer's:
 * Entra has been reported to send only the `sid`, and Clew has one issuer. Without a `sid` nothing ends: no cookie
 * reaches a cross-site frame, so nothing else names the session.
 */
export async function receiveFrontChannelLogout(iss: string | undefined, sid: string | undefined) {
  const settings = authSettings();
  if (iss !== undefined && iss !== settings.issuer) throw new AuthError(401, 'invalid');
  if (!sid) return;
  await frontchannelRevoke({ issuer: settings.issuer, clientId: settings.clientId, sid });
}
/** Session persistence the auth routes need, re-exported so routes never import the database package (D20). */
export { LOGIN_TRANSACTION_MS, readSession, revokeSession, touchSession } from '@clew/db/auth';
