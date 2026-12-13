import type { ConnectorHealth, ConnectorSettingView, ConnectorSettingsOutcome } from '@clew/contracts';
import type { ManifestSetting } from '@clew/connectors/protocol';
import type { SettingsAnswer, TransportSettings } from '@clew/connectors/remote';
import { isManifest } from './manifests';
import type { ConnectorRecord, ConnectorStore, Secrets, StoredSetting } from './model';

/**
 * The settings a connector declares and an administrator fills in (D167), as Clew keeps and hands them over. The
 * approved manifest says which exist; the row holds what was given, a secret sealed; the connector is handed the values
 * and decides alone what they mean. Nothing here talks to a service or opens the store: the use cases and the
 * reconciler do, through their ports.
 */
type SettingsRow = Pick<ConnectorRecord, 'id' | 'manifest' | 'settings' | 'settingsRevision'>;
/** The settings the approved manifest declares, in its order; none for a row without one. */
export const declaredSettings = (manifest: unknown): ManifestSetting[] =>
  isManifest(manifest) ? (manifest.settings ?? []) : [];
/** The revision Clew names for a connector nobody has saved settings for yet. */
export const NO_REVISION = '0';
/** The revision of the set written on a row at `version`: one no other registration of the same id has had. */
export const revisionAt = (registrationId: string, version: number) => `${registrationId.slice(0, 8)}.${version}`;
const has = (settings: SettingsRow['settings'], key: string) => !!settings[key]?.value;
/** The declared settings that are required and have no value. */
export const missingSettings = (row: Pick<SettingsRow, 'manifest' | 'settings'>): ManifestSetting[] =>
  declaredSettings(row.manifest).filter(s => s.required && !has(row.settings, s.key));
/**
 * What a connector's transport hands over (D167): the revision, whether every required setting has a value, and the
 * values, a secret opened only when they are asked for. Undefined for a manifest that declares none.
 */
export function liveSettings(
  row: SettingsRow,
  secrets: Pick<Secrets, 'openSetting'>,
  answered?: TransportSettings['answered'],
): TransportSettings | undefined {
  const declared = declaredSettings(row.manifest);
  if (!declared.length) return undefined;
  return {
    revision: row.settingsRevision ?? NO_REVISION,
    complete: !missingSettings(row).length,
    values: () =>
      Object.fromEntries(
        declared
          .filter(s => has(row.settings, s.key))
          .map(s => {
            const stored = row.settings[s.key]!;
            return [s.key, stored.sealed ? secrets.openSetting(stored.value, row.id, s.key) : stored.value];
          }),
      ),
    ...(answered ? { answered } : {}),
  };
}
/** The settings as the administration page shows them: a secret's value is never among them, sealed or not. */
export const settingViews = (row: Pick<SettingsRow, 'manifest' | 'settings'>): ConnectorSettingView[] =>
  declaredSettings(row.manifest).map(s => {
    const stored: StoredSetting | undefined = row.settings[s.key];
    return {
      key: s.key,
      kind: s.kind,
      label: s.label,
      ...(s.description ? { description: s.description } : {}),
      required: s.required === true,
      value: s.kind !== 'secret' && stored && !stored.sealed ? stored.value : null,
      set: !!stored?.value,
      changedAt: stored?.value ? stored.at : null,
    };
  });
/** The host an address names, or undefined for none or one that is not an address. */
export function hostOf(address: string | undefined): string | undefined {
  try {
    return address ? new URL(address).host.toLowerCase() : undefined;
  } catch {
    return undefined;
  }
}
export const outcomeOf = (answer: SettingsAnswer): ConnectorSettingsOutcome => ({
  state: answer.state,
  problems: answer.state === 'refused' || answer.state === 'applied' ? answer.problems : [],
});
/**
 * The health a hand-over's answer is recorded as, or undefined when it says nothing new about the connector: one that
 * applied its settings is healthy only as far as that goes, so `ok` replaces only a health that was about settings.
 * The detail names the settings a refusal is about and never the connector's own words (D91).
 */
export function healthOfAnswer(
  answer: SettingsAnswer,
  at: string,
  before?: ConnectorHealth['status'],
): ConnectorHealth | undefined {
  switch (answer.state) {
    case 'applied':
      return before === 'settings-missing' || before === 'settings-refused' ? { status: 'ok', at } : undefined;
    case 'missing':
      return { status: 'settings-missing', at };
    case 'refused': {
      const keys = [...new Set(answer.problems.flatMap(p => (p.key ? [p.key] : [])))];
      return { status: 'settings-refused', at, ...(keys.length ? { detail: keys.join(', ') } : {}) };
    }
    case 'rejected':
      return { status: 'secret-rejected', at, detail: 'POST /clew/settings answered 401' };
    case 'unreachable':
      return { status: 'unreachable', at, detail: 'POST /clew/settings was not answered' };
  }
}
/**
 * What the live registry does with the answer to a hand-over a connector asked for (428): a refusal, a missing value or
 * a rejected key is recorded as the connector's health, once per kind of answer, so a connector that goes on asking
 * writes one row and not one per call. Only on the row still at the address it was registered with.
 */
export function recordAnswers(
  store: Pick<ConnectorStore, 'recordCheck'>,
  row: Pick<ConnectorRecord, 'id' | 'url'>,
  clock: () => Date,
  log?: (message: string) => void,
): NonNullable<TransportSettings['answered']> {
  let last: SettingsAnswer['state'] | undefined;
  return answer => {
    if (answer.state === last) return;
    last = answer.state;
    const at = clock().toISOString();
    // A connector that did not answer the hand-over answered the call that asked for it: nothing is known of it.
    const health = answer.state === 'unreachable' ? undefined : healthOfAnswer(answer, at, 'settings-refused');
    if (!health || !row.url) return;
    log?.(`Connector "${row.id}" asked for its settings: ${answer.state}.`);
    void store.recordCheck(row.id, { url: row.url, health, at }).catch(() => undefined);
  };
}
