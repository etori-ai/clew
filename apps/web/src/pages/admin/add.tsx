import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { CheckReport, ConnectorAudience, ConnectorDetail, ConnectorSettingsOutcome } from '@clew/contracts';
import {
  Button,
  Dialog,
  DialogHeader,
  FormLayout,
  Heading,
  LayoutHeader,
  MetadataList,
  MetadataListItem,
  Spinner,
  Step,
  Stepper,
  Switch,
  Text,
  TextInput,
  VStack,
} from '@clew/ui';
import { api } from '../../api';
import { useAdminAction } from '../../mutations';
import { AudienceEditor, type GroupsRead, type UnitsRead } from './audience';
import { CheckResult } from './check-result';
import {
  SettingsAnswer,
  SettingsFields,
  changedValues,
  draftOf,
  outcomeWords,
  unfilled,
  type SettingsDraft,
} from './connector-settings';
import { DialogFrame } from '../../components/shell/dialog-frame';
import { audienceLabel } from './labels';

/**
 * "Anslut system" (D23): four steps in one dialog. Address and key, then the conformance check (the draft row exists from
 * here on), then who sees it, then activate. The default is to keep the draft, so a connector is never live by accident.
 * A system that declares settings (D167) gets a fifth step after the check, where they are filled in and the check is
 * made again with them; it can be left for the connector's own page.
 */
const ID = /^[a-z][a-z0-9-]*$/;
type StepId = 'address' | 'check' | 'settings' | 'audience' | 'activate';
/** The steps share a 620 px dialog, so the first says its one word there; the heading under them has the whole name. */
const allSteps: Array<{ id: StepId; label: string; heading: string }> = [
  { id: 'address', label: 'Adress', heading: 'Adress och nyckel' },
  { id: 'check', label: 'Kontroll', heading: 'Kontroll' },
  { id: 'settings', label: 'Inställningar', heading: 'Inställningar' },
  { id: 'audience', label: 'Vem ser det', heading: 'Vem ser det' },
  { id: 'activate', label: 'Aktivera', heading: 'Aktivera' },
];
type Props = {
  isOpen: boolean;
  onClose: (added: boolean) => void;
  units: UnitsRead;
  groups: GroupsRead;
};
export function AddConnectorDialog({ isOpen, onClose, units, groups }: Props) {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [id, setId] = useState('');
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [touched, setTouched] = useState(false);
  // Each step's call re-reads the admin lists on success (the draft row exists from the check on); the error is the dialog's own line.
  const { run, busy, error, reset: clearError } = useAdminAction();
  const [result, setResult] = useState<{ connector: ConnectorDetail; report: CheckReport } | null>(null);
  // The settings step exists once the check has read a manifest that declares settings (D167).
  const declared = result?.connector.settings ?? [];
  const steps = allSteps.filter(s => s.id !== 'settings' || declared.length > 0);
  const at = steps[step]?.id ?? 'address';
  const [draft, setDraft] = useState<SettingsDraft>({});
  const [outcome, setOutcome] = useState<ConnectorSettingsOutcome | null>(null);
  /** The check made with the settings the connector took: what stands under the fields once they are saved. */
  const [settled, setSettled] = useState<CheckReport | null>(null);
  const [audience, setAudience] = useState<ConnectorAudience>({ mode: 'all' });
  const [scan, setScan] = useState(true);
  const [tools, setTools] = useState(true);
  const heading = useRef<HTMLHeadingElement>(null);
  // The step heading takes focus on every step (2.4.3): a screen reader hears where the flow is.
  useEffect(() => {
    if (isOpen) heading.current?.focus();
  }, [step, isOpen]);
  const idError =
    touched && !ID.test(id) ? 'Små bokstäver, siffror och bindestreck; börjar med en bokstav.' : undefined;
  const urlError =
    touched && !/^https?:\/\/\S+$/.test(url) ? 'En adress som börjar med http:// eller https://.' : undefined;
  const secretError = touched && secret.length < 16 ? 'Minst 16 tecken.' : undefined;
  const valid = ID.test(id) && /^https?:\/\/\S+$/.test(url) && secret.length >= 16;
  const reset = () => {
    setStep(0);
    setId('');
    setUrl('');
    setSecret('');
    setTouched(false);
    clearError();
    setResult(null);
    setDraft({});
    setOutcome(null);
    setSettled(null);
    setAudience({ mode: 'all' });
    setScan(true);
    setTools(true);
  };
  const close = (added: boolean) => {
    reset();
    onClose(added);
  };
  const openConnector = (connector: ConnectorDetail) => {
    close(true);
    navigate(`/admin/connectors/${connector.id}`);
  };
  const check = () =>
    run(async () => {
      const added = await api.admin.add({ id, url, secret });
      setResult(added);
      setDraft(draftOf(added.connector.settings));
      setStep(1);
    });
  // The values are saved on the draft and handed to the system, which answers at the fields. When it took them the
  // check is made again, since nothing but the settings was checked before (D167).
  const saveSettings = () =>
    run(async () => {
      if (!result) return;
      let saved: Awaited<ReturnType<typeof api.admin.saveSettings>>;
      try {
        saved = await api.admin.saveSettings(result.connector.id, {
          version: result.connector.version,
          values: changedValues(result.connector.settings, draft),
        });
      } catch (refused) {
        const connector = await api.admin.connector(result.connector.id).catch(() => null);
        if (connector && (connector.registrationId !== result.connector.registrationId || connector.state !== 'draft'))
          openConnector(connector);
        else if (connector) setResult({ ...result, connector });
        throw refused;
      }
      setOutcome(saved.outcome);
      setDraft(draftOf(saved.connector.settings));
      if (saved.outcome.state !== 'applied') {
        setSettled(null);
        setResult({ ...result, connector: saved.connector });
        return outcomeWords(saved.outcome, saved.connector.source);
      }
      const report = await api.admin.test(saved.connector.id);
      setSettled(report);
      setResult({ report, connector: await api.admin.connector(saved.connector.id) });
      return (
        outcomeWords(saved.outcome, saved.connector.source) +
        (report.ok ? ' Kontrollen gick bra.' : ' Kontrollen hittade fel, se listan.')
      );
    });
  // Checking again takes what the service serves now, as the first check did: the draft is not live, and the summary
  // shows what it reads and whose token it gets before it is switched on (D144).
  const retry = () =>
    run(async () => {
      if (!result) return;
      const report = await api.admin.test(result.connector.id);
      let connector = await api.admin.connector(result.connector.id);
      if (
        connector.registrationId !== result.connector.registrationId ||
        connector.state !== 'draft' ||
        connector.version !== result.connector.version
      ) {
        openConnector(connector);
        return;
      }
      if (connector.offered) {
        connector = (
          await api.admin.refresh(connector.id, {
            apply: true,
            offered: connector.offered.revision,
            draft: { registrationId: result.connector.registrationId, version: result.connector.version },
          })
        ).connector;
      }
      if (connector.state !== 'draft') openConnector(connector);
      else setResult({ connector, report });
    });
  const finish = (state: 'draft' | 'enabled') =>
    run(async () => {
      if (!result) return;
      // On the draft as the dialog showed it (DE-M5): another administrator's change to it since is refused. The dialog
      // then shows the draft as it now is under the refusal, so trying again is a choice made on that.
      try {
        await api.admin.update(result.connector.id, {
          version: result.connector.version,
          registrationId: result.connector.registrationId,
          audience,
          scanEnabled: scan,
          toolsEnabled: tools,
          ...(state === 'enabled' ? { state } : {}),
        });
      } catch (refused) {
        const connector = await api.admin.connector(result.connector.id).catch(() => null);
        if (connector && (connector.registrationId !== result.connector.registrationId || connector.state !== 'draft'))
          openConnector(connector);
        else if (connector) setResult({ ...result, connector });
        throw refused;
      }
      close(true);
    });
  // A connector is switched on only with an approved manifest (D144).
  const fetched = !!result?.connector.manifestAt;
  // Astryx's form-wizard-dialog: the title and the stepper pinned, the step scrolling, the buttons pinned in the footer.
  const header = (
    <>
      <DialogHeader
        title="Anslut system"
        subtitle={result ? 'Anslutningen är sparad som utkast tills du slår på den.' : undefined}
        onOpenChange={open => {
          if (!open) close(!!result);
        }}
        hasDivider={false}
      />
      <LayoutHeader hasDivider={false}>
        <Stepper
          activeStep={step}
          label="Steg"
          density="compact"
          horizontalOptions={{ minimumStepWidth: 100, collapsedVariant: 'withLabel' }}
        >
          {steps.map((s, i) => (
            <Step key={s.id} step={i} label={s.label} />
          ))}
        </Stepper>
      </LayoutHeader>
    </>
  );
  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={open => {
        if (!open) close(!!result);
      }}
      width={620}
      purpose="form"
    >
      <DialogFrame
        header={header}
        error={error}
        secondary={
          step > 0 && <Button variant="ghost" label="Tillbaka" isDisabled={busy} onClick={() => setStep(step - 1)} />
        }
        primary={
          <>
            {at === 'address' && (
              <Button
                variant="primary"
                label="Kontrollera"
                isDisabled={busy || (touched && !valid)}
                clickAction={async () => {
                  setTouched(true);
                  if (valid) await check();
                }}
              />
            )}
            {at === 'check' && (
              <Button variant="primary" label="Nästa" isDisabled={busy || !result} onClick={() => setStep(step + 1)} />
            )}
            {at === 'settings' &&
              (settled ? (
                <Button variant="primary" label="Nästa" isDisabled={busy} onClick={() => setStep(step + 1)} />
              ) : (
                <>
                  <Button
                    variant="secondary"
                    label="Fyll i senare"
                    isDisabled={busy}
                    onClick={() => setStep(step + 1)}
                  />
                  <Button
                    variant="primary"
                    label="Spara och kontrollera"
                    isDisabled={busy || unfilled(declared, draft).length > 0}
                    clickAction={saveSettings}
                  />
                </>
              ))}
            {at === 'audience' && <Button variant="primary" label="Nästa" onClick={() => setStep(step + 1)} />}
            {at === 'activate' && (
              <>
                <Button
                  variant="secondary"
                  label="Spara som utkast"
                  isDisabled={busy}
                  clickAction={() => finish('draft')}
                />
                <Button
                  variant="primary"
                  label="Slå på"
                  isDisabled={busy || !fetched}
                  clickAction={() => finish('enabled')}
                />
              </>
            )}
          </>
        }
      >
        <VStack gap={4}>
          <Heading level={3} ref={heading} tabIndex={-1}>
            {steps[step]?.heading}
          </Heading>
          {at === 'address' && (
            <FormLayout>
              <TextInput
                label="Id"
                value={id}
                onChange={setId}
                description="Samma id som systemet själv anger, till exempel hr."
                isRequired
                autoComplete="off"
                hasAutoCorrect={false}
                autoCapitalize="none"
                status={idError ? { type: 'error', message: idError } : undefined}
              />
              <TextInput
                label="Adress"
                type="url"
                value={url}
                onChange={setUrl}
                description="Adressen Clew når tjänsten på, utan /clew."
                placeholder="https://hr-anslutning.kommunen.se"
                isRequired
                autoComplete="off"
                status={urlError ? { type: 'error', message: urlError } : undefined}
              />
              <TextInput
                label="Delad nyckel"
                type="password"
                value={secret}
                onChange={setSecret}
                description="Minst 16 tecken. Samma nyckel som tjänsten startas med. Den sparas förseglad och visas aldrig igen."
                isRequired
                autoComplete="new-password"
                status={secretError ? { type: 'error', message: secretError } : undefined}
              />
            </FormLayout>
          )}
          {at === 'check' && (
            <VStack gap={3}>
              {busy && <Spinner label="Kontrollerar anslutningen …" />}
              {!busy && result && (
                <>
                  <CheckResult
                    report={result.report}
                    action={
                      !result.report.ok && (
                        <Button size="sm" variant="secondary" label="Försök igen" clickAction={retry} />
                      )
                    }
                    failure={
                      fetched
                        ? { description: 'Utkastet är sparat. Rätta tjänsten och kontrollera igen.' }
                        : {
                            status: 'warning',
                            title: 'Tjänsten svarade inte.',
                            description:
                              'Utkastet är sparat utan beskrivning från systemet och kan inte slås på. Starta tjänsten och försök igen, eller spara utkastet och läs in beskrivningen senare på anslutningens sida.',
                          }
                    }
                  />
                </>
              )}
            </VStack>
          )}
          {at === 'settings' && result && (
            <VStack gap={3}>
              <Text as="p" type="supporting">
                {`Det här behöver ${result.connector.source} för att nå sitt källsystem. Värdena sparas på utkastet och lämnas över till systemet, som prövar dem.`}
              </Text>
              <SettingsAnswer outcome={outcome} source={result.connector.source} />
              <SettingsFields
                settings={declared}
                draft={draft}
                onChange={next => {
                  // A value changed after the check is one the check did not see.
                  setDraft(next);
                  setSettled(null);
                }}
                outcome={outcome}
                isDisabled={busy}
              />
              {busy && <Spinner label="Sparar och kontrollerar …" />}
              {!busy && settled && <CheckResult report={settled} />}
            </VStack>
          )}
          {at === 'audience' && (
            <VStack gap={3}>
              <AudienceEditor value={audience} onChange={setAudience} units={units} groups={groups} />
              <Switch
                label="Skicka ärenden"
                description="Anslutningen får föreslå ärenden till Att göra (den nattliga genomgången och första besöket)."
                value={scan}
                onChange={setScan}
              />
              <Switch
                label="Erbjud assistenten"
                description="Frågor och förslag som anslutningen märkt som verktyg får användas av assistenten."
                value={tools}
                onChange={setTools}
              />
            </VStack>
          )}
          {at === 'activate' && result && (
            <MetadataList>
              <MetadataListItem label="System">{result.connector.source}</MetadataListItem>
              <MetadataListItem label="Id">{result.connector.id}</MetadataListItem>
              <MetadataListItem label="Adress">{result.connector.url}</MetadataListItem>
              <MetadataListItem label="Funktioner">{`${result.connector.counts.capabilities}\u00a0· ${result.connector.counts.execute} utför`}</MetadataListItem>
              {/* What adding it approves (D144): the other systems it reads through Clew as the person, and whose token it gets. */}
              <MetadataListItem label="Läser andra system">
                {result.connector.uses.length ? result.connector.uses.join(', ') : 'Nej'}
              </MetadataListItem>
              <MetadataListItem label="Får personens inloggning">
                {result.connector.delegation ? `Ja, för ${result.connector.delegation}` : 'Nej'}
              </MetadataListItem>
              <MetadataListItem label="Vem ser det">{audienceLabel(audience)}</MetadataListItem>
              <MetadataListItem label="Skickar ärenden">{scan ? 'Ja' : 'Nej'}</MetadataListItem>
              <MetadataListItem label="Erbjuder assistenten">{tools ? 'Ja' : 'Nej'}</MetadataListItem>
            </MetadataList>
          )}
        </VStack>
      </DialogFrame>
    </Dialog>
  );
}
