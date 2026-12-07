import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConnectorAudience } from '@clew/contracts';
import { entranceEditorSettings, type EntranceAdminRow } from '@clew/contracts/entrances';
import { Button, Dialog, DialogHeader, Switch, VStack } from '@clew/ui';
import { ApiError } from '../../api-error';
import { api } from '../../api';
import { adminQueries } from '../../queries';
import { keys } from '../../query-keys';
import { useAdminAction } from '../../mutations';
import { DialogFrame } from '../../components/shell/dialog-frame';
import { AudienceEditor } from './audience';
import { NOBODY, chosenEditors, sameEditors } from './entrance-making';

/** What a dialog needs of an entrance's row: its address, its name, who keeps it and whether an administrator publishes. */
export type EditorsOf = Pick<EntranceAdminRow, 'id' | 'slug' | 'name' | 'editors' | 'publishKept'>;

/**
 * The editors' fields (D165 item 6, slice 1f), as Inställningar had them: the roles, units and groups that keep the
 * entrance, chosen with the editor Anslutna system has, and nobody chosen said in words. `units` and `groups` are the
 * page's reads of the directory.
 */
export function EditorsFields({
  value,
  onChange,
  units,
  groups,
  words,
}: {
  value: ConnectorAudience;
  onChange: (editors: ConnectorAudience) => void;
} & Pick<Parameters<typeof AudienceEditor>[0], 'units' | 'groups' | 'words'>) {
  return <AudienceEditor of="editors" value={value} onChange={onChange} units={units} groups={groups} words={words} />;
}

/** The switch that keeps publishing to an administrator, in the words Inställningar had. */
export function PublishKeptSwitch({ value, onChange }: { value: boolean; onChange: (on: boolean) => void }) {
  return (
    <Switch
      label="Bara en administratör publicerar"
      description="Redaktörerna ändrar utkastet, och den som har behörigheten Administrera ingångar publicerar det."
      value={value}
      onChange={onChange}
    />
  );
}

/**
 * "Ändra redaktörer" (board 9), from an entrance's "Hantera" in Administration › Ingångar, for whoever holds
 * `admin.entrances`: who keeps the entrance and whether publishing is kept to an administrator, both saved with
 * "Spara" (`PUT /api/admin/entrances/<slug>/editors`). Nothing is written before it; the server's refusal stands in the
 * dialog. `onClose` is told whether it was saved, so the list can say where the focus goes.
 */
export function EditorsDialog({ entrance, onClose }: { entrance: EditorsOf | null; onClose: () => void }) {
  const isOpen = !!entrance;
  const client = useQueryClient();
  const units = useQuery({ ...adminQueries.units, enabled: isOpen });
  const groups = useQuery({ ...adminQueries.groups, enabled: isOpen });
  const [opened, setOpened] = useState<EditorsOf | null>(null);
  const [editors, setEditors] = useState<ConnectorAudience>(NOBODY);
  const [publishKept, setPublishKept] = useState(false);
  const { run, busy, error, reset } = useAdminAction({
    invalidate: [keys.admin.entrances],
    ...(entrance ? { toastId: 'entrance:' + entrance.slug } : {}),
  });
  useEffect(() => {
    setOpened(entrance);
    if (!entrance) return;
    setEditors(chosenEditors(entrance.editors));
    setPublishKept(entrance.publishKept);
    reset();
  }, [entrance?.slug]);
  const unchanged = !opened || (sameEditors(editors, opened.editors) && publishKept === opened.publishKept);
  const save = () => {
    if (!opened || opened.slug !== entrance?.slug || unchanged) return;
    void run(async () => {
      const answer = await api.admin
        .entranceEditors(opened.slug, { expected: entranceEditorSettings(opened), editors, publishKept })
        .catch(error => {
          if (error instanceof ApiError && error.status === 409)
            void client.invalidateQueries({ queryKey: keys.admin.entranceList });
          throw error;
        });
      // The workspace reads the same draft: what it says of its editors is this answer.
      client.setQueryData(keys.admin.entrance(entrance.slug), answer);
      onClose();
      return `Redaktörerna för ${entrance.name} är sparade.`;
    });
  };
  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={open => {
        if (!open) onClose();
      }}
      width={560}
      purpose="form"
    >
      <DialogFrame
        header={
          <DialogHeader
            title={entrance ? `Redaktörer för ${entrance.name}` : 'Redaktörer'}
            subtitle="Redaktörerna är de som ändrar ingången. De ser bara det de själva får använda när de lägger till något."
            onOpenChange={open => {
              if (!open) onClose();
            }}
            hasDivider={false}
          />
        }
        error={error}
        secondary={<Button variant="ghost" label="Avbryt" onClick={onClose} />}
        primary={
          <Button
            variant="primary"
            label="Spara"
            isLoading={busy}
            isDisabled={unchanged}
            tooltip={unchanged ? 'Ändra något först.' : undefined}
            onClick={save}
          />
        }
      >
        <VStack gap={5}>
          <EditorsFields value={editors} onChange={setEditors} units={units} groups={groups} />
          <PublishKeptSwitch value={publishKept} onChange={setPublishKept} />
        </VStack>
      </DialogFrame>
    </Dialog>
  );
}
