import type {
  AreaOverride,
  AuditEntryView,
  CapabilityOverride,
  CheckFinding,
  CheckReport,
  ConnectorAudience,
  ConnectorHealth,
  ConnectorState,
} from '@clew/contracts';
import type { ConnectorManifest } from '@clew/connectors/protocol';

/**
 * The ports of connector administration (D23, D25): what the admin use cases may read and write, and the two things they
 * must never do themselves, open a secret and talk to a service. Instants are ISO strings handed in by the use case.
 * `adapters/postgres.ts` is what the server runs; `adapters/memory.ts` is what the unit tests run, held to the same
 * behaviour by `tests/connector-store-contract.ts`.
 */
/**
 * One setting's value as the store keeps it (D167): plain, or with `sealed` a sealed envelope the use case never
 * opens itself, and the instant it was given.
 */
export interface StoredSetting {
  value: string;
  sealed?: true;
  at: string;
}
export interface ConnectorRecord {
  id: string;
  registrationId: string;
  bundled: boolean;
  url: string | null;
  /** The sealed envelope, opaque to the use case. Never leaves the server. */
  secret: string | null;
  secretChangedAt: string | null;
  state: ConnectorState;
  audience: ConnectorAudience;
  scanEnabled: boolean;
  toolsEnabled: boolean;
  /** Gives Clew its shared header (D88): at most one row, chosen by an administrator; the store refuses a second. */
  header: boolean;
  capabilities: Record<string, CapabilityOverride>;
  /** Per area of the manifest (D54): `figure: false` when its figure is switched off on Hem. */
  areas: Record<string, AreaOverride>;
  /** The manifest an administrator approved: the only one the registry registers (D144). */
  manifest: unknown | null;
  manifestAt: string | null;
  /** What the service serves when it differs from the approved manifest, and since when; never live (D144). */
  offered: unknown | null;
  offeredAt: string | null;
  health: ConnectorHealth;
  /** What an administrator gave for the settings the manifest declares (D167), by the setting's key. */
  settings: Record<string, StoredSetting>;
  /** Names the set of values as it stands; null until the first save. Sent on every call to the connector. */
  settingsRevision: string | null;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  /** The system's place in the registration order (D71), assigned by the store on insert; null on a bundled row. */
  ordinal: number | null;
}
export interface NewConnector {
  id: string;
  bundled: boolean;
  url: string | null;
  secret: string | null;
  state: ConnectorState;
  manifest: unknown | null;
  health: ConnectorHealth;
  createdBy: string;
  at: string;
}
export type ConnectorPatch = Partial<
  Pick<
    ConnectorRecord,
    | 'url'
    | 'secret'
    | 'secretChangedAt'
    | 'state'
    | 'audience'
    | 'scanEnabled'
    | 'toolsEnabled'
    | 'header'
    | 'capabilities'
    | 'areas'
    | 'health'
    | 'settings'
    | 'settingsRevision'
  >
> & {
  /**
   * An offer is only ever dropped through a patch. The approved manifest is written by `insert` and `approveOffer`
   * alone, so nothing puts a manifest live without the offer an administrator reviewed (D144).
   */
  offered?: null;
  offeredAt?: null;
};
export interface AuditEntry {
  actor: string;
  action: string;
  subject: string;
  at: string;
  details?: Record<string, unknown>;
}
/** What the competence register held from a connector when it was removed (D108 item 9): whether it was a source, and counts. */
export interface CopiedFrom {
  source: boolean;
  holdings: number;
  mappings: number;
}
/** Writes inside one transaction: the audit row commits or rolls back with the rest. */
export interface ConnectorTx {
  /** False when the id is taken. */
  insert(record: NewConnector): Promise<boolean>;
  /**
   * Bumps the version; false when the row does not exist or, given `version`, when the stored version is no longer that
   * one. The version is compared in the write itself, so a change made on a row read earlier is never merged into a row
   * changed since (DE-M5). Giving `header` to a row while another holds it throws: at most one row holds it (D88).
   */
  update(
    id: string,
    patch: ConnectorPatch,
    by: string,
    at: string,
    version?: number,
    registrationId?: string,
  ): Promise<boolean>;
  /**
   * Every row, read after taking the lock on the administration writes that span rows: the shared header, which one row
   * holds (D88), and the columns on "Alla", which are counted across rows (D97). Such a write in another transaction
   * waits here until this one ends, and then reads what it committed.
   */
  lockedRows(): Promise<ConnectorRecord[]>;
  /**
   * The offer an administrator reviewed, named by the instant it was first seen and by its content, becomes the
   * approved `manifest`, the offer cleared and the version bumped (D144); false when it is no longer the stored offer.
   */
  approveOffer(
    id: string,
    offer: { at: string; manifest: unknown; version: number; registrationId?: string; draftOnly?: boolean },
    manifest: unknown,
    by: string,
    at: string,
  ): Promise<boolean>;
  /**
   * Delete the row, and with it what the competence register copied from the connector (D108 item 9): its record as a
   * source, the holdings copied from it and its type mappings. Returns what went with it, counts only, so the removal's
   * audit can say so (DE-L4).
   */
  remove(id: string): Promise<CopiedFrom>;
  /** Dismiss every open card this connector pushed, at this instant; returns how many. */
  dismissOpenThreadsOf(connectorId: string, at: string): Promise<number>;
  writeAudit(entry: AuditEntry): Promise<void>;
}
export interface ConnectorStore {
  list(): Promise<ConnectorRecord[]>;
  read(id: string): Promise<ConnectorRecord | undefined>;
  /**
   * What a check or "Läs in igen" saw (D144). It is not administration: no version bump, no audit, and the approved
   * manifest is never touched. `health`, when given, is recorded. `served`, when given, is compared with the approved
   * manifest in the same write, so an approval made meanwhile is seen: the approved one clears the offer, any other is
   * the offer, and the same offer seen again keeps the instant `at` it was first seen. Written only while the row is
   * still at `url`, the address the service was read at, and, given `secret`, still has that sealed secret, the one the
   * check signed with: a row moved or rekeyed meanwhile keeps nothing of the answer. True when it wrote.
   */
  recordCheck(
    id: string,
    seen: { url: string; secret?: string; health?: ConnectorHealth; served?: unknown; at: string },
  ): Promise<boolean>;
  /** A bundled connector's description is its code and moves with the build; a remote row is never changed here. */
  recordDescription(id: string, manifest: unknown, at: string): Promise<void>;
  /** The audit rows about one connector, oldest first. */
  history(id: string): Promise<AuditEntryView[]>;
  transaction<T>(fn: (tx: ConnectorTx) => Promise<T>): Promise<T>;
}
/** Sealing is the composition root's business (the master key); the use case only hands envelopes around. */
export interface Secrets {
  seal(value: string, connectorId: string): string;
  open(sealed: string, connectorId: string): string;
  /** A secret setting's value (D167), sealed for that connector and that key and for nothing else. */
  sealSetting(value: string, connectorId: string, key: string): string;
  openSetting(sealed: string, connectorId: string, key: string): string;
}
/** The settings a connector is handed (D167), with what to do when it answers a hand-over it asked for. */
export type LiveSettings = import('@clew/connectors/remote').TransportSettings;
/**
 * The service side: fetching a manifest and running the conformance check, with the secret the use case opened. A check
 * of a service that serves no manifest Clew can load resolves with the check's own report of it, never rejects (CB-9),
 * and says which it was in `failure`.
 */
export interface Transport {
  fetchManifest(url: string, id: string): Promise<ConnectorManifest>;
  check(input: { url: string; id: string; secret: string; settings?: LiveSettings }): Promise<
    CheckReport & {
      findings: CheckFinding[];
      manifest?: ConnectorManifest;
      failure?: Extract<ConnectorHealth['status'], 'unreachable' | 'manifest-invalid'>;
      /** Why a connector that declares settings was not checked further (D167): one is missing, or it refused them. */
      settings?: 'missing' | 'refused';
    }
  >;
  /** Hand a connector its settings (D167). Never rejects: the answer says what came of it. */
  handOver(input: {
    url: string;
    id: string;
    secret: string;
    settings: LiveSettings;
  }): Promise<import('@clew/connectors/remote').SettingsAnswer>;
}
/** The live registry's remote side (`remote.ts`): put a connector in with its signer, or take it out. */
export interface LiveRegistration {
  register(
    source: { id: string; url: string; secret: string; manifest: unknown; settings?: LiveSettings },
    manifest: ConnectorManifest,
  ): void;
  unregister(id: string): void;
}
/** The organisation's units as provisioned (D68), for the audience editor. */
export interface Units {
  list(): Promise<Array<{ id: string; label: string }>>;
}
/** The provisioned groups with an external id (D68), for the audience editor: `id` is the external id an audience names. */
export interface Groups {
  list(): Promise<Array<{ id: string; label: string }>>;
}
