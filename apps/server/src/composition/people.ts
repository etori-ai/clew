import { photoOrigins, readDirectoryPortrait } from '../modules/people/adapters/photo-source';
import { postgresProvisionStore, postgresUserReads } from '../modules/people/adapters/postgres';
import type { UserReads } from '../modules/people/ports';
import {
  directoryUsecases,
  directoryPhotoUsecase,
  organisationUsecases,
  personErasureUsecases,
  provisionerKeyUsecases,
  scimUsecases,
  staffUsecases,
  usersAdminUsecases,
} from '../modules/people/usecases';
import { competenceTx } from '../modules/competence/adapters/postgres';
import { competenceLeavers } from '../modules/competence/usecases';
import type { AuthenticatedContext } from '@clew/contracts';
import { followedUnits } from '../modules/entities/domain';
import { boardingTx, postgresBoardingDirectory } from '../modules/boarding/adapters/postgres';
import { boardingLeavers } from '../modules/boarding/usecases';
import { proposalTx } from '../modules/calendar/adapters/postgres';
import { inviteeErasure } from '../modules/calendar/usecases/erasure';
import { combineLeavers } from '../modules/people/leavers';
import { linkTx } from '../modules/linked-accounts/adapters/postgres';
import { linkedAccountLeavers } from '../modules/linked-accounts/usecases';
import type { LeaverChange, LeaversTx } from '../modules/people/ports';
import type { Transaction } from '@clew/db';
import { openSecret, randomToken, sealSecret, tokenDigest } from '../auth-crypto';
import { logger } from '../logging';
import { clock, ids } from './ambient';
import { ledger } from './durable';

/**
 * Local identity reads use the same scoped capability dispatch as other internal functions. The directory reads the
 * unit's placements through the provisioning store, as Personal does (A4).
 */
export const userReads: UserReads = {
  ...postgresUserReads(),
  ...directoryUsecases({ store: postgresProvisionStore() }),
};
/** The code a failed leavers call carries, the driver's or its cause's: what the log needs to tell a lock wait apart. */
const codeOf = (error: unknown) =>
  (error as { code?: unknown } | null)?.code ?? (error as { cause?: { code?: unknown } } | null)?.cause?.code ?? null;
/**
 * The domains a change of `active` is told to, in the SCIM transaction that makes it (D108 item 14, D124 item 7, D113):
 * the competence module's erasure intent, and boarding's holders of a deactivated person's plans, read from the
 * directory in that same transaction. Each runs in a savepoint of its own inside the store's savepoint, so one that
 * fails is rolled back alone and logged, the other is still told, and the deactivation commits whatever either does.
 * Competence reconciles what it missed with its hourly sweep; boarding falls back to the manager who started a plan.
 */
export const leavers = combineLeavers<Transaction>(
  [
    { module: 'competence', port: tx => competenceLeavers(competenceTx(tx, ledger)) },
    {
      module: 'boarding',
      // No card port: telling boarding of a change of `active` opens or closes no card.
      port: tx =>
        boardingLeavers(
          boardingTx(tx, { sealer: { seal: sealSecret, open: openSecret } }),
          postgresBoardingDirectory(tx),
        ),
    },
    // A deactivated person keeps no linked account (D154 item 10): the links go in this transaction.
    {
      module: 'linked-accounts',
      port: tx => linkedAccountLeavers(linkTx(tx, { seal: sealSecret, open: openSecret })),
    },
  ],
  (tx, fn) => tx.transaction(fn),
  (error: unknown, change: LeaverChange, kind: keyof LeaversTx, module: string) =>
    logger.warn(
      { scope: 'scim', module, person: change.personId, kind, code: codeOf(error) },
      module === 'competence'
        ? 'the competence module could not record a change of active; its hourly sweep reconciles it with the directory'
        : module === 'linked-accounts'
          ? "a leaver's linked accounts could not be removed; they stay until an operator removes them"
          : "the boarding module could not record who holds a leaver's plans; the manager who started each holds it",
    ),
);
/**
 * The SCIM server's use cases and the derivation of a person's grant from memberships and the mapping (D68, D85):
 * `scim` serves `/scim/v2`. A grant is derived inside the transaction of the change that moves it, by the SCIM use
 * cases and by the mapping on the users page alike. A change of `active` is told, in the same transaction, to the
 * domains that keep data about the person (`leavers`), bound here because the people module imports no other; the
 * store runs the whole call in a savepoint with a lock timeout, and each domain in a savepoint of its own within it.
 */
export const scim = scimUsecases({
  store: postgresProvisionStore({
    leavers,
    leaverFailed: (error, change, kind) =>
      logger.warn(
        { scope: 'scim', person: change.personId, kind, code: codeOf(error) },
        'the leavers port could not be told of a change of active; each domain reconciles what it missed',
      ),
  }),
  clock,
  ids,
  digest: tokenDigest,
});
/** Administration › Användare (D85, D107): the overview, the group-to-capability mapping and the provisioners' keys. */
export const usersAdmin = usersAdminUsecases({
  store: postgresProvisionStore(),
  clock,
  token: randomToken,
  digest: tokenDigest,
});
/**
 * The operator's half of D107 (item 6): `scripts/provisioner-token.ts` replaces and takes back a provisioner's key
 * through these, with the audit rows the users page writes.
 */
export const provisionerKeys = provisionerKeyUsecases({
  store: postgresProvisionStore(),
  clock,
  token: randomToken,
  digest: tokenDigest,
});
/**
 * D123: `scripts/person-erase.ts` erases a deactivated person through this, in one transaction with its audit row. The
 * erasure port is the calendar's (DE-M6): the invitations to the person and the rows of their managers' planning cards,
 * cleared on the erasure's own transaction. It schedules no job and tells the talks module nothing, so a script that
 * loads this starts no engine.
 */
export const personErasure = personErasureUsecases({
  store: postgresProvisionStore({ erasure: tx => inviteeErasure(proposalTx(tx, ledger)) }),
  clock,
});
/** Administration › Organisation (D99): the organisation tree as the provisioner pushed it, read only. */
export const organisation = organisationUsecases({ store: postgresProvisionStore() });
/** Personal (D94, D99): the signed-in manager's reports, read only. */
export const staff = staffUsecases({ store: postgresProvisionStore() });

// Called after the local environment file is loaded. No directory I/O runs inside the SCIM transaction.
export function directoryPhotoReader(setting: string | undefined) {
  return directoryPhotoUsecase({
    store: postgresProvisionStore(),
    origins: photoOrigins(setting),
    readImage: readDirectoryPortrait,
  });
}

const followed = new WeakMap<AuthenticatedContext, Promise<AuthenticatedContext>>();
/**
 * The person with the units they follow up (D117), for a read a source may answer for those units: the ones a manager
 * manages and the units of the managers who report to them (D99), from the same reach as Personal and the unit's page,
 * never a unit they are only placed on (D135 item 5). Read once per request (the context is the request's); an employee
 * follows up nothing below and is passed on as they are.
 */
export function withFollowedUnits(persona: AuthenticatedContext): Promise<AuthenticatedContext> {
  if (persona.role !== 'manager') return Promise.resolve(persona);
  let found = followed.get(persona);
  if (!found) {
    found = staff.reach(persona, { leadersOnly: true }).then(reach => ({ ...persona, units: followedUnits(reach) }));
    followed.set(persona, found);
  }
  return found;
}
