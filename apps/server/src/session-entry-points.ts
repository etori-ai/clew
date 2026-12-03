import { CAPABILITIES, relationGrantsOf, type AuthenticatedContext, type Capability } from '@clew/contracts';

/**
 * What `GET /api/auth/session` tells the browser to draw, never what the person may do (D23, D85): `admin` and
 * `capabilities` decide which rows under Administration the rail draws, `relations` (D121) whether the Kompetens place
 * offers its search, and `keepsEntrance` whether Administration › Ingångar is drawn for someone who holds no
 * capability (D165 item 6). A relation to people is no capability (D118), so it never turns `admin` on. Every admin
 * call and every read is checked again on the server.
 */
export function sessionEntryPoints(
  context: Pick<AuthenticatedContext, 'capabilities' | 'relationGrants'>,
  keepsEntrance = false,
): {
  admin: boolean;
  capabilities: Capability[];
  relations: ReturnType<typeof relationGrantsOf>;
  /** The person holds `admin.entrances` or is among the editors of at least one audience entrance. */
  keepsEntrance: boolean;
} {
  const held = CAPABILITIES.filter(c => context.capabilities.includes(c));
  return {
    admin: held.length > 0,
    capabilities: held,
    relations: relationGrantsOf(context.relationGrants),
    keepsEntrance,
  };
}
/**
 * Whether the person keeps an audience entrance: the entrances' use case (`keeps`), which composition puts here, since
 * the session's code imports no module. Nobody keeps one until it is put.
 */
export const entranceKeeping: { keeps: (context: AuthenticatedContext) => Promise<boolean> } = {
  keeps: async () => false,
};
