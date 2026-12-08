import { useEffect, useState } from 'react';
import type { ConnectorDetail, ConnectorSettingView, ConnectorSettingsOutcome } from '@clew/contracts';
import { Banner, Button, FormLayout, HStack, Text, TextInput, VStack } from '@clew/ui';
import { api } from '../../api';

/**
 * The settings a connector declares and an administrator fills in (D167): one field per setting, in the manifest's
 * order and under the manifest's own labels. A secret goes in and never comes back, so its field is empty whether one
 * is saved or not and says which. What a value means is the connector's to decide: its answer to the hand-over stands
 * at the field it is about.
 */
export type SettingsDraft = Record<string, string>;

/** The fields as they stand saved: a text or an address with its value, a secret empty. */
export const draftOf = (settings: ConnectorSettingView[]): SettingsDraft =>
  Object.fromEntries(settings.map(s => [s.key, s.value ?? '']));

/** What a save sends: a text or an address that differs from the saved one (empty removes it), a secret only when one was typed. */
export function changedValues(settings: ConnectorSettingView[], draft: SettingsDraft): Record<string, string | null> {
  const values: Record<string, string | null> = {};
  for (const s of settings) {
    const typed = (draft[s.key] ?? '').trim();
    if (s.kind === 'secret') {
      if (typed) values[s.key] = typed;
    } else if (typed !== (s.value ?? '')) values[s.key] = typed || null;
  }
  return values;
}

/** The required settings nothing is saved or typed for, by label. */
export const unfilled = (settings: ConnectorSettingView[], draft: SettingsDraft): string[] =>
  settings.filter(s => s.required && !(draft[s.key] ?? '').trim() && !(s.kind === 'secret' && s.set)).map(s => s.label);

/** The secrets a save removed without being asked to: the address they belong to moved to another server (D167). */
export const forgottenBy = (
  before: ConnectorSettingView[],
  after: ConnectorSettingView[],
  sent: Record<string, string | null>,
): string[] =>
  before
    .filter(s => s.kind === 'secret' && s.set && !(s.key in sent) && !after.find(a => a.key === s.key)?.set)
    .map(s => s.label);

/** What a save says when it is done: the values are saved either way, and the connector's answer is the rest. */
export function outcomeWords(outcome: ConnectorSettingsOutcome, source: string, forgotten: string[] = []): string {
  if (forgotten.length)
    return `Sparat. ${forgotten.join(', ')} togs bort eftersom adressen är på en annan server. Ange ${forgotten.length === 1 ? 'den' : 'dem'} för den nya adressen.`;
  switch (outcome.state) {
    case 'applied':
      return outcome.problems.length
        ? `Sparat. ${source} tog emot inställningarna, med en varning.`
        : `Sparat. ${source} tog emot inställningarna.`;
    case 'refused':
      return `Sparat, men ${source} godtar inte inställningarna. Se vad som behöver rättas.`;
    case 'missing':
      return 'Sparat. Det saknas fortfarande inställningar som krävs.';
    case 'rejected':
      return `Sparat, men ${source} nekar anropet. Kontrollera anslutningens delade nyckel.`;
    case 'unreachable':
      return `Sparat, men ${source} svarar inte just nu. Inställningarna lämnas över när systemet svarar.`;
  }
}

const when = (at: string) => new Date(at).toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' });
/** The help under a field: the connector's own words, then for a secret whether one is saved and that it is never shown. */
const describe = (s: ConnectorSettingView): string | undefined =>
  [
    s.description,
    s.kind === 'secret' && s.set && s.changedAt
      ? `Ett värde är sparat sedan ${when(s.changedAt)}. Lämna tomt för att behålla det.`
      : null,
    s.kind === 'secret' ? 'Sparas förseglat och visas aldrig igen.' : null,
  ]
    .filter((part): part is string => !!part)
    .join(' ') || undefined;

/** The connector's answer about one setting: an error when it refused the set, a warning when it applied it. */
const statusOf = (outcome: ConnectorSettingsOutcome | null, key: string) => {
  const said = outcome?.problems.filter(p => p.key === key).map(p => p.message) ?? [];
  if (!said.length) return undefined;
  return { type: outcome!.state === 'refused' ? ('error' as const) : ('warning' as const), message: said.join(' ') };
};

export function SettingsFields({
  settings,
  draft,
  onChange,
  outcome,
  isDisabled = false,
}: {
  settings: ConnectorSettingView[];
  draft: SettingsDraft;
  onChange: (draft: SettingsDraft) => void;
  outcome: ConnectorSettingsOutcome | null;
  isDisabled?: boolean;
}) {
  return (
    <FormLayout>
      {settings.map(s => (
        <TextInput
          key={s.key}
          label={s.label}
          type={s.kind === 'secret' ? 'password' : s.kind === 'url' ? 'url' : 'text'}
          value={draft[s.key] ?? ''}
          onChange={value => onChange({ ...draft, [s.key]: value })}
          description={describe(s)}
          // A saved secret is kept by leaving its field empty, so the field is not one that must be filled in.
          isRequired={s.required && !(s.kind === 'secret' && s.set)}
          isDisabled={isDisabled}
          autoComplete={s.kind === 'secret' ? 'new-password' : 'off'}
          hasAutoCorrect={false}
          hasSpellCheck={false}
          autoCapitalize="none"
          status={statusOf(outcome, s.key)}
        />
      ))}
    </FormLayout>
  );
}

/** What the connector said about the set as a whole, and not about one setting: it stays until the next save. */
export function SettingsAnswer({ outcome, source }: { outcome: ConnectorSettingsOutcome | null; source: string }) {
  const general = outcome?.problems.filter(p => !p.key).map(p => p.message) ?? [];
  if (!outcome || !general.length) return null;
  const refused = outcome.state === 'refused';
  return (
    <Banner
      status={refused ? 'error' : 'warning'}
      container="section"
      collapsible={false}
      title={refused ? `${source} godtar inte inställningarna` : `${source} tog emot inställningarna, med en varning`}
      description={general.join(' ')}
    />
  );
}

type Run = (fn: () => Promise<string | void>) => Promise<void>;

/** The tab "Inställningar" on a connector's page. */
export function ConnectorSettingsPanel({
  connector: c,
  busy,
  run,
  onRefused,
}: {
  connector: ConnectorDetail;
  busy: boolean;
  run: Run;
  /** A save the server refused: the page reads the connector again, as for every other change (DE-M5). */
  onRefused: () => void;
}) {
  const [draft, setDraft] = useState<SettingsDraft>(() => draftOf(c.settings));
  const [outcome, setOutcome] = useState<ConnectorSettingsOutcome | null>(null);
  // The fields follow what is saved whenever the connector itself changes, never on a refetch that changed nothing.
  useEffect(() => {
    setDraft(draftOf(c.settings));
  }, [c.id, c.updatedAt]);
  const send = (values: Record<string, string | null>) =>
    run(async () => {
      let saved: Awaited<ReturnType<typeof api.admin.saveSettings>>;
      try {
        saved = await api.admin.saveSettings(c.id, { version: c.version, values });
      } catch (error) {
        onRefused();
        throw error;
      }
      setOutcome(saved.outcome);
      setDraft(draftOf(saved.connector.settings));
      return outcomeWords(saved.outcome, c.source, forgottenBy(c.settings, saved.connector.settings, values));
    });
  const removable = c.settings.filter(s => s.kind === 'secret' && s.set && !s.required);
  return (
    <VStack gap={4}>
      <Text as="p" type="supporting">
        {`Det här behöver ${c.source} för att nå sitt källsystem. Värdena lämnas över till anslutningen, som prövar dem och svarar här.`}
      </Text>
      <SettingsAnswer outcome={outcome} source={c.source} />
      <SettingsFields settings={c.settings} draft={draft} onChange={setDraft} outcome={outcome} />
      <HStack gap={2} wrap="wrap">
        <Button
          variant="primary"
          label="Spara inställningar"
          isDisabled={busy}
          clickAction={() => send(changedValues(c.settings, draft))}
        />
        {removable.map(s => (
          <Button
            key={s.key}
            variant="secondary"
            label={`Ta bort ${s.label}`}
            isDisabled={busy}
            clickAction={() => send({ [s.key]: null })}
          />
        ))}
      </HStack>
    </VStack>
  );
}
