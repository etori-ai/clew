import { Navigate, useParams, useSearchParams } from 'react-router';
import type { SessionUser } from '@clew/contracts';
import { Button, EmptyState, Heading, HStack, Text } from '@clew/ui';
import { ApiError } from '../../api-error';
import { errorMessage } from '../../query-policy';
import { usePageTitle } from '../../page-title';
import { AdminShell } from './shell';
import { useEntranceDraft } from './entrance-save';
import { ENTRANCES_PATH, workspaceOf } from './entrance-address';
import { EntranceWorkspace } from './entrance-workspace';
import { AdminEntranceOffersPage } from './entrance-offers';

/**
 * One entrance in Administration › Ingångar (D165, D169): the workspace it is edited in (`entrance-workspace.tsx`),
 * once its draft is read. An entrance the person does not keep answers as an address nobody made; a draft that cannot be
 * read says so, with a way to try again.
 */
export function AdminEntrancePage({ user }: { user: SessionUser }) {
  const { slug = '' } = useParams<{ slug: string }>();
  const draft = useEntranceDraft(slug);
  const { view, document, query } = draft;
  const missing = query.isError && query.error instanceof ApiError && query.error.status === 404;
  const readError =
    query.isError && !missing && query.data === undefined
      ? errorMessage(query.error, 'Ingången kunde inte läsas. Försök igen.')
      : null;
  const name = document?.name ?? view?.draft.name ?? null;
  usePageTitle(missing ? 'Ingången finns inte' : name ? name : readError ? 'Ingången kunde inte läsas' : null);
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
  return <EntranceWorkspace user={user} slug={slug} draft={draft} view={view} doc={view.draft} />;
}

/**
 * The addresses from before the workspace (D169): `/admin/entrances/<slug>/settings` and `/add` for a section lead to
 * the workspace, at the view and with the panel adding to the section they named, in place of themselves; `/add` for a
 * guidance page's group of cards is still that page of its own.
 */
export function AdminEntranceFormerPage({ user, kind }: { user: SessionUser; kind: 'settings' | 'add' }) {
  const { slug = '' } = useParams<{ slug: string }>();
  const [search] = useSearchParams();
  const to = workspaceOf(slug, kind, search);
  return to ? <Navigate to={to} replace /> : <AdminEntranceOffersPage user={user} />;
}
