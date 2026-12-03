import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { SessionUser } from '@clew/contracts';
import type { EntranceAdminView } from '@clew/contracts/entrances';
import { AlertDialog, ArrowDownTrayIcon, Badge, Button, EmptyState, Heading, HStack, Icon, Text } from '@clew/ui';
import { api } from '../../api';
import { ApiError } from '../../api-error';
import { keys } from '../../query-keys';
import { errorMessage } from '../../query-policy';
import { useAdminAction } from '../../mutations';
import { usePageTitle } from '../../page-title';
import { ThingTabs } from '../../components/people/entity-page';
import { AdminShell } from './shell';
import { STOPPED, useEntranceDraft } from './entrance-save';
import { stateOf } from './entrance-words';
import { DraftTrouble } from './entrance-parts';
import { ENTRANCES_PATH, entranceHref, exportHref, readerHref, settingsHref } from './entrance-address';
import { EntranceContent } from './entrance-content';
import { EntranceSettings } from './entrance-settings';

/**
 * One entrance in Administration › Ingångar (D165, boards 15 and 16): its head with its state, publishing and the way
 * to the reader's page, and two tabs, each a link with its own address (D126 rule 9): Innehåll, what a view holds, and
 * Inställningar, the entrance's name, line and readers, its views, and for whoever holds `admin.entrances` its editors.
 * The draft is one document, changed in place and saved after each change (`entrance-save.ts`); what readers get is
 * only what was last published, so the head says when the draft has changes that are not. What a person may not do is
 * not drawn: "Publicera" for an editor of an entrance whose publishing an administrator keeps, the editors and "Ta
 * bort" for anyone without `admin.entrances`. "Exportera" downloads the draft as its JSON document, for whoever keeps
 * the entrance (D165, answer 8), which "Ny ingång" takes in. An entrance the person does not keep answers as an address
 * nobody made.
 */
export type EntranceTab = 'content' | 'settings';

export function AdminEntrancePage({ user, tab }: { user: SessionUser; tab: EntranceTab }) {
  const { slug = '' } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const client = useQueryClient();
  const draft = useEntranceDraft(slug);
  const { view, document, query } = draft;
  const title = useRef<HTMLHeadingElement>(null);
  const [removing, setRemoving] = useState(false);
  const missing = query.isError && query.error instanceof ApiError && query.error.status === 404;
  const readError =
    query.isError && !missing && query.data === undefined
      ? errorMessage(query.error, 'Ingången kunde inte läsas. Försök igen.')
      : null;
  const name = document?.name ?? view?.draft.name ?? null;
  usePageTitle(
    missing
      ? 'Ingången finns inte'
      : name
        ? tab === 'settings'
          ? `Inställningar · ${name}`
          : name
        : readError
          ? 'Ingången kunde inte läsas'
          : null,
  );
  const publishing = useAdminAction({ invalidate: [keys.admin.entrances], toastId: 'entrance:' + slug });
  const removal = useAdminAction({ invalidate: [keys.admin.entranceList], toastId: 'entrance:' + slug });
  if (missing)
    return (
      <AdminShell user={user} section="ingangar" title={null} thing={{}}>
        <EmptyState
          headingLevel={1}
          title="Ingången finns inte"
          description="Den kan ha tagits bort, eller så är du inte redaktör för den."
          actions={<Button label="Till Ingångar" href={ENTRANCES_PATH} />}
        />
      </AdminShell>
    );
  if (!view || !document)
    return (
      <AdminShell pending={!readError} name="Ingång" user={user} section="ingangar" title={null} thing={{}}>
        {readError ? (
          <>
            <Heading level={1}>Ingången kunde inte läsas</Heading>
            <Text as="p" role="alert" color="accent">
              {readError}
            </Text>
            <HStack>
              <Button
                size="sm"
                variant="secondary"
                label="Försök igen"
                isLoading={query.isFetching}
                onClick={() => void query.refetch()}
              />
            </HStack>
          </>
        ) : (
          <Text type="supporting" role="status">
            Läser ingången …
          </Text>
        )}
      </AdminShell>
    );
  const state = stateOf(view);
  const mayPublish = view.mayPublish && view.changed;
  // A publish names the revision the editor sees, once their changes on their way are saved. A draft saved since by
  // someone else is the same conflict as a change's: the page stops and offers to read it in again.
  const publish = () =>
    publishing.run(async () => {
      if (!(await draft.settled())) return;
      const current = draft.current() ?? view;
      let answer: EntranceAdminView;
      try {
        answer = await api.admin.publishEntrance(slug, { revision: current.revision });
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          draft.conflicted(error.message);
          return;
        }
        throw error;
      }
      client.setQueryData(keys.admin.entrance(slug), answer);
      // The button goes with what it published; the focus goes to the entrance's name, where its state now stands.
      requestAnimationFrame(() => title.current?.focus());
      return `${answer.draft.name} är publicerad. Läsarna ser nu ingången så som den ser ut här.`;
    });
  const remove = () =>
    removal.run(async () => {
      await api.admin.removeEntrance(slug);
      setRemoving(false);
      client.removeQueries({ queryKey: keys.admin.entrance(slug) });
      navigate(ENTRANCES_PATH);
      return `${document.name} är borttagen.`;
    });
  const actions = (
    <>
      {mayPublish && (
        <Button
          variant="primary"
          label="Publicera"
          isLoading={publishing.busy}
          isDisabled={!!draft.conflict}
          tooltip={draft.conflict ? STOPPED : undefined}
          onClick={() => void publish()}
        />
      )}
      {view.published && <Button variant="secondary" label="Visa ingången" href={readerHref(slug)} />}
      {/* The draft as a file: the server's answer is a download, so the page stays where it is. */}
      <Button
        variant="secondary"
        label="Exportera"
        icon={<Icon icon={ArrowDownTrayIcon} size="sm" />}
        href={exportHref(slug)}
      />
      {view.mayManage && (
        <Button variant="destructive" label="Ta bort" isDisabled={removal.busy} onClick={() => setRemoving(true)} />
      )}
    </>
  );
  const error = publishing.error ?? removal.error;
  return (
    <AdminShell
      user={user}
      section="ingangar"
      title={document.name}
      titleRef={title}
      thing={{
        status: <Badge variant={state.tone} label={state.label} />,
        meta: document.line,
        // Who publishes, for an editor who does not: a second line the frame draws under the facts line.
        ...(view.mayPublish ? {} : { note: 'Den här ingången publiceras av en administratör.' }),
        actions,
        tabs: (
          <ThingTabs
            label={`Om ${document.name}`}
            value={tab}
            tabs={[
              { value: 'content', label: 'Innehåll', href: entranceHref(slug) },
              { value: 'settings', label: 'Inställningar', href: settingsHref(slug) },
            ]}
          />
        ),
      }}
    >
      <DraftTrouble draft={draft} />
      {error && (
        <Text as="p" role="alert" color="accent">
          {error}
        </Text>
      )}
      {tab === 'content' ? (
        <EntranceContent slug={slug} draft={draft} view={view} doc={document} />
      ) : (
        <EntranceSettings slug={slug} draft={draft} view={view} doc={document} />
      )}
      {view.mayManage && (
        <AlertDialog
          isOpen={removing}
          onOpenChange={setRemoving}
          title={`Ta bort ${document.name}`}
          description={`Ingången tas bort, både utkastet och det som är publicerat. Den som öppnar /entrances/${slug} får samma svar som för en adress som inte finns.`}
          actionLabel="Ta bort"
          cancelLabel="Avbryt"
          isActionLoading={removal.busy}
          onAction={() => void remove()}
        />
      )}
    </AdminShell>
  );
}
